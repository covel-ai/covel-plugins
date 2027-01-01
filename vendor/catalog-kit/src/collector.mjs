import { discoverRepositories, repositoryPath, repositoryTree, readBlob, GitHubError } from './github.mjs';
import { collectRound, memoryCheckpoint } from './round.mjs';
import { collectReleases } from './releases.mjs';
import { createCatalog } from './schema.mjs';
import * as plugins from '../adapters/plugins.mjs';
import * as worlds from '../adapters/worlds.mjs';

const DEFAULT_RECONCILE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const DEFAULT_RECONCILE_BATCH_SIZE = 25;

/** Shared production orchestration; deployment supplies durable checkpoints and transport. */
export async function collectCatalog({
  kind, config, overrides = [], get, checkpoint = memoryCheckpoint(), releaseCheckpoint, onComplete,
  now = new Date(), reconcileMaxAgeMs = DEFAULT_RECONCILE_MAX_AGE_MS, reconcileBatchSize = DEFAULT_RECONCILE_BATCH_SIZE,
}) {
  if (!['plugins', 'worlds'].includes(kind) || typeof onComplete !== 'function') throw new Error('Invalid collector configuration');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid collector timestamp');
  if (typeof reconcileMaxAgeMs !== 'number' || !Number.isFinite(reconcileMaxAgeMs) || reconcileMaxAgeMs < 0) throw new Error('Invalid reconciliation freshness window');
  if (!Number.isInteger(reconcileBatchSize) || reconcileBatchSize < 1) throw new Error('Invalid reconciliation batch size');
  const adapter = kind === 'plugins' ? plugins : worlds;
  const extract = kind === 'plugins' ? plugins.extractPlugins : worlds.extractWorlds;
  for (const list of [config.seedRepositories, config.officialRepositories]) { if (!Array.isArray(list)) throw new Error('Missing repository configuration'); list.forEach(repositoryPath); }
  const seeds = new Set(config.seedRepositories.map((n) => n.toLowerCase()));
  const excluded = new Set(Object.keys(config.excludeRepositories ?? {}).map((n) => n.toLowerCase()));
  const names = [...new Set([...(await discoverRepositories(get, config.topics, { now })), ...seeds].map((n) => n.toLowerCase()))].filter((n) => !excluded.has(n)).sort();
  const nowMs = now.getTime();
  const startedAtMs = Date.now();
  const currentNowMs = () => nowMs + Math.max(0, Date.now() - startedAtMs);
  const fetchedAt = now.toISOString(), roundConfig = { protocol: 3, kind, config, overrides };
  const parse = (repo, source, discovery) => extract({ repo, ...source, config, overrides, discovery, fetchedAt, read: (file) => readBlob(get, repositoryPath(repo.full_name), file) });
  const round = await collectRound({ names, config: roundConfig, checkpoint, now: () => new Date().toISOString(), collect: async (name) => {
    const repo = await get(repositoryPath(name), { optional: true });
    if (!repo || repo.private !== false || repo.disabled || excluded.has(repo.full_name.toLowerCase())) return null;
    repositoryPath(repo.full_name);
    if (!Number.isSafeInteger(repo.id) || repo.id < 1) throw new GitHubError('Missing numeric repository identity');
    const topic = config.topics.some((t) => repo.topics?.includes(t));
    if (!topic && !seeds.has(name)) return null;
    const discovery = topic ? 'topic' : 'seed', source = await repositoryTree(get, repo);
    return { repo, seed: seeds.has(name), ...(source ? await parse(repo, source, discovery) : { entries: [adapter.candidate(repo, { config, discovery, fetchedAt, problems: ['empty-repository'] })], issues: [] }) };
  }, finalize: (results) => [...new Map(results.filter(Boolean).map((r) => [r.repo.id, r])).values()] });
  // Revalidate EVERY resumed identity/membership with durable, freshness-bounded progress so
  // large directories complete across bounded API budgets without restarting from zero.
  const state = await checkpoint.load();
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Invalid collection checkpoint');
  if (state.reconciliation !== undefined && (!state.reconciliation || typeof state.reconciliation !== 'object' || Array.isArray(state.reconciliation) || !state.reconciliation.verified || typeof state.reconciliation.verified !== 'object' || Array.isArray(state.reconciliation.verified))) {
    throw new Error('Invalid reconciliation checkpoint');
  }
  const verified = state.reconciliation?.verified ?? {};
  state.reconciliation = { verified };
  const activeIds = new Set(round.result.map((r) => String(r.repo.id)));
  let dirty = false;
  for (const id of Object.keys(verified)) {
    if (!activeIds.has(id)) { delete verified[id]; dirty = true; }
  }
  const inputKeyFor = (result) => JSON.stringify([result.repo.full_name, result.repo.owner?.id ?? null, Boolean(result.repo.archived), Boolean(result.seed)]);
  const isFresh = (record, inputKey, checkNowMs = currentNowMs()) => Boolean(
    record &&
    record.inputKey === inputKey &&
    typeof record.verifiedAt === 'number' &&
    Number.isFinite(record.verifiedAt) &&
    checkNowMs >= record.verifiedAt &&
    checkNowMs - record.verifiedAt <= reconcileMaxAgeMs &&
    (record.status === 'excluded' || record.status === 'unchanged' || (record.status === 'recollected' && record.result?.repo?.id && Array.isArray(record.result.entries) && Array.isArray(record.result.issues))),
  );
  let sinceSave = 0;
  const flush = async () => {
    if (!dirty) return;
    await checkpoint.save(state);
    dirty = false;
    sinceSave = 0;
  };
  const repositories = [];
  try {
    for (const result of round.result) {
      const id = String(result.repo.id);
      const inputKey = inputKeyFor(result);
      let record = verified[id];
      if (!isFresh(record, inputKey)) {
        const live = await get(`/repositories/${result.repo.id}`, { optional: true });
        const verifiedAt = currentNowMs();
        if (!live || live.private !== false || live.disabled || live.id !== result.repo.id || excluded.has(live.full_name.toLowerCase()) || (!result.seed && !config.topics.some((t) => live.topics?.includes(t)))) {
          record = { verifiedAt, inputKey, status: 'excluded' };
        } else if (live.owner?.id !== result.repo.owner?.id || live.full_name !== result.repo.full_name || live.archived !== result.repo.archived) {
          const source = await repositoryTree(get, live);
          const discovery = config.topics.some((t) => live.topics?.includes(t)) ? 'topic' : 'seed';
          const updated = { repo: live, seed: result.seed, ...(source ? await parse(live, source, discovery) : { entries: [adapter.candidate(live, { config, discovery, fetchedAt, problems: ['empty-repository'] })], issues: [] }) };
          record = { verifiedAt, inputKey, status: 'recollected', result: updated };
        } else {
          record = { verifiedAt, inputKey, status: 'unchanged' };
        }
        verified[id] = record;
        dirty = true;
        if (++sinceSave >= reconcileBatchSize) await flush();
      }
      if (record.status === 'recollected') repositories.push(record.result);
      else if (record.status === 'unchanged') repositories.push(result);
    }
    await flush();
  } catch (error) {
    if (dirty) await flush().catch(() => {});
    throw error;
  }
  const assertReconciliationFresh = () => {
    const checkNowMs = currentNowMs();
    for (const result of round.result) {
      if (!isFresh(verified[String(result.repo.id)], inputKeyFor(result), checkNowMs)) {
        throw new GitHubError('Incomplete or stale membership reconciliation');
      }
    }
  };
  assertReconciliationFresh();
  const catalog = createCatalog({ kind, mode: 'github', generatedAt: new Date().toISOString(), topics: config.topics, entries: repositories.flatMap((r) => r.entries), issues: repositories.flatMap((r) => r.issues) });
  const releases = await collectReleases({ get, repositories: repositories.map((r) => r.repo), entries: catalog.entries, checkpoint: releaseCheckpoint, config: roundConfig, now,
    extractAtCommit: async (repo, commitSha) => {
      const source = await repositoryTree(get, { ...repo, default_branch: commitSha });
      if (!source || source.commitSha !== commitSha) throw new GitHubError('Release commit resolution changed');
      return parse(repo, source, catalog.entries.find((e) => e.repositoryId === repo.id)?.discovery ?? 'topic');
    } });
  // Recheck elapsed wall-clock freshness immediately before publishing, and persist
  // reconciliation invalidation before onComplete so a failed publication can never
  // reuse stale membership on retry even if persistence later fails.
  assertReconciliationFresh();
  delete state.reconciliation;
  await checkpoint.save(state);
  await onComplete(catalog, releases.releases, releases.issues);
  await releases.acknowledge(); await round.acknowledge();
  return catalog;
}
