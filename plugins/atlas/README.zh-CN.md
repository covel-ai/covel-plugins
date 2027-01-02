# 行旅地图

[English](README.md) · **简体中文**

按耗时、出发时段和随身物品选择路线。地图会标明路线受阻的原因，以及已发现的地点中有多少去过。日常赶路不调用模型。选择标有「含旁白」的路线后，抵达时可能会调用付费模型续写一段故事。

## 在命令行试玩

请使用包含 `#contracts/narration` 的 Covel 版本。在 Covel 仓库中安装插件，授权前先核对代码和所申请的权限。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/atlas
node cli/pack.ts trust covel.atlas
```

选中内置世界「雾港」（`mistport`），在「自定义玩法与插件 → 扩展」中勾选「雾港潮汐路线」，或运行 `node cli/play.ts --demo --new --world mistport --with atlas --language zh`。创建角色后直接去封潮关，抵达时正逢枯潮，通往遗迹的路就开了。去过无声栈后，地图上还会出现另一条通往钟塔的路。

[随包扩展](world.json)会添加 `places` 和 `routes`。其他声明了 `"extends": "mistport"` 的扩展可以继续追加地点坐标和路线，记得使用新的 ID。

## 试玩独立世界

在资源包目录（默认为 `~/.covel/packs`）下新建 `last-boat` 文件夹，将下面的示例存为其中的 `world.json`。这个世界使用固定开场，去码头有两条路。

```json
{
  "title": { "zh": "末班船" },
  "main": "official.narrator",
  "plugins": ["official.narrator", "official.scene", "official.time", "covel.atlas", "official.items", "official.plot"],
  "settings": {
    "official.narrator": { "openings": [{ "id": "start", "text": "最迟得在入夜时赶到码头。" }] },
    "official.scene": { "places": [{ "id": "yard", "name": "院子" }, { "id": "pier", "name": "码头" }] },
    "official.time": { "clock": { "parts": ["清晨", "正午", "黄昏", "入夜"] } },
    "official.items": { "start": [{ "id": "pass", "name": "通行证" }] },
    "official.plot": { "points": [
      { "id": "boat", "quest": "末班船", "goal": "最迟入夜时抵达码头", "if": { "place": ["pier"] }, "deadline": { "if": { "elapsed": { "min": 4 } } } }
    ] },
    "covel.atlas": { "routes": [
      { "id": "bridge", "name": "过桥去码头", "from": "yard", "to": "pier", "parts": 3, "openParts": ["清晨"], "needsItem": "pass" },
      { "id": "ferry", "name": "乘渡船去码头", "from": "yard", "to": "pier", "parts": 4 },
      { "id": "road", "name": "沿大路返回院子", "from": "pier", "to": "yard", "parts": 1, "if": { "elapsed": { "min": 3 } }, "hazard": "一头狼堵住了院门。" }
    ] }
  }
}
```

运行 `node cli/play.ts --demo --new --world last-boat --language zh-CN`，输入过桥路线的编号，再沿大路返回，就会遇到那头狼。用 `/time` 查看时间。输入一次 `/undo` 会一并撤销返程和旁白，再撤销一次就可以试试较慢的渡船。

**先推进时间，再切换地点。** 时钟跳到抵达时刻时，剧情插件会先在出发地结算过期条件。若允许在第 3 个时段结束时抵达，就把过期条件设为 `elapsed >= 4`。过桥耗时 3 个时段，刚好赶上。乘渡船耗时 4 个时段，会错过末班船。如果移动失败，时钟和剧情变化也会一并回滚。

## 在自己的世界里配置

- 启用 `scene@1` 和 `time@1`。当前位置和在场角色由场景插件管理。地图通过 `changes@1` 的地点变更通知记录足迹。去过的地点及其所有直达目的地都算已发现，即使路线暂时受阻。
- 可以在 `routes` 旁添加 `"places": [{"id":"yard","x":10,"y":70,"name":"院子"},{"id":"pier","x":90,"y":20}]`。最多为 40 个不同地点设置 0 到 100 的百分比坐标，可选填名称。地图只显示已发现的地点。点击目的地会选择第一条可走的路线。通往同一地点的其他路线和没有坐标的路线仍以按钮形式列在地图下方。省略 `places` 时只显示普通按钮。
- `routes` 最多配置 100 条单向路线。每条路线的 `id` 必须唯一，`from` 和 `to` 分别填两个不同的场景地点 ID，`parts` 为 1 到 1,000 个时段。用 `name` 区分同一目的地的不同走法，省略时显示 `to`。插件没有玩家设置。
- `openParts` 列出允许出发的时段，名称须与时钟一致。`needsItem` 填 `items@1` 中的物品 ID，只检查是否携带，不消耗物品。没有背包插件时，这条路无法通行。出发时，`values@1` 提供的数值或阶段必须满足全部 `if` 条件。可用 `{"part":["清晨"]}` 指定允许的字符串，或用 `{"elapsed":{"max":2}}` 限定数值范围，包含边界。缺失的值无法满足条件。此权限可以读取隐藏数值。
- 可选的 `unless` 在全部条件成立时禁止通行。`revealIf` 仅在全部条件满足时显示路线、地图连线及由此发现的地点。缺少条件值时，`unless` 不生效，`revealIf` 则隐藏路线。例如启用[派系时钟](../factions/README.zh-CN.md)后，议会落闸会封住褪水阶，盐牙会打开暗舱后才会出现绕行路线。
- 面板通过 `view@1` 显示。玩家操作 `atlas@1/travel` 接收 `{ id, at }`，重新检查出发地、已过时段数、通行条件和 `activity@1` 活动锁。地图只约束从这里发起的旅行。
- `hazard` 是每次经过都会触发的遭遇文本，玩家可以直接看到。平安抵达也想要旁白时，设置 `narrate: true`。有插件提供 `narration@1` 时，地图会调用 `continue(null)`，由叙述者在下一步读取 `facts@1` 续写。中途停止会保留已完成的行程和待讲述的遭遇，续写成功后由 `after@1` 清除。没有提供方时，显示抵达消息就算处理完毕。

在插件仓库中运行 `COVEL_DIR=/path/to/covel node --test scripts/atlas-quickjs.mjs`，即可用沙箱和离线模型验证旅行流程。
