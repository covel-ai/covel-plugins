# 记录工作台（`covel.notes-workbench`）

[English](README.md) · **简体中文**

面向 Covel `0.1+` 的官方组合示例，展示跨插件契约发现（`every(note-format@1)`）、声明式面板表单（`view@1` 的 `type: "form"`）以及支持撤销的 `appendOnly` 状态存储——无需自定义 HTML、无需调用模型、无网络访问。

## 安装

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/notes-workbench
node cli/pack.ts trust covel.notes-workbench
```

如需体验跨插件格式化器发现，可同时安装以下任一或两个提供者插件：

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-clean
node cli/pack.ts trust covel.note-format-clean

node cli/pack.ts install covel-ai/covel-plugins --subpath examples/note-format-outline
node cli/pack.ts trust covel.note-format-outline
```

## 组合机制

- `notes-workbench` 在 `plugin.json` 中声明 `uses: ["note-format@1"]`，通过 `every(noteFormat)` 自动发现所有已启用的格式化插件。
- `view@1/show` 调用每个提供者的 `describe(null)` 动态生成**格式化器**下拉选项，并始终保留**原样保存**（`raw`）。
- 提交表单会以一次标准可撤销步骤调用 `notes-workbench@1/save`；如果所选格式化器不可用或失败，整步干净回滚，不写入残缺记录。
- 即使未启用任何格式化插件，工作台也可独立运行并原样保存笔记。

遵循 [MIT](LICENSE) 许可证。
