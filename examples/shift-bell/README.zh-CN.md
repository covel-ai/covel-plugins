# 时段提醒 -demo

[English](README.md) · **简体中文**

> **测试版，插件功能和配套演示随时可能更改。**

按世界时钟设置一次性或循环提醒，也可以直接等到指定时段。一次跨过多个时段也能收到提醒。

## 试一局

在 Covel 目录执行下列命令。授权前请核对代码和契约。

```sh
node cli/pack.ts install covel-ai/covel-plugins --subpath examples/shift-bell
node cli/pack.ts trust covel.shift-bell
node cli/play.ts --demo --new --world shift-bell --language zh-CN
```

在**日出前的六个小时**里，设置每两个时段给星盘上发条，再设置四个时段后接收镜片，只提醒一次。从午夜等到 05:00，同一张卡会汇总两次上发条和一次收镜片。下一次上发条仍在 06:00。

## 用在其他世界

启用 `official.time` 和本插件。只按世界时钟计时，制作、旅行等操作造成的时间跳跃也会算入。游戏关闭期间不会发出系统通知。最多同时保留 12 个不同名称的提醒，间隔为 1 至 90 个时段，可按原间隔重复。点面板上的取消即可移除。

等待会推进所有与时间相关的玩法。选择当前时段表示等到下一次同一时段。若世界自己控制时间，请把 `settings["covel.shift-bell"].allowWait` 设为 `false`，提醒仍然有效。

演示可离线游玩。插件不调用模型，建角、战斗等独占操作期间不能使用。
