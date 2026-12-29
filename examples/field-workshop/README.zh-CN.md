# 随行工坊 -demo

[English](README.md) · **简体中文**

> **测试版，插件功能和配套演示随时可能更改。**

先看缺料和预留量，再用一个时段把余料做成装备或补给。配方可以限定制作地点。

## 试一局

在 Covel 目录执行下列命令。授权前请核对代码和契约。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/field-workshop
node cli/pack.ts trust covel.field-workshop
node cli/play.ts --demo --new --world field-workshop --language zh-CN
```

打开**断索升降机**，先编绳。一次做三批会用完六束麻。如果同时启用「物资预留」，先留两束麻，最多就只能做两批。接下来做出安全背带和维修钩，再把两件装备都穿戴上。试试给「时段提醒」设一个时段的倒计时，第一单完工时就会响起。

## 给其他世界添加配方

启用 `official.items`、`official.time` 和本插件。参照 [recipes.zh.json](recipes.zh.json) 填写 `settings["covel.field-workshop"].recipes`。每条配方需要 ID、本地化产物名、每批产量和至少一种材料。材料按背包物品 ID 匹配。产物名与初始物品或商店模板一致时，会继承对应装备效果。限定地点时，把 `place` 设为 `official.scene` 的地点 ID，`station` 填展示名。其他插件也能通过 `field-recipes@1/list` 提供配方。合计最多 30 条，ID 需唯一。

玩家可做一批或当前能做的最大批数，后者受 `batchLimit`（1 至 10）限制。每次开工占用一个时段。提交时重新核对时间、地点、背包和 `supply-floors@1/read` 提供的最高预留量。已装备的整叠物资不参与制作，制作失败不扣材料。

演示可离线游玩。插件不调用模型，建角、战斗等独占操作期间不能使用。
