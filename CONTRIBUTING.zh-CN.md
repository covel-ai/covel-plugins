# 提交插件

[English](CONTRIBUTING.md) · **简体中文**

1. 在自己的公开 GitHub 仓库发布适配 Covel `0.1+` 的沙箱插件，包含 `plugin.json`、`index.ts`、多语言 `texts/<lang>/texts.json`、README、明确许可证及兼容范围（`covel: ">=0.1.0-0"`）。
2. 在 README 中说明功能、`uses` 声明的契约、玩家设置、可能产生的模型调用费用（如 `model@1`、`agent@1`、`kernel@1/handoff`）及已知限制。
3. 在仓库 **About → Topics** 添加 `covel-plugin` 或 `covel-plugins`，无需提交收录 PR 或新增 registry JSON。
4. 发布新版本时递增 `plugin.json` 中的 `version`；子包使用 `<id>/v<version>` tag，单包仓库可使用 `v<version>`，不要移动已发布的 tag。
5. 阅读[发布契约](docs/publishing.zh-CN.md)。下一次采集会自动发现仓库；缺失或无效的元数据会显示为“待完善”。

插件 ID 必须采用 `<namespace>.<name>` 格式（小写 ASCII 字母、数字与连字符），严禁使用 `official.` 前缀。可通过清单中的 `category` 或 `tags`（`narrative`、`gameplay`、`world`、`media`、`tools`、`authoring`）分类。

直接在 `plugin.json` 中填写多语言 `title` 与 `summary`（如 `{ "en": "...", "zh": "..." }`），界面与提示文本放在 `texts/<lang>/texts.json`。旧版 `PLUGIN.md` 清单不再被索引。

本仓维护的文档以英文无后缀文件（`README.md`）为默认入口，简体中文放同级 `.zh-CN.md` 文件并在顶部添加语言切换链接。

请勿提交密钥、用户存档或私人截图。PR 离线校验本地包与目录固件；维护者通过 `COVEL_DIR=<covel> pnpm check:covel` 使用目标 Covel 仓库校验每个示例插件。
