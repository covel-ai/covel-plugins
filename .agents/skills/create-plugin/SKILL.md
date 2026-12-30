---
name: create-plugin
description: Create or update installable Covel 0.1+ sandboxed plugins using plugin.json, index.ts, #kernel/#contracts/* contracts, and localized texts/. Use when building or migrating a Covel plugin or authoring example.
license: MIT
metadata:
  covel-contract: "0.1.0-rc1"
---

# Create a Covel 0.1+ Plugin

This skill covers installable external plugins for Covel `0.1.0-rc1` and later. Game plugins (`scope: "game"`, the default) run in a zero-network QuickJS sandbox with no Node APIs, filesystem access, or external HTTP calls; host provider plugins (`scope: "host"`) run at the host/app level with declared HTTP/secret/loopback permissions. Read [docs/publishing.md](../../../docs/publishing.md) alongside Covel's `docs/plugins.md` and `docs/reference/plugins.md`.

## Package Layout

```text
my-plugin/
  plugin.json          # Required: id, version, covel, license, title, summary (+ uses/slot or scope/provider/permissions)
  index.ts             # Required: default export definePlugin({ id, ... }) (or host provider definition)
  texts/
    en/texts.json      # Required fallback strings (ICU placeholders)
    zh/texts.json      # Simplified Chinese translations (matching keys/placeholders)
  world.json           # Optional minimal world for `node cli/pack.ts check` (game plugins)
  README.md            # English docs
  README.zh-CN.md      # Simplified Chinese docs
  LICENSE              # Explicit license (e.g. MIT)
```

## Rules & Constraints

1. **Plugin ID**: `<namespace>.<name>` matching `/^[a-z0-9-]+\.[a-z0-9-]+$/`, never `official.*`.
2. **Scope & Slot (`plugin.json`)**:
   - **`scope: "game"` (default)**: Per-game sandboxed plugin. Allowed imports are `#kernel`, `#contracts/*`, `zod`, and relative `.ts`/`.js` files inside the plugin folder—never `node:*`, `fs`, `http`, or npm dependencies. Keep source pure ASCII.
   - **`slot: "main" | "combat"` (optional, game plugins only)**: Declares which single-occupant gameplay replacement slot the plugin fills—`"main"` for narrators providing `main@1` (without `character@1` or `persona@1`), or `"combat"` for combat systems providing `combat@1` (see `plugins/combat-card`). Covel checks that `slot` matches the plugin's provided contracts and binds `slot` into player consent.
   - **`scope: "host"`**: Host/app-level provider plugin (cannot declare game `uses` or `slot`). Must declare `"provider"` (`id`, `label`, `protocol`, `baseUrl`, `capabilities`, `defaultModels`) and `"permissions"` (`http` origin/method allowlist—must allow `POST` to `provider.baseUrl`'s origin—plus optional `secrets: true` and `loopback: { path, ports }`; see `plugins/openai-codex`). Host consent hashes `plugin.json` together with code and `texts/`.
3. **Contracts & `uses`**:
   - List every contract referenced in `definePlugin({ uses })` inside `plugin.json`'s `"uses": [...]` array (including contracts wrapped in `every(...)`).
   - **Kernel contracts (`#kernel`)**: `kernel@1` (external plugins may only call `kernel@1/handoff` targeting themselves), `main@1`, `view@1` (host-only kernel contracts: `debug@1`, `storage@1`).
   - **Turn lifecycle & state (`#contracts/<name>`)**: `activity@1`, `after@1`, `changes@1`, `facts@1`, `history@1`, `narration@1`, `opening@1`, `propose@1`, `review@1`, `values@1` (shared narrator/compaction helpers live in `#contracts/narrator` and `#contracts/compaction`).
   - **Gameplay & world (`#contracts/<name>`)**: `character@1` and `persona@1` (both in `#contracts/character`), `check@1` (`#contracts/check`), `combat@1` and `encounter@1` (both in `#contracts/combat`), `health@1`, `items@1`, `journal@1`, `lore@1`, `modifiers@1`, `plot@1`, `relations@1`, `sheet@1`, `time@1`.
   - **Stage, media & agents (`#contracts/<name>`)**: `scene@1`, `music@1`, `assets@1`, `image@1`, `speech@1`, `transcribe@1`, `agent@1`, `model@1` (also `CONTEXT_LIMIT`), `decision@1`, `watch@1` and `signals@1` (both in `#contracts/watch`), `studio@1` (isolated Pack Studio).
   - External plugins can also define and share custom contracts via `defineContract("<name>@<major>", { methods })` and discover providers with `every(contract)` (see `examples/supply-guard` and `examples/field-workshop` for `supply-floors@1`).
   - Use `review@1` for independent parallel observers, and `after@1` when writing state or notifying listeners sequentially after the bookkeeper. Validate absent optional dependencies with `fail("invalid_input", ...)`, pick the first non-empty result across `every(...)` lists (`find(Boolean)`), and filter `signals@1` listeners by active transition `kind`. Custom `main` narrators may also emit `ctx.emit("narration", "generating_story" | "settling")`, honor `ctx.step.retry`, and use `CONTEXT_LIMIT` (`#contracts/model`) for deferred compaction recovery.
4. **State & Settings**:
   - Store all persistent data in `state` (`z.ZodDefault`, `appendOnly(item)`, or `keyed(value)`).
   - Mark player-editable settings with `.meta({ player: true })` and growable lists with `.meta({ grows: true })`.
   - Avoid recursive Zod schemas or regexes that cannot round-trip through JSON Schema; perform custom validation inside handlers and throw `fail("invalid_input", "...")`.
5. **Views**:
   - Return blocks from `view@1/show` using `place` (`status`, `panel`, `focus`, `ideas`, `scene`) and `type` (`text`, `card` incl. `card.media`, `choices`, `form`, `sound`).
   - Never emit `choices` or `form` via `ctx.show(...)` (only in `view@1/show`).
   - Respect the 100-row cap on `card.rows` and 100-option cap on `choices.options` / `select.options`.
6. **Budget & Consent**:
   - Keep code modules + `texts/` combined under **1,000,000 bytes** (archive limits: 500 files, 10 MiB per file, 25 MiB unpacked, 20 MiB compressed).
   - Sandboxed game plugins have no direct network access: media generation (`image@1`, `speech@1`, `transcribe@1`) is provided by Covel core (`official.media-models`), while external model connections use `scope: "host"` provider plugins.

## Validation

From `covel-plugins`:

```sh
pnpm check
pnpm test
pnpm test:catalog
pnpm collect:local
COVEL_DIR=/path/to/covel pnpm check:covel
```

From a Covel checkout directly:

```sh
node cli/pack.ts trust <plugin-id> --packs /path/to/examples --games /tmp/check/games.db
node cli/pack.ts check /path/to/examples/<folder> --packs /path/to/examples --games /tmp/check/games.db
```
