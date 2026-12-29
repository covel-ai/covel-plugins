# 限时委托板 -demo

[English](README.md) · **简体中文**

> **测试版，插件功能和配套演示随时可能更改。**

接下委托，在期限前找到收件人并交付背包里的货物。履约能获得报酬、建立人脉并解锁后续差事。

## 试一局

在 Covel 目录执行下列命令。授权前请核对代码和契约。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/courier-board
node cli/pack.ts trust covel.courier-board
node cli/play.ts --demo --new --world courier-board --language zh-CN
```

在**赶在熄窑前**里，离开泥场前接下两张去窑口的单子。把粗盐和蓝泥交给小瓷，蓝泥的报酬是一枚釉字模，还会解锁印坊的差事。接单后再去印坊。顺利跑完，手上会有五张饭票，还多了两位熟人。

## 给其他世界发布委托

启用 `official.items`、`official.scene`、`official.time` 和本插件。参照 [jobs.zh.json](jobs.zh.json) 配置 `settings["covel.courier-board"].jobs`。`place`、`person`、`item` 分别对应地点、角色和物品 ID。`after` 可指定前置任务。`deadline` 从开局起按已过时段数计算，截止时段仍能交付。奖励按物品名发放，可以匹配初始物品或商店模板。可选的 `stops` 允许玩家花一个时段抵达指定地点、见到当地角色。已有移动系统的世界请留空。

世界插件也可用 `local-jobs@1/list` 提供委托，合计最多 30 条，ID 不能重复。交付后会更新 `courierDone` 并通知 `changes@1` 监听者。启用 `official.relations` 时还会和收件人建立友好关系。

演示可离线游玩。插件不调用模型，建角、战斗等独占操作期间不能使用。
