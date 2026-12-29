# 穿书罗盘

[English](README.md) · **简体中文**

穿进书里，看看自己的选择怎样改变故事。罗盘显示当前章节，默认隐藏原著剧情，并保留最近 12 条改动记录。

## 开始游玩

请使用支持 `import-book` 和 `narration@1` 的 Covel 版本。授权前请先审阅插件代码和权限。在 Covel 仓库中执行以下命令，导入一本你有权使用的书。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/book-transmigrate
node cli/pack.ts trust covel.book-transmigrate
node cli/pack.ts import-book ./island.epub --id island --transmigrate
node cli/play.ts --new --world island --demo
```

导入器也支持 UTF-8 编码的 TXT 和 Markdown。每章只保留短摘录，默认导入前 24 章，最多可用 `--chapters 60` 导入前 60 章。自行指定 `--packs` 和 `--games` 时，各步请使用相同路径。

1. 选择**查看原著剧情**，阅读当前章的梗概。可随时重新隐藏，罗盘会分别记住每一章的显示状态。
2. 选择**下一章**，只翻动罗盘，不续写场景。在**蝴蝶效应**中记下改动，例如「我赶在暴风雨前修好了船身」。
3. 选好章节后，点击**跳到所选章节**。默认采用**静默定位**，不调用模型。有叙述者时，也可以选择**用旁白开启场景**来续写故事。演示模式以外可能调用付费模型。撤销时会一起撤回跳章和旁白。

跳章会改变罗盘指向和叙述者关注的章节，保留当前场景和已有的任务进度。

## 配置世界

在 `world.json` 的 `plugins` 中加入 `covel.book-transmigrate`，将下列对象填入 `settings["covel.book-transmigrate"]`。

```json
{
  "bookTitle": "海岛",
  "chapters": [
    { "id": "pier", "title": "码头", "summary": "渡船沉了。", "keyEvents": ["暴风雨来袭。"] },
    { "id": "beacon", "title": "灯塔", "summary": "灯光熄灭。", "spoiler": "守塔人带走了灯。" }
  ]
}
```

按阅读顺序填写 1 至 60 章。每章的 ID 必须唯一，最长 64 个字符。书名和章名各限 160 个字符。梗概和可选的剧透各限 600 个字符。每章还可填写最多 5 条关键事件，每条限 240 个字符。玩家每次可记录最多 240 个字符的变化。

玩家契约 `book-transmigrate@1` 的 `peek(null)`、`advance(null)` 和 `diverge({note})` 均不调用模型。记录变化的表单会附上 `at`，以免把旧表单的内容记到别的章节。选章表单调用 `jump({id, mode})`，其中 `mode` 可选 `"silent"` 或 `"narrate"`。直接调用 `jump({id})` 会在有叙述者时请求 `narration@1/continue` 续写。也可以传入 `narrate: false` 静默跳章。切换章节会保留时钟和物品。

插件只声明 `narration@1` 这一项依赖，在 QuickJS 沙箱内运行，无法联网。罗盘隐藏剧透时，`facts@1/tell` 仍会向叙述者提供本章原著梗概和你的改动。旁白结束后，`after@1` 会清除本次场景请求。配置的模型可能看到这些上下文，存档也包含章节设置。

在插件仓库中运行 `COVEL_DIR=/path/to/covel pnpm test:book-transmigrate`，即可在 QuickJS 沙箱内用离线模型验证 60 章书籍的导入、跳章、撤销和存档恢复。
