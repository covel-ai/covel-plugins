# Supply Guard -demo

**English** · [简体中文](README.zh-CN.md)

> **Test build. This plugin and its sample game may change at any time.**

Set aside supplies for a job, see shortages as the bag changes, and keep the workshop from using the last of your stock.

## Try it

Run from Covel. Review the code and requested contracts before granting consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/supply-guard
node cli/pack.ts trust covel.supply-guard
node cli/play.ts --demo --new --world supply-guard --language en
```

In **Two Meals Short**, set the oatcake minimum to four, buy two and check the new surplus. Use them all and the row stays on the panel even when the last cake leaves the bag. Set the minimum to zero to clear it.

## Use in another world

Enable `official.items` and this plugin. Players can track up to 20 stacks by id, each with a target of 1–9,999. Turn on `warnOnly` to hide rows with enough stock. Shortages also reach the narrator through `facts@1`.

`supply-floors@1/read` returns the reserved counts to other plugins. Field Workshop respects these limits. Players can still deliberately use, drop, trade or deliver a reserved item. Use stable ids for goods that can be reacquired.

The demo works offline. This plugin makes no model calls and respects activity locks such as character setup and combat.
