# Localizing the plugin directory

**English** · [简体中文](localization.zh-CN.md)

English is the default homepage (`README.md`). Published translations use `README.<locale>.md`, such as `README.zh-CN.md`. Every homepage links to all published languages and the searchable web directory.

## Documentation and example READMEs

Keep English in the unsuffixed file and Simplified Chinese in a sibling with the `.zh-CN.md` suffix (for example `SECURITY.md` / `SECURITY.zh-CN.md`, `docs/publishing.md` / `docs/publishing.zh-CN.md`, and `examples/<id>/README.md` / `examples/<id>/README.zh-CN.md`).

Add a language switch immediately below the title with English first:

```md
**English** · [简体中文](README.zh-CN.md)
```

In the Chinese file, use `[English](README.md) · **简体中文**`. Keep identifiers, contract names, commands, and JSON keys unchanged; update both versions together when behavior changes.

## Plugin display metadata and runtime texts

In Covel `0.1+`, plugin display translations live directly in `plugin.json` under `title` and `summary` (for example `{ "en": "Story Note Example", "zh": "叙事便签示例" }`), and player-facing runtime strings live in `texts/<lang>/texts.json` with identical ICU placeholders across languages. The catalog normalizes short tags (`en` → `en-US`, `zh` → `zh-CN`) and derives `locales` from `title`, `summary`, and `texts/*/texts.json`.

## Add a homepage language

1. Copy `README.md` to `README.<locale>.md` and translate its prose while keeping exactly one `<!-- languages:start -->` / `<!-- languages:end -->` pair.
2. Add an entry to `registry/locales.json` with `locale`, native `label`, and matching `readme` filename (English stays first).
3. Run:

```sh
node scripts/registry.mjs
node scripts/registry.mjs --check
node --test scripts/registry.test.mjs
```

## Plugin languages are separate

An entry's `locales` field describes languages supported by the plugin itself. Translating repository documentation does not change a plugin's runtime language support.
