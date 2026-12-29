# Steel & Tempo

**English** · [简体中文](README.zh-CN.md)

Read the enemy's next move before spending your three Energy. A Guard before a Riposte can win a duel that two straight attacks would lose.

## Try a duel

From a Covel checkout with the combat slot picker, install the plugin and review its code before granting permission.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/combat-card
node cli/pack.ts trust covel.combat-card
node cli/play.ts --demo --new --world lantern-barrow --language en \
  --plugins official.narrator,official.bookkeeper,official.sheet,covel.combat-card
```

Type `fight` to meet a wolf. Pick a numbered option or type `play 1` for the first card, `end` to face the incoming attack, or `flee` to escape immediately. Use `/undo` to try a different line.

To keep the full Lantern Barrow (`lantern-barrow`) setup in the web app, open **Customize gameplay & plugins → Combat** before starting and select **Steel & Tempo**. This replaces `official.combat-dnd` and keeps character creation and the HP recorded by `official.sheet`. The shorter CLI example above starts with just the four listed plugins. Keep only one provider of `combat@1`.

Scroll the hand to preview your remaining Energy, enemy HP, Block and hand size after each play. **End turn** and **Flee** stay below the cards and take the next two numbers. Plain buttons keep the cost and effect of every card.

## Play your hand

Draw four cards each turn. The number in brackets is the Energy cost. The enemy cycles through a strike, a double-strength blow and a turn spent catching its breath. Ending the turn resolves that move, clears Block, discards your hand and refills Energy. When the draw pile runs out, draw from the discards.

| Card | Copies | Energy | Effect |
| --- | ---: | ---: | --- |
| Cut | 3 | 1 | Deal 4 damage. |
| Guard | 3 | 1 | Gain 5 Block. |
| Riposte | 2 | 1 | Deal 2 plus the damage your current Block will stop. Keep the Block. |
| Sidestep | 2 | 1 | Gain 3 Block and draw one card. |
| Lunge | 1 | 2 | Deal 9 damage. |
| Focus | 1 | 0 | Draw two cards. |

Against a 6-point blow, Guard followed by Riposte deals 7 and leaves you taking 1. Reverse the order and you deal only 2. On the enemy's recovery turn, save your Energy for direct attacks.

## World integration

- `combat@1/start` uses `enemy`, `hp` and `attack` for a single opponent. Extra foes, equipment, conditions and D&D encounter actions are outside this ruleset. `attack` and `defend` play the first affordable damaging or blocking card. `flee` always succeeds.
- The player calls `combat-card@1/act` with `{"action":"play","index":0}` (zero-based), `{"action":"endTurn"}` or `{"action":"flee"}`. The plugin provides `main@1`, `view@1`, `activity@1` and `facts@1` for commands, choices, side-action locks and fight status.
- The only requested contracts are `kernel@1` for handoff and optional `health@1` for persistent HP. Without a health tracker, each duel starts at 20 HP. Defeat at zero HP returns control to the story. Recover before fighting again if your world tracks HP.
- Victory, defeat and escape return `reason: "combat"` with `outcome` set to `won`, `lost` or `fled`. Combat makes no model calls. The world's narrator may call a model when it takes over again.
- Set `settings["covel.combat-card"].seed` to an integer from 1 to 2147483646 to replay a deal from the start. Otherwise each fight starts with a seed from `ctx.random()`. Saves and undo preserve the exact piles and the next draw. There are no player-editable settings.

Licensed under MIT.
