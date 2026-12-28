# 叙事便签示例（`covel.story-note`）

[English](README.md) · **简体中文**

面向 Covel `0.1+` 的最小沙箱插件示例。通过 `facts@1` 向叙事者提供一条简短的节奏提示，不写入状态、不调用模型、不访问网络。

## 安装

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/story-note
node cli/pack.ts trust covel.story-note
```

## 工作方式

- `plugin.json` 声明 `id: "covel.story-note"`、`uses: []`、双语 `title`/`summary`、`version: "1.0.0"`、`covel: ">=0.1.0-0"` 与 `license: "MIT"`。
- `index.ts` 定义玩家可编辑设置 `note`，并通过 `facts@1/tell` 输出提示；未填写时自动回退到 `texts/<lang>/texts.json`。
- `world.json` 用于在 QuickJS 沙箱中执行 `node cli/pack.ts check` 校验。

## 校验

```sh
COVEL_DIR=/path/to/covel pnpm check:covel
```

遵循 [MIT](LICENSE) 许可证。
