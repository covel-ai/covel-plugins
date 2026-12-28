# 选项推荐示例（`covel.jev-choice-demo`）

[English](README.md) · **简体中文**

面向 Covel `0.1+` 的官方示例，演示如何在 QuickJS 沙箱中结合 `after@1`、`agent@1/judge`、`every(view)` 与 `view@1`。每回合结束后，它会读取当前活跃的 `ideas` 建议选项（例如来自 `official.guide` 或 `official.plot`），并在侧栏展示非强制性的推荐卡片；插件绝不会代替玩家选择或发送行动。

## 安装

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/jev-choice-demo
node cli/pack.ts trust covel.jev-choice-demo
```

由于 `plugin.json` 声明了 `uses: ["agent@1", "view@1"]`，授权时 Covel 会明确提示该插件可能通过 `agent@1` 触发模型调用与费用。

## 使用说明

1. 同时启用 `covel.jev-choice-demo`、`official.agent` 以及会输出 `ideas` 选项的插件（例如 `official.guide`）。
2. 可选地在玩家设置中填写 `goal`，指定希望优先考虑的推荐方向。
3. 完成一个回合即可查看推荐卡片；当 `official.agent` 未启用或当前选项少于 2 个时，插件保持静默且不报错。

遵循 [MIT](LICENSE) 许可证。
