---
name: create-plugin
description: Create or update installable Covel 0.1+ sandboxed plugins using plugin.json, index.ts, #kernel/#contracts/* contracts, and localized texts/. Use when building or migrating a Covel plugin or authoring example.
license: MIT
metadata:
  covel-contract: "0.1.0-rc1"
---

# Create a Covel 0.1+ Plugin

This skill covers installable external plugins for Covel `0.1.0-rc1` and later. External plugins run in a zero-network QuickJS sandbox with no Node APIs, filesystem access, or external HTTP calls. Read [docs/publishing.md](../../../docs/publishing.md) alongside Covel's `docs/plugins.md` and `docs/reference/plugins.md`.

## Package Layout

```text
my-plugin/
  plugin.json          # Required: id, version, covel, license, title, summary, uses
  index.ts             # Required: default export definePlugin({ id, ... })
  texts/
    en/texts.json      # Required fallback strings (ICU placeholders)
    zh/texts.json      # Simplified Chinese translations (matching keys/placeholders)
  world.json           # Optional minimal world for `node cli/pack.ts check`
  README.md            # English docs
  README.zh-CN.md      # Simplified Chinese docs
  LICENSE              # Explicit license (e.g. MIT)
```

## Rules & Constraints

1. **Plugin ID**: `<namespace>.<name>` matching `/^[a-z0-9-]+\.[a-z0-9-]+$/`, never `official.*`.
2. **Allowed imports**: `#kernel`, `#contracts/*`, `zod`, and relative `.ts`/`.js` files inside the plugin folder. Never import `node:*`, `fs`, `http`, or npm dependencies.
3. **Contracts & `uses`**:
   - List every contract referenced in `definePlugin({ uses })` inside `plugin.json`'s `"uses": [...]` array (including contracts wrapped in `every(...)`).
   - Built-in contracts include `facts@1`, `values@1`, `changes@1`, `signals@1`, `review@1`, `after@1`, `view@1`, `agent@1`, `model@1`, `decision@1`, `assets@1`, `watch@1`, `scene@1`, `time@1`, `items@1`, `plot@1`, `sheet@1`, `lore@1`, `persona@1`, `relations@1`, `modifiers@1`, `activity@1`.
   - External plugins can also define and share custom contracts via `defineContract("<name>@<major>", { methods })` and discover providers with `every(contract)` (see `examples/supply-guard` and `examples/field-workshop` for `supply-floors@1`).
   - Use `review@1` for independent parallel observers, and `after@1` when writing state or notifying listeners sequentially after the bookkeeper. Validate absent optional dependencies with `fail("invalid_input", ...)`, pick the first non-empty result across `every(...)` lists (`find(Boolean)`), and filter `signals@1` listeners by active transition `kind`. Custom `main` narrators may also emit `ctx.emit("narration", "generating_story" | "settling")` and read `ctx.step.retry`.
4. **State & Settings**:
   - Store all persistent data in `state` (`z.ZodDefault`, `appendOnly(item)`, or `keyed(value)`).
   - Mark player-editable settings with `.meta({ player: true })` and growable lists with `.meta({ grows: true })`.
   - Avoid recursive Zod schemas or regexes that cannot round-trip through JSON Schema; perform custom validation inside handlers and throw `fail("invalid_input", "...")`.
5. **Views**:
   - Return blocks from `view@1/show` using `place` (`status`, `panel`, `focus`, `ideas`, `scene`) and `type` (`text`, `card`, `choices`, `form`, `sound`).
   - Never emit `choices` or `form` via `ctx.show(...)` (only in `view@1/show`).
   - Respect the 100-row cap on `card.rows` and 100-option cap on `choices.options` / `select.options`.
6. **Budget & Consent**:
   - Keep code modules + `texts/` combined under **1,000,000 bytes** (archive limits: 500 files, 10 MiB per file, 25 MiB unpacked, 20 MiB compressed).
   - Media generation (`image@1`, `speech@1`, `transcribe@1`) lives in Covel core (`official.media-models`), not external plugins.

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
