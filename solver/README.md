# solver

物理求解适配器。入口是 `src/solve.ts` 导出的 `solveProblem(draft: ProblemDraft): SolveResult`，输入与输出遵循 [`../shared/contracts.ts`](../shared/contracts.ts)，参数键与单位见 [`../shared/README.md`](../shared/README.md)。

物理计算全部由 `physics-core` 完成，本目录只负责把 `ProblemDraft` 翻译成 core 的输入，再把 core 的输出整理成答案、步骤、场景和调参控件。

## 运行前提：先构建 core

`physics-core` 以本地路径依赖（`file:../physics-core`）接入，运行时读取它的 `dist/`。`dist/` 不入库，必须先构建：

```sh
npm --prefix physics-core install
npm --prefix physics-core run build
```

修改 `physics-core/src` 之后需要重新构建，否则求解器仍在使用旧的 `dist/`。

## 安装与验证

```sh
npm --prefix solver install
npm --prefix solver run verify   # 构建 + 类型检查 + 测试
npm --prefix solver test         # 只跑测试
```

`npm --prefix solver ci` 只会按 `package-lock.json` 重新安装依赖，**不会**构建或测试：`ci` 是 npm 的内置命令，同名脚本不会被执行，因此验证脚本命名为 `verify`。

## 题型与 core 模型

| 题型 | core 模型 | 读取的 core 结果 |
| --- | --- | --- |
| `horizontal-projectile` 平抛 | `projectile` | `flightTime`、`range`，以及轨迹采样 |
| `uniform-magnetic-field` 匀强磁场 | `uniform-magnetic-field` | `cyclotronRadius`、`cyclotronPeriod`，以及轨迹采样 |
| `plane-refraction` 平面折射 | `refraction` | `sinTheta1`、`sinTheta2`、`refractionAngleDeg`、`criticalAngleDeg` |

- 平抛与磁场各调用 core 两次：第一次取得落地时间或回旋周期，第二次以该时长重新采样，使轨迹恰好铺满落地前或一整圈。
- 入射角的有效上限是 89°，与 core 的 `refraction` 模型一致；90° 是沿界面传播的掠射，不属于射向界面的入射。
- 全反射的判定依据是「入射角不小于临界角」，而不是直接采用 core 的标志位。入射角恰好等于临界角时，core 的 `sinθ₂` 会因浮点误差落在 1 的任意一侧，同一物理情形可能得到相反的结论。

## 有效取值范围与调参

每个参数的有效范围只定义在 `src/specs.ts` 的 `TOPIC_SPECS` 一处，它同时是调参控件的范围，所以控件能调到的值都可以求解，范围之外的值返回 `INVALID_PARAMETER`。

| 题型 | 参数 | 有效范围 | 说明 |
| --- | --- | --- | --- |
| 平抛 | `height` | 0.1 ~ 100 m | |
| 平抛 | `speed` | 0.1 ~ 50 m/s | |
| 平抛 | `gravity` | 0.1 ~ 30 m/s² | |
| 磁场 | `mass` | 1e-31 ~ 100 kg | 覆盖电子与质子 |
| 磁场 | `charge` | −1 ~ 1 C | 可为负，不能为 0 |
| 磁场 | `speed` | 1e-3 ~ 3e7 m/s | 上限低于光速，洛伦兹力公式只适用于非相对论速度 |
| 磁场 | `field` | −10 ~ 10 T | 可为负，表示磁场沿 z 轴负向 |
| 折射 | `n1`、`n2` | 1 ~ 3 | 与 core 的上限一致 |
| 折射 | `angle` | 0° ~ 89° | 可以为 0（垂直入射） |

磁场题的质量、电荷量、速度跨越很多个数量级，控件使用线性步长，只适合微调；界面若要大幅调节，宜配合数量级选择或直接输入数值。

## 错误码

任何无效输入都返回 `{ ok: false, error: { code, message } }`，`solveProblem` 不向调用方抛出异常。

| code | 含义 |
| --- | --- |
| `INVALID_DRAFT` | 草稿不是对象，或缺少 `parameters` |
| `UNKNOWN_TOPIC` | 题型为 `unknown` 或不受支持 |
| `INVALID_PARAMETER` | 参数缺失、不是有限数、不满足符号要求，或超出有效范围 |
| `UNSOLVABLE` | 参数合法但所求的量无定义，例如物体不会落地 |
| `PARAMETER_OUT_OF_RANGE` 等其他 code | 由 core 的校验直接返回，沿用 core 的错误码 |
| `CORE_ERROR` | core 抛出了非 `PhysicsError` 的异常 |
| `CORE_INCONSISTENT` | core 返回的结果不完整或自相矛盾 |

## 目录

```
src/solve.ts              入口：按题型分派
src/specs.ts              参数规格、参数校验、控件
src/core-bridge.ts        调用 core，并把异常翻译成失败结果
src/core-values.ts        从 core 结果中读取数值
src/format.ts             数值格式化
src/topics/               三个题型各自的适配器
tests/                    每个题型的手算验收、无效输入、取值范围、core 复用
```

构建产物在 `dist/solver/src/solve.js`。`dist/shared/contracts.js` 是编译器为共享类型文件生成的空模块，没有代码引用它。

## 测试

每个题型的验收测试都用独立的手算结果作为期望值，不引用求解器或 core 的输出：

- `tests/projectile.test.ts`：h=20 m、v₀=10 m/s、g=10 m/s² 时 t = 2 s、x = 20 m；h=45 m、v₀=20 m/s 时 t = 3 s、x = 60 m、v = √1300 m/s。
- `tests/magnetic-field.test.ts`：m=2 kg、q=1 C、v=3 m/s、B=4 T 时 r = 1.5 m、T = π s、F = 12 N；并检验电荷符号决定偏转方向。
- `tests/refraction.test.ts`：n₁=1、n₂=1.5、θ₁=30° 时 θ₂ = arcsin(1/3)；n₁=1.5、n₂=1 时 θ_c = arcsin(2/3)，60° 入射发生全反射。
- `tests/invalid-input.test.ts`、`tests/parameter-range.test.ts`、`tests/core-reuse.test.ts`：无效输入、取值范围端点，以及每道题确实经过 core 的 `solveProblem`。
