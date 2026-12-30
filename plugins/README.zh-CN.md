# 官方插件目录（`plugins/`）

[English](README.md) · **简体中文**

从 Covel `0.1.0-rc1` 起，外部插件统一运行在零网络的 QuickJS 沙箱（`plugin.json` + `index.ts`）中，而图像生成（`image@1`）、语音合成（`speech@1`）与语音转写（`transcribe@1`）已内置到主仓核心的 `official.media-models`。

因此，早期版本中的三个旧媒体插件已从本目录移除：

- `dashscope-image-gen` — 已由内置 `official.media-models` 替代
- `openai-image-gen` — 已由内置 `official.media-models` 替代
- `mimo-tts` — 已由内置 `official.media-models`（`speech@1`）替代

## 宿主供应商插件

宿主供应商插件在 `plugin.json` 中声明 `"scope": "host"`，仅在私有模式下经用户在「设置 → 权限」（或 `node cli/pack.ts trust <id>`）显式授权后，于 QuickJS 沙箱外的 Node 环境中运行。

| 插件 | ID | 能力说明 |
| --- | --- | --- |
| [OpenAI Codex](openai-codex/README.zh-CN.md) | `covel.openai-codex` | 通过浏览器 OAuth（PKCE + 本地回调 + 手动粘贴回退）、设备码或导入 `~/.codex/auth.json` 复用 ChatGPT Plus / Pro / Team 订阅，支持多账号切换与额度查询。 |

## 搭配内置世界试玩

按下表链接中的说明安装插件，在「权限」中核对并授权。选好世界后，在开局准备页（Getting Ready）展开「自定义玩法与插件」，保留世界默认的玩法组合，按下表选好扩展或战斗系统后开始新局。

| 世界 | 插件 | 开局选择 |
| --- | --- | --- |
| 雾港（`mistport`） | [行旅地图](atlas/README.zh-CN.md) · `covel.atlas` | 在「扩展」中选「雾港潮汐路线」。退潮时从栈桥前往闸门，枯潮时就能下到遗迹。 |
| 遥风学园（`haruka-academy`） | [角色日程表](schedules/README.zh-CN.md) · `covel.schedules` | 在「扩展」中选「澪的校园日程」。留在教室等到午休，澪会多留一个时段向你道别。 |
| 提灯冢（`lantern-barrow`） | [剑与节拍](combat-card/README.zh-CN.md) · `covel.combat-card` | 在「战斗系统」中选「剑与节拍」，替换 `official.combat-dnd`。试试先招架再反击。 |

前两个插件包都附带世界扩展，选中扩展就会启用插件并载入路线或日程。只勾选「附加插件」里的插件，列表仍是空的。日常赶路、日程调度和出牌都在本地完成。选择含旁白的路线或战斗结束后交还叙述者时，可能会调用你配置的模型。

### 离线试玩验证

在两个仓库都装好依赖后，在插件仓库运行 `COVEL_DIR=../covel pnpm test:showcase`。如果主仓不在相邻目录，请调整 `COVEL_DIR`。测试用固定回答和内存存档，在 QuickJS 中跑完雾港的 12 段行程、两天校园日程和一场固定种子的卡牌决斗，无需 API 密钥，也不会产生调用费用。

## 创作示例

当前适配 Covel `0.1+` 的可运行示例见 [`examples/`](../examples/)：

| 示例 | 插件 ID | 演示重点 |
| --- | --- | --- |
| [随行工坊](../examples/field-workshop/README.zh-CN.md) | `covel.field-workshop` | 先看缺料和预留量，再用一个时段把余料做成装备或补给。配方可以限定制作地点。 |
| [物资预留](../examples/supply-guard/README.zh-CN.md) | `covel.supply-guard` | 为下一趟差事预留物资，背包一有变动就能看到缺口。随行工坊会避开预留的那一份。 |
| [整套换装](../examples/loadout-rack/README.zh-CN.md) | `covel.loadout-rack` | 保存三套装备，对照效果后整套切换。缺少任何一件，都保留当前穿戴。 |
| [限时委托板](../examples/courier-board/README.zh-CN.md) | `covel.courier-board` | 接下委托，在期限前找到收件人并交付背包里的货物。履约能获得报酬、建立人脉并解锁后续差事。 |
| [时段提醒](../examples/shift-bell/README.zh-CN.md) | `covel.shift-bell` | 按世界时钟设置一次性或循环提醒，也可以直接等到指定时段。一次跨过多个时段也能收到提醒。 |
