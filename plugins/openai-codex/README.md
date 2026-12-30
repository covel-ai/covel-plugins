# OpenAI Codex (`covel.openai-codex`)

**English** · [简体中文](README.zh-CN.md)

Official Covel `0.1+` **host provider plugin** that connects **ChatGPT Plus, Pro, or Team** subscriptions via the OpenAI Codex Responses backend (`https://chatgpt.com/backend-api/codex`).

## Installation & explicit consent

1. In Covel **Settings → Install packs**, install from GitHub:
   ```text
   covel-ai/covel-plugins#plugins/openai-codex
   ```
   Or via CLI:
   ```sh
   node cli/pack.ts install covel-ai/covel-plugins#plugins/openai-codex
   ```
2. Open **Settings → Permissions** (or run `node cli/pack.ts trust covel.openai-codex`), review the declared host permissions, and explicitly approve:
   - **Host runtime (`scope: "host"`)**: runs in Node outside the QuickJS sandbox (private / self-hosted / desktop mode only; never loaded in `--public` mode).
   - **Secrets (`secrets: true`)**: stores OAuth access and single-use refresh tokens strictly in an isolated `0600` file under `<dataDir>/plugin-secrets/covel.openai-codex.json`.
   - **Network allowlist (`http`)**: `POST https://auth.openai.com` and `GET/POST https://chatgpt.com`, routed through Covel's configured proxy when set.
   - **Loopback callback (`loopback`)**: `http://localhost:1455/auth/callback` for automatic Browser OAuth capture.

## Sign-in methods

Open **Settings → Models → Provider plugins**:

1. **Browser OAuth**: PKCE (`S256`) sign-in with automatic `http://localhost:1455/auth/callback` capture plus an always-available fallback box to paste the redirected URL (works even when port `1455` is busy or over SSH).
2. **Device Code**: Displays a one-time verification code for `https://auth.openai.com/codex/device` and polls automatically until authorized.
3. **Import `auth.json`**: Paste or select `~/.codex/auth.json` created by `codex login` (API-key-only configs are rejected with guidance).

Click **Use as provider** to add `codex` (`covel.openai-codex/codex`), select a model such as `codex/gpt-6.2-sol` or `codex/gpt-6.3-astra`, test the connection, and save. Multiple ChatGPT accounts are supported with default selection, manual refresh, usage window checks, and automatic `429`/auth failover.

## License

[MIT](LICENSE)
