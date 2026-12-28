# Choice Advisor Demo (`covel.jev-choice-demo`)

**English** · [简体中文](README.zh-CN.md)

An official Covel `0.1+` example demonstrating `after@1`, `agent@1/judge`, `every(view)`, and `view@1` inside the QuickJS sandbox. After each turn, it compares active `ideas` choices (such as those emitted by `official.guide` or `official.plot`) and displays a non-binding recommendation card in the side panel. It never selects or submits an action for the player.

## Install

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/jev-choice-demo
node cli/pack.ts trust covel.jev-choice-demo
```

Because `plugin.json` declares `uses: ["agent@1", "view@1"]`, Covel notifies you during consent that `agent@1` can incur model calls.

## Usage

1. Enable `covel.jev-choice-demo` alongside `official.agent` and a plugin that emits `ideas` choices (such as `official.guide`).
2. Optionally set the player-editable **goal** setting to tell the advisor what direction to prioritize.
3. Complete a turn. If `official.agent` is disabled or fewer than two choices are active, the plugin stays quiet without errors.

Licensed under [MIT](LICENSE).
