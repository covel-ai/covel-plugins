# Atlas

**English** · [简体中文](README.zh-CN.md)

Choose a route by travel time, departure window and supplies. The map shows why a route is blocked and counts places visited out of all places discovered. Ordinary trips make no model calls. A **+ narration** choice can start a paid passage after arrival.

## Try it in the CLI

Use a Covel build that includes `#contracts/narration`. From the Covel checkout, install the plugin and review its code and permissions before granting trust.

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/atlas
node cli/pack.ts trust covel.atlas
```

For the built-in `mistport` world, select **Customize gameplay & plugins → Extensions → Mistport Tide Routes** before starting, or run `node cli/play.ts --demo --new --world mistport --with atlas --language en`. After character creation, go straight to the Tide-Seal Gate. You arrive at low tide, when the descent opens. Visiting the inn reveals another way to the clocktower.

The [bundled extension](world.json) adds both `places` and `routes`. Other extensions with `"extends": "mistport"` can append coordinates and routes with fresh IDs.

## Try a standalone world

Save this example as `last-boat/world.json` under your packs directory (default `~/.covel/packs`). It uses a fixed opening and two routes to the same pier.

```json
{
  "title": { "en": "Last Boat" },
  "main": "official.narrator",
  "plugins": ["official.narrator", "official.scene", "official.time", "covel.atlas", "official.items", "official.plot"],
  "settings": {
    "official.narrator": { "openings": [{ "id": "start", "text": "Get to the pier by nightfall." }] },
    "official.scene": { "places": [{ "id": "yard", "name": "Yard" }, { "id": "pier", "name": "Pier" }] },
    "official.time": { "clock": { "parts": ["Dawn", "Noon", "Dusk", "Night"] } },
    "official.items": { "start": [{ "id": "pass", "name": "Travel pass" }] },
    "official.plot": { "points": [
      { "id": "boat", "quest": "Last boat", "goal": "Reach the pier by nightfall", "if": { "place": ["pier"] }, "deadline": { "if": { "elapsed": { "min": 4 } } } }
    ] },
    "covel.atlas": { "routes": [
      { "id": "bridge", "name": "Pier via the bridge", "from": "yard", "to": "pier", "parts": 3, "openParts": ["Dawn"], "needsItem": "pass" },
      { "id": "ferry", "name": "Pier via the ferry", "from": "yard", "to": "pier", "parts": 4 },
      { "id": "road", "name": "Back to the yard", "from": "pier", "to": "yard", "parts": 1, "if": { "elapsed": { "min": 3 } }, "hazard": "A wolf bars the gate." }
    ] }
  }
}
```

Run `node cli/play.ts --demo --new --world last-boat --language en`. Enter the bridge choice number, then take the road back to meet the wolf. Use `/time` to check the clock. Use `/undo` once to undo the return trip and its passage together, then again to try the slower ferry.

**The clock advances before the scene moves.** A plot deadline fires as soon as its condition is true, while you are still at the origin. For an inclusive last arrival of 3 elapsed shifts, set the expiry threshold to 4. The bridge arrives at 3 and succeeds. The ferry arrives at 4 and misses the boat. A failed move rolls back the clock and any plot changes.

## Configure a world

- Set up `scene@1` and `time@1`. The scene owns the current place and cast. Atlas records visits from `changes@1` place notifications. A place is discovered if visited or reachable by one listed route from a visited place, including a blocked route.
- Optionally add `"places": [{"id":"yard","x":10,"y":70,"name":"Yard"},{"id":"pier","x":90,"y":20}]` alongside `routes`. Give up to 40 distinct places percentage coordinates from 0 to 100 and an optional display name. Only discovered places appear on the map. A destination selects its first open route. Other routes, including those without coordinates, remain buttons below the map. Omit `places` for plain buttons.
- Supply up to 100 one-way `routes` with distinct `id`s, different `from` and `to` scene IDs and a cost of 1–1,000 clock `parts`. Give parallel routes distinct display names with `name` (defaults to `to`). There are no player settings.
- `openParts` lists exact departure part names. `needsItem` requires a carried item ID from `items@1` and consumes nothing. Without an inventory the route stays closed. All `if` conditions must match `values@1` at departure. Use allowed strings such as `{"part":["Dawn"]}` or inclusive numeric bounds such as `{"elapsed":{"max":2}}`. Missing values block travel. This permission can read hidden values.
- Optional `unless` closes a route when all its conditions match. Optional `revealIf` hides the route, map edge and any destination discovered only through it until all conditions match. Missing values leave an `unless` route open and a `revealIf` route hidden. With [Faction Clocks](../factions/README.md), the Council can seal the descent and the Salt Fangs can reveal a hidden departure from the piers.
- The panel uses `view@1`. Its player action `atlas@1/travel` takes `{ id, at }` and rechecks the origin, elapsed clock, gates and `activity@1` locks. Other ways to move the scene are outside Atlas.
- A `hazard` is player-visible text triggered on every crossing. Use `narrate: true` for a peaceful arrival with narration. If available, `narration@1/continue(null)` queues a separate passage using `facts@1`. Stopping that passage keeps the trip and pending encounter. The `after@1` hook clears it once narrated. Without a provider, the arrival message resolves the encounter immediately.

From the plugin repository, run `COVEL_DIR=/path/to/covel node --test scripts/atlas-quickjs.mjs` to verify travel with the sandbox and offline model.
