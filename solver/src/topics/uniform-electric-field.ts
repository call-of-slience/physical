import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 匀强电场中的带电粒子 — 接入 core 的 `uniform-electric-field` 模型。
 *
 * 草稿参数：charge (C，带符号)、mass (kg)、electricFieldY (N/C，带符号)、speed (m/s)、duration (s)
 * 约定（shared/README.md）：粒子沿 +x 入射，电场沿 y 轴，忽略重力。
 * core 输入：粒子位于原点，速度 (v₀, 0)，电场 (0, E_y)
 * core 输出：加速度取自 core 算出的加速度分量，偏移取自轨迹终点的位置。
 *
 * 加速度与偏移都带符号，符号由 charge 与 electricFieldY 的乘积决定：
 * 两者同号时粒子向 +y 偏转，异号时向 −y 偏转。
 */
export function solveUniformElectricField(draft: ProblemDraft): SolveResult {
    const chargeCheck = validateParameter(draft, 'uniform-electric-field', 'charge');
    if (!chargeCheck.ok) return chargeCheck;
    const massCheck = validateParameter(draft, 'uniform-electric-field', 'mass');
    if (!massCheck.ok) return massCheck;
    const fieldCheck = validateParameter(draft, 'uniform-electric-field', 'electricFieldY');
    if (!fieldCheck.ok) return fieldCheck;
    const speedCheck = validateParameter(draft, 'uniform-electric-field', 'speed');
    if (!speedCheck.ok) return speedCheck;
    const durationCheck = validateParameter(draft, 'uniform-electric-field', 'duration');
    if (!durationCheck.ok) return durationCheck;
    const charge = chargeCheck.value;
    const mass = massCheck.value;
    const electricFieldY = fieldCheck.value;
    const speed = speedCheck.value;
    const duration = durationCheck.value;

    const outcome = runCore(buildProblem(draft, charge, mass, electricFieldY, speed, duration));
    if (!outcome.ok) return outcome;

    const trajectory = outcome.result.trajectories[0];
    const finalPoint = trajectory?.at(-1);
    const accelerationY = trajectory?.[0]?.acceleration?.y;
    if (!finalPoint || accelerationY === undefined) {
        return fail('CORE_INCONSISTENT', '引擎未返回运动终点或加速度');
    }
    const offset = normalizeZero(finalPoint.position.y);
    if (!Number.isFinite(offset) || !Number.isFinite(accelerationY)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的偏移或加速度');
    }

    // 电场力方向：F = qE。q 与 E 同号时沿 +y，异号时沿 −y
    const forceDirection = charge * electricFieldY > 0 ? '+y' : '−y';

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '加速度', quantity: quantity(accelerationY, 'm/s²') },
                { label: '偏移', quantity: quantity(offset, 'm') }
            ],
            steps: [
                {
                    id: 'force',
                    title: '判断电场力方向',
                    explanation: `粒子带${charge > 0 ? '正' : '负'}电，电场沿 y 轴${electricFieldY > 0 ? '正向' : '负向'}，由 F = qE 可知电场力沿 ${forceDirection} 方向；忽略重力，粒子只受电场力。`,
                    formula: `F = qE，方向沿 ${forceDirection}`,
                    seriesIds: []
                },
                {
                    id: 'acceleration',
                    title: '求加速度',
                    explanation: '由牛顿第二定律，加速度等于电场力除以质量，方向与电场力相同。',
                    formula: `a = qE/m = ${fmt(accelerationY)} m/s²`,
                    seriesIds: []
                },
                {
                    id: 'offset',
                    title: '求偏移',
                    explanation: '粒子沿 +x 方向匀速前进，沿 y 方向做初速度为零的匀加速运动，偏移由匀加速位移公式求得。',
                    formula: `y = ½at² = ½×${fmt(accelerationY)}×${fmt(duration)}² = ${fmt(offset)} m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('uniform-electric-field')
        }
    };
}

function buildProblem(
    draft: ProblemDraft,
    charge: number,
    mass: number,
    electricFieldY: number,
    speed: number,
    duration: number
): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'uniform-electric-field',
        bodies: [
            {
                id: 'particle',
                mass: { value: mass, unit: 'kg' },
                charge: { value: charge, unit: 'C' },
                position: { x: 0, y: 0 },
                velocity: { x: speed, y: 0 }
            }
        ],
        environment: { electricField: { enabled: true, fieldVector: { x: 0, y: electricFieldY } } },
        timeConfig: { duration, sampleCount: 200 }
    };
}

/** 场景：偏移-时间图线，偏移带符号，与答案同向 */
function buildScene(result: SimulationResult): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: normalizeZero(point.position.y),
        t: point.t
    })) ?? [];
    return {
        xLabel: '时间',
        yLabel: '偏移',
        xUnit: 's',
        yUnit: 'm',
        unit: '',
        series: [{ id: 'trajectory', label: '偏移-时间', kind: 'trajectory', points }]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
