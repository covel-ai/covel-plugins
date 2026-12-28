# Clean Note (`covel.note-format-clean`)

**English** · [简体中文](README.zh-CN.md)

A pure-logic sandboxed contract provider for Covel `0.1+`. Implements `note-format@1` (`describe` and `format`) to trim line whitespace and collapse extra blank lines while preserving paragraphs.

## Install

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-clean
node cli/pack.ts trust covel.note-format-clean
```

Enable alongside [Notes Workbench](../notes-workbench/README.md) (`covel.notes-workbench`) to select **Clean Note** in the workbench formatter dropdown.

## Files

- `plugin.json` — manifest (`id: "covel.note-format-clean"`, `version: "4.0.0"`, `covel: ">=0.1.0-0"`, `uses: []`).
- `format.ts` — pure `cleanNote(text)` helper (unit-tested in `scripts/composable-notes.test.mjs`).
- `index.ts` — registers `note-format@1` with input/output length bounds and blank-text validation.
- `texts/{en,zh}/texts.json` — localized formatter name and summary.

Licensed under [MIT](LICENSE).
