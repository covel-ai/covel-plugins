# Field Workshop -demo

**English** · [简体中文](README.zh-CN.md)

> **Test build. This plugin and its sample game may change at any time.**

Check ingredients and reserves, then turn spare stock into working gear in one shift. Recipes can depend on the current location.

## Try it

Run from Covel. Review the code and requested contracts before granting consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/field-workshop
node cli/pack.ts trust covel.field-workshop
node cli/play.ts --demo --new --world field-workshop --language en
```

In **The Broken Hoist**, braid rope first. A single order for three batches uses all six hemp. If you also enable Supply Guard and reserve two hemp, the largest order drops to two batches. Make the harness and hook, then equip them. A Shift Bell set for one shift rings as soon as the first order finishes.

## Add recipes to another world

Enable `official.items`, `official.time` and this plugin. Put a list like [recipes.en.json](recipes.en.json) in `settings["covel.field-workshop"].recipes`. Each recipe has an id, a localized output name, yield and a nonempty list of materials. Material ids refer to inventory ids. Use an existing start or shop template name for output that should inherit equipment effects. For a fixed station, set `place` to an `official.scene` place id and `station` to its display name. Other plugins can offer recipes through `field-recipes@1/list`. Keep the combined list within 30 unique ids.

A player can make one batch or the largest available batch up to `batchLimit` (1–10). An order takes one part of the day. The handler rechecks the clock, station, inventory and the highest minimum for each material from `supply-floors@1/read`. It never consumes equipped stacks. A failed operation spends nothing.

The demo works offline. This plugin makes no model calls and respects activity locks such as character setup and combat.
