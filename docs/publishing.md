# Plugin publishing contract

**English** · [简体中文](publishing.zh-CN.md)

Every Covel `0.1+` plugin package requires a root `plugin.json` and root `index.ts`. Legacy `PLUGIN.md` manifests are no longer indexed or packaged for download.

## Required files and fields

- **`plugin.json`** (JSON object, <= 256 KiB):
  - `id`: namespaced plugin identifier matching `/^[a-z0-9-]+\.[a-z0-9-]+$/` (never `official.*`).
  - `title` & `summary`: non-empty maps of locale tags to strings (e.g., `{ "en": "...", "zh": "..." }`).
  - `uses`: optional array of versioned contract names matching `/^[a-z][a-z0-9-]*@\d+$/` (must match every contract declared in `definePlugin({ uses })`).
  - `version`: valid SemVer string (e.g., `"1.0.0"`).
  - `covel`: valid SemVer range (e.g., `">=0.1.0-0"`).
  - `license`: SPDX license identifier (e.g., `"MIT"`).
  - Optional catalog metadata: `category` (`narrative`, `gameplay`, `world`, `media`, `tools`, `authoring`, `other`), `tags[]`, `author`.
- **`index.ts`**: default-exports a `definePlugin({ id, ... })` game plugin. Imports are restricted to `#kernel`, `#contracts/*`, `zod`, and relative modules inside the plugin folder. No Node APIs, filesystem, or network calls.
- **`texts/<lang>/texts.json`**: player-visible and localized strings with matching ICU placeholders across languages (`texts/en/texts.json` is the fallback).
- **Optional theme pair**: if `theme.json` is present, `theme.css` must sit beside it.
- **Optional `package.json`**: omit unless needed for tooling. If present, it must declare `"type": "module"` and must have no `dependencies`, `optionalDependencies`, or `peerDependencies`.
- **Optional `world.json`**: a minimal demo world so `node cli/pack.ts check <folder>` can exercise an opening turn and one player turn with fixed answers.

## Sandbox and archive limits

- Combined plugin code modules and `texts/` files must remain under **1,000,000 bytes** (Covel's QuickJS sandbox snapshot limit).
- Download archives are limited to **20 MiB** compressed, **25 MiB** unpacked, **10 MiB** per file, and **500** files; symbolic links, path traversal, nested `plugin.json` files, and case collisions are rejected.
- Covel pins consent to a SHA-256 digest of all plugin code, `texts/`, and declared `uses` contracts. Any change requires fresh player consent.

## Validation

Before tagging a release, validate against the target Covel checkout:

```sh
COVEL_DIR=/path/to/covel pnpm check:covel
```

This trusts each plugin in a temporary `--games` database and runs `node cli/pack.ts check <dir>` inside Covel's QuickJS sandbox.

## Maintaining official examples

Official examples in `examples/` ship `plugin.json`, `index.ts`, `texts/{en,zh}/texts.json`, `world.json`, `LICENSE` (MIT), and bilingual `README.md` / `README.zh-CN.md`. Keep both languages synchronized when changing contracts, settings, or commands.

## Automatic directory discovery

Add `covel-plugin` or `covel-plugins` to your public repository Topics. The collector indexes `plugin.json` + `index.ts` packages automatically and emits `key`, `github`, and `ref` fields so Covel `0.1+` can install from the live catalog API (`https://api.covel.cc/v1/catalog?kind=plugins&status=indexed&limit=100`), a self-hosted static `catalog.json`, or a GitHub subpath. See [catalog operations](catalog.md) for policy, versioning, and Cloudflare deployment details.
