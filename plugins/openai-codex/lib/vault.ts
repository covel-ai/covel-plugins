import { SECRETS_KEY } from "./constants.ts";
import { extractCodexIdentity } from "./jwt.ts";

export type StoredCodexAccount = {
  id: string;
  accountHeaderId: string | null;
  label: string;
  email: string | null;
  plan: string | null;
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresAt: string | null;
  updatedAt: string;
  generation: number;
  status: "ready" | "expiring" | "needs_reauth";
};

export type CodexVault = {
  activeAccountId: string | null;
  accounts: Record<string, StoredCodexAccount>;
};

export type SecretsPort = {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
};

export type CodexAccountView = {
  id: string;
  label: string;
  status: "ready" | "expiring" | "needs_reauth";
  isDefault: boolean;
  email?: string;
  plan?: string;
  expiresAt?: string;
  updatedAt?: string;
};

const emptyVault = (): CodexVault => ({ activeAccountId: null, accounts: {} });

export function isExpiringSoon(expiresAt: string | null | undefined, skewMs = 0, nowMs = Date.now()): boolean {
  if (typeof expiresAt !== "string" || !expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) && parsed - skewMs <= nowMs;
}

export function effectiveAccountStatus(account: StoredCodexAccount | undefined, nowMs = Date.now()): "ready" | "expiring" | "needs_reauth" {
  if (!account || typeof account !== "object") return "needs_reauth";
  if (account.status === "needs_reauth") return "needs_reauth";
  if (isExpiringSoon(account.expiresAt, 0, nowMs) && !account.refreshToken) return "needs_reauth";
  if (isExpiringSoon(account.expiresAt, 5 * 60_000, nowMs)) return "expiring";
  return "ready";
}

export async function readVault(secrets: SecretsPort): Promise<CodexVault> {
  const stored = await secrets.get<Partial<CodexVault>>(SECRETS_KEY);
  if (!stored || typeof stored !== "object") return emptyVault();
  return {
    activeAccountId: typeof stored.activeAccountId === "string" ? stored.activeAccountId : null,
    accounts:
      stored.accounts && typeof stored.accounts === "object" && !Array.isArray(stored.accounts)
        ? { ...(stored.accounts as Record<string, StoredCodexAccount>) }
        : {},
  };
}

export async function writeVault(secrets: SecretsPort, vault: CodexVault): Promise<void> {
  await secrets.set(SECRETS_KEY, vault);
}

export function summarizeAccounts(vault: CodexVault, nowMs = Date.now()): CodexAccountView[] {
  return Object.values(vault.accounts).map((acc) => ({
    id: acc.id,
    label: acc.label || acc.id,
    status: effectiveAccountStatus(acc, nowMs),
    isDefault: acc.id === vault.activeAccountId,
    ...(acc.email ? { email: acc.email } : {}),
    ...(acc.plan ? { plan: acc.plan } : {}),
    ...(acc.expiresAt ? { expiresAt: acc.expiresAt } : {}),
    ...(acc.updatedAt ? { updatedAt: acc.updatedAt } : {}),
  }));
}

export function upsertAccount(
  vault: CodexVault,
  credentials: {
    id?: string;
    label?: string;
    accountHeaderId?: string | null;
    accountId?: string | null;
    accessToken: string;
    refreshToken?: string | null;
    idToken?: string | null;
    expiresAt?: string | null;
  },
  { makeDefault = false, nowIso = new Date().toISOString() } = {},
): StoredCodexAccount {
  const identity = extractCodexIdentity({
    accessToken: credentials.accessToken,
    idToken: credentials.idToken,
    explicitAccountId: credentials.accountHeaderId ?? credentials.accountId,
  });
  const accountId = credentials.id ?? identity.id;
  const existing = vault.accounts[accountId];
  const record: StoredCodexAccount = {
    id: accountId,
    accountHeaderId: identity.accountHeaderId ?? existing?.accountHeaderId ?? null,
    label: credentials.label ?? identity.label ?? existing?.label ?? accountId,
    email: identity.email ?? existing?.email ?? null,
    plan: identity.plan ?? existing?.plan ?? null,
    accessToken: credentials.accessToken,
    refreshToken: credentials.refreshToken !== undefined ? credentials.refreshToken : (existing?.refreshToken ?? null),
    idToken: credentials.idToken !== undefined ? credentials.idToken : (existing?.idToken ?? null),
    expiresAt: credentials.expiresAt ?? identity.expiresAt ?? null,
    updatedAt: nowIso,
    generation: (existing?.generation ?? 0) + 1,
    status: "ready",
  };
  vault.accounts[accountId] = record;
  if (!vault.activeAccountId || makeDefault || !vault.accounts[vault.activeAccountId]) {
    vault.activeAccountId = accountId;
  }
  return record;
}

export type ParsedAuthJson =
  | {
      ok: true;
      credentials: {
        accessToken: string;
        refreshToken: string | null;
        idToken: string | null;
        accountHeaderId: string | null;
      };
    }
  | { ok: false; code: string; message: string };

export function parseImportedAuthJson(rawText: string): ParsedAuthJson {
  if (typeof rawText !== "string") return { ok: false, code: "invalid_json", message: "Expected JSON text." };
  const cleaned = rawText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) return { ok: false, code: "invalid_json", message: "Credential JSON cannot be empty." };
  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(cleaned);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, code: "invalid_json", message: "Expected a JSON object from ~/.codex/auth.json." };
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return { ok: false, code: "invalid_json", message: "Malformed JSON. Paste the contents of ~/.codex/auth.json." };
  }

  const tokens =
    parsed.tokens && typeof parsed.tokens === "object" && !Array.isArray(parsed.tokens)
      ? (parsed.tokens as Record<string, unknown>)
      : parsed;

  if (
    parsed.auth_mode === "apikey" ||
    (!tokens.access_token && typeof parsed.OPENAI_API_KEY === "string" && parsed.OPENAI_API_KEY.trim().length > 0)
  ) {
    return {
      ok: false,
      code: "apikey_not_supported",
      message: "This auth.json uses an OPENAI_API_KEY rather than ChatGPT OAuth tokens. Configure API keys in Covel Settings instead.",
    };
  }

  const accessToken = typeof tokens.access_token === "string" ? tokens.access_token.trim() : "";
  if (!accessToken) {
    return {
      ok: false,
      code: "missing_access_token",
      message: "No valid tokens.access_token found. Run `codex login` first or sign in with Browser OAuth / Device Code.",
    };
  }
  const refreshToken = typeof tokens.refresh_token === "string" && tokens.refresh_token.trim() ? tokens.refresh_token.trim() : null;
  const idToken = typeof tokens.id_token === "string" && tokens.id_token.trim() ? tokens.id_token.trim() : null;
  const accountHeaderId = typeof tokens.account_id === "string" && tokens.account_id.trim() ? tokens.account_id.trim() : null;

  return { ok: true, credentials: { accessToken, refreshToken, idToken, accountHeaderId } };
}
