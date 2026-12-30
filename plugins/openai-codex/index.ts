import { randomBytes } from "node:crypto";
import {
  CODEX_REQUEST_SHAPE,
  FLOW_TTL_MS,
  IMPORT_MAX_BYTES,
  MAX_PENDING_FLOW_RUNS,
  OPENAI_DEVICE_VERIFY_URL,
  OPENAI_REDIRECT_PORT,
  OPENAI_REDIRECT_URI,
  TOKEN_REFRESH_SKEW_MS,
} from "./lib/constants.ts";
import {
  buildCodexHeaders,
  classifyCodexError,
  fetchCodexModels,
  fetchCodexUsage,
} from "./lib/codex-api.ts";
import {
  exchangeAuthorizationCode,
  pollDeviceAuthorization,
  refreshOAuthToken,
  requestDeviceUserCode,
  type OAuthError,
} from "./lib/oauth.ts";
import {
  buildCodexAuthorizeUrl,
  deriveCodeChallenge,
  generateCodeVerifier,
  generateOAuthState,
  parseOAuthCallbackInput,
} from "./lib/pkce.ts";
import {
  effectiveAccountStatus,
  isExpiringSoon,
  parseImportedAuthJson,
  readVault,
  summarizeAccounts,
  upsertAccount,
  writeVault,
  type CodexAccountView,
  type SecretsPort,
  type StoredCodexAccount,
} from "./lib/vault.ts";

type LoopbackHandle =
  | {
      active: true;
      port: number;
      redirectUri: string;
      state: string;
      wait: () => Promise<{ code?: string; state?: string; error?: string }>;
      close: () => Promise<void>;
    }
  | { active: false; reason: string };

type HostContext = {
  pluginId: string;
  fetch: typeof fetch;
  secrets: SecretsPort;
  startLoopbackCallback?: (opts?: { state?: string; timeoutMs?: number }) => Promise<LoopbackHandle>;
};

type PendingOAuthRun = {
  codeVerifier: string;
  state: string;
  redirectUri: string;
  expiresAtMs: number;
  callback?: { code?: string; state?: string; error?: string };
  callbackError?: string;
  closeLoopback?: () => Promise<void>;
};

type PendingDeviceRun = {
  deviceAuthId: string;
  userCode: string;
  expiresAtMs: number;
};

const pendingOAuthRuns = new Map<string, PendingOAuthRun>();
const pendingDeviceRuns = new Map<string, PendingDeviceRun>();
const inFlightRefreshes = new Map<string, Promise<StoredCodexAccount | null>>();
const rateLimitedUntil = new Map<string, number>();
const RATE_LIMIT_COOLDOWN_MS = 60_000;
let vaultLock: Promise<unknown> = Promise.resolve();
let closing = false;
let disposeEpoch = 0;

function withVaultLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = vaultLock.then(fn, fn);
  vaultLock = run.catch(() => {});
  return run;
}

function prunePending<T extends { expiresAtMs: number; closeLoopback?: () => Promise<void> }>(map: Map<string, T>, nowMs = Date.now()): void {
  for (const [id, entry] of map) {
    if (entry.expiresAtMs <= nowMs) {
      map.delete(id);
      void entry.closeLoopback?.().catch(() => {});
    }
  }
  while (map.size >= MAX_PENDING_FLOW_RUNS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    const entry = map.get(oldest);
    map.delete(oldest);
    void entry?.closeLoopback?.().catch(() => {});
  }
}

async function refreshStoredAccount(ctx: HostContext, targetAccountId?: string): Promise<StoredCodexAccount | null> {
  if (closing) return null;
  const initialVault = await readVault(ctx.secrets);
  const effectiveId = targetAccountId ?? initialVault.activeAccountId;
  if (!effectiveId) return null;
  const existing = inFlightRefreshes.get(effectiveId);
  if (existing) return existing;
  if (closing) return null;

  const account = initialVault.accounts[effectiveId];
  if (!account || !account.refreshToken) return null;
  const baseGeneration = account.generation;
  const baseRefreshToken = account.refreshToken;
  const baseAccessToken = account.accessToken;
  const baseUpdatedAt = account.updatedAt;
  const accountId = account.id;
  const epoch = disposeEpoch;
  const sameCredential = (fresh: StoredCodexAccount): boolean =>
    fresh.generation === baseGeneration &&
    fresh.refreshToken === baseRefreshToken &&
    fresh.accessToken === baseAccessToken &&
    fresh.updatedAt === baseUpdatedAt;

  const work = (async () => {
    try {
      const refreshed = await refreshOAuthToken(ctx.fetch, { refreshToken: baseRefreshToken });
      return await withVaultLock(async () => {
        if (epoch !== disposeEpoch) return null;
        const freshVault = await readVault(ctx.secrets);
        const fresh = freshVault.accounts[accountId];
        if (!fresh) return null;
        if (!sameCredential(fresh)) return fresh;
        const updated = upsertAccount(freshVault, {
          id: fresh.id,
          accountHeaderId: refreshed.accountHeaderId ?? fresh.accountHeaderId,
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken ?? fresh.refreshToken,
          idToken: refreshed.idToken ?? fresh.idToken,
          expiresAt: refreshed.expiresAt,
        });
        rateLimitedUntil.delete(accountId);
        await writeVault(ctx.secrets, freshVault);
        return updated;
      });
    } catch (error) {
      const status = (error as OAuthError)?.statusCode;
      if (status === 400 || status === 401) {
        return await withVaultLock(async () => {
          if (epoch !== disposeEpoch) return null;
          const freshVault = await readVault(ctx.secrets);
          const fresh = freshVault.accounts[accountId];
          if (fresh && sameCredential(fresh)) {
            fresh.status = "needs_reauth";
            fresh.updatedAt = new Date().toISOString();
            await writeVault(ctx.secrets, freshVault);
          }
          return null;
        });
      }
      throw error;
    }
  })();

  inFlightRefreshes.set(effectiveId, work);
  try { return await work; }
  finally { if (inFlightRefreshes.get(effectiveId) === work) inFlightRefreshes.delete(effectiveId); }
}

function accountSecretTokens(account: StoredCodexAccount): string[] {
  return [account.accessToken, account.refreshToken, account.idToken].filter((v): v is string => Boolean(v));
}

function findAccountSummary(vault: Awaited<ReturnType<typeof readVault>>, accountId: string): CodexAccountView {
  return summarizeAccounts(vault).find((a) => a.id === accountId) ?? {
    id: accountId,
    label: accountId,
    status: "ready",
    isDefault: vault.activeAccountId === accountId,
  };
}

function saveAccount(
  ctx: HostContext,
  credentials: Parameters<typeof upsertAccount>[1],
): Promise<CodexAccountView> {
  return withVaultLock(async () => {
    const vault = await readVault(ctx.secrets);
    const saved = upsertAccount(vault, credentials, { makeDefault: true });
    rateLimitedUntil.delete(saved.id);
    await writeVault(ctx.secrets, vault);
    return findAccountSummary(vault, saved.id);
  });
}

async function ensureFreshAccount(
  ctx: HostContext,
  account: StoredCodexAccount,
  forceRefresh: boolean,
): Promise<{ ok: true; account: StoredCodexAccount } | { ok: false; message: string }> {
  if (effectiveAccountStatus(account) === "needs_reauth" && !forceRefresh) {
    return { ok: false, message: "OpenAI Codex account requires sign-in." };
  }
  if (forceRefresh && !account.refreshToken) {
    throw new Error("OpenAI Codex account has no refresh token; please sign in again.");
  }
  const needsRefresh = (forceRefresh || isExpiringSoon(account.expiresAt, TOKEN_REFRESH_SKEW_MS)) && Boolean(account.refreshToken);
  if (!needsRefresh) return { ok: true, account };

  const refreshed = await refreshStoredAccount(ctx, account.id);
  if (refreshed) {
    if (effectiveAccountStatus(refreshed) === "needs_reauth") {
      return { ok: false, message: "OpenAI Codex account requires sign-in." };
    }
    return { ok: true, account: refreshed };
  }
  if (closing) throw new Error("OpenAI Codex plugin is reloading.");
  const latest = (await readVault(ctx.secrets)).accounts[account.id];
  if (!latest || effectiveAccountStatus(latest) === "needs_reauth") {
    return { ok: false, message: "OpenAI Codex account requires sign-in." };
  }
  if (forceRefresh || isExpiringSoon(latest.expiresAt, 0)) {
    return { ok: false, message: "OpenAI Codex token refresh failed; please sign in again." };
  }
  return { ok: true, account: latest };
}

function selectAccount(
  vault: Awaited<ReturnType<typeof readVault>>,
  opts: { accountId?: string; excludeAccountIds?: readonly string[]; allowNeedsReauth?: boolean },
): StoredCodexAccount | undefined {
  const excluded = new Set(opts.excludeAccountIds ?? []);
  if (opts.accountId) {
    const pinned = vault.accounts[opts.accountId];
    return pinned && !excluded.has(pinned.id) ? pinned : undefined;
  }
  const now = Date.now();
  const ordered = [
    ...(vault.activeAccountId && vault.accounts[vault.activeAccountId] ? [vault.accounts[vault.activeAccountId]!] : []),
    ...Object.values(vault.accounts).filter((a) => a.id !== vault.activeAccountId),
  ];
  const healthy = ordered.filter((a) => !excluded.has(a.id) && effectiveAccountStatus(a) !== "needs_reauth");
  const cooled = healthy.find((a) => (rateLimitedUntil.get(a.id) ?? 0) <= now);
  if (cooled) return cooled;
  if (healthy.length > 0) return healthy[0];
  if (opts.allowNeedsReauth) return ordered.find((a) => !excluded.has(a.id));
  return undefined;
}

export default {
  id: "covel.openai-codex",
  provider: {
    id: "codex",
    authMethods: [
      { id: "oauth", kind: "oauth" as const, labelKey: "auth_oauth", descriptionKey: "auth_oauth_desc" },
      { id: "device", kind: "device" as const, labelKey: "auth_device", descriptionKey: "auth_device_desc" },
      { id: "import", kind: "import" as const, labelKey: "auth_import", descriptionKey: "auth_import_desc", inputPlaceholderKey: "auth_import_placeholder" },
    ],

    async startAuth(methodId: string, _input: Record<string, unknown>, ctx: HostContext) {
      if (methodId === "import") {
        return { kind: "import" as const, promptKey: "auth_import_desc" };
      }
      if (methodId === "device") {
        prunePending(pendingDeviceRuns);
        const started = await requestDeviceUserCode(ctx.fetch);
        const runId = randomBytes(16).toString("base64url");
        pendingDeviceRuns.set(runId, {
          deviceAuthId: started.deviceAuthId,
          userCode: started.userCode,
          expiresAtMs: Date.now() + started.expiresInSec * 1000,
        });
        return {
          kind: "device" as const,
          runId,
          verifyUrl: OPENAI_DEVICE_VERIFY_URL,
          userCode: started.userCode,
          intervalSec: started.intervalSec,
          expiresInSec: started.expiresInSec,
        };
      }
      if (methodId !== "oauth") throw new Error(`Unsupported auth method: ${methodId}`);

      // Release any previous loopback listener immediately so retries can re-bind port 1455 cleanly.
      for (const prev of pendingOAuthRuns.values()) await prev.closeLoopback?.().catch(() => {});
      pendingOAuthRuns.clear();
      const codeVerifier = generateCodeVerifier();
      const codeChallenge = deriveCodeChallenge(codeVerifier);
      const state = generateOAuthState();
      let loopbackActive = false;
      let noteKey = "oauth_fallback_note";
      const runId = randomBytes(16).toString("base64url");

      const run: PendingOAuthRun = {
        codeVerifier,
        state,
        redirectUri: OPENAI_REDIRECT_URI,
        expiresAtMs: Date.now() + FLOW_TTL_MS,
      };

      if (ctx.startLoopbackCallback) {
        try {
          const loopback = await ctx.startLoopbackCallback({ state, timeoutMs: FLOW_TTL_MS });
          if (loopback.active && loopback.port === OPENAI_REDIRECT_PORT) {
            loopbackActive = true;
            run.state = loopback.state || state;
            run.closeLoopback = loopback.close;
            void loopback.wait().then(
              (cb) => { run.callback = cb; },
              (err) => { run.callbackError = err instanceof Error ? err.message : String(err); },
            );
          } else {
            if (loopback.active) await loopback.close().catch(() => {});
            noteKey = "oauth_port_busy_note";
          }
        } catch {
          noteKey = "oauth_port_busy_note";
        }
      }

      pendingOAuthRuns.set(runId, run);
      return {
        kind: "oauth" as const,
        runId,
        authorizeUrl: buildCodexAuthorizeUrl({ redirectUri: run.redirectUri, state: run.state, codeChallenge }),
        loopbackActive,
        redirectUri: run.redirectUri,
        noteKey,
        noteValues: { port: OPENAI_REDIRECT_PORT },
      };
    },

    async completeAuth(methodId: string, input: Record<string, unknown>, ctx: HostContext) {
      if (methodId === "import") {
        const rawJson = typeof input.rawJson === "string" ? input.rawJson : "";
        if (Buffer.byteLength(rawJson, "utf8") > IMPORT_MAX_BYTES) {
          throw new Error("Credential JSON exceeds size limit");
        }
        const parsed = parseImportedAuthJson(rawJson);
        if (!parsed.ok) throw new Error(parsed.message);
        return { ok: true as const, account: await saveAccount(ctx, parsed.credentials) };
      }

      if (methodId !== "oauth") throw new Error(`Method "${methodId}" does not support manual completion`);
      const runId = typeof input.runId === "string" ? input.runId : "";
      const run = pendingOAuthRuns.get(runId);
      if (!run || run.expiresAtMs <= Date.now()) {
        pendingOAuthRuns.delete(runId);
        throw new Error("Sign-in session expired; start again.");
      }
      const callbackUrl = typeof input.callbackUrl === "string" ? input.callbackUrl : "";
      const parsed = parseOAuthCallbackInput(callbackUrl);
      if (!parsed.ok) throw new Error(parsed.message);
      if ((parsed.fromUrlOrQuery || parsed.state !== null) && parsed.state !== run.state) {
        throw new Error("OAuth state mismatch; paste the callback URL from the latest sign-in attempt.");
      }
      const tokens = await exchangeAuthorizationCode(ctx.fetch, {
        code: parsed.code,
        codeVerifier: run.codeVerifier,
        redirectUri: run.redirectUri,
      });
      pendingOAuthRuns.delete(runId);
      void run.closeLoopback?.().catch(() => {});
      return { ok: true as const, account: await saveAccount(ctx, tokens) };
    },

    async pollAuth(methodId: string, input: Record<string, unknown>, ctx: HostContext) {
      const runId = typeof input.runId === "string" ? input.runId : "";
      if (methodId === "oauth") {
        const run = pendingOAuthRuns.get(runId);
        if (!run || run.expiresAtMs <= Date.now()) {
          pendingOAuthRuns.delete(runId);
          return { status: "failed" as const, message: "OAuth sign-in timed out." };
        }
        if (run.callbackError) {
          return { status: "failed" as const, message: run.callbackError };
        }
        if (!run.callback) return { status: "pending" as const };
        pendingOAuthRuns.delete(runId);
        void run.closeLoopback?.().catch(() => {});
        if (run.callback.error) return { status: "failed" as const, message: `Authorization failed (${run.callback.error})` };
        if (!run.callback.code) return { status: "failed" as const, message: "Callback omitted authorization code" };
        if (run.callback.state !== run.state) {
          return { status: "failed" as const, message: "OAuth state mismatch" };
        }
        const tokens = await exchangeAuthorizationCode(ctx.fetch, {
          code: run.callback.code,
          codeVerifier: run.codeVerifier,
          redirectUri: run.redirectUri,
        });
        return { status: "authorized" as const, account: await saveAccount(ctx, tokens) };
      }

      if (methodId === "device") {
        const run = pendingDeviceRuns.get(runId);
        if (!run || run.expiresAtMs <= Date.now()) {
          pendingDeviceRuns.delete(runId);
          return { status: "failed" as const, message: "Device code expired; start again." };
        }
        const polled = await pollDeviceAuthorization(ctx.fetch, {
          deviceAuthId: run.deviceAuthId,
          userCode: run.userCode,
        });
        if (polled.status === "pending") return polled;
        pendingDeviceRuns.delete(runId);
        if (polled.status === "failed") return { status: "failed" as const, message: polled.message };
        return { status: "authorized" as const, account: await saveAccount(ctx, polled.tokens) };
      }
      throw new Error(`Method "${methodId}" does not support polling`);
    },

    async listAccounts(ctx: HostContext) {
      return summarizeAccounts(await readVault(ctx.secrets));
    },

    async setDefaultAccount(accountId: string, ctx: HostContext) {
      await withVaultLock(async () => {
        const vault = await readVault(ctx.secrets);
        if (!vault.accounts[accountId]) throw new Error(`Account "${accountId}" not found`);
        vault.activeAccountId = accountId;
        await writeVault(ctx.secrets, vault);
      });
    },

    async refreshAccount(accountId: string, ctx: HostContext) {
      const updated = await refreshStoredAccount(ctx, accountId);
      if (!updated) return null;
      return findAccountSummary(await readVault(ctx.secrets), updated.id);
    },

    async removeAccount(accountId: string, ctx: HostContext) {
      await withVaultLock(async () => {
        const vault = await readVault(ctx.secrets);
        if (!vault.accounts[accountId]) return;
        delete vault.accounts[accountId];
        rateLimitedUntil.delete(accountId);
        if (vault.activeAccountId === accountId) {
          vault.activeAccountId = Object.keys(vault.accounts)[0] ?? null;
        }
        await writeVault(ctx.secrets, vault);
      });
    },

    async getUsage(accountId: string, ctx: HostContext) {
      const vault = await readVault(ctx.secrets);
      let account = vault.accounts[accountId];
      if (!account) throw new Error(`Account "${accountId}" not found`);
      if (isExpiringSoon(account.expiresAt, TOKEN_REFRESH_SKEW_MS) && account.refreshToken) {
        account = (await refreshStoredAccount(ctx, account.id)) ?? account;
      }
      return fetchCodexUsage(ctx.fetch, account);
    },

    async listModels(ctx: HostContext, accountId?: string) {
      const vault = await readVault(ctx.secrets);
      const account = selectAccount(vault, { accountId });
      return fetchCodexModels(ctx.fetch, account);
    },

    async resolveRequest(
      ctx: HostContext,
      opts: { accountId?: string; excludeAccountIds?: readonly string[]; forceRefresh?: boolean },
    ) {
      if (closing) throw new Error("OpenAI Codex plugin is reloading.");
      const excluded = new Set(opts.excludeAccountIds ?? []);
      const forceRefresh = Boolean(opts.forceRefresh);
      let sawUnusable = false;
      for (;;) {
        const vault = await readVault(ctx.secrets);
        const candidate = selectAccount(vault, {
          accountId: opts.accountId,
          excludeAccountIds: [...excluded],
          allowNeedsReauth: forceRefresh,
        });
        if (!candidate) {
          throw new Error(
            sawUnusable
              ? "OpenAI Codex account requires sign-in."
              : "No signed-in OpenAI Codex account is available. Sign in under Settings -> Models.",
          );
        }
        const checked = await ensureFreshAccount(ctx, candidate, forceRefresh);
        if (!checked.ok) {
          if (opts.accountId) throw new Error(checked.message);
          sawUnusable = true;
          excluded.add(candidate.id);
          continue;
        }
        const { account } = checked;
        return {
          accountId: account.id,
          generation: account.generation,
          headers: buildCodexHeaders(account),
          secretTokens: accountSecretTokens(account),
          requestShape: CODEX_REQUEST_SHAPE,
        };
      }
    },

    classifyError: classifyCodexError,

    onAccountError(accountId: string, kind: "auth" | "rate_limit" | "retryable" | "fatal") {
      if (kind === "rate_limit") rateLimitedUntil.set(accountId, Date.now() + RATE_LIMIT_COOLDOWN_MS);
    },

    async dispose() {
      // Stop new refreshes from starting, drain and commit already-started refreshes, then bump epoch to fence any stragglers.
      closing = true;
      try {
        for (const run of pendingOAuthRuns.values()) await run.closeLoopback?.().catch(() => {});
        pendingOAuthRuns.clear();
        pendingDeviceRuns.clear();
        await Promise.allSettled([...inFlightRefreshes.values(), vaultLock]);
      } finally {
        disposeEpoch += 1;
        inFlightRefreshes.clear();
        rateLimitedUntil.clear();
        closing = false;
      }
    },
  },
};
