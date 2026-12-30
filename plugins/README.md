# Official Plugins (`plugins/`)

**English** · [简体中文](README.zh-CN.md)

Starting with Covel `0.1.0-rc1`, external plugins run inside a zero-network QuickJS sandbox (`plugin.json` + `index.ts`), and media capabilities (`image@1`, `speech@1`, `transcribe@1`) are built into Covel core via `official.media-models`.

Because of this architectural change, three legacy media plugins from earlier releases have been removed from this directory:

- `dashscope-image-gen` — replaced by built-in `official.media-models`
- `openai-image-gen` — replaced by built-in `official.media-models`
- `mimo-tts` — replaced by built-in `official.media-models` (`speech@1`)

## Host provider plugins

Host provider plugins declare `"scope": "host"` in `plugin.json` and run in Node outside the QuickJS sandbox strictly in private mode after explicit user approval in **Settings → Permissions** (or `node cli/pack.ts trust <id>`).

| Plugin | ID | Capabilities |
| --- | --- | --- |
| [OpenAI Codex](openai-codex/README.md) | `covel.openai-codex` | Connects ChatGPT Plus / Pro / Team subscriptions via Browser OAuth (PKCE + loopback + URL fallback), Device Code, or `~/.codex/auth.json` import, with multi-account failover and usage window inspection. |

## Play with the built-in worlds

Install the linked package and review its permissions before granting consent under **Permissions**. Select the world, open **Customize gameplay & plugins** in Getting Ready and keep the world's default gameplay pack. Make the selection below and start a new game.

| World | Plugin | Choose before starting |
| --- | --- | --- |
| Mistport (`mistport`) | [Atlas](atlas/README.md) · `covel.atlas` | **Extensions → Mistport Tide Routes**. Leave the piers at ebb tide and reach the gate as the route to the ruins opens. |
| Haruka Academy (`haruka-academy`) | [NPC Timetables](schedules/README.md) · `covel.schedules` | **Extensions → Mio’s School Day**. Stay in class through lunch for Mio’s farewell. |
| Lantern Barrow (`lantern-barrow`) | [Steel & Tempo](combat-card/README.md) · `covel.combat-card` | **Combat → Steel & Tempo** replaces `official.combat-dnd`. Block before playing Riposte. |

The first two packages include a world extension that enables the plugin and supplies routes or a timetable. Selecting the plugin alone under **Additional plugins** leaves these lists empty. Travel, schedules and card play run locally. A marked encounter or a return to the narrator after combat can use your configured model.

### Offline playtest

With dependencies installed in both checkouts, run `COVEL_DIR=../covel pnpm test:showcase` from the plugin repository. Adjust `COVEL_DIR` if needed. The test plays 12 trips in Mistport, two school days and a seeded duel in QuickJS using fixed answers and in-memory saves. No API key or paid calls are needed.

## Authoring examples

For working Covel `0.1+` authoring examples, see [`examples/`](../examples/):

| Example | Plugin ID | Focus |
| --- | --- | --- |
| [Field Workshop](../examples/field-workshop/README.md) | `covel.field-workshop` | Check ingredients and reserves, then turn spare stock into working gear in one shift. Recipes can depend on the current location. |
| [Supply Guard](../examples/supply-guard/README.md) | `covel.supply-guard` | Set aside supplies for a job, see shortages as the bag changes, and keep the workshop from using the last of your stock. |
| [Loadout Rack](../examples/loadout-rack/README.md) | `covel.loadout-rack` | Save three equipment sets, compare their effects and restore a whole set in one action. A missing piece leaves your current gear intact. |
| [Courier Board](../examples/courier-board/README.md) | `covel.courier-board` | Accept a job, find the recipient and hand over actual cargo before the deadline. Deliveries pay out, build ties and unlock further work. |
| [Shift Bell](../examples/shift-bell/README.md) | `covel.shift-bell` | Schedule one-off or repeating reminders on the world clock. Wait until a chosen shift and catch every due alarm, even across a time jump. |
