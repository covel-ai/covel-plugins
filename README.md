# Covel Plugins

<!-- languages:start -->
**English** · [简体中文](README.zh-CN.md)
<!-- languages:end -->

The official Covel plugin directory and sandboxed authoring examples for Covel `0.1+`. Community authors host their own code. Add `covel-plugin` or `covel-plugins` to your public repository's GitHub Topics for automatic discovery.

Quick links: [Plugin directory](https://plugins.covel.cc/) · [World directory](https://worlds.covel.cc/) · [Installation](#installation) · [Contributing](#contributing)

## Plugin groups

| Group | Purpose | Maintained in |
| --- | --- | --- |
| Built-in plugins | Core gameplay, narrative, agent, and media plugins (`official.*`) | [Covel main repository](https://github.com/ackness/covel) |
| [Optional official plugins](plugins/README.md) | Mistport travel, factions, rumors and trade, school schedules and messages, and card combat | This repository’s [`plugins/`](plugins/) directory |
| Authoring examples | Playable inventory, crafting, outfit, delivery and clock mechanics | This repository's [`examples/`](examples/) directory |
| Community plugins | Third-party gameplay mechanics, rules, panels, and themes | Authors' repositories; this repository maintains the index |

Starting with Covel `0.1.0-rc1`, image generation (`image@1`), speech synthesis (`speech@1`), and transcription (`transcribe@1`) are built into Covel core (`official.media-models`). External **game plugins** (the default) run inside a zero-network QuickJS sandbox, while **host plugins** (`"scope": "host"`, such as [`plugins/openai-codex`](plugins/openai-codex/README.md)) run in Node outside the sandbox strictly in private mode with separately approved host and network permissions. See [`plugins/README.md`](plugins/README.md) for shipped official plugins and migration notes on removed legacy media packages.

Maintenance, feature category, and runtime consent are separate concepts. Every external plugin—whether a sandboxed game plugin or a host plugin, including official packages and examples—requires explicit consent before its code runs.

## Plugin directory

The [web directory](https://plugins.covel.cc/) provides search, official/community filters, versions, repository stars, and verified ZIP downloads through the shared [covel-catalog](https://github.com/covel-ai/covel-catalog) engine (also powering [Covel Worlds](https://worlds.covel.cc/)).

Topics are discovered every six hours and on main pushes or manual runs. Current `plugin.json` + `index.ts` files are authoritative; new packages need no registry JSON or listing PR. Legacy `PLUGIN.md` packages are no longer indexed. Official identity comes from `catalog/config.json`, and independent policy rules can withdraw entries and downloads. See [Architecture and operations](docs/catalog.md).

Pending entries have incomplete metadata. Indexed means metadata is complete, not a security or compatibility audit. Archived packages are filterable and unavailable for platform download.

## Installation

Install directly from Covel (**Settings → Packs / Plugins**) or the CLI:

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/field-workshop
node cli/pack.ts trust covel.field-workshop
```

You can also install from the live catalog API (`https://api.covel.cc/v1/catalog?kind=plugins&status=indexed&limit=100` with `--entry <id-or-key>`), a self-hosted `catalog.json`, or a local ZIP archive whose root contains `plugin.json` and `index.ts` without an extra wrapper directory.

- Every plugin must declare a namespaced ID (`<namespace>.<name>`, never `official.*`), `title`, `summary`, `version`, `covel`, and `license` in `plugin.json`, plus an `index.ts` entry module, with combined code and `texts/` files under 1,000,000 bytes.
- **Game plugins (default):** run inside a zero-network QuickJS sandbox with no Node APIs or filesystem access, import only `#kernel`, `#contracts/*`, `zod`, and relative modules inside their own folder, and declare gameplay capabilities in `uses`.
- **Host plugins (`"scope": "host"`, e.g., [`plugins/openai-codex`](plugins/openai-codex/README.md)):** omit `uses`, run in Node outside the QuickJS sandbox (private mode only, never in `--public` mode), and declare explicit host `permissions` (such as secrets storage, allowlisted HTTP origins, and loopback callbacks) that require separate user approval.
- Any change to a plugin's code, texts, declared `uses` contracts, or host `permissions` invalidates prior consent and requires fresh approval before loading.

## Trust and risks

**Directory inclusion does not constitute a security audit or grant built-in privileges.** Game plugins execute in a QuickJS sandbox without filesystem or network access, yet contracts listed in `uses` can still affect gameplay state, read story facts (`facts@1`, `values@1`), or trigger model usage and costs (`model@1`, `agent@1`, `kernel@1/handoff`). Host plugins (`"scope": "host"`) execute in Node with the host and network capabilities you explicitly approve. Review code and declared contracts or host permissions before granting trust.

The collection and download service never executes submitted third-party code. It validates static package layout and may cache immutable package ZIPs privately for download.

## Five playable plugins

Each package includes a bilingual mini-game with a fixed opening. No model is necessary. Start **The Broken Hoist** with Supply Guard and Shift Bell enabled as extra plugins. Reserve two hemp, set a one-shift reminder, then braid the largest batch of rope. Two hemp should remain and the reminder should ring when work ends.

> **All five plugins and their sample games are test builds. Features may change at any time.**

| Plugin | ID | What you can do |
| --- | --- | --- |
| [Field Workshop -demo](examples/field-workshop/README.md) | `covel.field-workshop` | Check ingredients and reserves, then turn spare stock into working gear in one shift. Recipes can depend on the current location. |
| [Supply Guard -demo](examples/supply-guard/README.md) | `covel.supply-guard` | Set aside supplies for a job, see shortages as the bag changes, and keep the workshop from using the last of your stock. |
| [Loadout Rack -demo](examples/loadout-rack/README.md) | `covel.loadout-rack` | Save three equipment sets, compare their effects and restore a whole set in one action. A missing piece leaves your current gear intact. |
| [Courier Board -demo](examples/courier-board/README.md) | `covel.courier-board` | Accept a job, find the recipient and hand over actual cargo before the deadline. Deliveries pay out, build ties and unlock further work. |
| [Shift Bell -demo](examples/shift-bell/README.md) | `covel.shift-bell` | Schedule one-off or repeating reminders on the world clock. Wait until a chosen shift and catch every due alarm, even across a time jump. |

The previous notes and choice-advisor examples have been retired. Keep their original packages if existing saves depend on them.

## Contributing

See the [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md) and [publishing contract](docs/publishing.md). Keep English and Simplified Chinese guides in sync.

Use Node 26+ and pnpm 11.22:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm test:catalog
pnpm collect:local
pnpm build:site
pnpm test:site          # Requires Playwright Chromium
COVEL_DIR=/path/to/covel pnpm check:covel
```

The authoring skill lives at [`.agents/skills/create-plugin/SKILL.md`](.agents/skills/create-plugin/SKILL.md). To translate documentation or add a homepage language, see [Localization](docs/localization.md).

## License

Original documentation, tools, and examples use [MIT](LICENSE). Listed third-party plugins retain their authors' licenses; directory inclusion does not change their licensing.
