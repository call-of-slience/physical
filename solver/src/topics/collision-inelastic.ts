import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

const COLLISION_TIME = 1;
const DURATION = 2;

export function solveCollisionInelastic(draft: ProblemDraft): SolveResult {
    const m1Check = validateParameter(draft, 'collision-inelastic', 'm1');
    if (!m1Check.ok) return m1Check;
    const m2Check = validateParameter(draft, 'collision-inelastic', 'm2');
    if (!m2Check.ok) return m2Check;
    const v1Check = validateParameter(draft, 'collision-inelastic', 'v1');
    if (!v1Check.ok) return v1Check;
    const v2Check = validateParameter(draft, 'collision-inelastic', 'v2');
    if (!v2Check.ok) return v2Check;
    const eCheck = validateParameter(draft, 'collision-inelastic', 'restitution');
    if (!eCheck.ok) return eCheck;

    const m1 = m1Check.value;
    const m2 = m2Check.value;
    const v1 = v1Check.value;
    const v2 = v2Check.value;
    const e = eCheck.value;
    if (v1 <= v2) return fail('UNSOLVABLE', `碰前需满足 v1 > v2（物体 1 在左侧追上物体 2），当前 v1 = ${fmt(v1)} m/s、v2 = ${fmt(v2)} m/s，两物体不会碰撞`);

    const outcome = runCore(buildProblem(draft, m1, m2, v1, v2, e));
    if (!outcome.ok) return outcome;
    const trajectory1 = outcome.result.trajectories[0];
    const trajectory2 = outcome.result.trajectories[1];
    const final1 = trajectory1?.at(-1);
    const final2 = trajectory2?.at(-1);
    if (!trajectory1 || !trajectory2 || !final1 || !final2) return fail('CORE_INCONSISTENT', '引擎未返回两物体的碰后状态');

    const finalVelocity1 = normalizeZero(final1.velocity.x);
    const finalVelocity2 = normalizeZero(final2.velocity.x);
    if (!Number.isFinite(finalVelocity1) || !Number.isFinite(finalVelocity2)) return fail('CORE_INCONSISTENT', '引擎未给出有限的碰后速度');
    if (Math.abs(finalVelocity1 - finalVelocity2) < 1e-12 && e !== 0) {
        // e 不为 0 时通常不共速；浮点误差或特殊质量组合除外。
    }

    const initialMomentum = m1 * v1 + m2 * v2;
    const finalMomentum = m1 * finalVelocity1 + m2 * finalVelocity2;
    if (Math.abs(initialMomentum - finalMomentum) > 1e-8 * Math.max(1, Math.abs(initialMomentum))) {
        return fail('CORE_INCONSISTENT', '引擎给出的碰后速度不满足动量守恒');
    }
    if (e > 0 && finalVelocity1 > finalVelocity2) return fail('CORE_INCONSISTENT', '引擎给出的碰后速度使两物体反向相撞');

    const separateTerm = (e === 0 ? '完全非弹性碰撞，两物体碰后共速。' : `恢复系数 e=${fmt(e)}，碰撞过程动能不守恒。`);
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
                    explanation: '碰撞瞬间系统不受外力，总动量守恒；取向右为正。',
                    formula: `m₁v₁ + m₂v₂ = m₁v₁' + m₂v₂' = ${fmt(initialMomentum)} kg·m/s`,
                    seriesIds: []
                },
                {
                    id: 'restitution',
                    title: '恢复系数关系',
                    explanation: separateTerm,
                    formula: `v₂'−v₁'=e(v₁−v₂)`,
                    seriesIds: []
                },
                {
                    id: 'velocity1',
                    title: '求物体 1 的碰后速度',
                    explanation: '联立动量守恒与恢复系数关系，解出物体 1 的碰后速度。',
                    formula: `v₁' = ((m₁−e m₂)v₁+(1+e)m₂v₂)/(m₁+m₂) = ${fmt(finalVelocity1)} m/s`,
                    seriesIds: ['velocity1']
                },
                {
                    id: 'velocity2',
                    title: '求物体 2 的碰后速度',
                    explanation: '联立动量守恒与恢复系数关系，解出物体 2 的碰后速度。',
                    formula: `v₂' = ((m₂−e m₁)v₂+(1+e)m₁v₁)/(m₁+m₂) = ${fmt(finalVelocity2)} m/s`,
                    seriesIds: ['velocity2']
                }
            ],
            scene: buildScene(trajectory1, trajectory2),
            controls: makeControls('collision-inelastic')
        }
    };
}

function buildProblem(draft: ProblemDraft, m1: number, m2: number, v1: number, v2: number, e: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'collision-inelastic',
        bodies: [
            { id: 'object1', mass: { value: m1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: v1, y: 0 } },
            { id: 'object2', mass: { value: m2, unit: 'kg' }, position: { x: v1 - v2, y: 0 }, velocity: { x: v2, y: 0 } }
        ],
        constraints: { collision: { restitution: e } },
        timeConfig: { duration: DURATION, sampleCount: 200 }
    };
}

function buildScene(trajectory1: SimulationResult['trajectories'][number], trajectory2: SimulationResult['trajectories'][number]): SceneData {
    const toPoints = (trajectory: SimulationResult['trajectories'][number]) =>
        trajectory.map(point => ({ x: point.t, y: normalizeZero(point.velocity.x), t: point.t }));
    return {
        xLabel: '时间', yLabel: '速度', xUnit: 's', yUnit: 'm/s', unit: '',
        series: [
            { id: 'velocity1', label: '物体 1', kind: 'trajectory', points: toPoints(trajectory1) },
            { id: 'velocity2', label: '物体 2', kind: 'trajectory', points: toPoints(trajectory2) }
        ]
    };
}

function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
