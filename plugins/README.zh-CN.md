# 官方插件目录（`plugins/`）

[English](README.md) · **简体中文**

从 Covel `0.1.0-rc1` 起，外部插件统一运行在零网络的 QuickJS 沙箱（`plugin.json` + `index.ts`）中，而图像生成（`image@1`）、语音合成（`speech@1`）与语音转写（`transcribe@1`）已内置到主仓核心的 `official.media-models`。

因此，早期版本中依赖宿主 Node 环境与网络请求的四个旧插件已从本目录移除：

- `dashscope-image-gen` — 已由内置 `official.media-models` 替代
- `openai-image-gen` — 已由内置 `official.media-models` 替代
- `mimo-tts` — 已由内置 `official.media-models`（`speech@1`）替代
- `openai-codex` — 模型认证与传输已统一由 Covel 宿主模型配置管理

后续官方维护的可选纯逻辑玩法或主题插件将按 `plugin.json` + `index.ts` 沙箱格式放入本目录。

### 可用官方可选插件

| 插件 | 插件 ID | 功能重点 |
| --- | --- | --- |
| [路线图志](atlas/README.zh-CN.md) | `covel.atlas` | 确定性路线旅行：支持时段耗时、通行门禁、探索记录，并可通过 `narration@1/continue` 在路遇时衔接叙述。 |
| [穿书罗盘](book-transmigrate/README.zh-CN.md) | `covel.book-transmigrate` | 跳到书中任意一章，按需查看原著剧情，记下选择带来的蝴蝶效应。 |
| [卡牌决斗](combat-card/README.zh-CN.md) | `covel.combat-card` | 可复现随机种子的零模型卡牌战斗（`slot: "combat"`），可无缝替换任意世界的 `combat@1` 实现。 |
| [角色日程表](schedules/README.zh-CN.md) | `covel.schedules` | 按世界时钟驱动 NPC 跨时段与跨日作息，交谈中提供道别缓冲而非生硬瞬移。 |

当前适配 Covel `0.1+` 的可运行示例见 [`examples/`](../examples/)：

| 示例 | 插件 ID | 演示重点 |
| --- | --- | --- |
| [随行工坊](../examples/field-workshop/README.zh-CN.md) | `covel.field-workshop` | 先看缺料和预留量，再用一个时段把余料做成装备或补给。配方可以限定制作地点。 |
| [物资预留](../examples/supply-guard/README.zh-CN.md) | `covel.supply-guard` | 为下一趟差事预留物资，背包一有变动就能看到缺口。随行工坊会避开预留的那一份。 |
| [整套换装](../examples/loadout-rack/README.zh-CN.md) | `covel.loadout-rack` | 保存三套装备，对照效果后整套切换。缺少任何一件，都保留当前穿戴。 |
| [限时委托板](../examples/courier-board/README.zh-CN.md) | `covel.courier-board` | 接下委托，在期限前找到收件人并交付背包里的货物。履约能获得报酬、建立人脉并解锁后续差事。 |
| [时段提醒](../examples/shift-bell/README.zh-CN.md) | `covel.shift-bell` | 按世界时钟设置一次性或循环提醒，也可以直接等到指定时段。一次跨过多个时段也能收到提醒。 |
