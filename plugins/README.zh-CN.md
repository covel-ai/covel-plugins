# 官方插件目录（`plugins/`）

[English](README.md) · **简体中文**

从 Covel `0.1.0-rc1` 起，外部插件统一运行在零网络的 QuickJS 沙箱（`plugin.json` + `index.ts`）中，而图像生成（`image@1`）、语音合成（`speech@1`）与语音转写（`transcribe@1`）已内置到主仓核心的 `official.media-models`。

因此，早期版本中依赖宿主 Node 环境与网络请求的四个旧插件已从本目录移除：

- `dashscope-image-gen` — 已由内置 `official.media-models` 替代
- `openai-image-gen` — 已由内置 `official.media-models` 替代
- `mimo-tts` — 已由内置 `official.media-models`（`speech@1`）替代
- `openai-codex` — 模型认证与传输已统一由 Covel 宿主模型配置管理

后续官方维护的可选纯逻辑玩法或主题插件将按 `plugin.json` + `index.ts` 沙箱格式放入本目录。

当前适配 Covel `0.1+` 的可运行示例见 [`examples/`](../examples/)：

| 示例 | 插件 ID | 演示重点 |
| --- | --- | --- |
| [叙事便签](../examples/story-note/README.zh-CN.md) | `covel.story-note` | 最小 `facts@1` 插件、多语言 `texts/` 与玩家可编辑设置 |
| [记录工作台](../examples/notes-workbench/README.zh-CN.md) | `covel.notes-workbench` | `view@1` 表单与卡片、`appendOnly` 状态与 `every(note-format@1)` 契约发现 |
| [笔记清理](../examples/note-format-clean/README.zh-CN.md) | `covel.note-format-clean` | 自定义契约（`note-format@1`）提供者：清理空白与空行 |
| [笔记大纲](../examples/note-format-outline/README.zh-CN.md) | `covel.note-format-outline` | 自定义契约（`note-format@1`）提供者：整理项目符号列表 |
| [选项推荐](../examples/jev-choice-demo/README.zh-CN.md) | `covel.jev-choice-demo` | `after@1` 回合钩子 + `agent@1/judge` 语义评估 + `view@1` 推荐卡片 |
