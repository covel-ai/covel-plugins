# Courier Board -demo

**English** · [简体中文](README.zh-CN.md)

> **Test build. This plugin and its sample game may change at any time.**

Accept a job, find the recipient and hand over actual cargo before the deadline. Deliveries pay out, build ties and unlock further work.

## Try it

Run from Covel. Review the code and requested contracts before granting consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/courier-board
node cli/pack.ts trust covel.courier-board
node cli/play.ts --demo --new --world courier-board --language en
```

In **The Kiln Run**, take both kiln jobs before leaving the clay yard. Hand over the salt and clay to Sumi. The clay earns a piece of glazed type and opens a second destination. Take that job before heading to the print shop. A perfect run leaves five meal tickets and two new contacts.

## Post jobs in another world

Enable `official.items`, `official.scene`, `official.time` and this plugin. Use [jobs.en.json](jobs.en.json) for `settings["covel.courier-board"].jobs`. Match `place`, `person` and `item` to stable ids. Use `after` to require an earlier job. The deadline is the last allowed **elapsed** clock part since the game began, inclusive. Rewards use inventory names, so they can match start or shop templates. Optional `stops` let the player spend one shift to move and meet the specified cast. Leave them empty in worlds with their own travel system.

World plugins can supply jobs via `local-jobs@1/list`. Use at most 30 distinct jobs in total. Completed handovers publish `courierDone` and notify `changes@1` listeners. If `official.relations` is active, each handover records a friendly tie with the recipient.

The demo works offline. This plugin makes no model calls and respects activity locks such as character setup and combat.
