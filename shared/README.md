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
