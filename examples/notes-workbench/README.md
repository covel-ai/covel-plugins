# Notes Workbench (`covel.notes-workbench`)

**English** · [简体中文](README.zh-CN.md)

An official Covel `0.1+` example demonstrating cross-plugin contract discovery (`every(note-format@1)`), declarative panel forms (`view@1` `type: "form"`), and undoable `appendOnly` state—without custom HTML, model calls, or network access.

## Install

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/notes-workbench
node cli/pack.ts trust covel.notes-workbench
```

To try live formatter discovery, also install one or both sibling providers:

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-clean
node cli/pack.ts trust covel.note-format-clean

node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-outline
node cli/pack.ts trust covel.note-format-outline
```

## How composition works

- `notes-workbench` declares `uses: ["note-format@1"]` and reads all active providers with `every(noteFormat)`.
- In `view@1/show`, it calls `describe(null)` on each active provider to populate the panel form's **Formatter** dropdown alongside **Save as written** (`raw`).
- Submitting the form calls `notes-workbench@1/save` as a normal, undoable kernel step. If a selected formatter fails or is unavailable, the step aborts cleanly with zero partial writes.
- Works standalone when no formatter plugin is enabled.

Licensed under [MIT](LICENSE).
