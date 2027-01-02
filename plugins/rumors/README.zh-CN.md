# 传闻网

[English](README.md) · **简体中文**

传闻从源头地点诞生，随世界时钟每经过一个时段向邻近地点扩散一跳，并受限于最大跳数（`maxHops`）与存活时效（`ttl`）。提供给玩家、叙述者和记账员的所有传闻都严格按当前所在地点过滤，并明确标注为未经证实（或存疑）的耳闻，绝不泄露尚未传到此地的传闻内容。全程在 QuickJS 沙箱中离线运行，零模型调用。

## 在雾港中体验

在 Covel 仓库中安装并审阅代码与权限后授予信任：

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/rumors
node cli/pack.ts trust covel.rumors
```

启动内置世界 `mistport` 时选择 **自定义玩法与插件 → 扩展 → 雾港传闻网**，也可搭配[派系时钟](../factions/README.zh-CN.md)组合游玩：

- **独立时间传闻**：第四声钟响从**中港栈桥**（`mid-harbor`）传开；而**静潮病院**（`stilltide-asylum`）底层病房亮起青灯的传闻在第 1 时段起于两跳之外（`stilltide-asylum -> clocktower -> mid-harbor`），直到第 3 时段才以走样版本传到中港栈桥。
- **派系联动传闻**：同时启用 `covel.factions` 时，雾港议会封潮关封锁节点、封潮关绞盘遭破坏、盐牙会栈桥暗舱开启或无声栈后巷清扫，都会经由 `values@1` 与 `changes@1` 自动在事发街区催生带来源的传闻。
- **玩家干预**：对已传到当前地点的任意传闻执行 `rumors@1/quash`（当场辟谣），可将其在本地标为存疑并阻止其继续向外扩散。

## 配置世界

- 启用 `official.time`、`official.scene` 与 `covel.rumors`。
- 最多配置 40 个 `places`，包含唯一 `id`、可选本地化 `name` 及邻接列表 `neighbors`（自动按无向边对称建图）。
- 最多配置 40 条 `rumors`，包含唯一安全 `id`（`^[a-z0-9][a-z0-9-]{0,47}$`）、源头 `source`、传述者 `reporter`、正文 `text`、可选两跳及以上使用的走样版 `distorted`、可选 `topic`、可选最早触发时段 `startAt`、可选 `if`（复用 `#contracts/values` 的 `valueConditions`）、`maxHops`（0–8，默认 `2`）与 `ttl`（1–48 个时段，默认 `6`）。
- 玩家设置：`maxShown`（1–20，默认 `6`），限制面板与叙述事实中单次展示的本地传闻条数。

## 防剧透、跳时与存档

- **绝不泄露未抵达传闻**：未传到当前地点或已过期的传闻不会出现在 `view@1`、`facts@1/tell`、`facts@1/check` 或 `ctx.show` 中；对未抵达传闻调用 `rumors@1/quash` 会直接返回 `not_found`。
- **来源归属**：每条界面行与叙述事实都写明传述者、源头、传播跳数与未证实/存疑状态，并提醒叙述者与记账员切勿将流言当成确凿事实。
- **轻量求值、跨时段跳时与撤销**：仅当存在尚未触发且带有 `if` 条件的传闻时才读取 `values@1`，可达性只从当前地点执行一次向外 BFS；定时传闻直接按 `elapsed - startAt` 计算扩散半径，连续跳时与逐段推进结果一致且不重复触发；全部状态存入 `ctx.state`，支持干净撤销、分支与存档恢复。

## 权限与限制

- 声明的 `uses`：`time@1`、`scene@1`、`values@1`、`activity@1`。
- 不使用 `model@1`、`agent@1` 或 `narration@1`。
- 缺少 `time@1`、`scene@1` 或未配置任何 `rumors` 时保持静默空闲。
