# 物理随手解

移动端网页应用。上传题图或输入文字，核对条件后查看解题步骤和场景。当前支持 25 类题，具体范围见[共享接口](shared/README.md)。

使用 Node.js 22.18 或更新版本。在项目根目录安装并启动：

```powershell
npm.cmd --prefix physics-core install --no-package-lock
npm.cmd --prefix physics-core run build
npm.cmd --prefix solver ci
npm.cmd --prefix backend ci
npm.cmd --prefix web ci
npm.cmd --prefix web run build
node --env-file-if-exists=.env server.ts
```

在浏览器打开 `http://127.0.0.1:4174`。可用 `HOST` 和 `PORT` 环境变量修改监听地址与端口。手机上验证 PWA 安装和离线访问时，请使用 HTTPS 提供服务。

首页的「试试轻杆分裂题」可演示从最高点下摆、脱杆、触地、反弹和分裂。核对页的数值可留空。结果页展示精确公式、下摆侧视图和分裂俯视图，点击步骤可切换并标出相关曲线。「恢复原题」会恢复未填的量。见[推导与手算验收](solver/design/rod-release-composite.md)。

## AI 识题配置

将 `.env.example` 复制为项目根目录的 `.env`，填写：

| 配置 | 内容 |
| --- | --- |
| `PHYSICAL_AI_BASE_URL` | 服务商的兼容 API 根地址，通常以 `/v1` 结尾。也接受完整 `/chat/completions` 地址。远程地址使用 HTTPS，本机服务可使用 HTTP。 |
| `PHYSICAL_AI_MODEL` | 服务商提供的支持图片输入的模型标识。 |
| `PHYSICAL_AI_API_KEY` | 服务商的密钥。该文件由 Git 忽略，密钥只在服务端读取。 |

修改后用 `node --env-file-if-exists=.env server.ts` 重启。手机页面选择 **AI 识题** 后上传照片，服务会向配置的服务商发送图片，通过 OpenAI 兼容的 Chat Completions 接口转写题干，再走当前题型判断与核对流程。选择 **本地 OCR** 时，照片只在本机处理。两种模式共用现有求解范围。

AI 识题面向本地或受信任的测试网络。连接到此服务的人可以使用已配置的 AI 接口。

先完成上述构建，随后停止手动启动的服务，让浏览器测试自行启动服务：

```powershell
npm.cmd --prefix solver run verify
npm.cmd --prefix backend test
npm.cmd --prefix web exec -- playwright install chromium
npm.cmd --prefix web test
npm.cmd --prefix web test -- --config playwright.integration.config.ts
```

如果使用已安装的 Chrome，可将 `PHYSICAL_BROWSER_CHANNEL` 设置为 `chrome`。集成测试使用 Pixel 7 视口，经过真实 OCR、HTTP 接口和物理求解器。可用 `PHYSICAL_ROD_PHOTO` 指定本机的轻杆分裂题图，复现上传、核对、查看公式、联动曲线、调参和恢复。

`physics-core` 来自 [PhysVis](https://github.com/zhangjszs/physical-modelvis)，基于上游 `ea21f5e52a9564aa365321f0a7f4b633c3079398`。MIT 许可及原始与过滤后提交的映射保存在 `physics-core/`。
