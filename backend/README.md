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

## 首批扩展题型接入验收

以下题干可直接用于文本接入和手算核对；参数不应编造，支持范围之外应返回 `unknown`。

| 题型 | 可集成中文题干 | 文本验收 |
| --- | --- | --- |
| 一维匀变速运动 | `物体初速度v0=5 m/s，以加速度a=2 m/s²匀变速运动t=3 s，求末速度和位移。` | topic 为 `uniform-accelerated`；末速度手算为 `11 m/s`，位移为 `24 m`；缺少任一参数时该参数留空并警告。 |
| 牛顿第二定律 | `物体由静止出发，受恒定合力F=10 N，质量m=2 kg，运动时间t=4 s，求加速度和末速度。` | topic 为 `newton-second-law`；加速度为 `5 m/s²`，末速度为 `20 m/s`；只支持由静止出发。 |
| 闭合电路 | `闭合电路电动势E=6 V，内阻r=1 Ω，外电阻R=5 Ω，求电流和路端电压。` | topic 为 `circuit`；电流为 `1 A`，路端电压为 `5 V`。 |
| 等温气体定律 | `一定量理想气体n=2 mol，初始压强p0=100 Pa，初始体积V0=0.5 m³，等温压缩至初始体积的一半，求末压强。` | topic 为 `gas-law-isothermal`；末压强为 `200 Pa`；膨胀、压缩至三分之一等其他压缩比应为 `unknown`。 |
| 双缝干涉 | `光的波长λ=500 nm，双缝间距d=1 mm，屏距L=2 m，求相邻亮纹间距。` | topic 为 `double-slit-interference`；相邻亮纹间距为 `1 mm`。 |
| 光电效应阈值 | `某金属的逸出功W=2 eV，求光电效应的极限频率。` | topic 为 `photoelectric-threshold`；`ν0 = W/h ≈ 4.83×10^14 Hz`（按 `1 eV=1.602×10^-19 J`、`h=6.626×10^-34 J·s`）。 |

真实 OCR 验收图片为 `fixtures/uniform-accelerated.png`。其应识别为一维匀变速运动草稿，并保留题面原文与参数。

## 下一批题型识别验收

以下题干覆盖 `shared/README.md` 与 `shared/parameter-fields.ts` 中下一批题型的首批范围。文本解析只提取明确出现的参数；缺项留空并警告，显式正负号应保留。

| 题型 | 可手算题干 | 核对结果 |
| --- | --- | --- |
| 一维匀速 | `物体沿x轴做匀速直线运动，初速度v0=-5 m/s，运动时间t=4 s，求位移。` | `uniform-linear`；位移 `-20 m` |
| 匀强电场 | `带电粒子质量m=2 kg，以初速度v0=4 m/s沿+x方向射入沿+y方向的匀强电场，电荷量q=-3 C，电场强度Ey=-2 N/C，运动时间t=3 s，忽略重力，求竖直偏移和竖直加速度。` | `uniform-electric-field`；加速度 `+3 m/s²`，偏移 `+13.5 m` |
| 弹簧振子 | `水平无阻尼弹簧振子质量m=1 kg，弹簧劲度系数k=4 N/m，振幅A=0.2 m，从正最大位移处静止释放，求周期。` | `spring-oscillator`；周期 `π s` |
| 光滑斜面 | `物体在倾角θ=30°的光滑斜面上由静止沿斜面下滑，取重力加速度g=10 m/s²，运动时间t=2 s，求沿斜面加速度和位移。` | `inclined-plane`；加速度 `5 m/s²`，位移 `10 m` |

真实 OCR 验收图片为 `fixtures/uniform-electric-field.png`，测试应核对题型以及带符号的电荷量和电场强度。支持范围外的运动设置应返回 `unknown`；多题输入仍最多保留 20 道题。

## 竖直圆周题型识别验收

竖直圆周只识别从最低点以已知切向初速度出发、处于重力场中的小球轻杆或轻绳模型。参数使用共享接口中的 `length`、`mass`、`initialSpeed` 和 `gravity`；未在题面明确给出的参数留空并逐项警告。

| 题型 | 独立中文题干 | 核对结果 |
| --- | --- | --- |
| 轻杆 | `小球固定在无质量刚性轻杆的一端，绕光滑固定轴在竖直平面内做圆周运动。小球从最低点以切向初速度v0=6 m/s出发，杆长L=1 m，小球质量m=0.5 kg，取重力加速度g=10 m/s²，求最高点速度和杆对球的作用力。` | `vertical-circle-rod`；提取杆长 `1 m`、质量 `0.5 kg`、初速度 `6 m/s`、重力加速度 `10 m/s²`。 |
| 轻绳 | `质量m=0.2 kg的小球系于轻绳末端，绳长L=0.8 m，在重力作用下于竖直平面内绕固定点做圆周运动。小球从最低点以初速度v0=5 m/s沿切线运动，取g=10 m/s²，求最高点速度和绳拉力。` | `vertical-circle-rope`；提取绳长 `0.8 m`、质量 `0.2 kg`、初速度 `5 m/s`、重力加速度 `10 m/s²`。 |

验收图 `fixtures/vertical-circle.png` 同时包含轻杆和轻绳题。测试也覆盖缺项提醒、题号拆分和超出最低点模型范围的题面。

## 轻杆脱杆与反弹分裂

`rod-release` 识别地面支点、最高点微扰下摆、杆力为零脱离的题目。`rod-release-split` 另外要求给出反弹条件和两个部分与反弹速度的等夹角。两类均保留共用题干的各小问。未给具体数值时，核对页可留空，以符号求解。

小图首次无法匹配时，服务尝试已安装的中文 OCR 模型。核对页展示原图，并提示可能有误的字词和符号。`fixtures/rod-release-small.png` 是独立生成的低分辨率回归题图。

其余章节的接入顺序建议：先完成已有题型的求解器和参数控件，再依次接入 `uniform-accelerated`、`newton-second-law`、`circuit`、`gas-law-isothermal`、`double-slit-interference`、`photoelectric-threshold`；每章应先补充手算边界和求解验收，再扩展识别关键词与 OCR 图片。
