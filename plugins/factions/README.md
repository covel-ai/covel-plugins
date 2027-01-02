# Faction Clocks

**English** · [简体中文](README.zh-CN.md)

Track faction agendas that advance deterministically with the world clock, publish managed `watch@1` states when milestones hit, expose `values@1` for plots, routes, or rumors, and let the player intervene at the right place before a clock completes. Runs offline in QuickJS and makes no model calls.

## Try it in Mistport

From a Covel checkout, install the plugin, review its code and permissions, and grant trust.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/factions
node cli/pack.ts trust covel.factions
```

For the built-in `mistport` world, select **Customize gameplay & plugins -> Extensions -> Mistport Faction Clocks**, or combine it with [Rumor Network](../rumors/README.md):

- **Mistport Council — Tide-Seal Lockdown** (`council-lockdown`, 3 segments, 1 shift per tick) escalates from harbor patrols (`decree`) to cordon inspections (`inspections`) and finally drops the portcullis (`sealed`).
- **Salt Fangs — Undertow Smuggler Hatch** (`salt-fangs-smuggle`, 3 segments, 2 shifts per tick) escalates from night runners (`runners`) to black-market premiums (`surcharge`) and opens a Mid-Harbor Piers smuggling hatch (`hatch-open`).
- **Tide-Seal Crisis** (`official.plot` quest bundled in [world.json](world.json)): completes if you foil the lockdown before it seals, or expires (`missed`) once `council-lockdown` reaches `sealed`.
- Visit **Tide-Seal Gate & Drawdown Steps** while `council-lockdown` is at 1–2 to **Jam the Tide-Seal Winch**, foiling the lockdown, clearing the Council's watch, completing **Tide-Seal Crisis**, and nudging the Salt Fangs forward. Or visit **Upper City Tide Clocktower** while `salt-fangs-smuggle` is at 1–2 to **Report Salt Fangs Hatch to Council**.

## Configure a world

- Add `official.time` and `covel.factions` (plus `official.scene` for location-gated actions, `official.watch` for managed milestone watches, and `official.plot` for clock-driven objectives).
- Define up to 16 `clocks` with unique safe `id`s (`^[a-z0-9][a-z0-9-]{0,47}$`), `faction`, `title`, `place`, `max` (1–12), optional `start`, `cadence` (clock parts per tick), `visibility` (`"public"` or `"local"`), and ordered `milestones`.
- Each milestone defines a safe `id` (cannot be `"initial"` or `"foiled"`), `at` (1..`max`), `label`, `summary`, and optional `watch` (`{ id?, target, state, impact?, endWhen? }`, with `id` matching `watchIdSchema` and not shared across clocks). `visibility: "local"` clocks may only attach a public `watch` to their completing milestone (`at === max`), preventing premature leaks into `official.watch`.
- Define up to 24 player `actions` targeting a configured `clock`, with optional `place` (required to match `clock.place` for `visibility: "local"` clocks), `minProgress`/`maxProgress`, `once`, `parts` (clock parts spent via `time@1/skip`), `delta`, `foil`, `also`, `outcome`, and optional `watch`.
- Player setting: `showCompleted` (boolean, default `true`) toggles whether finished or foiled clocks stay on the panel.

## Composing via public contracts

`covel.factions` never imports other plugins. It composes through Covel's shared contracts:

- **`values@1` & `changes@1`**: Exposes `faction.<id>` (integer progress), `faction.<id>.stage` (`"initial"`, latest reached milestone `id`, or `"foiled"`), and `faction.<id>.status` (`"active"`, `"completed"`, or `"foiled"`).
- **`watch@1`**: Publishes `managed: true` watches on eligible milestone hits and clears them when a clock is foiled or superseded.
- **`facts@1` & `view@1`**: Supplies only visible reached state to the narrator, bookkeeper, and player panel—never future unreached milestones or off-location `local` clocks.
- **Time jumps, mid-game activation, undo & restore**: Uninitialized clocks seed from `before` on the first `elapsed` change so an immediate multi-period jump never loses ticks and mid-game activation never back-ticks prior history. Crossed milestones fire once without duplicates, announcement cards chunk at 100 rows, silent periods make no notices or model calls, and all state lives in `ctx.state`.

## Permissions & limitations

- Declared `uses`: `time@1`, `scene@1`, `watch@1`, `activity@1`, `changes@1`.
- No `model@1`, `agent@1`, or `narration@1` calls.
- Without `time@1` or any configured `clocks`, the plugin remains idle.
