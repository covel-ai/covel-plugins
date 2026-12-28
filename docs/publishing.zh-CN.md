# 插件发布契约

[English](publishing.md) · **简体中文**

每个适配 Covel `0.1+` 的插件包都必须在根目录提供 `plugin.json` 和 `index.ts`。旧版 `PLUGIN.md` 清单不再被目录索引或打包下载。

## 必需文件与字段

- **`plugin.json`**（JSON 对象，不超过 256 KiB）：
  - `id`：带命名空间的插件标识，匹配 `/^[a-z0-9-]+\.[a-z0-9-]+$/`（禁止使用 `official.*` 前缀）。
  - `title` 与 `summary`：非空多语言映射表（如 `{ "en": "...", "zh": "..." }`）。
  - `uses`：可选字符串数组，列出插件调用的所有版本化契约名（匹配 `/^[a-z][a-z0-9-]*@\d+$/`，必须与 `definePlugin({ uses })` 保持一致）。
  - `version`：合法 SemVer 版本号（如 `"1.0.0"`）。
  - `covel`：合法 SemVer 兼容范围（如 `">=0.1.0-0"`）。
  - `license`：SPDX 许可证标识（如 `"MIT"`）。
  - 可选目录字段：`category`（`narrative`、`gameplay`、`world`、`media`、`tools`、`authoring`、`other`）、`tags[]`、`author`。
- **`index.ts`**：默认导出 `definePlugin({ id, ... })` 游戏插件。仅允许导入 `#kernel`、`#contracts/*`、`zod` 及本包内的相对模块，禁止 Node API、文件系统或网络访问。
- **`texts/<lang>/texts.json`**：多语言界面与提示文本，各语言间保持一致的 ICU 占位符（`texts/en/texts.json` 为回退语言）。
- **可选主题配对**：如包含 `theme.json`，同目录必须同时提供 `theme.css`。
- **可选 `package.json`**：非必需可省略；如保留，必须声明 `"type": "module"` 且不得包含 `dependencies`、`optionalDependencies` 或 `peerDependencies`。
- **可选 `world.json`**：最小演示世界配置，便于通过 `node cli/pack.ts check <dir>` 验证开场与单回合运行。

## 沙箱与归档限制

- 插件代码模块与 `texts/` 文件总大小不得超过 **1,000,000 字节**（与 Covel QuickJS 沙箱快照上限一致）。
- 源码归档上限为压缩 **20 MiB**、解压 **25 MiB**、单文件 **10 MiB**、文件数 **500**；拒绝符号链接、路径逃逸、嵌套 `plugin.json` 及大小写冲突路径。
- Covel 将授权绑定到全部源码、`texts/` 与 `uses` 契约清单的 SHA-256 摘要；任意改动都需要玩家重新同意。

## 校验

发布前使用目标版本的 Covel 仓库校验：

```sh
COVEL_DIR=/path/to/covel pnpm check:covel
```

该脚本会在临时 `--games` 数据库中授予测试信任并在 QuickJS 沙箱中执行 `node cli/pack.ts check <dir>`。

## 官方示例维护

`examples/` 中的官方示例统一包含 `plugin.json`、`index.ts`、`texts/{en,zh}/texts.json`、`world.json`、`LICENSE`（MIT）以及中英文 `README.md` / `README.zh-CN.md`。契约、设置或命令变更时请同步更新双语文档。

## 自动目录发现

在公开仓库 Topics 添加 `covel-plugin` 或 `covel-plugins`，采集器会自动读取 `plugin.json` + `index.ts` 并输出 `key`、`github` 与 `ref` 字段，供 Covel `0.1+` 通过在线目录 API（`https://api.covel.cc/v1/catalog?kind=plugins&status=indexed&limit=100`）、自托管 `catalog.json` 或 GitHub 子目录安装。下架规则、版本账本与 Cloudflare 部署说明见[目录运维](catalog.zh-CN.md)。
