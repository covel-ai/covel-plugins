# openai-image-gen

[English](README.md) · **简体中文**

OpenAI Images API 图像生成插件。生成走框架统一的 `ctx.images.generate()` 管线——插件只负责拼 prompt 和把返回的 `MediaRef[]` 落进画廊，HTTP 调用、SSRF 守卫、响应解析、幂等去重全部由框架处理。默认模型是 `gpt-image-2`；只有实现标准 OpenAI Images 请求和响应形状的第三方服务才能复用当前 `openai-images` wire。

**全部凭据走 `~/.covel/llm.toml`**，与 dashscope-image-gen 同构——加新供应商只改一个 `[covel.<slot>]` 块，不动插件代码。

## 安装与授权

这是官方维护的社区插件，适配 Covel `0.0.54` 开发契约（`PLUGIN.md` 里的 `covel: ">=0.0.54"`；范围之外的宿主不加载它），不再随主仓内置分发。在 **设置 → 插件 → 安装与管理** 输入：

```text
https://github.com/covel-ai/covel-plugins/tree/main/plugins/openai-image-gen
```

解析与下载使用 Covel 设置中的网络代理。确认来源和服务端代码风险后安装，重启后端，再在会话中启用并授权。官方维护不免除社区代码授权；模型调用可能产生费用。包内 JavaScript 可直接运行，无需安装依赖或构建。

从内置版本迁移时，插件 ID、runtime ID 和设置键保持不变；已有会话需安装后重新授权。迁移不会主动删除存档、配置或媒体，不会自动把旧的内置信任转成社区授权。

## 包结构

```text
openai-image-gen/
├── PLUGIN.md                       # 版本、covel 范围、工具、media.image-flow@1、设置、UI
├── locales/zh.yaml                 # 中文标签与界面文字（locales/lock.json 记录对应的英文原文）
├── server/index.js                 # entry：注册两个提交工具和 image-flow 扩展
├── tools/submit-image-prompt.js
├── lib/covel-helpers.js            # 随包的 SDK 辅助函数（图像生成、proposal、工具结果）
└── runtimes/
    ├── prompt-generator/           # agent：RUNTIME.md（英文）、RUNTIME.zh.md、ui/
    └── image-generator/            # function：RUNTIME.md、handler.js、ui/
```

0.1.0 版把插件迁到 Covel 0.0.50 格式：runtime 改为 `runtimes/<id>/RUNTIME.md` 并使用分组字段；设置和 UI spec 只在根 `contributes` 声明一次；标签和界面文字写英文，中文译文放在 `locales/zh.yaml`；提示词正文以英文为准，简体中文变体在 `RUNTIME.zh.md`。插件、runtime、工具和设置的 ID 都不变。更新已安装的副本后，重启后端，并像新安装一样在会话中授权。

0.2.1 版修复了首张图片生成后仍显示等待中的问题。生成进度可在任务面板查看，画廊只保存每张图片的最终结果。已有记录不受影响。

0.2.0 版按 Covel 0.0.54 契约编写：`prompt-generator` 通过宿主的 `submit-output` 工具结束（先调用提交工具，再用 `{}` 调用 `submit-output`），不再带私有输出 schema；两个 runtime 都用 `schedule.background: true`；画廊和任务面板改用通用的 `MediaGallery`、`JobList` 组件。插件、runtime、工具和设置 ID，`prompts`、`images` 命名空间以及已存的画廊记录都不变。Covel 0.0.53 及更早版本不会加载此版本。

## 与 dashscope-image-gen 的差异

| 维度       | openai-image-gen                                               | dashscope-image-gen                                     |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| 默认模型   | `gpt-image-2`                                                  | `wan2.7-image-pro`                                      |
| 尺寸格式   | `1024x1024`（小写 x）                                          | `1024*1024`（星号）                                     |
| 事件 topic | `openai-image.generate.requested`                              | `image.generate.requested`                              |
| 凭据来源   | `~/.covel/llm.toml` 的 `[covel.<slot>]`（默认 `openai-image`） | `~/.covel/llm.toml` 的 `[covel.<slot>]`（默认 `image`） |

两个插件可以同时安装，但一个会话只用其中一个：两者都提供单提供者扩展点 `media.image-flow@1`（宿主通过它找到插画流程，用于自己的生图按钮），会话解析器每个会话只接受一个插画流程。两者的事件 topic 和画廊本来也各自独立（`pluginData` 按 `pluginId` 隔离）。两者的 wire 都由框架的 image-wire 注册表处理，插件本身没有任何 HTTP / SDK 依赖。

所选 `modelPresetId` 用途不存在或不是图像模型时，`image-generator` 在写画廊记录、发请求之前返回 `skipped`。

## 配置 llm.toml + keys.env

### `~/.covel/llm.toml`

加一个 slot：

```toml
[covel.openai-image]
provider = "openai"
model    = "gpt-image-2"
baseUrl  = "https://api.openai.com/v1"      # Change for a third-party service
apiKey   = "${env:OPENAI_API_KEY}"           # Change the environment variable for that service
protocol = "openai-chat-v1"
tag      = "image"
output   = ["image"]
```

`tag = "image"` 是关键——框架靠它把 `modelPresetId` 解析到 image wire。默认 wire 是 `openai-images`，无需额外声明；如果第三方响应体不是标准 OpenAI Images 形状，在 slot 里加 `providerRequestMetadata.imageWire = "<其他已注册的 wire id>"`。

### `~/.covel/keys.env`

```text
OPENAI_API_KEY=sk-xxx
```

第三方 key + baseUrl **必须同时**给——两行同时改。

### 为两个图像插件配置用途

```toml
[covel.image]                              # DashScope wan2.7
provider = "dashscope"
model    = "wan2.7-image-pro"
baseUrl  = "https://dashscope.aliyuncs.com"
apiKey   = "${env:DASHSCOPE_API_KEY}"
protocol = "openai-chat-v1"
tag      = "image"
output   = ["image"]

[covel.openai-image]                       # OpenAI / third-party GPT-Image
provider = "openai"
model    = "gpt-image-2"
baseUrl  = "https://api.openai.com/v1"
apiKey   = "${env:OPENAI_API_KEY}"
protocol = "openai-chat-v1"
tag      = "image"
output   = ["image"]
```

dashscope-image-gen 默认 `modelPresetId = "image"` → wan2.7；openai-image-gen 默认 `modelPresetId = "openai-image"` → gpt-image-2。每个会话选择其中一个插件，右侧面板显示它的「生成」按钮和画廊。

## 组成

| Runtime                             | 类型                  | 触发                                    | 职责                                                                                                                                                                                                                                    |
| ----------------------------------- | --------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai-image-gen/prompt-generator` | agent (background)    | manual                                  | 后台读取最近 prompt 历史，按 `composition` × `promptMode` 组合写出图像 prompt，并调用对应提交工具统一留档、发出固定事件、唤醒下游；agent 随后用 `{}` 调用 `submit-output` 结束。`media.image-flow@1` 的入口 runtime                                                                  |
| `openai-image-gen/image-generator`  | function (background) | event:`openai-image.generate.requested` | 调用 `ctx.images.generate()`（框架选 wire、发请求、落 MediaStore、按 promptHash 去重）→ 拿到 `MediaRef[]` 后写索引记录（含 `ref`）进 `images` 命名空间，每张图返回一条 `assetGenerations[]` effect。`media.image-flow@1` 的资产 runtime |

## 设置

所有设置只在根 `PLUGIN.md`（`contributes.settings`）声明一次，两个 runtime 都从 `ctx.userSettings` 读取。prompt-generator 使用（与 dashscope 同构，便于熟悉的玩家无缝切换）：

| Key                | 类型   | 默认          | 说明                                                      |
| ------------------ | ------ | ------------- | --------------------------------------------------------- |
| `composition`      | select | `comic-strip` | `single-scene` 单一时刻；`comic-strip` 整页多格漫画时间线 |
| `comicPanels`      | select | `auto`        | 仅 `comic-strip` 生效；`auto` 让模型自定 2-6 格           |
| `comicLayoutStyle` | select | `dynamic`     | `strict-grid` / `dynamic` / `splash-led`                  |
| `promptMode`       | select | `text`        | `text` 自然语言 / `image-json` 结构化 JSON                |

image-generator 使用：

| Key             | 类型   | 默认           | 说明                                                                                                                           |
| --------------- | ------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `modelPresetId` | slot   | `openai-image` | 对应 `~/.covel/llm.toml` 里的 `[covel.<slot>]` 名字，UI 渲染成已配置槽的选择器。换第三方 / 换模型 = 加一个新 slot 然后改这个值 |
| `imageSize`     | text   | `1024x1024`    | OpenAI Images API size 参数（小写 x）                                                                                          |
| `n`             | number | `1`            | 一次生成几张图                                                                                                                 |
| `quality`       | text   | `low`          | GPT Image 可填 `low` / `medium` / `high` / `auto`                                                                              |
| `style`         | text   | _(空)_         | 可选；没有独立的 wire 参数，会拼进 prompt 文案末尾（`<prompt>, style: <style>`）                                               |

> **画质保证**：4K / ultra detailed / masterpiece 等关键词写在 prompt-generator 的提示词（`RUNTIME.md` / `RUNTIME.zh.md`）里，模型在每条 prompt 末尾或 `quality` 字段强制带上。漫画模式额外追加 `crisp ink lines, clean panel borders, professional manga / comic page composition`。

### 废弃字段

统一图像管线上线前，`image-generator` 曾提供 `model`（per-call 模型覆盖）、`maxRetries`（失败重试次数）、`extraProviderOptions`（透传额外 JSON 参数）三个设置。现已不再声明：

- **`model`**：框架的 `ctx.images.generate()` 只接受 `presetId`，不再接受 per-call 模型覆盖——想换模型，加一个新 `[covel.<slot>]` 再切 `modelPresetId`。
- **`maxRetries`**：迁移前就是死字段（handler 从未真正实现过重试逻辑），移除是诚实化，不是功能回归。
- **`extraProviderOptions`**：不再有插件侧透传路径。改在 llm.toml 的 slot 里配置**静态**的 `providerRequestMetadata`（对所有走该 slot 的请求生效，不是 per-call）：

```toml
[covel.openai-image]
provider = "openai"
model    = "gpt-image-2"
baseUrl  = "https://api.openai.com/v1"
apiKey   = "${env:OPENAI_API_KEY}"
protocol = "openai-chat-v1"
tag      = "image"
output   = ["image"]

[covel.openai-image.providerRequestMetadata]
# Provider-specific extra fields merged into the wire request body
moderation = "low"
```

## 测试

```bash
# Mock mode: verify tool submission and fixed events without real API calls.
# The mock harness has no image model, so image-generator returns
# skipped (image model unavailable); this is expected, not a regression.
# Unit tests: pnpm exec vitest run plugins/openai-image-gen/tests
pnpm --dir "$COVEL_REPO" test:runtime -- openai-image-gen --plugins-dir "$PWD/plugins" --pretty

# Live mode: requires OPENAI_API_KEY in keys.env and an openai-image slot in llm.toml.
# Generates real images in tests/tmp/ and may incur model costs.
pnpm --dir "$COVEL_REPO" test:runtime -- openai-image-gen --plugins-dir "$PWD/plugins" --mode live --pretty
```

## 第三方供应商

当前 `openai-images` wire 固定调用 `POST /images/generations`，并解析 `data[].b64_json` / `data[].url`。以下两个供应商的官方文档明确提供该兼容接口：

- **Together AI**: `baseUrl=https://api.together.xyz/v1`，`model=black-forest-labs/FLUX.1-schnell`。不要使用已下线的 `black-forest-labs/FLUX.1-schnell-Free`。参见 [Together Images API](https://docs.together.ai/reference/post-images-generations) 和 [Together 模型下线记录](https://docs.together.ai/docs/deprecations)。
- **DeepInfra**: `baseUrl=https://api.deepinfra.com/v1/openai`，`model=black-forest-labs/FLUX-1-schnell`。参见 [DeepInfra Image Generation API](https://docs.deepinfra.com/apis/image-generation)。

Fireworks 当前使用模型 workflow 端点且响应形状不同，fal.ai 当前官方接口是 `fal.run`/队列协议；两者都不能配成当前 `openai-images` wire。除非框架后续注册对应专用 wire，不要把它们的 Base URL 填入本插件示例。

## 注意事项

- `gpt-image-2` 是 OpenAI 默认模型。使用第三方服务时，必须改成该服务实际提供的模型 ID。`gpt-image-1` 已弃用，`dall-e-3` 已从 API 移除，不再作为可用备选；参见 [OpenAI GPT Image 2](https://developers.openai.com/api/docs/models/gpt-image-2)。
- SSRF 守卫、baseUrl 校验、重试都由框架的 `ctx.images.generate()` 统一处理，插件不再自己做这些检查
- 画廊 UI 接 `images` 命名空间；`ctx.images.generate()` 已经把字节落进 MediaStore 并返回 `MediaRef[]`，handler 只需把 `ref` 写进 `images.<imageId>` 记录；多图请求的第一张写入 `images.<imageId>`，其余写入 `images.<imageId>-2`、`images.<imageId>-3`……；每张图同时作为 `assetGenerations[]` effect 返回，其 `meta.prompt` 是之后回合里写故事的模型在图片位置读到的说明，SSE `plugin-data.changed` 自动刷新；前端用 `<Media src={ref}>` 组件解析
- **凭据流向**：插件**不**持久化 apiKey/baseUrl 在 settings.json；`ctx.images.generate()` 内部通过 `modelPresetId` 从框架解析 slot，与 dashscope-image-gen 完全同模式
- 本插件不引入第三方 HTTP SDK；依赖由 Covel 根 workspace 统一安装。

运行 `test:runtime` 前，将 `COVEL_REPO` 设为 Covel 主仓路径；该命令属于主仓工具，在本仓根目录执行上述命令。安装插件本身不需要此工具。单元测试在本仓执行 `pnpm install --frozen-lockfile` 后运行。

## 数据、网络与许可

只向本插件声明的 namespace 写入业务数据；图像或音频通过框架 MediaStore 保存，模型调用沿用宿主已配置的用途和凭据。日志与错误可能包含提示词或供应商错误内容，请勿公开私人会话日志。源码采用 [MIT](LICENSE)。

## 社区插件的图片下载权限

框架调用模型后，如果结果为 URL，下载图片仍受该 runtime 的 `permissions.http` 限制；返回 base64/bytes 的模型不经过远程图片下载。不要通过提高信任等级或绕过 SSRF 检查解决下载失败。

使用返回 URL 的兼容服务或其他区域时，确认其官方文档中的图片域名，在安装目录的 `runtimes/image-generator/RUNTIME.md` 声明准确的 HTTPS origin 和 GET 方法，然后重启并重新授权。重定向链中的每个 origin 都需声明，不能填通配符或完整签名 URL。例如：

```yaml
permissions:
  http:
    - origin: https://images.example.com
      methods: [GET]
```

默认按 GPT Image 返回图像字节的方式工作；第三方兼容服务若仅返回 URL，需要上述下载域名声明，否则画廊会显示 `http permission denied`。
