import {
  FALLBACK_CODEX_MODELS,
  OPENAI_CODEX_MODELS_URL,
  OPENAI_CODEX_USAGE_URL,
  OPENAI_OAUTH_ORIGINATOR,
} from "./constants.ts";
import type { StoredCodexAccount } from "./vault.ts";

export function buildCodexHeaders(account: Pick<StoredCodexAccount, "accessToken" | "accountHeaderId">, accept = "text/event-stream"): Record<string, string> {
  return {
    authorization: `Bearer ${account.accessToken}`,
    "OpenAI-Beta": "responses=experimental",
    originator: OPENAI_OAUTH_ORIGINATOR,
    ...(accept ? { accept } : {}),
    ...(account.accountHeaderId ? { "ChatGPT-Account-Id": account.accountHeaderId } : {}),
  };
}

export function extractCodexModels(payload: unknown): string[] {
  const rec = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const candidates: string[] = [];
  if (Array.isArray(rec?.models)) {
    for (const entry of rec.models) {
      if (typeof entry === "string" && entry.trim()) candidates.push(entry.trim());
      else if (entry && typeof entry === "object") {
        const obj = entry as { slug?: unknown; id?: unknown };
        const slug = typeof obj.slug === "string" ? obj.slug.trim() : typeof obj.id === "string" ? obj.id.trim() : "";
        if (slug) candidates.push(slug);
      }
    }
  }
  if (Array.isArray(rec?.data)) {
    for (const entry of rec.data) {
      if (entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string") {
        const id = (entry as { id: string }).id.trim();
        if (id) candidates.push(id);
      }
    }
  }
  return [...new Set(candidates)];
}

export async function fetchCodexModels(fetchImpl: typeof fetch, account: StoredCodexAccount | undefined): Promise<string[]> {
  if (!account?.accessToken) return [...FALLBACK_CODEX_MODELS];
  try {
    const resp = await fetchImpl(OPENAI_CODEX_MODELS_URL, {
      method: "GET",
      headers: buildCodexHeaders(account, "application/json"),
    });
    if (!resp.ok) return [...FALLBACK_CODEX_MODELS];
    const models = extractCodexModels(await resp.json());
    return models.length > 0 ? models : [...FALLBACK_CODEX_MODELS];
  } catch {
    return [...FALLBACK_CODEX_MODELS];
  }
}

export type CodexUsageWindow = {
  name: string;
  usedPercent?: number;
  remainingPercent?: number;
  resetAt?: string;
};

export type CodexUsageSummary = {
  summary: string;
  plan?: string;
  limitReached?: boolean;
  windows: CodexUsageWindow[];
};

function windowDisplayName(win: Record<string, unknown>, fallbackName: string): string {
  const secs = Number(win.limit_window_seconds);
  if (Number.isFinite(secs) && secs > 0) {
    if (secs >= 500_000) return "Weekly";
    if (secs >= 3_600) return `${Math.round(secs / 3_600)}h`;
    return `${Math.round(secs / 60)}m`;
  }
  return fallbackName;
}

function resolveResetAtIso(win: Record<string, unknown>): string | undefined {
  if (typeof win.reset_at === "number" && Number.isFinite(win.reset_at)) {
    return new Date(win.reset_at * 1000).toISOString();
  }
  if (typeof win.reset_after_seconds === "number" && Number.isFinite(win.reset_after_seconds)) {
    return new Date(Date.now() + win.reset_after_seconds * 1000).toISOString();
  }
  return undefined;
}

function normalizeUsageWindow(raw: unknown, fallbackName: string): CodexUsageWindow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const win = raw as Record<string, unknown>;
  const rawUsed = Number(win.used_percent);
  const usedPercent = Number.isFinite(rawUsed) ? Math.max(0, Math.min(100, rawUsed)) : undefined;
  const remainingPercent = usedPercent !== undefined ? Math.max(0, 100 - usedPercent) : undefined;
  const resetAt = resolveResetAtIso(win);
  return {
    name: windowDisplayName(win, fallbackName),
    ...(usedPercent !== undefined ? { usedPercent } : {}),
    ...(remainingPercent !== undefined ? { remainingPercent } : {}),
    ...(resetAt ? { resetAt } : {}),
  };
}

export function formatCodexUsage(account: Pick<StoredCodexAccount, "plan">, payload: unknown): CodexUsageSummary | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const rec = payload as Record<string, unknown>;
  const rate = rec.rate_limit && typeof rec.rate_limit === "object" ? (rec.rate_limit as Record<string, unknown>) : {};
  const windows = [
    normalizeUsageWindow(rate.primary_window, "Primary"),
    normalizeUsageWindow(rate.secondary_window, "Secondary"),
  ].filter((w): w is CodexUsageWindow => w !== null);
  const plan = typeof rec.plan_type === "string" && rec.plan_type.trim() ? rec.plan_type.trim().toLowerCase() : (account.plan ?? undefined);
  const parts: string[] = [];
  if (plan) parts.push(`Plan: ${plan}`);
  for (const w of windows) if (w.remainingPercent !== undefined) parts.push(`${w.name}: ${w.remainingPercent}% left`);
  if (rate.limit_reached === true) parts.push("Limit reached");
  return {
    summary: parts.length > 0 ? parts.join(" · ") : "Active subscription",
    ...(plan ? { plan } : {}),
    ...(rate.limit_reached === true ? { limitReached: true } : {}),
    windows,
  };
}

export async function fetchCodexUsage(fetchImpl: typeof fetch, account: StoredCodexAccount): Promise<CodexUsageSummary | null> {
  const resp = await fetchImpl(OPENAI_CODEX_USAGE_URL, {
    method: "GET",
    headers: buildCodexHeaders(account, "application/json"),
  });
  if (!resp.ok) return null;
  return formatCodexUsage(account, await resp.json().catch(() => null));
}

export function classifyCodexError(status: number, bodyText: string): "auth" | "rate_limit" | "retryable" | "fatal" {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  if (status >= 500 && status < 600) return "retryable";
  if (/token.*expired|invalid.*token|unauthorized/i.test(bodyText)) return "auth";
  if (/rate.?limit|quota|too many requests|usage limit/i.test(bodyText)) return "rate_limit";
  return "fatal";
}
