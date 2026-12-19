# 共享接口

应用使用 Node.js 22.18+ 与 TypeScript。共享类型与平抛示例由协调者维护。

- `POST /api/parse` 接受 JSON `{ "text": "..." }` 或 multipart 表单中的 `photo` 文件。返回 `ParseResult`。一次解析可返回多道题。未识别的数值留空并填写 `warnings`。
- `POST /api/solve` 接受 JSON `ProblemDraft`，返回 `SolveResult`。更改参数后提交新的题目副本。恢复时使用核对完成时保存的题目副本。
- 场景使用 x 向右、y 向上的坐标。步骤的 `seriesIds` 对应场景中的曲线标识。轨迹采样点的 `t` 以秒为单位。

| 题型 | 参数键与单位 |
| --- | --- |
| 平抛 | `height` (m), `speed` (m/s), `gravity` (m/s²) |
| 匀强磁场 | `mass` (kg), `charge` (C，带符号), `speed` (m/s), `field` (T，带符号) |
| 平面折射 | `n1` (1), `n2` (1), `angle` (deg，从法线量起) |

磁场题的初速度沿 +x，磁场沿 z 轴。折射题的入射光从 y > 0 一侧射向 y = 0 界面。

扩展章节使用 `parameter-fields.ts` 中的参数键和单位。支持范围以各章节验收为准。

| 章节题型 | 首批题目范围 |
| --- | --- |
| `uniform-accelerated` | 一维匀变速运动，给定初速度、加速度和时长，求末速度和位移 |
| `newton-second-law` | 由静止出发的恒定合力问题，求加速度和末速度 |
| `circuit` | 给定电动势、内阻和外电阻的闭合电路，求电流和路端电压 |
| `gas-law-isothermal` | 给定物质的量、初始压强和体积，等温压缩至初始体积的一半 |
| `double-slit-interference` | 给定波长、缝距及屏距，求相邻亮纹间距 |
| `photoelectric-threshold` | 给定逸出功，求极限频率 |

曲线的两个坐标量纲不同时，填写 `xUnit` 和 `yUnit`，并在 `unit` 中使用空字符串。

| 下一批题型 | 首批支持范围 |
| --- | --- |
| `uniform-linear` | 一维匀速，给定有符号初速度和时间，求位移 |
| `uniform-electric-field` | 粒子沿 +x 入射，给定带符号电荷量、沿 y 轴的带符号场强、质量、初速度和时长，求偏移和加速度，忽略重力 |
| `spring-oscillator` | 水平无阻尼弹簧振子，从正最大位移处静止释放，求周期 |
| `inclined-plane` | 光滑斜面上由静止下滑，给定倾角、重力加速度和时长，求沿斜面的加速度和位移 |

| 后续题型 | 首批支持范围 |
| --- | --- |
| `uniform-circular-motion` | 给定半径、角速度、质量，求线速度、周期和向心力 |
| `collision-elastic` | 一维完全弹性碰撞。碰撞前物体 1 在左侧，`v1 > v2`。沿同一轴给出两个有符号速度，求碰后速度 |
| `force-composition` | 两共点力。分力 1 沿 +x，分力 2 与其夹角在 0° 至 180°，求合力大小 |
| `em-combined-field` | 粒子沿 +x 入射，电场沿 y、磁场沿 z，两场均匀且带符号，忽略重力。给定质量、电荷、速率和时长，求粒子末位置和末速率 |

| 第四批题型 | 首批支持范围 |
| --- | --- |
| `collision-inelastic` | 物体 1 在左侧且 `v1 > v2`，给定两车质量、有符号碰前速度与恢复系数 `0 ≤ e < 1`，求一维碰后速度 |
| `sliding-friction` | 水平面、物体沿 +x 受水平拉力匀速滑动，给定动摩擦因数、质量和重力加速度，求滑动摩擦力和拉力大小 |
| `resistance-law` | 室温下粗细均匀、圆截面铜导线，给定长度和直径，求电阻 |
| `single-slit` | 单色可见光远场单缝衍射，给定缝宽、波长和屏距，求距中央亮纹中心最近的暗纹距离 |
