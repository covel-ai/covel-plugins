# Story Note Example (`covel.story-note`)

**English** · [简体中文](README.zh-CN.md)

The smallest sandboxed plugin example for Covel `0.1+`. It provides `facts@1` to pass one short pacing reminder to the narrator without writing state, calling models, or accessing the network.

## Install

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/story-note
node cli/pack.ts trust covel.story-note
```

## How it works

- `plugin.json` declares `id: "covel.story-note"`, `uses: []`, bilingual `title`/`summary`, `version: "1.0.0"`, `covel: ">=0.1.0-0"`, and `license: "MIT"`.
- `index.ts` defines one player-editable setting (`note`) and provides `facts@1/tell`, falling back to `texts/<lang>/texts.json` when `note` is blank.
- `world.json` lets `node cli/pack.ts check` exercise an opening and one turn in QuickJS with fixed answers.

## Validate

```sh
COVEL_DIR=/path/to/covel pnpm check:covel
```

Licensed under [MIT](LICENSE).
