# Loadout Rack -demo

**English** · [简体中文](README.zh-CN.md)

> **Test build. This plugin and its sample game may change at any time.**

Save three equipment sets, compare their effects and restore a whole set in one action. A missing piece leaves your current gear intact.

## Try it

Run from Covel. Review the code and requested contracts before granting consent.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/loadout-rack
node cli/pack.ts trust covel.loadout-rack
node cli/play.ts --demo --new --world loadout-rack --language en
```

In **The Understudy**, save the mask and foil as A. Take both off, equip the boots and cloak, and save B. Switch to A and notice that your feet and body slots are empty again. Drop the cloak and B shows the missing piece instead of offering a partial swap.

## Use in another world

Enable `official.items` and this plugin. Each of the three named presets stores 1–20 worn items by id, name and slot. The rack previews armor, damage and check modifiers from the live bag. It never grants items or stacks an extra bonus. The normal inventory and check rules handle equipment effects.

Saving to an occupied letter replaces that preset. Switching rechecks its revision and the full bag before calling `items@1/unequip` and `items@1/equip` in one game step. Undo restores the previous outfit.

The demo works offline. This plugin makes no model calls and respects activity locks such as character setup and combat.
