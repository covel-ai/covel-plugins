# Shift Bell -demo

**English** · [简体中文](README.zh-CN.md)

> **Test build. This plugin and its sample game may change at any time.**

Schedule one-off or repeating reminders on the world clock. Wait until a chosen shift and catch every due alarm, even across a time jump.

## Try it

Run from Covel. Review the code and requested contracts before granting consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/shift-bell
node cli/pack.ts trust covel.shift-bell
node cli/play.ts --demo --new --world shift-bell --language en
```

In **Six Hours to First Light**, set a repeating two-shift reminder to wind the planetarium drive and a one-off four-shift reminder for the lens delivery. Wait from midnight to 05:00. You should get one card covering two windings and one delivery. The next winding is still due at 06:00.

## Use in another world

Enable `official.time` and this plugin. Reminders use the world's clock, including jumps from crafting, travel and other plugins. They do nothing while the game is closed. Players can keep up to twelve distinct reminders, each 1–90 parts ahead. Repeats use the original interval. Cancel any reminder from the panel.

Waiting advances all time-sensitive mechanics. Picking the current clock part means waiting until its next occurrence. Set `settings["covel.shift-bell"].allowWait` to `false` for worlds with their own time controls. Reminders still work.

The demo works offline. This plugin makes no model calls and respects activity locks such as character setup and combat.
