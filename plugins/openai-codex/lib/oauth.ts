import {
  OPENAI_CLIENT_ID,
  OPENAI_DEVICE_REDIRECT_URI,
  OPENAI_DEVICE_TOKEN_URL,
  OPENAI_DEVICE_USERCODE_URL,
  OPENAI_OAUTH_TOKEN_URL,
  OPENAI_REDIRECT_URI,
} from "./constants.ts";
import { extractCodexIdentity } from "./jwt.ts";

export type OAuthTokenSet = {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  accountHeaderId: string | null;
  expiresAt: string | null;
};

export type OAuthError = Error & { statusCode?: number; oauthError?: string };

export function sanitizeErrorDetail(rawText: string): string {
  return rawText
    .replace(/\s+/g, " ")
    .trim()
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/"(?:access_token|refresh_token|id_token)"\s*:\s*"[^"]*"/gi, '"[token]":"[redacted]"')
    .slice(0, 240);
}

async function parseTokenResponse(resp: Response, fallbackRefreshToken: string | null = null): Promise<OAuthTokenSet> {
  const rawText = await resp.text().catch(() => "");
  let payload: Record<string, unknown> = {};
  if (rawText) {
    try { payload = JSON.parse(rawText) as Record<string, unknown>; } catch {}
  }
  if (!resp.ok) {
    const err = new Error(
      `OAuth token request failed (HTTP ${resp.status})${rawText ? `: ${sanitizeErrorDetail(rawText)}` : ""}`,
    ) as OAuthError;
    err.statusCode = resp.status;
    const rawErr = payload.error;
    err.oauthError =
      typeof rawErr === "string"
        ? rawErr
        : rawErr && typeof rawErr === "object" && typeof (rawErr as { code?: unknown }).code === "string"
          ? (rawErr as { code: string }).code
          : undefined;
    throw err;
  }

  const accessToken = typeof payload.access_token === "string" ? payload.access_token.trim() : "";
  if (!accessToken) throw new Error("OAuth token response omitted access_token");
  const refreshToken =
    typeof payload.refresh_token === "string" && payload.refresh_token.trim()
      ? payload.refresh_token.trim()
      : fallbackRefreshToken;
  const idToken = typeof payload.id_token === "string" && payload.id_token.trim() ? payload.id_token.trim() : null;

  const identity = extractCodexIdentity({ accessToken, idToken });
  const expiresAt =
    identity.expiresAt ??
    (typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in) && payload.expires_in > 0
      ? new Date(Date.now() + payload.expires_in * 1000).toISOString()
      : null);

  return { accessToken, refreshToken, idToken, accountHeaderId: identity.accountHeaderId, expiresAt };
}

export async function exchangeAuthorizationCode(
  fetchImpl: typeof fetch,
  { code, codeVerifier, redirectUri = OPENAI_REDIRECT_URI }: { code: string; codeVerifier: string; redirectUri?: string },
): Promise<OAuthTokenSet> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: OPENAI_CLIENT_ID,
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
  });
  const resp = await fetchImpl(OPENAI_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  return parseTokenResponse(resp);
}

export async function refreshOAuthToken(fetchImpl: typeof fetch, { refreshToken }: { refreshToken: string }): Promise<OAuthTokenSet> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: OPENAI_CLIENT_ID,
  });
  const resp = await fetchImpl(OPENAI_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  return parseTokenResponse(resp, refreshToken);
}

export async function requestDeviceUserCode(fetchImpl: typeof fetch): Promise<{
  deviceAuthId: string;
  userCode: string;
  intervalSec: number;
  expiresInSec: number;
}> {
  const resp = await fetchImpl(OPENAI_DEVICE_USERCODE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: OPENAI_CLIENT_ID }),
  });
  if (!resp.ok) {
    const rawText = await resp.text().catch(() => "");
    throw new Error(
      `Device authorization request failed (HTTP ${resp.status})${rawText ? `: ${sanitizeErrorDetail(rawText)}` : ""}`,
    );
  }
  const data = (await resp.json()) as Record<string, unknown>;
  const deviceAuthId = typeof data?.device_auth_id === "string" ? data.device_auth_id.trim() : "";
  const userCode =
    typeof data?.user_code === "string"
      ? data.user_code.trim()
      : typeof data?.usercode === "string"
        ? data.usercode.trim()
        : "";
  if (!deviceAuthId || !userCode) {
    throw new Error("Device authorization response omitted device_auth_id or user_code");
  }
  const rawInterval = Number(data?.interval);
  const intervalSec = Number.isFinite(rawInterval) && rawInterval >= 1 ? Math.min(60, Math.trunc(rawInterval)) : 5;
  const rawExpiresIn = Number(data?.expires_in);
  const expiresInSec = Number.isFinite(rawExpiresIn) && rawExpiresIn >= 60 ? Math.trunc(rawExpiresIn) : 900;
  return { deviceAuthId, userCode, intervalSec, expiresInSec };
}

export type DevicePollResult =
  | { status: "pending"; slowDown?: boolean }
  | { status: "authorized"; tokens: OAuthTokenSet }
  | { status: "failed"; code: string; message: string };

export async function pollDeviceAuthorization(
  fetchImpl: typeof fetch,
  { deviceAuthId, userCode }: { deviceAuthId: string; userCode: string },
): Promise<DevicePollResult> {
  const resp = await fetchImpl(OPENAI_DEVICE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ device_auth_id: deviceAuthId, user_code: userCode }),
  });

  if (resp.status === 403 || resp.status === 404) return { status: "pending" };
  const rawText = await resp.text().catch(() => "");
  let payload: Record<string, unknown> = {};
  if (rawText) {
    try { payload = JSON.parse(rawText) as Record<string, unknown>; } catch {}
  }
  if (resp.status === 429) return { status: "pending", slowDown: true };
  if (!resp.ok) {
    const code = typeof payload.error === "string" ? payload.error : "";
    if (code === "authorization_pending" || code === "slow_down") {
      return { status: "pending", slowDown: code === "slow_down" };
    }
    return {
      status: "failed",
      code: code || `http_${resp.status}`,
      message: `Device authorization failed (HTTP ${resp.status})${rawText ? `: ${sanitizeErrorDetail(rawText)}` : ""}`,
    };
  }

  const code = typeof payload.authorization_code === "string" ? payload.authorization_code.trim() : "";
  const codeVerifier = typeof payload.code_verifier === "string" ? payload.code_verifier.trim() : "";
  if (!code || !codeVerifier) {
    return { status: "failed", code: "invalid_device_token", message: "Device authorization response omitted authorization_code or code_verifier" };
  }
  const tokens = await exchangeAuthorizationCode(fetchImpl, {
    code,
    codeVerifier,
    redirectUri: OPENAI_DEVICE_REDIRECT_URI,
  });
  return { status: "authorized", tokens };
}
