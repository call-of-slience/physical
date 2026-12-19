import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 每个回旋周期使用的最少步数。
 *
 * core 用 Boris 算法积分。每一步的回旋转角是 2·arctan(τ)，而真实转角是 2τ
 * （τ = |q|B·Δt/(2m)），两者相差约 2τ³/3，并随步数累积。运动时长内转过 N 步后，
 * 回旋相位的偏差为
 *
 *     Δφ ≈ (2π³/3) × 周期数 / (每周期步数)² ≈ 20.7 × P / S²
 *
 * 末位置偏离回旋中心的距离最大为回旋半径，因此末位置与末速度的相对误差
 * 都不超过 Δφ。要求 Δφ ≤ 1×10⁻³，得 S ≥ 144√P；取 S = max(200, ⌈150√P⌉)，
 * 此时 Δφ ≤ 9.2×10⁻⁴。该式与质量、电荷、场强的量级无关，只取决于周期数 P。
 */
const MIN_STEPS_PER_PERIOD = 200;
const STEPS_PER_SQRT_PERIOD = 150;

/**
 * 单次积分的采样点数上限。
 *
 * 所需采样数为 P × S，在 P ≥ 1 时约为 150·P^1.5，上限对应 P ≈ 76。
 * 超过上限的组合在调用 core 之前就返回 UNSOLVABLE，不返回低精度的末位置或末速率。
 */
const MAX_SAMPLE_COUNT = 100000;
const MAX_SCENE_POINTS = 4096;

/**
 * 沿 x 方向附加的微小电场，取电场力量级的这一比例。
 *
 * core 把「初速度与 |E_y/B_z| 相差不到 1%」的情形直接当作速度选择器并采用直线解，
 * 但直线解只在 v₀ = E_y/B_z 时成立：v₀ = −E_y/B_z 时粒子实际发生偏转，
 * 相差 1% 以内时也被忽略。core 只在 E_x = 0 时启用这一分支，
 * 因此附加一个可以忽略的 E_x，让 core 对所有输入都做数值积分。
 * 这一电场对轨迹的影响与它本身成正比，实测取 10⁻⁹ 倍时影响小于 10⁻⁹，低于积分误差。
 */
const SELECTOR_BYPASS_RATIO = 1e-9;

/** 运动时长内的回旋周期数 |q|B·t/(2πm) */
export function gyroPeriodsOf(charge: number, magneticFieldZ: number, duration: number, mass: number): number {
    return (Math.abs(charge) * Math.abs(magneticFieldZ) * duration) / (2 * Math.PI * mass);
}

/**
 * 求解所需的采样点数：周期数 × 每周期步数，不少于每周期步数本身；
 * 超过上限时返回 null。
 */
export function sampleCountFor(gyroPeriods: number): number | null {
    const stepsPerPeriod = Math.max(MIN_STEPS_PER_PERIOD, Math.ceil(STEPS_PER_SQRT_PERIOD * Math.sqrt(gyroPeriods)));
    const count = Math.ceil(Math.max(stepsPerPeriod, stepsPerPeriod * gyroPeriods));
    return Number.isFinite(count) && count <= MAX_SAMPLE_COUNT ? count : null;
}

/**
 * 电磁复合场 — 接入 core 的 `em-combined-field` 模型。
 *
 * 草稿参数：charge (C，带符号)、mass (kg)、electricFieldY (N/C，带符号)、magneticFieldZ (T，带符号)、speed (m/s)、duration (s)
 * 约定（shared/README.md）：粒子沿 +x 入射，电场沿 y、磁场沿 z，两场均匀且带符号，忽略重力。
 * core 输入：粒子位于原点，速度 (v₀, 0)，电场 (ε, E_y)，磁场 fieldStrength = B_z
 * core 输出：末位置与末速度取自轨迹终点。
 *
 * 采样点数不是固定值，而由运动时长内的回旋周期数 |q|B·t/(2πm) 决定（见 sampleCountFor）：
 * 电子之类的粒子在很短时间内就回旋很多圈，固定的采样数会使每一步转过过大的角度，
 * 轨迹退化为直线，而 core 只给出告警、不报错。
 */
export function solveEmCombinedField(draft: ProblemDraft): SolveResult {
    const chargeCheck = validateParameter(draft, 'em-combined-field', 'charge');
    if (!chargeCheck.ok) return chargeCheck;
    const massCheck = validateParameter(draft, 'em-combined-field', 'mass');
    if (!massCheck.ok) return massCheck;
    const electricCheck = validateParameter(draft, 'em-combined-field', 'electricFieldY');
    if (!electricCheck.ok) return electricCheck;
    const magneticCheck = validateParameter(draft, 'em-combined-field', 'magneticFieldZ');
    if (!magneticCheck.ok) return magneticCheck;
    const speedCheck = validateParameter(draft, 'em-combined-field', 'speed');
    if (!speedCheck.ok) return speedCheck;
    const durationCheck = validateParameter(draft, 'em-combined-field', 'duration');
    if (!durationCheck.ok) return durationCheck;
    const charge = chargeCheck.value;
    const mass = massCheck.value;
    const electricFieldY = electricCheck.value;
    const magneticFieldZ = magneticCheck.value;
    const speed = speedCheck.value;
    const duration = durationCheck.value;

    // 回旋周期数只用来选择采样数，答案仍全部取自 core 的轨迹
    const gyroPeriods = gyroPeriodsOf(charge, magneticFieldZ, duration, mass);
    const sampleCount = sampleCountFor(gyroPeriods);
    if (sampleCount === null) {
        return fail(
            'UNSOLVABLE',
            `运动时长内约含 ${fmt(gyroPeriods)} 个回旋周期，需要的采样点超过单次积分的上限 ${MAX_SAMPLE_COUNT} 个，无法分辨回旋运动；请缩短运动时长或减小磁感应强度的绝对值`
        );
    }

    // 旁路电场：与电场力或洛伦兹力同量级的最小场强乘以一个可忽略的比例
    const bypassField = SELECTOR_BYPASS_RATIO * Math.max(Math.abs(electricFieldY), Math.abs(magneticFieldZ * speed));

    const outcome = runCore(buildProblem(draft, charge, mass, electricFieldY, magneticFieldZ, speed, duration, sampleCount, bypassField));
    if (!outcome.ok) return outcome;
    const result = outcome.result;

    const finalPoint = result.trajectories[0]?.at(-1);
    if (!finalPoint) return fail('CORE_INCONSISTENT', '引擎未返回运动终点');
    const finalX = normalizeZero(finalPoint.position.x);
    const finalY = normalizeZero(finalPoint.position.y);
    const finalSpeed = Math.hypot(finalPoint.velocity.x, finalPoint.velocity.y);
    if (![finalX, finalY, finalSpeed].every(Number.isFinite)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的末位置或末速度');
    }

    // 电场力与洛伦兹力都沿 y 轴。洛伦兹力的 y 分量为 −qv₀B_z：
    // v 沿 +x、B 沿 +z 时 v×B 沿 −y，再乘以电荷 q。
    const electricForce = charge * electricFieldY;
    const lorentzForce = -charge * speed * magneticFieldZ;
    const isBalanced = electricForce + lorentzForce === 0;
    const sideOf = (value: number) => (value > 0 ? '+y' : value < 0 ? '−y' : '零');

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '末位置 x', quantity: quantity(finalX, 'm') },
                { label: '末位置 y', quantity: quantity(finalY, 'm') },
                { label: '末速率', quantity: quantity(finalSpeed, 'm/s') }
            ],
            steps: [
                {
                    id: 'forces',
                    title: '求电场力与洛伦兹力',
                    explanation: `粒子带${charge > 0 ? '正' : '负'}电，电场沿 y 轴${electricFieldY > 0 ? '正向' : '负向'}，所受电场力沿 ${sideOf(electricForce)} 方向；由左手定则（或 F = qv×B），洛伦兹力沿 ${sideOf(lorentzForce)} 方向。`,
                    formula: `F_E = qE_y = ${fmt(electricForce)} N，F_B = |q|v₀B_z = ${fmt(Math.abs(lorentzForce))} N`,
                    seriesIds: []
                },
                {
                    id: 'balance',
                    title: '判断初始受力是否平衡',
                    explanation: isBalanced
                        ? '电场力与洛伦兹力恰好等大反向，粒子所受合力为零，沿 +x 方向做匀速直线运动，这就是速度选择器的原理。'
                        : `电场力与洛伦兹力的合力沿 ${sideOf(electricForce + lorentzForce)} 方向，粒子向该侧偏转，轨迹是一条曲线。`,
                    formula: `v = E_y/B_z = ${fmt(electricFieldY)}/${fmt(magneticFieldZ)} = ${fmt(electricFieldY / magneticFieldZ)} m/s，v₀ = ${fmt(speed)} m/s`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'position',
                    title: '求末位置',
                    explanation: isBalanced
                        ? '粒子做匀速直线运动，沿 +x 方向的位移等于速度乘以时间，y 方向的位移为零。'
                        : '粒子同时受到电场力与洛伦兹力，轨迹由数值积分求得；末位置取自轨迹的终点。',
                    formula: `t = ${fmt(duration)} s 时，(x, y) = (${fmt(finalX)}, ${fmt(finalY)}) m`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'speed',
                    title: '求末速率',
                    explanation: isBalanced
                        ? '合力为零，速率保持不变，仍等于入射时的速率。'
                        : '洛伦兹力不做功，只有电场力改变粒子的动能；末速率取自轨迹终点的速度。',
                    formula: `v = ${fmt(finalSpeed)} m/s`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(result),
            controls: makeControls('em-combined-field')
        }
    };
}

function buildProblem(
    draft: ProblemDraft,
    charge: number,
    mass: number,
    electricFieldY: number,
    magneticFieldZ: number,
    speed: number,
    duration: number,
    sampleCount: number,
    bypassField: number
): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'em-combined-field',
        bodies: [
            {
                id: 'particle',
                mass: { value: mass, unit: 'kg' },
                charge: { value: charge, unit: 'C' },
                position: { x: 0, y: 0 },
                velocity: { x: speed, y: 0 }
            }
        ],
        environment: {
            electricField: { enabled: true, fieldVector: { x: bypassField, y: electricFieldY } },
            magneticField: { enabled: true, fieldStrength: magneticFieldZ }
        },
        timeConfig: { duration, sampleCount }
    };
}

/** 场景：粒子在 x-y 平面内的轨迹，横纵坐标单位相同 */
function buildScene(result: SimulationResult): SceneData {
    const trajectory = result.trajectories[0] ?? [];
    const lastIndex = trajectory.length - 1;
    const stride = Math.max(1, Math.ceil(lastIndex / (MAX_SCENE_POINTS - 1)));
    const points = trajectory
        .filter((_, index) => index % stride === 0 || index === lastIndex)
        .map(point => ({ x: normalizeZero(point.position.x), y: normalizeZero(point.position.y), t: point.t }));
    return {
        xLabel: 'x',
        yLabel: 'y',
        unit: 'm',
        series: [{ id: 'trajectory', label: '粒子轨迹', kind: 'trajectory', points }]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
