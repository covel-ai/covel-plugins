# Official Plugins (`plugins/`)

**English** · [简体中文](README.zh-CN.md)

Starting with Covel `0.1.0-rc1`, external plugins run inside a zero-network QuickJS sandbox (`plugin.json` + `index.ts`), and media capabilities (`image@1`, `speech@1`, `transcribe@1`) are built into Covel core via `official.media-models`.

Because of this architectural change, the four legacy Node/HTTP plugins from earlier releases have been removed from this directory:

- `dashscope-image-gen` — replaced by built-in `official.media-models` (OpenAI-compatible & DashScope image endpoints)
- `openai-image-gen` — replaced by built-in `official.media-models`
- `mimo-tts` — replaced by built-in `official.media-models` (`speech@1`)
- `openai-codex` — provider authentication and transports are now managed by Covel's host model configuration

Future optional pure-logic or theme plugins maintained by the Covel team will live in this directory using the `plugin.json` + `index.ts` sandbox format.

For working Covel `0.1+` authoring examples, see [`examples/`](../examples/):

| Example | Plugin ID | Focus |
| --- | --- | --- |
| [Story Note](../examples/story-note/README.md) | `covel.story-note` | Minimal `facts@1` plugin with localized `texts/` and player settings |
| [Notes Workbench](../examples/notes-workbench/README.md) | `covel.notes-workbench` | Interactive `view@1` form & card, `appendOnly` state, and `every(note-format@1)` discovery |
| [Clean Note](../examples/note-format-clean/README.md) | `covel.note-format-clean` | Custom contract provider (`note-format@1`) trimming whitespace |
| [Outline Note](../examples/note-format-outline/README.md) | `covel.note-format-outline` | Custom contract provider (`note-format@1`) formatting bullets |
| [Choice Advisor](../examples/jev-choice-demo/README.md) | `covel.jev-choice-demo` | `after@1` hook + `agent@1/judge` semantic evaluation + `view@1` card |
