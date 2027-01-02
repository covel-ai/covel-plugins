# Covel Plugins

<!-- languages:start -->
[English](README.md) · **简体中文**
<!-- languages:end -->

面向 Covel `0.1+` 的官方插件目录与沙箱插件开发示例。社区插件代码由作者自己的仓库托管；给公开仓库添加 `covel-plugin` 或 `covel-plugins` Topic 即可自动发现。

快速导航：[插件目录](https://plugins.covel.cc/) · [世界目录](https://worlds.covel.cc/) · [安装](#安装) · [投稿与开发](#投稿与开发)

## 插件分层

| 分组 | 用途 | 维护位置 |
| --- | --- | --- |
| 内置插件 | 核心玩法、叙事、Agent 与媒体插件（`official.*`） | [Covel 主仓](https://github.com/ackness/covel) |
| [官方可选插件](plugins/README.zh-CN.md) | 雾港旅行、派系、传闻与贸易，校园日程和私信，卡牌战斗 | 本仓库的 [`plugins/`](plugins/) 目录 |
| 开发示例 | 库存、制作、换装、履约和世界时钟的可玩示例 | 本仓 [`examples/`](examples/) |
| 社区插件 | 第三方玩法规则、面板扩展与主题插件 | 作者仓库，本仓仅收录索引 |

从 Covel `0.1.0-rc1` 起，图像生成（`image@1`）、语音合成（`speech@1`）与语音转写（`transcribe@1`）已内置到主仓核心（`official.media-models`）。外部**游戏插件**（默认）运行在零网络的 QuickJS 沙箱中；而**宿主插件**（`"scope": "host"`，例如 [`plugins/openai-codex`](plugins/openai-codex/README.zh-CN.md)）仅在私有模式下经用户单独批准宿主与网络权限后，于沙箱外的 Node 环境中运行。官方插件与旧版媒体插件的移除说明见 [`plugins/README.zh-CN.md`](plugins/README.zh-CN.md)。

官方维护、功能分类与运行授权是相互独立的概念。所有外部插件（无论是沙箱游戏插件还是宿主插件，包括官方包与示例）都必须在用户明确同意后才会运行。

## 插件目录

[网页目录](https://plugins.covel.cc/)提供搜索、官方／社区筛选、版本记录、仓库 Star 与统一 ZIP 下载，通过独立 [covel-catalog](https://github.com/covel-ai/covel-catalog) 与[世界目录](https://worlds.covel.cc/)共用采集核心、界面与服务。

每 6 小时、main 推送或手动触发采集。以当前的 `plugin.json` + `index.ts` 为准，新包不需要新增 registry JSON 或提交收录 PR；旧版 `PLUGIN.md` 插件包不再被索引。官方身份由 `catalog/config.json` 指定，独立策略规则可下架条目并停止下载。[架构与运维](docs/catalog.zh-CN.md)。

“待完善”表示元数据不完整；“已索引”不代表安全或兼容认证。归档条目可筛选查看，平台不提供安装推荐与下载。

## 安装

可在 Covel 客户端（**设置 → 扩展包 / 插件**）或命令行中直接安装：

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/field-workshop
node cli/pack.ts trust covel.field-workshop
```

也可以通过在线目录 API（`https://api.covel.cc/v1/catalog?kind=plugins&status=indexed&limit=100`，配合 `--entry <id或key>`）、自托管 `catalog.json` 或本地 ZIP 安装；ZIP 根目录需直接包含 `plugin.json` 和 `index.ts`，不要额外嵌套一层目录。

- 每个插件都需在 `plugin.json` 中声明带命名空间的 ID（`<namespace>.<name>`，禁止使用 `official.*`）、`title`、`summary`、`version`、`covel` 与 `license`，在根目录提供 `index.ts`，且源码与 `texts/` 总计不得超过 1,000,000 字节。
- **游戏插件（默认）**：运行在零网络的 QuickJS 沙箱中，无 Node API、文件系统或网络访问权限；只能导入 `#kernel`、`#contracts/*`、`zod` 及本目录相对模块，并在 `uses` 中声明所需玩法契约。
- **宿主插件（`"scope": "host"`，如 [`plugins/openai-codex`](plugins/openai-codex/README.zh-CN.md)）**：不要求声明 `uses`，运行于 QuickJS 沙箱外的 Node 宿主进程（仅限私有模式，`--public` 公开模式绝不加载），需声明 `permissions`（如密库存储、HTTP 白名单源与本地回调端口）并由用户单独审阅授权。
- 插件代码、文本、声明的 `uses` 契约或宿主 `permissions` 发生任何变化时，原有授权自动失效，加载前需要重新确认。

## 信任与风险

**目录收录不代表安全审计，也不授予内置插件特权。** 游戏插件运行在无文件与网络权限的 QuickJS 沙箱中，但 `uses` 中声明的契约仍可能修改游玩状态、读取剧情事实（`facts@1`、`values@1`）或触发模型调用与费用（`model@1`、`agent@1`、`kernel@1/handoff`）；宿主插件（`"scope": "host"`）则在 Node 环境中运行，拥有你明确批准的宿主与网络权限。请在授权前仔细审阅源码以及所声明的契约或宿主权限。

采集和下载服务从不执行第三方代码，只进行静态布局校验并私有缓存不可变 ZIP 包供下载。

## 五个能一起玩的插件

每个安装包都带一局双语小游戏，使用固定开场，无需模型。可以先开「断索升降机」，在开局的附加插件中同时启用「物资预留」和「时段提醒」。留两束麻，设置一个时段的提醒，再批量编绳。做完后，背包里会留下两束麻，提醒也会同时响起。

> **以下五个插件和配套演示均为测试版，功能随时可能更改。**

| 插件 | ID | 玩法 |
| --- | --- | --- |
| [随行工坊 -demo](examples/field-workshop/README.zh-CN.md) | `covel.field-workshop` | 先看缺料和预留量，再用一个时段把余料做成装备或补给。配方可以限定制作地点。 |
| [物资预留 -demo](examples/supply-guard/README.zh-CN.md) | `covel.supply-guard` | 为下一趟差事预留物资，背包一有变动就能看到缺口。随行工坊会避开预留的那一份。 |
| [整套换装 -demo](examples/loadout-rack/README.zh-CN.md) | `covel.loadout-rack` | 保存三套装备，对照效果后整套切换。缺少任何一件，都保留当前穿戴。 |
| [限时委托板 -demo](examples/courier-board/README.zh-CN.md) | `covel.courier-board` | 接下委托，在期限前找到收件人并交付背包里的货物。履约能获得报酬、建立人脉并解锁后续差事。 |
| [时段提醒 -demo](examples/shift-bell/README.zh-CN.md) | `covel.shift-bell` | 按世界时钟设置一次性或循环提醒，也可以直接等到指定时段。一次跨过多个时段也能收到提醒。 |

以前的笔记与选项推荐示例不再随当前版本分发。旧存档仍需原插件，换用新插件前请保留旧包。

## 投稿与开发

参见 [投稿规范](CONTRIBUTING.zh-CN.md)、[安全说明](SECURITY.zh-CN.md) 和 [发布契约](docs/publishing.zh-CN.md)。

使用 Node 26+ 与 pnpm 11.22：

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm test:catalog
pnpm collect:local
pnpm build:site
pnpm test:site          # 需要 Playwright Chromium
COVEL_DIR=/path/to/covel pnpm check:covel
```

Agent 开发技能位于 [`.agents/skills/create-plugin/SKILL.md`](.agents/skills/create-plugin/SKILL.md)。翻译文档或新增首页语言见 [多语言维护](docs/localization.zh-CN.md)。

## License

本仓原创文档、工具和示例使用 [MIT](LICENSE)。被收录的第三方插件遵循作者自己的许可证；目录收录不改变其授权。
