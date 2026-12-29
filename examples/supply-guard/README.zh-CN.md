# 物资预留 -demo

[English](README.md) · **简体中文**

> **测试版，插件功能和配套演示随时可能更改。**

为下一趟差事预留物资，背包一有变动就能看到缺口。随行工坊会避开预留的那一份。

## 试一局

在 Covel 目录执行下列命令。授权前请核对代码和契约。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/supply-guard
node cli/pack.ts trust covel.supply-guard
node cli/play.ts --demo --new --world supply-guard --language zh-CN
```

在**还缺两份口粮**中，把麦饼的预留量设为四块，买入两块再看余量。把麦饼全吃完，面板依然保留这一项。把目标设为 0 即可取消。

## 用在其他世界

启用 `official.items` 和本插件。最多跟踪 20 种物品，每种按 ID 记录 1 至 9999 的目标量。打开 `warnOnly`，只看有缺口的物资。叙述者也能通过 `facts@1` 得知还缺哪些物资。

其他插件可以通过 `supply-floors@1/read` 读取预留量。「随行工坊」会遵守这个下限，玩家仍能主动使用、丢弃、交易或交付物品。会再次补货的物品请使用稳定的 ID。

演示可离线游玩。插件不调用模型，建角、战斗等独占操作期间不能使用。
