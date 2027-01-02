import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { collectLocal, collectRemote, loadInputs, root } from "./collect.mjs";
import { extractPlugins, validatePluginPackage } from "./metadata.mjs";
import { GitHubError } from "@covel/catalog-kit/github";
import { memoryCheckpoint } from "@covel/catalog-kit/round";

const inputs = await loadInputs(), config = { ...inputs.config, seedRepositories: [] };
const now = new Date("2026-10-29T00:00:00Z");
const repo = (id = 1) => ({ id, owner: { id: 4, login: "author" }, name: `plugins-${id}`, full_name: `author/plugins-${id}`, private: false, topics: ["covel-plugin"], default_branch: "main", stargazers_count: 12 });

const manifest = JSON.stringify({
  id: "author.demo",
  version: "1.0.0",
  covel: ">=0.1.0-0",
  license: "MIT",
  category: "tools",
  tags: ["tools"],
  uses: ["changes@1"],
  title: { en: "Demo", zh: "演示" },
  summary: { en: "A sandboxed demo plugin.", zh: "一个沙箱演示插件。" },
});
function source(extra = {}) {
  const files = {
    "plugin.json": manifest,
    "index.ts": "export default {};",
    "README.md": "# Demo",
    ...extra,
  };
  const tree = Object.entries(files).map(([filePath, bytes]) => ({
    path: filePath,
    type: "blob",
    mode: "100644",
    sha: createHash("sha1").update(bytes).digest("hex"),
    size: Buffer.byteLength(bytes),
  }));
  return { tree, read: async (file) => files[file.path] };
}
const extract = (files, options = {}) => extractPlugins({ repo: repo(), ...files, config, discovery: "topic", commitSha: "a".repeat(40), ...options });

test("local manifests generate official and example Covel 0.1+ sandbox plugins with installer fields", async () => {
  const catalog = await collectLocal(inputs);
  assert.equal(catalog.stats.packages, 13);
  assert.equal(catalog.stats.indexed, 13);
  assert.equal(catalog.stats.issues, 0);
  for (const entry of catalog.entries) {
    assert.equal(entry.stars, null);
    assert.equal(entry.downloadRequests, null);
    assert.equal(entry.contentHash, null);
    assert.equal(entry.covelVersion, ">=0.1.0-0");
    assert.equal(entry.github, "covel-ai/covel-plugins");
    assert.equal(entry.ref, "main");
    assert.ok(entry.id.startsWith("covel."));
    assert.deepEqual(entry.locales, ["en-US", "zh-CN"]);
    if (entry.id !== "covel.openai-codex") assert.ok(!entry.legacyMetadata);
    if (entry.path.startsWith("examples/")) {
      assert.equal(entry.version, "1.0.1-demo");
      assert.ok(entry.tags.includes("demo"));
      assert.match(entry.name, / -demo$/);
      assert.match(entry.description, /^Test build\. .*may change at any time\./);
      assert.match(entry.translations["zh-CN"].name, / -demo$/);
      assert.match(entry.translations["zh-CN"].description, /^测试版，.*随时可能更改。/);
    } else {
      assert.ok(entry.path.startsWith("plugins/"));
      assert.equal(entry.version, "0.1.0");
      assert.ok(!entry.tags.includes("demo"));
    }
  }
  assert.deepEqual(catalog.entries.map((entry) => entry.id).sort(), [
    "covel.atlas", "covel.combat-card", "covel.courier-board", "covel.factions", "covel.field-workshop",
    "covel.loadout-rack", "covel.markets", "covel.openai-codex", "covel.phone-social", "covel.rumors",
    "covel.schedules", "covel.shift-bell", "covel.supply-guard",
  ]);
});

test("migration metadata is attached only to a matching repository and path", async () => {
  const match = { repository: "https://github.com/author/plugins-1", path: "", covelVersion: "0.0.52" };
  const result = await extract(source(), { overrides: [{ ...match, path: "other", covelVersion: "0.0.40" }, match] });
  assert.equal(result.entries[0].legacyMetadata.covelVersion, "0.0.52");
  assert.equal(result.entries[0].covelVersion, ">=0.1.0-0");
});

test("every official example validates its ZIP layout without executing code", async () => {
  const catalog = await collectLocal(inputs);
  for (const entry of catalog.entries) {
    const files = new Map();
    async function walk(relative = "") {
      for (const file of await readdir(path.join(root, entry.path, relative), { withFileTypes: true })) {
        const name = path.posix.join(relative, file.name);
        if (file.isDirectory()) await walk(name);
        else if (file.isFile()) {
          const full = path.join(root, entry.path, name);
          const info = await stat(full);
          files.set(name, { data: await readFile(full), mode: (info.mode & 0o111) ? "100755" : "100644" });
        }
      }
    }
    await walk();
    validatePluginPackage(files, entry);
  }
});

test("malformed siblings remain pending and legacy PLUGIN.md is not indexed", async () => {
  const files = source({
    "bad/plugin.json": "{ bad json",
    "official/plugin.json": JSON.stringify({ ...JSON.parse(manifest), id: "official.fake" }),
    "official/index.ts": "export default {};",
    "legacy/PLUGIN.md": "---\nversion: 1.0.0\ncovel: '>=0.0.54'\nlicense: MIT\n---\n",
  });
  const result = await extract(files);
  const by = (p) => result.entries.find((e) => e.path === p);
  assert.equal(result.entries.length, 3);
  assert.equal(by("").status, "indexed");
  assert.equal(by("").id, "author.demo");
  assert.equal(by("").github, "author/plugins-1");
  assert.deepEqual(by("bad").problems, ["invalid-manifest"]);
  assert.deepEqual(by("official").problems, ["invalid-manifest"]);
  assert.equal(by("legacy"), undefined);
});

test("invalid versions, missing compatibility, missing entry, or runtime dependencies prevent indexing", async () => {
  const base = JSON.parse(manifest);
  for (const overrides of [
    { "plugin.json": JSON.stringify({ ...base, version: "tomorrow" }) },
    { "plugin.json": JSON.stringify({ ...base, covel: "unknown" }) },
    { "package.json": JSON.stringify({ name: "demo" }) },
    { "package.json": JSON.stringify({ name: "demo", type: "module", dependencies: { unsafe: "*" } }) },
  ]) {
    const result = await extract(source(overrides));
    assert.equal(result.entries[0].status, "pending");
    assert.equal(result.entries[0].installUrl, null);
  }
  const badVer = await extract(source({ "plugin.json": JSON.stringify({ ...base, version: "tomorrow" }) }));
  assert.equal(badVer.entries[0].version, "tomorrow");
});

test("fixed-SHA README and topic data cannot self-assign official identity", async () => {
  const base = JSON.parse(manifest);
  const e = (await extract(source({ "plugin.json": JSON.stringify({ ...base, official: true }) }))).entries[0];
  assert.equal(e.official, false);
  assert.ok(e.readmeUrl.includes("a".repeat(40)));
  assert.equal(e.stars, 12);
});

test("API failures abort collection rather than becoming metadata issues", async () => {
  const files = source();
  await assert.rejects(extract({ ...files, read: async () => { throw new GitHubError("rate limit", 429); } }), GitHubError);
});

test("source fingerprints ignore unrelated monorepo commits and archives have no install URL", async () => {
  const files = source();
  files.tree = files.tree.map((f) => ({ ...f, path: `demo/${f.path}` }));
  files.read = async (f) => source().read({ path: f.path.slice(5) });
  const a = (await extract(files)).entries[0];
  const b = (await extract({ ...files, tree: [...files.tree, { path: "other/README.md", mode: "100644", type: "blob", sha: "c".repeat(40) }] }, { commitSha: "d".repeat(40) })).entries[0];
  assert.equal(a.sourceTreeHash, b.sourceTreeHash);
  assert.equal((await extract(source(), { repo: { ...repo(), archived: true } })).entries[0].installUrl, null);
});

function getFixture(repos, override) {
  const files = source();
  return async (endpoint) => {
    if (override) { const result = await override(endpoint); if (result !== undefined) return result; }
    if (endpoint.startsWith("/search/")) return { total_count: repos.length, incomplete_results: false, items: repos };
    if (endpoint.includes("/commits/")) return { sha: "a".repeat(40), commit: { tree: { sha: "b".repeat(40) } } };
    if (endpoint.includes("/git/trees/")) return { truncated: false, tree: files.tree };
    if (endpoint.includes("/git/blobs/")) { const file = files.tree.find((f) => f.sha === endpoint.split("/").at(-1)); return { encoding: "base64", content: Buffer.from(await files.read(file)).toString("base64") }; }
    if (endpoint.includes("/tags?")) return [];
    return repos.find((r) => `/repos/${r.full_name}` === endpoint || `/repositories/${r.id}` === endpoint) ?? null;
  };
}

test("remote topic OR, public status and topic removals are reconciled", async () => {
  const catalog = await collectRemote({ config, now, get: getFixture([repo(1), { ...repo(2), topics: [] }, { ...repo(3), private: true }]) });
  assert.equal(catalog.stats.repositories, 1);
  assert.equal(catalog.entries[0].repositoryId, 1);
});

test("budget failure preserves old publication and next run advances completed repository queue", async () => {
  const checkpoint = memoryCheckpoint(), repos = [repo(1), repo(2)];
  let published = "old snapshot";
  const options = { config, now, checkpoint, onComplete: (result) => { published = result; } };
  await assert.rejects(collectRemote({ ...options, get: getFixture(repos, (endpoint) => { if (endpoint === "/repos/author/plugins-2") throw new GitHubError("budget", 429); }) }), /budget/);
  assert.equal(published, "old snapshot");
  await collectRemote({ ...options, get: getFixture(repos, (endpoint) => { if (endpoint === "/repos/author/plugins-1") throw new Error("Completed repository fetched twice"); }) });
  assert.equal(published.stats.repositories, 2);
});

test("resumed migration seeds are rechecked for privacy, transfer, rename and archival", async () => {
  for (const live of [null, { ...repo(1), private: true }]) {
    const checkpoint = memoryCheckpoint(), repos = [repo(1), repo(2)];
    const options = { config: { ...config, seedRepositories: [repos[0].full_name] }, now, checkpoint };
    await assert.rejects(collectRemote({ ...options, get: getFixture(repos, (endpoint) => { if (endpoint === "/repos/author/plugins-2") throw new GitHubError("budget", 429); }) }), /budget/);
    const catalog = await collectRemote({
      ...options,
      get: getFixture(repos, (endpoint) => {
        if (endpoint === "/repos/author/plugins-1") throw new Error("Completed seed should only need its numeric identity recheck");
        if (endpoint === "/repositories/1") return live;
      }),
    });
    assert.deepEqual(catalog.entries.map((entry) => entry.repositoryId), [2]);
  }
  for (const { live, check } of [
    { live: { ...repo(1), owner: { id: 99, login: "new-owner" } }, check: (entry) => { assert.equal(entry.ownerId, 99); assert.equal(entry.author, "new-owner"); } },
    { live: { ...repo(1), full_name: "author/renamed" }, check: (entry) => { assert.equal(entry.repository, "author/renamed"); } },
    { live: { ...repo(1), archived: true }, check: (entry) => { assert.equal(entry.status, "archived"); assert.equal(entry.installUrl, null); } },
  ]) {
    const checkpoint = memoryCheckpoint(), repos = [repo(1), repo(2)];
    const options = { config: { ...config, seedRepositories: [repos[0].full_name] }, now, checkpoint };
    await assert.rejects(collectRemote({ ...options, get: getFixture(repos, (endpoint) => { if (endpoint === "/repos/author/plugins-2") throw new GitHubError("budget", 429); }) }), /budget/);
    const catalog = await collectRemote({
      ...options,
      get: getFixture(repos, (endpoint) => {
        if (endpoint === "/repos/author/plugins-1") throw new Error("Completed seed should only need its numeric identity recheck");
        if (endpoint === "/repositories/1") return live;
      }),
    });
    const entry = catalog.entries.find((item) => item.repositoryId === 1);
    assert.ok(entry);
    check(entry);
  }
});

test("resumed non-seed repository archived between attempts returns archived", async () => {
  for (const emptyTree of [false, true]) {
    const checkpoint = memoryCheckpoint(), repos = [repo(1), repo(2)];
    const options = { config, now, checkpoint };
    const treeOverride = (endpoint) => (emptyTree && endpoint.includes("/repos/author/plugins-1/git/trees/") ? { truncated: false, tree: [] } : undefined);
    await assert.rejects(collectRemote({
      ...options,
      get: getFixture(repos, (endpoint) => {
        if (endpoint === "/repos/author/plugins-2") throw new GitHubError("budget", 429);
        return treeOverride(endpoint);
      }),
    }), /budget/);
    const catalog = await collectRemote({
      ...options,
      get: getFixture(repos, (endpoint) => {
        if (endpoint === "/repos/author/plugins-1") throw new Error("Completed repository should only be revalidated by numeric identity");
        if (endpoint === "/repositories/1") return { ...repo(1), archived: true };
        return treeOverride(endpoint);
      }),
    });
    const archived = catalog.entries.find((entry) => entry.repositoryId === 1);
    assert.ok(archived);
    assert.equal(archived.status, "archived");
    assert.equal(archived.installUrl, null);
    assert.equal(catalog.entries.find((entry) => entry.repositoryId === 2)?.status, "indexed");
  }
});
