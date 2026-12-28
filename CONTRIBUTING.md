# Contributing plugins

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

1. Publish a sandboxed Covel `0.1+` plugin in your public GitHub repository with `plugin.json`, `index.ts`, localized `texts/<lang>/texts.json`, a README, an explicit license, and supported Covel version range (`covel: ">=0.1.0-0"`).
2. Document functionality, contracts declared in `uses`, player settings, potential model usage (`model@1`, `agent@1`, `kernel@1/handoff`), and known limitations.
3. In the repository's **About → Topics**, add `covel-plugin` or `covel-plugins`. No listing PR or registry JSON is required.
4. Bump `version` in `plugin.json` for releases and publish `<id>/v<version>` tags for subpackages (or `v<version>` for a single-package repository). Do not move published tags.
5. Read the [publishing contract](docs/publishing.md). The next collection round discovers the repository automatically; missing or invalid metadata remains visible as pending.

Plugin IDs must follow `<namespace>.<name>` (lowercase ASCII letters, digits, and hyphens) and must never use the `official.` prefix. Use manifest `category` or `tags` (`narrative`, `gameplay`, `world`, `media`, `tools`, `authoring`) for classification.

Keep localized `title` and `summary` maps directly in `plugin.json` (for example `{ "en": "...", "zh": "..." }`) and player-visible strings in `texts/<lang>/texts.json`. Legacy `PLUGIN.md` manifests are no longer indexed.

For documentation maintained in this repository, keep English in the unsuffixed file (`README.md`) and Simplified Chinese in the `.zh-CN.md` sibling (`README.zh-CN.md`) with language links at the top.

Do not submit secrets, user saves, or private screenshots. Offline PR checks validate fixtures and local packages; maintainers verify plugins against a Covel checkout using `COVEL_DIR=<covel> pnpm check:covel`.
