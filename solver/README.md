# solver

物理求解适配器。入口是 `src/solve.ts` 导出的 `solveProblem(draft: ProblemDraft): SolveResult`，输入与输出遵循 [`../shared/contracts.ts`](../shared/contracts.ts)，参数键与单位见 [`../shared/README.md`](../shared/README.md)。

单阶段模型由 `physics-core` 求解。轻杆脱离综合题在本项目中连接解析脱杆条件、core 的抛体轨迹、反弹与二维投影，保留上游源码。参见[空间分裂推导与手算验收](design/rod-release-composite.md)。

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
| `uniform-linear` 匀速直线运动 | `uniform-linear` | 轨迹终点的位置 |
| `uniform-electric-field` 匀强电场 | `uniform-electric-field` | 轨迹各点的加速度分量，以及轨迹终点的位置 |
| `spring-oscillator` 弹簧振子 | `spring-oscillator` | 公式记录中的角频率 ω，以及轨迹采样 |
| `inclined-plane` 光滑斜面 | `inclined-plane` | 轨迹各点的加速度分量，以及轨迹采样 |
| `uniform-circular-motion` 匀速圆周运动 | `uniform-circular-motion` | `maxValues` 中的 `maxSpeed`、`period`、`centripetalForce`，以及轨迹采样 |
| `collision-elastic` 一维完全弹性碰撞 | `collision-elastic` | 两条轨迹终点的速度分量，以及轨迹各采样点的速度 |
| `force-composition` 力的合成 | `force-composition` | `maxValues` 中的 `currentResultant`、`currentAngle`，以及 `F_theta` 图表 |
| `em-combined-field` 电磁复合场 | `em-combined-field` | 轨迹终点的位置与速度，以及轨迹采样 |
| `collision-inelastic` 一维非弹性碰撞 | `collision-inelastic` | 两条轨迹终点的速度分量，以及恢复系数 |
| `sliding-friction` 滑动摩擦力 | `sliding-friction` | 正压力、摩擦力和匀速拉力 |
| `resistance-law` 电阻定律 | `resistance-law` | 基准电阻、横截面积和 R-L 曲线 |
| `single-slit` 单缝衍射 | `single-slit` | 第一级暗纹角和屏上暗纹位置 |
| `vertical-circle-rod` 轻杆竖直圆周 | `vertical-circle` (`modelType: rod`) | 通过最高点后的速率与带符号杆力 |
| `vertical-circle-rope` 轻绳竖直圆周 | `vertical-circle` (`modelType: rope`) | 绳保持绷紧通过最高点后的速率与拉力 |
| `rod-release` 轻杆脱离 | 杆力过零条件与 `projectile` | 首次触地速率、夹角正切和侧视轨迹 |
| `rod-release-split` 轻杆脱离、反弹与分裂 | `rod-release` 的前半段、动量守恒与 `projectile` | 释放能量、最小能量、等时落点间距和俯视轨迹 |

- 平抛、磁场与匀速圆周运动各调用 core 两次：第一次取得落地时间或周期，第二次以该时长重新采样，使轨迹恰好铺满落地前或一整圈。
- 入射角的有效上限是 89°，与 core 的 `refraction` 模型一致；90° 是沿界面传播的掠射，不属于射向界面的入射。
- 全反射的判定依据是「入射角不小于临界角」，而不是直接采用 core 的标志位。入射角恰好等于临界角时，core 的 `sinθ₂` 会因浮点误差落在 1 的任意一侧，同一物理情形可能得到相反的结论。
- 匀速直线运动与弹簧振子的答案和图线都取自 core 的轨迹，不取自 core 的 `x_t` 图表。这两个模型的 `x_t` 给出的是位移的大小（恒为非负），而题目求的是带符号的位移：匀速运动的速度为负时位移为负，振子在平衡位置两侧往复运动。直接使用 `x_t` 会丢失方向，使答案或图线与实际运动方向相反。
- 弹簧振子的周期不是 core 的数值输出，core 只在说明文字里保留了 4 位小数。适配器读取 core 在公式记录中给出的角频率 ω，再按 T = 2π/ω 换算；求解器不自行计算 √(k/m)。图线覆盖两个周期。
- 斜面题不向 core 传入斜面长度。一旦给定长度，物体滑到底端就会停住，位移被截断在斜面长度以内，而题目只给出倾角、重力加速度和时长。摩擦系数固定为 0（光滑斜面），物体由静止释放。
- 匀速圆周运动的物体从 (r, 0) 出发逆时针运动，图线恰好一周并标出圆心。角速度必须大于 0：core 对 ω = 0 不报错，但周期为无穷大。
- 碰撞题的初始距离不影响碰后速度。题目不给出两物体的初始距离，适配器取 v₁ − v₂，使两物体恰好在 1 s 后相遇，图线覆盖碰撞前后各 1 s。只有 v₁ > v₂ 时物体 1 才追得上物体 2；v₁ ≤ v₂ 时两物体不会碰撞，返回 `UNSOLVABLE`。
- 力的合成以分力 1 沿 +x、分力 2 与它成 θ 角计算，θ 的范围是 0° ~ 180°。合力为 0 时（两分力等大反向）方向没有定义，只给出合力大小。图线是合力随夹角从 0° 到 180° 的变化，并标出当前夹角对应的合力。
- 电磁复合场的采样点数由运动时长内的回旋周期数决定，见下一节「复合场的采样数与积分上限」。
- 竖直圆周只支持从最低点以给定初速度出发、固定支点、恒定重力且仅受重力与轻杆/轻绳约束的运动。轻杆可双向施力，最低点临界初速度为 √(4gr)，最高点杆力以指向圆心为正，负值表示杆提供支持力；轻绳只能拉，最低点临界初速度为 √(5gr)。未达到临界条件时返回 `UNSOLVABLE`，明确不提供最高点速率、约束力或最高点条件图线，避免把不可达点的外推值当成答案。成功结果中的图线是 core 的整周「约束力-角度」曲线，横轴为 rad、纵轴为 N；调参范围与参数校验共用 `src/specs.ts`。弹射、碰撞、变长或移动支点，以及从最高点静止释放均不在此范围。

## 有效取值范围与调参

每个参数的有效范围只定义在 `src/specs.ts` 的 `TOPIC_SPECS` 一处，它同时是调参控件的范围，范围之外的值返回 `INVALID_PARAMETER`。

单参数的边界都经过验收：其余参数取可解的基准值时，每个参数取最小值或最大值都能求解。有三个参数的取值范围之内的部分组合不能求解，它们属于联合边界，单独验收：

| 题型 | 联合约束 | 不满足时 |
| --- | --- | --- |
| `collision-elastic` | v₁ > v₂（物体 1 在左侧，要追得上物体 2） | `UNSOLVABLE`，两物体不会碰撞 |
| `em-combined-field` | 回旋周期数 \|q\|B·t/(2πm) 对应的采样点数不超过 10 万 | `UNSOLVABLE`，见下一节 |

其中 v₁ = −100 m/s 与 v₂ = 100 m/s 这两个端点在范围内的任何组合下都不满足 v₁ > v₂。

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
| 匀速 | `initialVelocity` | −50 ~ 50 m/s | 可以为负，也可以为 0 |
| 匀速 | `duration` | 0.1 ~ 100 s | |
| 电场 | `charge` | −10 ~ 10 C | 可为负，不能为 0 |
| 电场 | `mass` | 1e-31 ~ 100 kg | 覆盖电子与质子 |
| 电场 | `electricFieldY` | −1e6 ~ 1e6 N/C | 可为负，表示电场沿 y 轴负向；不能为 0 |
| 电场 | `speed` | 1e-3 ~ 3e7 m/s | 上限低于光速，粒子沿 +x 入射 |
| 电场 | `duration` | 1e-6 ~ 100 s | 下限取 1 μs，带电粒子的偏转发生在微秒量级 |
| 弹簧 | `springConstant` | 0.1 ~ 1000 N/m | 不能为 0：core 对 k = 0 不报错，但返回的位置不是有限数 |
| 弹簧 | `mass` | 0.01 ~ 100 kg | |
| 弹簧 | `amplitude` | 0.01 ~ 1 m | 只影响图线的起伏大小，不影响周期 |
| 斜面 | `angle` | 0.1° ~ 90° | 上限与 core 一致；0° 时物体不下滑 |
| 斜面 | `gravity` | 0.1 ~ 30 m/s² | |
| 斜面 | `duration` | 0.1 ~ 100 s | |
| 圆周运动 | `radius` | 0.01 ~ 100 m | |
| 圆周运动 | `angularVelocity` | 0.01 ~ 1000 rad/s | 必须大于 0 |
| 圆周运动 | `mass` | 0.01 ~ 1000 kg | |
| 碰撞 | `m1`、`m2` | 0.001 ~ 1000 kg | 下限与 core 一致 |
| 碰撞 | `v1`、`v2` | −100 ~ 100 m/s | 带符号，沿同一轴；需 v₁ > v₂ |
| 力的合成 | `f1`、`f2` | 0.1 ~ 1000 N | |
| 力的合成 | `angleDeg` | 0° ~ 180° | 与 core 的上限一致 |
| 复合场 | `charge` | −10 ~ 10 C | 可为负，不能为 0 |
| 复合场 | `mass` | 1e-31 ~ 100 kg | 覆盖电子与质子 |
| 复合场 | `electricFieldY` | −1e6 ~ 1e6 N/C | 可为负，也可以为 0（只加磁场） |
| 复合场 | `magneticFieldZ` | −10 ~ 10 T | 可为负，不能为 0 |
| 复合场 | `speed` | 1e-3 ~ 3e7 m/s | 粒子沿 +x 入射，上限低于光速 |
| 复合场 | `duration` | 1e-6 ~ 100 s | |
| 非弹性碰撞 | `m1`、`m2` | 0.001 ~ 1000 kg | 与完全弹性碰撞一致 |
| 非弹性碰撞 | `v1`、`v2` | −100 ~ 100 m/s | 带符号，需 v₁ > v₂ |
| 非弹性碰撞 | `restitution` | 0 ~ 0.999 | 完全非弹性到接近完全弹性，范围内不含 e=1 |
| 滑动摩擦力 | `frictionCoefficient` | 0 ~ 2 | 动摩擦因数，μ>1 时只作警告 |
| 滑动摩擦力 | `mass` | 0.001 ~ 1000 kg | 水平面物体质量 |
| 滑动摩擦力 | `gravity` | 0.1 ~ 30 m/s² | |
| 电阻定律 | `length` | 0.01 ~ 100 m | 室温铜导线 |
| 电阻定律 | `diameter` | 0.1 ~ 10 mm | 圆截面直径 |
| 单缝衍射 | `slitWidth` | 0.005 ~ 2 mm | |
| 单缝衍射 | `wavelength` | 380 ~ 780 nm | 可见光 |
| 单缝衍射 | `screenDist` | 0.1 ~ 20 m | 远场条件 |
| 竖直圆周（轻杆/轻绳） | `length` | 0.01 ~ 10 m | |
| 竖直圆周（轻杆/轻绳） | `mass` | 0.001 ~ 1000 kg | |
| 竖直圆周（轻杆/轻绳） | `initialSpeed` | 0 ~ 50 m/s | 合法范围内仍须满足题型临界条件，否则返回 `UNSOLVABLE` |
| 竖直圆周（轻杆/轻绳） | `gravity` | 0.1 ~ 30 m/s² | |

磁场题、电场题与复合场题的质量、电荷量、速度跨越很多个数量级，控件使用线性步长，只适合微调；界面若要大幅调节，宜配合数量级选择或直接输入数值。

## 复合场的采样数与积分上限

core 的 `em-combined-field` 模型用 Boris 算法做数值积分。每一步的回旋转角是 2·arctan(τ)，真实转角是 2τ（τ = |q|B·Δt/(2m)），每一步都少转约 2τ³/3，并随步数累积。运动时长内的回旋周期数为 P = |q|B·t/(2πm)，每个周期采样 S 步时，回旋相位的偏差为

```
Δφ ≈ (2π³/3) × P / S² ≈ 20.7 × P / S²
```

末位置偏离回旋中心不超过一个回旋半径，末速度沿回旋圆的切线方向，因此两者的相对误差都不超过 Δφ。适配器取

```
S = max(200, ⌈150√P⌉)，采样点数 = ⌈S × P⌉，上限 100000
```

此时 Δφ ≤ 9.2×10⁻⁴。这个估计只取决于周期数 P，与质量、电荷、场强的量级无关。

- **适用范围**：P ≲ 76。采样点数约为 150·P^1.5，P = 76 时为 99408，P = 76.4 时超出上限。
- **超预算**：需要的采样点数超过 10 万时，适配器在调用 core 之前返回 `UNSOLVABLE`，不返回低精度的末位置或末速率；提示缩短运动时长或减小磁感应强度的绝对值。
- **典型取值**：电子（m = 9.11×10⁻³¹ kg、|q| = 1.6×10⁻¹⁹ C）在 1 μs 内，B = 0.001 T 时约 28 个周期，可以求解；B ≥ 0.01 T 时约 280 个周期以上，超出上限。质子在 B = 1 T、1 μs 内约 0.15 个周期，可以求解。宏观带电物体在规格范围内都可以求解。

**本机实测**（Node.js 26，Windows 11；同一次求解的中位数，m = 0.02 kg、B = 1 T、t = 3 s，改变电荷量以改变周期数）：

| 周期数 P | 采样点数 | 耗时（中位数） | 耗时（最大） |
| --- | --- | --- | --- |
| 1 | 200 | 0.1 ms | 0.2 ms |
| 10 | 4750 | 2.1 ms | 3.3 ms |
| 40 | 37960 | 19.8 ms | 35.4 ms |
| 76 | 99408 | 56.1 ms | 82.4 ms |

**与解析解的对照**（粒子沿 +x 入射、电场沿 y、磁场沿 z 时有解析解：以速度 E_y/B_z 沿 x 漂移，同时做匀速圆周运动）。同一组参数下与解析解的相对误差：

| 周期数 P | 末位置 | 末速率 |
| --- | --- | --- |
| 1 | 1.2×10⁻⁴ | 1.0×10⁻⁷ |
| 10 | 2.2×10⁻⁵ | 3.1×10⁻⁷ |
| 40 | 5.5×10⁻⁶ | 3.2×10⁻⁷ |
| 76 | 2.9×10⁻⁶ | 3.2×10⁻⁷ |

电场、磁场、电荷取正负的各 8 种组合，相对误差都在 5×10⁻⁵ 以内。只加磁场时速率的误差小于 10⁻¹¹。

后端代表题 q = −3 C、m = 2 kg、E_y = −2 N/C、B_z = 1 T、v₀ = 4 m/s、t = 3 s：P ≈ 0.72，采样 200 点。与手算结果相比，末位置 x 的偏差为 1.6×10⁻⁴ m，y 的偏差为 7.4×10⁻⁴ m，都在预测的误差上限 1.5×10⁻³ m 以内。

### 速度选择器的边界

沿 +x 入射的粒子所受电场力为 qE_y，洛伦兹力为 −qv₀B_z，两者抵消的条件是 v₀ = E_y/B_z，与电荷无关；此时粒子沿直线匀速运动。

core 在初速度与 |E_y/B_z| 相差不到 1% 时直接采用直线解。直线解只对 v₀ = E_y/B_z 成立，其余两种情形与实际不符：

- v₀ = −E_y/B_z（E_y 与 B_z 异号）：电场力与洛伦兹力同向，粒子发生偏转。例如 E_y = −2 N/C、B_z = 1 T、v₀ = 2 m/s 时，1 s 内向 −y 偏转 1.84 m，core 的直线解给出 0。
- v₀ 与 E_y/B_z 相差 1% 以内：粒子仍会缓慢偏转。例如 v₀ = 1.99 m/s、E_y/B_z = 2 m/s 时，1 s 内偏转 4.6 mm，core 的直线解给出 0。

适配器在 x 方向附加一个量级为电场力或洛伦兹力 10⁻⁹ 倍的电场。core 只在 E_x = 0 时启用直线解，因此所有输入都走数值积分；附加电场对轨迹的影响小于 10⁻⁹，低于积分误差。

## 错误码

任何无效输入都返回 `{ ok: false, error: { code, message } }`，`solveProblem` 不向调用方抛出异常。

| code | 含义 |
| --- | --- |
| `INVALID_DRAFT` | 草稿不是对象，或缺少 `parameters` |
| `UNKNOWN_TOPIC` | 题型为 `unknown` 或不受支持 |
| `INVALID_PARAMETER` | 参数缺失、不是有限数、不满足符号要求，或超出有效范围 |
| `UNSOLVABLE` | 参数合法但所求的量无定义，例如物体不会落地；碰撞题 v₁ ≤ v₂ 时两物体不会碰撞；复合场题需要的采样点数超过上限 |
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
src/topics/               各题型各自的适配器
tests/                    每个题型的手算验收、无效输入、取值范围、core 复用
```

构建产物在 `dist/solver/src/solve.js`。`dist/shared/contracts.js` 是编译器为共享类型文件生成的空模块，没有代码引用它。

## 测试

每个题型的验收测试都用独立的手算结果作为期望值，不引用求解器或 core 的输出：

- `tests/projectile.test.ts`：h=20 m、v₀=10 m/s、g=10 m/s² 时 t = 2 s、x = 20 m；h=45 m、v₀=20 m/s 时 t = 3 s、x = 60 m、v = √1300 m/s。
- `tests/magnetic-field.test.ts`：m=2 kg、q=1 C、v=3 m/s、B=4 T 时 r = 1.5 m、T = π s、F = 12 N；并检验电荷符号决定偏转方向。
- `tests/refraction.test.ts`：n₁=1、n₂=1.5、θ₁=30° 时 θ₂ = arcsin(1/3)；n₁=1.5、n₂=1 时 θ_c = arcsin(2/3)，60° 入射发生全反射。
- `tests/invalid-input.test.ts`、`tests/parameter-range.test.ts`、`tests/core-reuse.test.ts`：无效输入、取值范围端点，以及每道题确实经过 core 的 `solveProblem`。
- `tests/chapter-extension-2.test.ts`：匀速、电场、弹簧、斜面四个题型的手算验收、合法边界、无效输入与 core 复用。
  - 匀速：v₀=5 m/s、t=4 s 时 x = 20 m；v₀=−3 m/s、t=2 s 时 x = −6 m。
  - 电场：q=1 C、m=1 kg、E=2 N/C、v₀=3 m/s、t=2 s 时 a = 2 m/s²、y = 4 m；并检验电荷与电场的符号决定偏转方向。
  - 弹簧：k=200 N/m、m=2 kg 时 T = 2π/10 s；周期与振幅无关，图线在 ±A 之间往复。
  - 斜面：θ=30°、g=10 m/s²、t=2 s 时 a = 5 m/s²、s = 10 m；θ=90° 时等效于自由落体。
- `tests/chapter-extension-3.test.ts`：圆周运动、碰撞、力的合成、复合场四个题型的手算验收、联合边界、合法边界、无效输入与 core 复用。
  - 圆周运动：r=0.5 m、ω=4 rad/s、m=2 kg 时 v = 2 m/s、T = π/2 s、F = 16 N；轨迹恰好一周。
  - 碰撞：m₁=2 kg、m₂=1 kg、v₁=3 m/s、v₂=0 时 v₁′ = 1 m/s、v₂′ = 4 m/s；m₁=1 kg、m₂=2 kg、v₁=3 m/s 时 v₁′ = −1 m/s（反弹）。碰后动量与动能分别等于碰前的值。
  - 力的合成：F₁=3 N、F₂=4 N、θ=90° 时 F = 5 N、φ = arctan(4/3)；θ=0° 时 F = 7 N；θ=180° 时 F = 1 N。
  - 复合场：q=−3 C、m=2 kg、E_y=−2 N/C、B_z=1 T、v₀=4 m/s、t=3 s 时 x = −9.9101 m、y = 4.8432 m，由能量守恒 ½mv² − ½mv₀² = qE_y·y 得 v = 6.7126 m/s；其余用例与解析解（漂移 + 回旋）对照。
- `tests/vertical-circle.test.ts`：竖直圆周两类模型的独立临界与低于临界手算、杆力正负号、绳拉力、core 复用、图线、调参与合法范围。

`tests/parameter-range.test.ts` 对每个题型的每个参数检查取值范围的两个端点都能求解，并检查略大于最大值或略小于最小值的值被拒绝。碰撞题的两个速度互相约束，取端点时把另一个速度取能与之碰撞的值；v₁ 的最小值与 v₂ 的最大值没有可配的另一速度，它们与复合场的电子质量下限一起在 `tests/chapter-extension-3.test.ts` 的联合边界中验收。竖直圆周的 `initialSpeed=0` 是合法参数边界但低于通过最高点的临界值，在 `tests/vertical-circle.test.ts` 中单独验收其不可达答复。
