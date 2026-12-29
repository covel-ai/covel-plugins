# Official Plugins (`plugins/`)

**English** · [简体中文](README.zh-CN.md)

Starting with Covel `0.1.0-rc1`, external plugins run inside a zero-network QuickJS sandbox (`plugin.json` + `index.ts`), and media capabilities (`image@1`, `speech@1`, `transcribe@1`) are built into Covel core via `official.media-models`.

Because of this architectural change, the four legacy Node/HTTP plugins from earlier releases have been removed from this directory:

- `dashscope-image-gen` — replaced by built-in `official.media-models` (OpenAI-compatible & DashScope image endpoints)
- `openai-image-gen` — replaced by built-in `official.media-models`
- `mimo-tts` — replaced by built-in `official.media-models` (`speech@1`)
- `openai-codex` — provider authentication and transports are now managed by Covel's host model configuration

Future optional pure-logic or theme plugins maintained by the Covel team will live in this directory using the `plugin.json` + `index.ts` sandbox format.

### Available Official Optional Plugins

| Plugin | Plugin ID | Focus |
| --- | --- | --- |
| [Route Atlas](atlas/README.md) | `covel.atlas` | Deterministic route travel with time costs, conditions, exploration tracking, and optional encounter narration via `narration@1/continue`. |
| [Chapter Compass](book-transmigrate/README.md) | `covel.book-transmigrate` | Open a chapter of an imported book, reveal its original plot and track how your choices change it. |
| [Card Duel](combat-card/README.md) | `covel.combat-card` | Seeded 0-LLM tactical card combat (`slot: "combat"`) that swaps cleanly into any world using `combat@1`. |
| [NPC Timetables](schedules/README.md) | `covel.schedules` | Clock-driven NPC schedules across shifts and days with graceful exit cues while engaged. |

For working Covel `0.1+` authoring examples, see [`examples/`](../examples/):

| Example | Plugin ID | Focus |
| --- | --- | --- |
| [Field Workshop](../examples/field-workshop/README.md) | `covel.field-workshop` | Check ingredients and reserves, then turn spare stock into working gear in one shift. Recipes can depend on the current location. |
| [Supply Guard](../examples/supply-guard/README.md) | `covel.supply-guard` | Set aside supplies for a job, see shortages as the bag changes, and keep the workshop from using the last of your stock. |
| [Loadout Rack](../examples/loadout-rack/README.md) | `covel.loadout-rack` | Save three equipment sets, compare their effects and restore a whole set in one action. A missing piece leaves your current gear intact. |
| [Courier Board](../examples/courier-board/README.md) | `covel.courier-board` | Accept a job, find the recipient and hand over actual cargo before the deadline. Deliveries pay out, build ties and unlock further work. |
| [Shift Bell](../examples/shift-bell/README.md) | `covel.shift-bell` | Schedule one-off or repeating reminders on the world clock. Wait until a chosen shift and catch every due alarm, even across a time jump. |
