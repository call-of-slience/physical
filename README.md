# 物理随手解

移动端网页应用。上传题图或输入文字，核对条件后查看解题步骤和场景。当前支持 13 类题，包括平抛、匀速与匀变速、牛顿第二定律、光滑斜面、弹簧振子、匀强电场与磁场、闭合电路、理想气体等温压缩、平面折射、双缝干涉和光电效应。照片识别在本地 Node.js 服务运行，具体题型范围见 [共享接口](shared/README.md)。

使用 Node.js 22.18 或更新版本。在项目根目录安装并启动：

```powershell
npm.cmd --prefix physics-core install --no-package-lock
npm.cmd --prefix physics-core run build
npm.cmd --prefix solver ci
npm.cmd --prefix backend ci
npm.cmd --prefix web ci
npm.cmd --prefix web run build
node server.ts
```

在浏览器打开 `http://127.0.0.1:4174`。可用 `HOST` 和 `PORT` 环境变量修改监听地址与端口。手机上验证 PWA 安装和离线访问时，请使用 HTTPS 提供服务。

先完成上述构建，随后停止手动启动的服务，让浏览器测试自行启动服务：

```powershell
npm.cmd --prefix solver run verify
npm.cmd --prefix backend test
npm.cmd --prefix web exec -- playwright install chromium
npm.cmd --prefix web test
npm.cmd --prefix web test -- --config playwright.integration.config.ts
```

如果使用已安装的 Chrome，可将 `PHYSICAL_BROWSER_CHANNEL` 设置为 `chrome`。集成测试使用 Pixel 7 视口和模拟拍照效果的题图，经过真实 OCR、HTTP 接口和物理求解器。

`physics-core` 来自 [PhysVis](https://github.com/zhangjszs/physical-modelvis)，基于上游 `ea21f5e52a9564aa365321f0a7f4b633c3079398`。MIT 许可及原始与过滤后提交的映射保存在 `physics-core/`。
