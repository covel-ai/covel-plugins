# 插件目录的多语言维护

[English](localization.md) · **简体中文**

英文是默认首页（`README.md`），已发布的译文使用 `README.<locale>.md`（如 `README.zh-CN.md`）。每个首页顶部都链接到全部已发布语言和网页目录。

## 指南与示例 README

仓库指南与示例文档遵循英文优先约定：英文使用无后缀文件名，简体中文放在同目录的 `.zh-CN.md`（例如 `SECURITY.md` / `SECURITY.zh-CN.md`、`docs/publishing.md` / `docs/publishing.zh-CN.md`、`examples/<id>/README.md` / `examples/<id>/README.zh-CN.md`）。

在标题下方放置语言切换链接，英文在前：

```md
**English** · [简体中文](README.zh-CN.md)
```

中文文件写成 `[English](README.md) · **简体中文**`。保持标识符、契约名、命令和 JSON 字段名不变，并在行为调整时同步更新双语文档。

## 插件显示元数据与运行时文本

在 Covel `0.1+` 中，插件的目录显示翻译直接写在 `plugin.json` 的 `title` 与 `summary` 中（例如 `{ "en": "Story Note Example", "zh": "叙事便签示例" }`），玩家可见的运行时文本放在 `texts/<lang>/texts.json`，各语言需保持相同的 ICU 占位符。目录采集器会自动规范化短标签（`en` → `en-US`、`zh` → `zh-CN`），并从 `title`、`summary` 和 `texts/*/texts.json` 推导 `locales`。

## 添加首页语言

1. 复制 `README.md` 为 `README.<locale>.md`，翻译正文并保留一对 `<!-- languages:start -->` / `<!-- languages:end -->` 标记。
2. 在 `registry/locales.json` 中新增一条语言配置，填写 `locale`、原生 `label` 与对应 `readme` 文件名（英文保持第一条）。
3. 运行：

```sh
node scripts/registry.mjs
node scripts/registry.mjs --check
node --test scripts/registry.test.mjs
```

## 插件语言与文档语言独立

条目的 `locales` 字段表示插件自身支持的语言。新增仓库文档翻译不会改变插件运行时的语言支持。
