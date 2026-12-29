# 角色日程表

[English](README.md) · **简体中文**

神代澪早读时在教室上课，午休去图书馆看书，放学后到文学部部室排练。如果午休铃响时你们还在交谈，她会多留一个时段，和你道别。

命令行和网页的日程面板都会显示每个人当前的安排和下一站。插件在 QuickJS 沙箱里离线运行，不调用模型。

## 配置世界

在 Covel 目录下安装插件，查看代码后再授权。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath plugins/schedules
node cli/pack.ts trust covel.schedules
```

选中内置世界「遥风学园」（`haruka-academy`），在「自定义玩法与插件 → 扩展」中勾选「澪的校园日程」，或运行 `node cli/play.ts --demo --new --world haruka-academy --with schedules --language zh`。留在教室等到午休，放学后再去文学部部室找澪。想跳过旁白直接推进时间，可以安装[时段提醒](../../examples/shift-bell/README.zh-CN.md)，在「附加插件」中启用。

## 追加日程

[随包扩展](world.json)已提供[澪的日程](entries.zh.json)。想加上凛的日程，可以在资源包目录下把以下内容存为 `rin/world.json`，用中文开局时同时勾选两个扩展。

```json
{
  "title": { "zh": "凛的校园日程" },
  "extends": "haruka-academy",
  "plugins": ["covel.schedules"],
  "settings": {
    "covel.schedules": {
      "entries": [{
        "person": "asakura-rin",
        "stayWhileEngaged": false,
        "slots": [
          { "part": "早读", "place": "classroom-2b" },
          { "part": "社团活动", "place": "library" }
        ]
      }]
    }
  }
}
```

在自己的世界中启用 `official.time`、`covel.schedules` 和 `official.scene`。把日程插件排在场景插件前面，这样首次描述场景时就能算上刚到场的人。

## 日程规则

- 每人一份日程，最多 12 人，每人可设 1–64 个时段。`person` 填角色 ID 或唯一的显示名，`place` 填场景中的地点 ID 或完整显示名。多语言世界建议使用固定 ID，并按语言分别提供日程文件，让时段名称和活动说明与世界语言一致。
- `part` 须与时钟的时段名称完全一致。多条安排同时匹配时，取第一条。省略 `days` 表示每天都生效，也可填 1–7 的数字，每七天循环一次。游戏开始当天算第 1 天，示例中是周一。跨月时照常循环。
- 没有匹配时段就表示当前没有安排。插件只管理列入日程的角色。默认的 `stayWhileEngaged: true` 会把与玩家同场的人视作正在交谈。要让某人准时离开，可在该角色的条目里把它设为 `false`。
- 道别最多持续到下次时钟推进。换地点或跨过午夜时，即使一次跳过多天，也会立即按新日程调整在场人物。场景已有的缺席限制仍然有效，日程表里列出的人有可能无法到场。

## 契约与存档

插件调用 `time@1/now`、`scene@1/current` 和 `scene@1/cast`，通过 `changes@1` 监听 `elapsed` 和 `place`，通过 `facts@1` 提供与当前场景有关的提示，并用 `view@1` 显示只读日程卡。没有日程、时钟或当前地点时，插件不执行调度。玩家无需设置。

重新启用时，日程卡会立即显示当前安排。下次调用 `facts@1/tell`、推进时间或换地点时，插件会按当下的时刻同步在场人物，跳过的时段不会补演。撤销或恢复存档会一并还原尚未结束的道别。
