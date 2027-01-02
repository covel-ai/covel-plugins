# 派系时钟

[English](README.md) · **简体中文**

按世界时钟确定性推进各派系议程：到达节点时发布托管的 `watch@1` 状态，通过 `values@1` 驱动剧情目标、路线或传闻，并允许玩家在时钟走满前于对应地点出手干预。全程在 QuickJS 沙箱中离线运行，不调用模型。

## 在雾港中体验

在 Covel 仓库中安装并审阅代码与权限后授予信任：

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/factions
node cli/pack.ts trust covel.factions
```

启动内置世界 `mistport` 时选择 **自定义玩法与插件 → 扩展 → 雾港派系时钟**，也可以与[传闻网](../rumors/README.zh-CN.md)组合游玩：

- **雾港议会——封潮关封锁令**（`council-lockdown`，3 格，每 1 个时段推进 1 格）：依次经过巡逻队张贴封潮令（`decree`）、封潮关设卡盘查（`inspections`），最终封潮关落闸封锁（`sealed`）。
- **盐牙会——下潮区走私暗舱**（`salt-fangs-smuggle`，3 格，每 2 个时段推进 1 格）：依次经过夜行脚夫出动（`runners`）、黑市悬赏加码（`surcharge`），最终开启中港栈桥暗舱（`hatch-open`）。
- **封潮关危机**（随 [world.json](world.json) 附带的 `official.plot` 任务）：在落闸前阻止议会封锁即可完成，若 `council-lockdown` 走到 `sealed` 则超期失效（`missed`）。
- 在 `council-lockdown` 处于 1–2 格时前往**封潮关与褪水阶**选择**卡死封潮关绞盘**，可令封锁受挫、清除议会封锁状态、完成**封潮关危机**并推动盐牙会进度；或在 `salt-fangs-smuggle` 处于 1–2 格时前往**上城潮汐钟塔**选择**向议会举报盐牙暗舱**。

## 配置世界

- 启用 `official.time` 与 `covel.factions`（按需搭配 `official.scene` 限制行动地点，`official.watch` 发布托管关注状态，`official.plot` 绑定时钟目标）。
- 最多配置 16 个 `clocks`，每个包含唯一安全 `id`（`^[a-z0-9][a-z0-9-]{0,47}$`）、`faction`、`title`、`place`、`max`（1–12）、可选 `start`、`cadence`（每几个时段推进 1 格）、`visibility`（`"public"` 或 `"local"`）与有序的 `milestones`。
- 每个节点包含安全 `id`（不可使用 `"initial"` 或 `"foiled"`）、`at`（1..`max`）、`label`、`summary` 及可选 `watch`（`id` 须符合 `watchIdSchema` 且不可跨时钟冲突）。`visibility: "local"` 的时钟仅允许在完成节点（`at === max`）附带公开 `watch`，避免未完成时经由 `official.watch` 泄露。
- 最多配置 24 个玩家干预 `actions`，绑定目标 `clock`，支持可选 `place`（针对 `visibility: "local"` 时钟时必须等于 `clock.place`）、`minProgress`/`maxProgress`、`once`、`parts`（通过 `time@1/skip` 消耗的时段数）、`delta`、`foil`、`also`、`outcome` 与可选 `watch`。
- 玩家设置：`showCompleted`（布尔值，默认 `true`），控制是否在面板中保留已达成或已受挫的时钟。

## 通过公共契约组合

`covel.factions` 不导入任何其他插件，只通过 Covel 公共契约协作：

- **`values@1` 与 `changes@1`**：暴露 `faction.<id>`（整数进度）、`faction.<id>.stage`（`"initial"`、最近到达的节点 `id` 或 `"foiled"`）以及 `faction.<id>.status`（`"active"`、`"completed"` 或 `"foiled"`）。
- **`watch@1`**：在符合可见性的节点发布 `managed: true` 关注条目；当被后续节点覆盖或被玩家破坏时自动更新或清除。
- **`facts@1` 与 `view@1`**：仅向叙述者、记账员与玩家面板展示当前可见的既成进度，不剧透尚未到达的未来节点或异地的 `local` 时钟。
- **跨时段跳时、局中启用、撤销与存档**：首次收到 `elapsed` 变更时从未初始化时钟的 `before` 起算，保证固定开局下的首次大跨度跳时不丢进度、局中启用也不会倒扣历史时段；节点只触发一次，通知卡片按 100 行上限分块，静默时段无提示且零模型调用，全部状态存入 `ctx.state`。

## 权限与限制

- 声明的 `uses`：`time@1`、`scene@1`、`watch@1`、`activity@1`、`changes@1`。
- 不使用 `model@1`、`agent@1` 或 `narration@1`。
- 缺少 `time@1` 或未配置任何 `clocks` 时保持静默空闲。
