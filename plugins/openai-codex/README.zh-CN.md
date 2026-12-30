# OpenAI Codex（`covel.openai-codex`）

[English](README.md) · **简体中文**

适用于 Covel `0.1+` 的官方**宿主供应商插件**，通过 OpenAI Codex Responses 后端（`https://chatgpt.com/backend-api/codex`）复用 **ChatGPT Plus / Pro / Team** 订阅额度。

## 安装与显式授权

1. 在 Covel **设置 → 安装资源包** 中填写 GitHub 地址：
   ```text
   covel-ai/covel-plugins#plugins/openai-codex
   ```
   或使用命令行安装：
   ```sh
   node cli/pack.ts install covel-ai/covel-plugins#plugins/openai-codex
   ```
2. 前往 **设置 → 权限**（或运行 `node cli/pack.ts trust covel.openai-codex`），审阅声明的宿主权限后确认授权：
   - **宿主运行环境（`scope: "host"`）**：运行于 QuickJS 沙箱外的 Node 宿主进程（仅限私有/自托管/桌面模式，`--public` 公开模式绝不加载）。
   - **密库存储（`secrets: true`）**：OAuth 访问令牌与一次性刷新令牌仅保存在独立的 `0600` 权限文件 `<dataDir>/plugin-secrets/covel.openai-codex.json`。
   - **网络白名单（`http`）**：仅允许 `POST https://auth.openai.com` 与 `GET/POST https://chatgpt.com`，并自动遵守 Covel 网络代理配置。
   - **本地回调（`loopback`）**：`http://localhost:1455/auth/callback` 用于浏览器 OAuth 自动捕获。

## 登录方式

授权后在 **设置 → 模型 → 供应商插件** 中登录：

1. **浏览器 OAuth 登录**：PKCE（`S256`）浏览器登录，自动监听 `http://localhost:1455/auth/callback`；端口占用或远程访问时可直接粘贴跳转后的回调 URL。
2. **设备码登录**：生成一次性验证码，前往 `https://auth.openai.com/codex/device` 输入后自动轮询完成授权。
3. **导入 `auth.json`**：粘贴或选择由 `codex login` 生成的 `~/.codex/auth.json`（仅含 API Key 的配置会被拒绝并提示）。

登录后点击**添加为服务商**，即可在任务模型中选用 `codex/gpt-6.2-sol`、`codex/gpt-6.3-astra` 等模型，并支持多账号默认切换、手动刷新、额度查询与 `429`/鉴权自动故障切换。

## 许可证

[MIT](LICENSE)
