# 笔记清理（`covel.note-format-clean`）

[English](README.md) · **简体中文**

面向 Covel `0.1+` 的纯逻辑沙箱契约提供者。实现 `note-format@1`（`describe` 与 `format`），去除每行首尾空白并将连续多余空行合并为标准段落空行。

## 安装

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-clean
node cli/pack.ts trust covel.note-format-clean
```

与[记录工作台](../notes-workbench/README.zh-CN.md)（`covel.notes-workbench`）一同启用后，即可在工作台面板的格式化器下拉框中选择**笔记清理**。

## 文件说明

- `plugin.json` — 插件清单（`id: "covel.note-format-clean"`、`version: "4.0.0"`、`covel: ">=0.1.0-0"`、`uses: []`）。
- `format.ts` — 纯函数 `cleanNote(text)`（由 `scripts/composable-notes.test.mjs` 单元测试覆盖）。
- `index.ts` — 提供 `note-format@1` 契约并校验文本长度与非空约束。
- `texts/{en,zh}/texts.json` — 中英文名称与摘要。

遵循 [MIT](LICENSE) 许可证。
