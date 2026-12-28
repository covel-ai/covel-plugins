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
| Authoring examples | Official sandboxed examples showing contracts, forms, and `agent@1` | This repository's [`examples/`](examples/) directory |
| Community plugins | Third-party gameplay mechanics, rules, panels, and themes | Authors' repositories; this repository maintains the index |

Starting with Covel `0.1.0-rc1`, image generation (`image@1`), speech synthesis (`speech@1`), and transcription (`transcribe@1`) are built into Covel core (`official.media-models`), and external plugins run inside a zero-network QuickJS sandbox. See [`plugins/README.md`](plugins/README.md) for migration notes on the removed legacy media/provider packages.

Maintenance, feature category, and runtime consent are separate concepts. Every external plugin—including official examples—requires explicit consent before its sandboxed code runs.

## Plugin directory

The [web directory](https://plugins.covel.cc/) provides search, official/community filters, versions, repository stars, and verified ZIP downloads through the shared [covel-catalog](https://github.com/covel-ai/covel-catalog) engine (also powering [Covel Worlds](https://worlds.covel.cc/)).

Topics are discovered every six hours and on main pushes or manual runs. Current `plugin.json` + `index.ts` files are authoritative; new packages need no registry JSON or listing PR. Legacy `PLUGIN.md` packages are no longer indexed. Official identity comes from `catalog/config.json`, and independent policy rules can withdraw entries and downloads. See [Architecture and operations](docs/catalog.md).

Pending entries have incomplete metadata. Indexed means metadata is complete, not a security or compatibility audit. Archived packages are filterable and unavailable for platform download.

## Installation

Install directly from Covel (**Settings → Packs / Plugins**) or the CLI:

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/story-note
node cli/pack.ts trust covel.story-note
```

You can also install from the live catalog API (`https://api.covel.cc/v1/catalog?kind=plugins&status=indexed&limit=100` with `--entry <id-or-key>`), a self-hosted `catalog.json`, or a local ZIP archive whose root contains `plugin.json` and `index.ts` without an extra wrapper directory.

- Each plugin must declare a namespaced ID (`<namespace>.<name>`, never `official.*`), `title`, `summary`, `uses`, `version`, `covel`, and `license` in `plugin.json`, plus an `index.ts` entry module.
- External plugins import only `#kernel`, `#contracts/*`, `zod`, and relative modules inside their own folder. They have no Node APIs, filesystem access, or network access, and the combined code and `texts/` files must stay under 1,000,000 bytes.
- Any change to a plugin's code, texts, or declared `uses` contracts invalidates prior consent and requires fresh approval before loading.

## Trust and risks

**Directory inclusion does not constitute a security audit or grant built-in privileges.** External plugins execute in a QuickJS sandbox without filesystem or network access, but contracts listed in `uses` can still affect gameplay state, read story facts (`facts@1`, `values@1`), or trigger model usage and costs (`model@1`, `agent@1`, `kernel@1/handoff`). Review code and declared contracts before granting trust.

The collection and download service never executes submitted third-party code. It validates static package layout and may cache immutable package ZIPs privately for download.

## Contributing

See the [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), [publishing contract](docs/publishing.md), [Story Note example](examples/story-note/README.md), [Notes Workbench composition demo](examples/notes-workbench/README.md), and [Choice Advisor example](examples/jev-choice-demo/README.md). Guides and example READMEs are maintained in English and Simplified Chinese.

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
