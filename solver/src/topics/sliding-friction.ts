import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveSlidingFriction(draft: ProblemDraft): SolveResult {
    const muCheck = validateParameter(draft, 'sliding-friction', 'frictionCoefficient');
    if (!muCheck.ok) return muCheck;
    const massCheck = validateParameter(draft, 'sliding-friction', 'mass');
    if (!massCheck.ok) return massCheck;
    const gravityCheck = validateParameter(draft, 'sliding-friction', 'gravity');
    if (!gravityCheck.ok) return gravityCheck;
    const mu = muCheck.value;
    const mass = massCheck.value;
    const gravity = gravityCheck.value;

    const outcome = runCore({
        id: draft.id,
        title: draft.statement,
        model: 'sliding-friction',
        bodies: [{ id: 'block', mass: { value: mass, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 1, y: 0 } }],
        constraints: { slidingFriction: { frictionCoefficient: mu, uniformMotion: true } },
        environment: { gravity: { enabled: true, value: gravity, unit: 'm/s²' } },
        timeConfig: { duration: 2, sampleCount: 200 }
    } satisfies PhysicsProblem);
    if (!outcome.ok) return outcome;
    const normalForce = outcome.result.diagnostics.maxValues.normalForce;
    const frictionForce = outcome.result.diagnostics.maxValues.frictionForce;
    const pullForce = outcome.result.diagnostics.maxValues.pullForce;
    if (typeof normalForce !== 'number' || typeof frictionForce !== 'number' || typeof pullForce !== 'number'
        || !Number.isFinite(normalForce) || !Number.isFinite(frictionForce) || !Number.isFinite(pullForce)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的正压力、摩擦力或拉力');
    }
    if (frictionForce < 0 || pullForce < 0) return fail('CORE_INCONSISTENT', '引擎给出了负的摩擦力或拉力');

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '滑动摩擦力', quantity: quantity(frictionForce, 'N') },
                { label: '拉力', quantity: quantity(pullForce, 'N') }
            ],
            steps: [
                {
                    id: 'normal',
                    title: '求正压力',
                    explanation: '物体在水平面上运动，竖直方向受力平衡，支持力等于重力。',
                    formula: `N = mg = ${fmt(mass)}×${fmt(gravity)} = ${fmt(normalForce)} N`,
                    seriesIds: []
                },
                {
                    id: 'friction',
                    title: '求滑动摩擦力',
                    explanation: '滑动摩擦力等于动摩擦因数与正压力的乘积。',
                    formula: `f = μN = ${fmt(mu)}×${fmt(normalForce)} = ${fmt(frictionForce)} N`,
                    seriesIds: ['friction-normal']
                },
                {
                    id: 'pull',
                    title: '求匀速拉力',
                    explanation: '物体水平匀速滑动，合力为零，因此拉力与滑动摩擦力大小相等、方向相反。',
                    formula: `F = f = ${fmt(pullForce)} N`,
                    seriesIds: ['friction-normal']
                }
            ],
            scene: buildScene(outcome.result, mu),
            controls: makeControls('sliding-friction')
        }
    };
}

function buildScene(result: SimulationResult, mu: number): SceneData {
    const points = result.charts.f_N?.points?.map(point => ({ x: point.x, y: point.y })) ?? [];
    return {
        xLabel: '正压力', yLabel: '滑动摩擦力', xUnit: 'N', yUnit: 'N', unit: '',
        series: [{ id: 'friction-normal', label: `f-正压力（μ=${fmt(mu)}）`, kind: 'trajectory', points }]
    };
}
