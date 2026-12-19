import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 一维匀速直线运动 — 接入 core 的 `uniform-linear` 模型。
 *
 * 草稿参数：initialVelocity (m/s，带符号)、duration (s)
 * core 输入：物体位于原点，速度 (v₀, 0)
 * core 输出：位移取自轨迹终点的位置。
 *
 * 位移必须带符号：core 的 x_t 图表与 maxValues.speed / distance 给出的是路程（恒为非负），
 * 而题目求的是位移，v₀ 为负时位移也为负。因此答案与图线都取自 core 的轨迹，而不是 core 的图表。
 */
export function solveUniformLinear(draft: ProblemDraft): SolveResult {
    const velocityCheck = validateParameter(draft, 'uniform-linear', 'initialVelocity');
    if (!velocityCheck.ok) return velocityCheck;
    const durationCheck = validateParameter(draft, 'uniform-linear', 'duration');
    if (!durationCheck.ok) return durationCheck;
    const velocity = velocityCheck.value;
    const duration = durationCheck.value;

    const outcome = runCore(buildProblem(draft, velocity, duration));
    if (!outcome.ok) return outcome;

    const finalPoint = outcome.result.trajectories[0]?.at(-1);
    if (!finalPoint) return fail('CORE_INCONSISTENT', '引擎未返回运动终点');
    // 物体从原点出发，因此位置的 x 分量就是位移；答案与图线取同一个量，方向自然一致
    const displacement = normalizeZero(finalPoint.position.x);
    if (!Number.isFinite(displacement)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的位移');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '位移', quantity: quantity(displacement, 'm') }],
            steps: [
                {
                    id: 'velocity',
                    title: '确认速度',
                    explanation: '匀速直线运动的速度保持不变，任意时刻的速度都等于初速度。',
                    formula: `v = v₀ = ${fmt(velocity)} m/s`,
                    seriesIds: []
                },
                {
                    id: 'displacement',
                    title: '求位移',
                    explanation: '位移等于速度乘以时间，符号与速度相同。',
                    formula: `x = v₀t = ${fmt(velocity)}×${fmt(duration)} = ${fmt(displacement)} m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('uniform-linear')
        }
    };
}

function buildProblem(draft: ProblemDraft, velocity: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'uniform-linear',
        bodies: [{ id: 'particle', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: velocity, y: 0 } }],
        timeConfig: { duration, sampleCount: 200 }
    };
}

/** 场景：位移-时间图线，位移带符号，与答案同向 */
function buildScene(result: SimulationResult): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: normalizeZero(point.position.x),
        t: point.t
    })) ?? [];
    return {
        xLabel: '时间',
        yLabel: '位移',
        xUnit: 's',
        yUnit: 'm',
        unit: '',
        series: [{ id: 'trajectory', label: '位移-时间', kind: 'trajectory', points }]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
