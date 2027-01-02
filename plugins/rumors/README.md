# Rumor Network

**English** · [简体中文](README.zh-CN.md)

Rumors originate at a source place and spread one graph hop per world-clock period within bounded radius (`maxHops`) and lifetime (`ttl`). Everything shown to the player, narrator, and bookkeeper is strictly filtered to the player's current place and attributed as unverified (or disputed) hearsay—never confirmed truth, and never leaking unreached rumor texts. Runs offline in QuickJS with zero model calls.

## Try it in Mistport

From a Covel checkout, install the plugin, review its code and permissions, and grant trust.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/rumors
node cli/pack.ts trust covel.rumors
```

For the built-in `mistport` world, select **Customize gameplay & plugins -> Extensions -> Mistport Rumor Network**, or pair it with [Faction Clocks](../factions/README.md):

- **Standalone time-driven talk**: Word of the fourth bell starts at **Mid-Harbor Piers** (`mid-harbor`), while word of blue fog-lamps in **Stilltide Asylum** (`stilltide-asylum`) starts 2 hops away at `elapsed = 1` (`stilltide-asylum -> clocktower -> mid-harbor`) and reaches the piers at `elapsed = 3` in its distorted street form.
- **Faction-driven rumors**: When `covel.factions` is also enabled, Mistport Council lockdown milestones, a jammed Tide-Seal Gate winch, a Salt Fangs smuggling hatch, or a Council sweep behind The Soundless Inn automatically seed attributed rumors at their source districts through `values@1` and `changes@1`.
- **Player agency**: Challenge any rumor that has reached your current place via `rumors@1/quash` to mark it disputed locally and freeze its outward spread.

## Configure a world

- Enable `official.time`, `official.scene`, and `covel.rumors`.
- Define up to 40 `places` with unique `id`s, optional localized `name`, and `neighbors` (treated as symmetric undirected links).
- Define up to 40 `rumors` with unique safe `id` (`^[a-z0-9][a-z0-9-]{0,47}$`), `source` place id, `reporter`, `text`, optional `distorted` text (used at 2+ hops), optional `topic`, optional `startAt` (earliest elapsed clock part), optional `if` (`#contracts/values` `valueConditions`), `maxHops` (0–8, default `2`), and `ttl` (1–48 clock parts, default `6`).
- Player setting: `maxShown` (1–20, default `6`) caps how many reached local rumors display in the panel and narrator facts at once.

## Privacy, jumps & saves

- **No spoiler leaks**: Unreached and expired rumors never appear in `view@1`, `facts@1/tell`, `facts@1/check`, or `ctx.show`. Calling `rumors@1/quash` on an unreached id fails with `not_found`.
- **Attributed hearsay**: Every view row and narrator fact names the reporter, origin, hop distance, and unverified/disputed status, and instructs the narrator and bookkeeper not to treat hearsay as established truth.
- **Efficient evaluation, jumps & undo**: `values@1` is only read when at least one untriggered rumor has pending `if` conditions, and reachability uses a single outward BFS from the player's current place. Time-scheduled rumors compute spread directly from `elapsed - startAt` so multi-period skips match step-by-step propagation without duplicate activations. All state lives in `ctx.state`, so undo, branching, and save/restore work cleanly.

## Permissions & limitations

- Declared `uses`: `time@1`, `scene@1`, `values@1`, `activity@1`.
- No `model@1`, `agent@1`, or `narration@1` calls.
- Without `time@1`, `scene@1`, or configured `rumors`, the plugin stays idle.
