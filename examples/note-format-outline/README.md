# Outline Note (`covel.note-format-outline`)

**English** · [简体中文](README.zh-CN.md)

A pure-logic sandboxed contract provider for Covel `0.1+`. Implements `note-format@1` (`describe` and `format`) to turn each nonblank line into a plain-text bullet without duplicating existing markers.

## Install

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-outline
node cli/pack.ts trust covel.note-format-outline
```

Enable alongside [Notes Workbench](../notes-workbench/README.md) (`covel.notes-workbench`) to select **Outline Note** in the workbench formatter dropdown.

## Files

- `plugin.json` — manifest (`id: "covel.note-format-outline"`, `version: "4.0.0"`, `covel: ">=0.1.0-0"`, `uses: []`).
- `format.ts` — pure `outlineNote(text)` helper (unit-tested in `scripts/composable-notes.test.mjs`).
- `index.ts` — registers `note-format@1` with input/output length bounds and blank-text validation.
- `texts/{en,zh}/texts.json` — localized formatter name and summary.

Licensed under [MIT](LICENSE).
