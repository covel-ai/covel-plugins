import { createHash, randomBytes } from "node:crypto";
import {
  OPENAI_CLIENT_ID,
  OPENAI_OAUTH_AUTHORIZE_URL,
  OPENAI_OAUTH_ORIGINATOR,
  OPENAI_OAUTH_SCOPE,
  OPENAI_REDIRECT_URI,
} from "./constants.ts";

export function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function deriveCodeChallenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export function generateOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

export function buildCodexAuthorizeUrl({
  redirectUri = OPENAI_REDIRECT_URI,
  state,
  codeChallenge,
}: {
  redirectUri?: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(OPENAI_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", OPENAI_CLIENT_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", OPENAI_OAUTH_SCOPE);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("id_token_add_organizations", "true");
  url.searchParams.set("codex_cli_simplified_flow", "true");
  url.searchParams.set("originator", OPENAI_OAUTH_ORIGINATOR);
  url.searchParams.set("state", state);
  return url.toString();
}

function stripOuterDelimiters(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith("<") && trimmed.endsWith(">"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export type ParsedCallbackInput =
  | { ok: true; code: string; state: string | null; fromUrlOrQuery: boolean }
  | { ok: false; code: string; message: string };

/** Parses a pasted callback URL, query string, or raw `code#state` snippet. */
export function parseOAuthCallbackInput(rawInput: string): ParsedCallbackInput {
  const cleaned = stripOuterDelimiters(rawInput);
  if (!cleaned) {
    return { ok: false, code: "empty_input", message: "Paste the redirected callback URL from your browser." };
  }
  let params: URLSearchParams | null = null;
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      params = u.searchParams;
    } catch {
      return { ok: false, code: "invalid_url", message: "The pasted callback URL is not valid." };
    }
  } else if (cleaned.includes("code=") || cleaned.includes("error=")) {
    const query = cleaned.includes("?") ? cleaned.slice(cleaned.indexOf("?") + 1) : cleaned;
    params = new URLSearchParams(query.split("#")[0]);
  }
  if (params) {
    const err = params.get("error")?.trim();
    if (err) {
      const desc = params.get("error_description")?.trim();
      return { ok: false, code: err, message: desc ? `Authorization failed (${err}): ${desc}` : `Authorization failed (${err}).` };
    }
    const code = params.get("code")?.trim() ?? "";
    const state = params.get("state")?.trim() || null;
    if (!code) {
      return { ok: false, code: "missing_code", message: "Callback URL does not contain an authorization code." };
    }
    return { ok: true, code, state, fromUrlOrQuery: true };
  }
  if (cleaned.includes("#")) {
    const [codePart, statePart] = cleaned.split("#", 2);
    const code = codePart?.trim() ?? "";
    const state = statePart?.trim() || null;
    if (code) return { ok: true, code, state, fromUrlOrQuery: false };
  }
  if (!/\s/.test(cleaned) && cleaned.length >= 8) {
    return { ok: true, code: cleaned, state: null, fromUrlOrQuery: false };
  }
  return { ok: false, code: "invalid_callback", message: "Could not find an authorization code in the pasted text." };
}
