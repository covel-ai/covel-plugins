import assert from "node:assert/strict";
import { test } from "node:test";
import codexPlugin from "../plugins/openai-codex/index.ts";
import { extractCodexIdentity } from "../plugins/openai-codex/lib/jwt.ts";
import { deriveCodeChallenge, parseOAuthCallbackInput } from "../plugins/openai-codex/lib/pkce.ts";
import { parseImportedAuthJson, readVault, writeVault } from "../plugins/openai-codex/lib/vault.ts";
import { formatCodexUsage } from "../plugins/openai-codex/lib/codex-api.ts";

function fakeJwt(payload) {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64(payload)}.sig`;
}

function makeMemoryCtx(fetchImpl, startLoopbackCallback) {
  const store = new Map();
  return {
    pluginId: "covel.openai-codex",
    fetch: fetchImpl,
    secrets: {
      get: async (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
      set: async (k, v) => { store.set(k, structuredClone(v)); },
      delete: async (k) => { store.delete(k); },
    },
    ...(startLoopbackCallback ? { startLoopbackCallback } : {}),
  };
}

test("openai-codex helpers parse JWT claims, PKCE callback inputs, auth.json, and usage windows", () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const tok = fakeJwt({
    email: "alice@example.test",
    exp: futureExp,
    "https://api.openai.com/auth": { chatgpt_account_id: "acct_123", chatgpt_plan_type: "Plus" },
  });
  const id = extractCodexIdentity({ accessToken: tok });
  assert.deepEqual([id.id, id.accountHeaderId, id.email, id.plan], ["acct_123", "acct_123", "alice@example.test", "plus"]);
  assert.equal(deriveCodeChallenge("verifier-1").length > 20, true);

  assert.deepEqual(parseOAuthCallbackInput("http://localhost:1455/auth/callback?code=abc123&state=st1"), { ok: true, code: "abc123", state: "st1", fromUrlOrQuery: true });
  assert.deepEqual(parseOAuthCallbackInput("codeOnly12345"), { ok: true, code: "codeOnly12345", state: null, fromUrlOrQuery: false });
  assert.equal(parseOAuthCallbackInput("http://localhost:1455/auth/callback?error=access_denied").ok, false);

  assert.equal(parseImportedAuthJson(JSON.stringify({ auth_mode: "apikey", OPENAI_API_KEY: "sk-123" })).ok, false);
  const imported = parseImportedAuthJson(JSON.stringify({ tokens: { access_token: tok, refresh_token: "rt_1", account_id: "acct_123" } }));
  assert.equal(imported.ok, true);

  const usage = formatCodexUsage({ plan: "plus" }, {
    plan_type: "pro",
    rate_limit: { primary_window: { limit_window_seconds: 18_000, used_percent: 25 }, secondary_window: { limit_window_seconds: 604_800, used_percent: 10 } },
  });
  assert.match(usage.summary, /Plan: pro/);
  assert.match(usage.summary, /5h: 75% left/);
  assert.match(usage.summary, /Weekly: 90% left/);
});

test("openai-codex plugin supports OAuth, Device Code, auth.json import, multi-account failover, and token refresh", async (t) => {
  t.after(() => codexPlugin.provider.dispose());
  const futureExp = Math.floor(Date.now() / 1000) + 7200;
  const tokA = fakeJwt({ email: "a@example.test", exp: futureExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "plus" } });
  const tokB = fakeJwt({ email: "b@example.test", exp: futureExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_b", chatgpt_plan_type: "pro" } });
  const tokB2 = fakeJwt({ email: "b@example.test", exp: futureExp + 3600, "https://api.openai.com/auth": { chatgpt_account_id: "acct_b", chatgpt_plan_type: "pro" } });

  let devicePolls = 0;
  const ctx = makeMemoryCtx(async (url, init) => {
    const u = String(url);
    if (u.endsWith("/oauth/token")) {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("grant_type") === "refresh_token") {
        return new Response(JSON.stringify({ access_token: tokB2, refresh_token: "rt_b2" }), { status: 200 });
      }
      if (form.get("code") === "dev_code") {
        return new Response(JSON.stringify({ access_token: tokB, refresh_token: "rt_b1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ access_token: tokA, refresh_token: "rt_a1" }), { status: 200 });
    }
    if (u.endsWith("/deviceauth/usercode")) {
      return new Response(JSON.stringify({ device_auth_id: "da_1", user_code: "ABCD-EFGH", interval: 5, expires_in: 600 }), { status: 200 });
    }
    if (u.endsWith("/deviceauth/token")) {
      devicePolls++;
      if (devicePolls === 1) return new Response("", { status: 404 });
      return new Response(JSON.stringify({ authorization_code: "dev_code", code_verifier: "cv_dev" }), { status: 200 });
    }
    if (u.includes("/backend-api/codex/models")) {
      return new Response(JSON.stringify({ models: [{ slug: "gpt-6.3-astra" }, { slug: "gpt-6.2-sol" }] }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  });

  // 1. Browser OAuth manual callback fallback + strict missing-state rejection + loopback retry cleanup & error surfacing
  let closedPrev = 0;
  let rejectLoopback;
  const ctxWithLoopback = makeMemoryCtx(ctx.fetch, async ({ state: st }) => ({
    active: true,
    port: 1455,
    redirectUri: "http://localhost:1455/auth/callback",
    state: st,
    wait: () => new Promise((_res, rej) => { rejectLoopback = rej; }),
    close: async () => { closedPrev += 1; },
  }));
  await codexPlugin.provider.startAuth("oauth", {}, ctxWithLoopback);
  const oauthStart = await codexPlugin.provider.startAuth("oauth", {}, ctxWithLoopback);
  assert.equal(closedPrev, 1, "starting a new OAuth attempt must close prior loopback listener");
  assert.equal(oauthStart.kind, "oauth");
  rejectLoopback(new Error("Loopback callback closed"));
  await new Promise((r) => setTimeout(r, 0));
  const pollErr = await codexPlugin.provider.pollAuth("oauth", { runId: oauthStart.runId }, ctx);
  assert.deepEqual(pollErr, { status: "failed", message: "Loopback callback closed" });
  assert.deepEqual(await codexPlugin.provider.pollAuth("oauth", { runId: oauthStart.runId }, ctx), pollErr, "pollAuth must stay idempotently failed on callbackError");
  const state = new URL(oauthStart.authorizeUrl).searchParams.get("state");
  await assert.rejects(() => codexPlugin.provider.completeAuth("oauth", { runId: oauthStart.runId, callbackUrl: "http://localhost:1455/auth/callback?code=c1&state=wrong" }, ctx), /state mismatch/i);
  await assert.rejects(() => codexPlugin.provider.completeAuth("oauth", { runId: oauthStart.runId, callbackUrl: "http://localhost:1455/auth/callback?code=c1" }, ctx), /state mismatch/i);
  const oauthDone = await codexPlugin.provider.completeAuth("oauth", { runId: oauthStart.runId, callbackUrl: `http://localhost:1455/auth/callback?code=c1&state=${state}` }, ctx);
  assert.equal(oauthDone.account.id, "acct_a");

  // 2. Device code flow (pending -> authorized)
  const devStart = await codexPlugin.provider.startAuth("device", {}, ctx);
  assert.deepEqual([devStart.kind, devStart.userCode], ["device", "ABCD-EFGH"]);
  assert.equal((await codexPlugin.provider.pollAuth("device", { runId: devStart.runId }, ctx)).status, "pending");
  const devDone = await codexPlugin.provider.pollAuth("device", { runId: devStart.runId }, ctx);
  assert.equal(devDone.status === "authorized" && devDone.account.id, "acct_b");

  // 3. Multi-account resolve, failover exclusion, forceRefresh rotation, and live models
  const req1 = await codexPlugin.provider.resolveRequest(ctx, {});
  assert.equal(req1.accountId, "acct_b");
  assert.equal(req1.headers["ChatGPT-Account-Id"], "acct_b");
  assert.equal(req1.requestShape.endpointPath, "/responses");
  assert.equal(req1.requestShape.force.store, false);
  assert.equal(req1.requestShape.force.stream, true);

  const failover = await codexPlugin.provider.resolveRequest(ctx, { excludeAccountIds: ["acct_b"] });
  assert.equal(failover.accountId, "acct_a");

  const refreshed = await codexPlugin.provider.resolveRequest(ctx, { accountId: "acct_b", forceRefresh: true });
  assert.equal(refreshed.generation, req1.generation + 1);
  assert.equal(refreshed.headers.authorization, `Bearer ${tokB2}`);

  // 4. Rate-limit cooldown prefers healthy backup account cleanly.
  codexPlugin.provider.onAccountError("acct_b", "rate_limit");
  assert.equal((await codexPlugin.provider.resolveRequest(ctx, {})).accountId, "acct_a");

  assert.deepEqual(await codexPlugin.provider.listModels(ctx), ["gpt-6.3-astra", "gpt-6.2-sol"]);
  await codexPlugin.provider.setDefaultAccount("acct_a", ctx);
  assert.equal((await codexPlugin.provider.listAccounts(ctx)).find((a) => a.isDefault)?.id, "acct_a");
  await codexPlugin.provider.removeAccount("acct_b", ctx);
  assert.equal((await codexPlugin.provider.listAccounts(ctx)).length, 1);
});

test("openai-codex serializes concurrent multi-account refreshes without clobbering rotated refresh tokens or retrying needs_reauth", async (t) => {
  t.after(() => codexPlugin.provider.dispose());
  const pastExp = Math.floor(Date.now() / 1000) - 60;
  const futureExp = Math.floor(Date.now() / 1000) + 7200;
  const tokA1 = fakeJwt({ email: "a@example.test", exp: pastExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "plus" } });
  const tokB1 = fakeJwt({ email: "b@example.test", exp: pastExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_b", chatgpt_plan_type: "pro" } });
  const tokA2 = fakeJwt({ email: "a@example.test", exp: futureExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "plus" } });
  const tokB2 = fakeJwt({ email: "b@example.test", exp: futureExp, "https://api.openai.com/auth": { chatgpt_account_id: "acct_b", chatgpt_plan_type: "pro" } });

  let refreshHits = 0;
  let releaseB;
  const gateB = new Promise((r) => { releaseB = r; });
  const ctx = makeMemoryCtx(async (url, init) => {
    if (String(url).endsWith("/oauth/token")) {
      refreshHits++;
      const rt = new URLSearchParams(String(init?.body ?? "")).get("refresh_token");
      if (rt === "rt_a1") return new Response(JSON.stringify({ access_token: tokA2, refresh_token: "rt_a2" }), { status: 200 });
      if (rt === "rt_b1") {
        await gateB;
        return new Response(JSON.stringify({ access_token: tokB2, refresh_token: "rt_b2" }), { status: 200 });
      }
      return new Response("invalid_grant", { status: 400 });
    }
    return new Response("not found", { status: 404 });
  });

  await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokA1, refresh_token: "rt_a1", account_id: "acct_a" } }) }, ctx);
  await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokB1, refresh_token: "rt_b1", account_id: "acct_b" } }) }, ctx);

  // Start B's refresh first (slow), let A finish first, then release B -> neither update may clobber the other!
  const pB = codexPlugin.provider.refreshAccount("acct_b", ctx);
  const pA = codexPlugin.provider.refreshAccount("acct_a", ctx);
  await pA;
  releaseB();
  await pB;

  const vault = await readVault(ctx.secrets);
  assert.equal(vault.accounts.acct_a.refreshToken, "rt_a2");
  assert.equal(vault.accounts.acct_a.generation, 2);
  assert.equal(vault.accounts.acct_b.refreshToken, "rt_b2");
  assert.equal(vault.accounts.acct_b.generation, 2);

  // Unpinned resolveRequest must seamlessly fail over to healthy backup acct_b when default acct_a fails pre-refresh (400).
  vault.activeAccountId = "acct_a";
  vault.accounts.acct_a.refreshToken = "rt_dead";
  vault.accounts.acct_a.expiresAt = new Date(pastExp * 1000).toISOString();
  await writeVault(ctx.secrets, vault);
  const failoverOnPreRefresh = await codexPlugin.provider.resolveRequest(ctx, {});
  assert.equal(failoverOnPreRefresh.accountId, "acct_b");
  const hitsAfterFail = refreshHits;
  await assert.rejects(() => codexPlugin.provider.resolveRequest(ctx, { accountId: "acct_a" }), /requires sign-in/i);
  assert.equal(refreshHits, hitsAfterFail, "needs_reauth account must not re-attempt refresh on every resolveRequest");

  // Re-importing an access-token-only auth.json must clear any stale revoked refreshToken instead of preserving it,
  // and forceRefresh on an account without a refreshToken must reject instead of returning the old token.
  await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokA2, account_id: "acct_a" } }) }, ctx);
  const afterNoRtImport = (await readVault(ctx.secrets)).accounts.acct_a;
  assert.equal(afterNoRtImport.accessToken, tokA2);
  assert.equal(afterNoRtImport.refreshToken, null);
  assert.equal(afterNoRtImport.status, "ready");
  await assert.rejects(() => codexPlugin.provider.resolveRequest(ctx, { accountId: "acct_a", forceRefresh: true }), /no refresh token/i);

  // Delete + re-import same account while a stale refresh is in flight (both success and 400 fail):
  // stale refresh must NEVER overwrite the new credentials or mark the fresh account needs_reauth.
  const tokFresh = fakeJwt({ email: "a@example.test", exp: futureExp + 9000, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "pro" } });
  const tokStaleWin = fakeJwt({ email: "a@example.test", exp: futureExp + 100, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "plus" } });
  for (const staleFails of [false, true]) {
    let releaseStale;
    const staleGate = new Promise((r) => { releaseStale = r; });
    const ctxRace = makeMemoryCtx(async () => {
      await staleGate;
      return staleFails
        ? new Response("invalid_grant", { status: 400 })
        : new Response(JSON.stringify({ access_token: tokStaleWin, refresh_token: "rt_stale_win" }), { status: 200 });
    });
    await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokA1, refresh_token: "rt_old", account_id: "acct_a" } }) }, ctxRace);
    const inFlight = codexPlugin.provider.refreshAccount("acct_a", ctxRace);
    await new Promise((r) => setTimeout(r, 5));
    await codexPlugin.provider.removeAccount("acct_a", ctxRace);
    await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokFresh, refresh_token: "rt_fresh", account_id: "acct_a" } }) }, ctxRace);
    releaseStale();
    await inFlight;
    const after = (await readVault(ctxRace.secrets)).accounts.acct_a;
    assert.equal(after.accessToken, tokFresh);
    assert.equal(after.refreshToken, "rt_fresh");
    assert.equal(after.status, "ready");
  }

  // dispose() blocks new refreshes while draining and committing an already-in-flight refresh (never drops rotated token).
  let releaseDisposeRefresh;
  const disposeGate = new Promise((r) => { releaseDisposeRefresh = r; });
  const tokRotated = fakeJwt({ email: "a@example.test", exp: futureExp + 12000, "https://api.openai.com/auth": { chatgpt_account_id: "acct_a", chatgpt_plan_type: "pro" } });
  let disposeRefreshCalls = 0;
  const ctxDispose = makeMemoryCtx(async () => {
    disposeRefreshCalls += 1;
    await disposeGate;
    return new Response(JSON.stringify({ access_token: tokRotated, refresh_token: "rt_rotated_on_dispose" }), { status: 200 });
  });
  await codexPlugin.provider.completeAuth("import", { rawJson: JSON.stringify({ tokens: { access_token: tokA1, refresh_token: "rt_before_dispose", account_id: "acct_a" } }) }, ctxDispose);
  const inflightBeforeDispose = codexPlugin.provider.refreshAccount("acct_a", ctxDispose);
  await new Promise((r) => setTimeout(r, 5));
  const disposePromise = codexPlugin.provider.dispose();
  // Starting a second refresh while dispose() is draining must be rejected/blocked cleanly.
  const blockedDuringDispose = await codexPlugin.provider.refreshAccount("acct_a", ctxDispose);
  assert.equal(blockedDuringDispose, null);
  releaseDisposeRefresh();
  await Promise.all([inflightBeforeDispose, disposePromise]);
  assert.equal(disposeRefreshCalls, 1);
  const savedAfterDispose = (await readVault(ctxDispose.secrets)).accounts.acct_a;
  assert.equal(savedAfterDispose.refreshToken, "rt_rotated_on_dispose");
  assert.equal(savedAfterDispose.generation, 2);
});
