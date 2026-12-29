# 整套换装 -demo

[English](README.md) · **简体中文**

> **测试版，插件功能和配套演示随时可能更改。**

保存三套装备，对照效果后整套切换。缺少任何一件，都保留当前穿戴。

## 试一局

在 Covel 目录执行下列命令。授权前请核对代码和契约。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/loadout-rack
node cli/pack.ts trust covel.loadout-rack
node cli/play.ts --demo --new --world loadout-rack --language zh-CN
```

在**替身演员的两场戏**里，把金面具和花剑存为 A。卸下这两件，换上猫步靴和墨斗篷，存为 B。切回 A，脚部和身体也跟着腾空。丢掉墨斗篷后，B 会标出缺件，整套切换按钮暂时消失。

## 用在其他世界

启用 `official.items` 和本插件。三套预设可自行命名，每套按 ID、名称和部位记录 1 至 20 件已穿戴装备。预览中的护甲、伤害和检定修正都来自现有物品，插件不会发放新物品或叠加额外奖励。实际效果仍由背包和检定系统计算。

存入已有预设会覆盖它。切换时会核对预设版本和整套装备，再在同一步中调用 `items@1/unequip` 和 `items@1/equip`。撤销即可换回原来的装备。

演示可离线游玩。插件不调用模型，建角、战斗等独占操作期间不能使用。
