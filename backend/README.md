# 识题后端

把题目文字或题目照片整理成可核对的题目草稿（`ParseResult`）。

- `POST /api/parse`，JSON `{ "text": "..." }` 或 multipart 表单中的 `photo` 文件。实现见 `parse.ts` 的 `handleParse(request)`。
- 一次请求可以包含多道题，按行首的题号（`1.`、`2、`、`(3)`、`第4题`）拆分。
- 只填写题面中确实出现的数值。找不到的参数不出现在 `parameters` 中，并在 `warnings` 中说明；题型无法判断时 `topic` 为 `unknown`。

```sh
npm ci
npm test
```

## OCR 资源依赖

识别在本地完成，运行时不联网。以下依赖均由 `npm ci` 按 `package-lock.json` 安装。

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| `tesseract.js` | 7.0.0 | OCR 引擎接口，在 worker 线程中运行 |
| `tesseract.js-core` | 7.x（随上一项安装） | 识别引擎本体（WASM） |
| `@tesseract.js-data/chi_sim` | 1.0.0 | 简体中文模型，约 20 MB（gzip） |
| `@tesseract.js-data/eng` | 1.0.0 | 英文模型，用于数字、字母和单位，约 11 MB（gzip） |
| `sharp` | 0.35.6 | 解码照片、按 EXIF 方向摆正、缩放和锐化 |

说明：

- Node.js 需要 22.18 或更高版本。
- 两个语言包位于各自的目录，而 tesseract.js 只接受一个语言目录，所以首次识别时会把两个模型复制到系统临时目录下的 `physical-recognition-ocr-*`，进程退出前一直保留。
- `npm ci` 会提示 tesseract.js 的 `postinstall` 脚本被阻止。该脚本只打印赞助信息，不影响识别。
- `sharp` 使用预编译的二进制，目前安装的是 Windows x64 版本（`@img/sharp-win32-x64`）。换到其他平台时需要重新执行 `npm ci`。

## 识别的局限

- 照片上的题号可能被认错（例如把 `2.` 认成 `9.`），拆分题目时不依赖题号的数值。
- 单位中的 `/` 和 `=` 常被认成 `y` 和 `<`，解析时会还原。其他识别错误的数值不会被采用，对应的参数留空并给出警告。
- 草稿的 `statement` 保留 OCR 识别出的原文，便于核对。

## 测试图片

`fixtures/` 中的图片由 `scripts/make-fixtures.mjs` 生成：用中文字体排版题目，再模拟手机拍照的倾斜、模糊和 JPEG 压缩。`photo-*.jpg` 是拍照效果，其余是清晰的 PNG。

```sh
node scripts/make-fixtures.mjs
```

重新生成需要系统安装 SimSun 和 Microsoft YaHei 字体。
