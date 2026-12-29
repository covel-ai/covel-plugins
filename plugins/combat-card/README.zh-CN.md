# 剑与节拍

[English](README.md) · **简体中文**

先看敌人下一招，再想好怎么花这回合的 3 点能量。有时连砍两刀都拿不下的对手，先招架再反击就能打赢。

## 试打一局

在支持切换战斗插件的 Covel 仓库根目录安装插件。授权前请先查看插件代码。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/combat-card
node cli/pack.ts trust covel.combat-card
node cli/play.ts --demo --new --world lantern-barrow --language zh \
  --plugins official.narrator,official.bookkeeper,official.sheet,covel.combat-card
```

输入 `fight` 就会遇到一匹狼。你可以按选项编号操作，也可以输入 `play 1` 打出第一张手牌，输入 `end` 结束回合，或输入 `flee` 立即撤退。想换个打法，可以用 `/undo` 撤销上一步。

网页版开局时，在战斗插件里选 **剑与节拍**，即可替换 `official.combat` 或 `official.combat-dnd`。同一局只能启用一个提供 `combat@1` 的插件。

## 出牌规则

每回合抽 4 张牌，方括号中的数字是出牌要花的能量。敌人依次斩击、造成双倍伤害的重击、喘息一回合，然后重复这套动作。结束回合时，先结算敌人的招式，再清空格挡、弃掉剩余手牌并回满能量。抽牌堆用完后，弃牌会重新洗回抽牌堆。

| 卡牌 | 张数 | 能量 | 效果 |
| --- | ---: | ---: | --- |
| 挥砍 | 3 | 1 | 造成 4 点伤害。 |
| 招架 | 3 | 1 | 获得 5 点格挡。 |
| 反击 | 2 | 1 | 造成 2 点伤害，额外伤害等于当前格挡能挡下的伤害。保留格挡。 |
| 闪步 | 2 | 1 | 获得 3 点格挡，抽 1 张牌。 |
| 突刺 | 1 | 2 | 造成 9 点伤害。 |
| 凝神 | 1 | 0 | 抽 2 张牌。 |

敌人准备打出 6 点伤害时，先招架再反击，你能打出 7 点伤害，自己只受 1 点伤。顺序反过来，就只能打出 2 点伤害。趁敌人喘息，把能量花在挥砍和突刺上更划算。

## 接入世界

- `combat@1/start` 读取 `enemy`、`hp` 和 `attack`，每场决斗只有一个对手。额外敌人、装备、异常状态和 D&D 遭遇动作都不参与结算。`attack` 和 `defend` 会打出手牌中第一张能量足够的攻击牌或格挡牌，`flee` 一定能撤退。
- 玩家通过 `combat-card@1/act` 出牌、结束回合或撤退。对应参数分别为 `{"action":"play","index":0}`（下标从 0 开始）、`{"action":"endTurn"}` 和 `{"action":"flee"}`。插件通过 `main@1` 接收命令，通过 `view@1` 展示选项，通过 `activity@1` 锁定其他操作，通过 `facts@1` 提供战况。
- 插件只请求两个契约。它通过 `kernel@1` 接管和交还对话，通过可选的 `health@1` 同步生命值。世界不记录生命值时，每场决斗都以 20 点生命值开局。生命值降到 0 时战败，剧情继续。如果世界记录生命值，请先恢复再战。
- 战斗结束时，插件交还对话并传回 `reason: "combat"`。胜利、战败、撤退对应的 `outcome` 分别为 `won`、`lost`、`fled`。战斗期间无需调用模型。叙述者接手后，可能会调用模型续写剧情。
- 想从开局复现同一副牌，可以把 `settings["covel.combat-card"].seed` 设成 1 到 2147483646 之间的整数。默认每场决斗都用 `ctx.random()` 生成种子。读档和撤销都会恢复牌堆和抽牌顺序。玩家无需配置任何选项。

采用 MIT 许可证。
