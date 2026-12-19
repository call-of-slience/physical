import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/** 碰撞发生的时刻 (s)，以及图线覆盖的时长 (s)：碰撞位于图线的正中 */
const COLLISION_TIME = 1;
const DURATION = 2 * COLLISION_TIME;

/**
 * 一维完全弹性碰撞 — 接入 core 的 `collision-elastic` 模型。
 *
 * 草稿参数：m1 (kg)、m2 (kg)、v1 (m/s，带符号)、v2 (m/s，带符号)
 * 约定（shared/README.md）：碰撞前物体 1 在左侧，v1 > v2；两个速度沿同一轴给出，求碰后速度。
 * core 输入：物体 1 在原点，物体 2 在 x = v1 − v2 处，两物体在 t = 1 s 相遇；
 * 恢复系数由模型固定为 1（完全弹性）。
 * core 输出：碰后速度取自轨迹终点的速度分量；速度-时间图线取自轨迹的各采样点。
 *
 * 题目不给出两物体的初始距离，这里取 v1 − v2，使两物体恰好在 1 s 后相遇：
 * 相对速度为 v1 − v2，相距 v1 − v2 时接近所需的时间正好是 1 s。初始距离不影响碰后速度。
 *
 * v1 ≤ v2 时物体 1 追不上物体 2，两物体不会碰撞，碰后速度无定义，返回 UNSOLVABLE，
 * 而不是给出一个并不发生的碰撞的答案。
 */
export function solveCollisionElastic(draft: ProblemDraft): SolveResult {
    const m1Check = validateParameter(draft, 'collision-elastic', 'm1');
    if (!m1Check.ok) return m1Check;
    const m2Check = validateParameter(draft, 'collision-elastic', 'm2');
    if (!m2Check.ok) return m2Check;
    const v1Check = validateParameter(draft, 'collision-elastic', 'v1');
    if (!v1Check.ok) return v1Check;
    const v2Check = validateParameter(draft, 'collision-elastic', 'v2');
    if (!v2Check.ok) return v2Check;
    const m1 = m1Check.value;
    const m2 = m2Check.value;
    const v1 = v1Check.value;
    const v2 = v2Check.value;

    // 只有 v1 > v2 时物体 1 才能追上物体 2 并发生碰撞
    if (v1 <= v2) {
        return fail('UNSOLVABLE', `碰前需满足 v1 > v2（物体 1 在左侧追上物体 2），当前 v1 = ${fmt(v1)} m/s、v2 = ${fmt(v2)} m/s，两物体不会碰撞`);
    }

    const outcome = runCore(buildProblem(draft, m1, m2, v1, v2));
    if (!outcome.ok) return outcome;
    const result = outcome.result;

    const trajectory1 = result.trajectories[0];
    const trajectory2 = result.trajectories[1];
    const final1 = trajectory1?.at(-1);
    const final2 = trajectory2?.at(-1);
    if (!final1 || !final2 || trajectory1 === undefined || trajectory2 === undefined) {
        return fail('CORE_INCONSISTENT', '引擎未返回两物体的碰后状态');
    }
    const finalVelocity1 = normalizeZero(final1.velocity.x);
    const finalVelocity2 = normalizeZero(final2.velocity.x);
    if (!Number.isFinite(finalVelocity1) || !Number.isFinite(finalVelocity2)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的碰后速度');
    }
    // 碰后物体 1 的速度不大于物体 2（v1' ≤ v2'），否则两物体会再次相撞，与「只碰撞一次」矛盾
    if (finalVelocity1 > finalVelocity2) {
        return fail('CORE_INCONSISTENT', '引擎给出的碰后速度使两物体再次相撞');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '物体 1 碰后速度', quantity: quantity(finalVelocity1, 'm/s') },
                { label: '物体 2 碰后速度', quantity: quantity(finalVelocity2, 'm/s') }
            ],
            steps: [
                {
                    id: 'momentum',
                    title: '动量守恒',
                    explanation: '碰撞过程中两物体组成的系统不受外力，总动量守恒。速度沿同一轴，取向右为正。',
                    formula: `m₁v₁ + m₂v₂ = m₁v₁' + m₂v₂' = ${fmt(m1 * v1 + m2 * v2)} kg·m/s`,
                    seriesIds: []
                },
                {
                    id: 'kinetic-energy',
                    title: '动能守恒',
                    explanation: '完全弹性碰撞没有机械能损失，碰撞前后系统的总动能相等。',
                    formula: `½m₁v₁² + ½m₂v₂² = ½m₁v₁'² + ½m₂v₂'² = ${fmt(0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2)} J`,
                    seriesIds: []
                },
                {
                    id: 'velocity1',
                    title: '求物体 1 的碰后速度',
                    explanation: '联立动量守恒与动能守恒两式，解出物体 1 的碰后速度。',
                    formula: `v₁' = ((m₁−m₂)v₁ + 2m₂v₂)/(m₁+m₂) = ${fmt(finalVelocity1)} m/s`,
                    seriesIds: ['velocity1']
                },
                {
                    id: 'velocity2',
                    title: '求物体 2 的碰后速度',
                    explanation: '由动量守恒与动能守恒可以导出：碰后相对速度与碰前相对速度大小相等、方向相反。',
                    formula: `v₂' = (2m₁v₁ + (m₂−m₁)v₂)/(m₁+m₂) = ${fmt(finalVelocity2)} m/s`,
                    seriesIds: ['velocity2']
                }
            ],
            scene: buildScene(trajectory1, trajectory2),
            controls: makeControls('collision-elastic')
        }
    };
}

function buildProblem(draft: ProblemDraft, m1: number, m2: number, v1: number, v2: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'collision-elastic',
        bodies: [
            { id: 'object1', mass: { value: m1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: v1, y: 0 } },
            { id: 'object2', mass: { value: m2, unit: 'kg' }, position: { x: v1 - v2, y: 0 }, velocity: { x: v2, y: 0 } }
        ],
        timeConfig: { duration: DURATION, sampleCount: 200 }
    };
}

/**
 * 场景：两个物体的速度-时间图线，横轴为时间、纵轴为带符号的速度。
 * 碰撞发生在 t = 1 s，图线覆盖碰撞前后各 1 s；碰前速度与碰后速度都可以从图上读出，
 * 图线的终点即答案中的碰后速度。所有点都在时间-速度平面上，量纲一致。
 */
function buildScene(trajectory1: SimulationResult['trajectories'][number], trajectory2: SimulationResult['trajectories'][number]): SceneData {
    const toPoints = (trajectory: SimulationResult['trajectories'][number]) =>
        trajectory.map(point => ({ x: point.t, y: normalizeZero(point.velocity.x), t: point.t }));
    return {
        xLabel: '时间',
        yLabel: '速度',
        xUnit: 's',
        yUnit: 'm/s',
        unit: '',
        series: [
            { id: 'velocity1', label: '物体 1', kind: 'trajectory', points: toPoints(trajectory1) },
            { id: 'velocity2', label: '物体 2', kind: 'trajectory', points: toPoints(trajectory2) }
        ]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
