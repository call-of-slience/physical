import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveNewtonSecondLaw(draft: ProblemDraft): SolveResult {
    const forceCheck = validateParameter(draft, 'newton-second-law', 'force');
    if (!forceCheck.ok) return forceCheck;
    const massCheck = validateParameter(draft, 'newton-second-law', 'mass');
    if (!massCheck.ok) return massCheck;
    const durationCheck = validateParameter(draft, 'newton-second-law', 'duration');
    if (!durationCheck.ok) return durationCheck;
    const force = forceCheck.value;
    const mass = massCheck.value;
    const duration = durationCheck.value;

    const outcome = runCore(buildProblem(draft, force, mass, duration));
    if (!outcome.ok) return outcome;
    const acceleration = force / mass;
    const finalVelocity = maxValue(outcome.result, 'maxSpeed');
    if (finalVelocity === null) return fail('CORE_INCONSISTENT', '引擎未返回末速度');
    const displacement = maxValue(outcome.result, 'displacement');
    if (displacement === null) return fail('CORE_INCONSISTENT', '引擎未返回位移');
    const result = outcome.result;
    const finalPoint = result.trajectories[0]?.at(-1);
    const signedVelocity = finalPoint?.velocity.x ?? acceleration * duration;
    const signedDisplacement = finalPoint ? finalPoint.position.x : 0.5 * acceleration * duration * duration;

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '加速度', quantity: quantity(acceleration, 'm/s²') },
                { label: '末速度', quantity: quantity(signedVelocity, 'm/s') },
                { label: '位移', quantity: quantity(signedDisplacement, 'm') }
            ],
            steps: [
                { id: 'acceleration', title: '求加速度', explanation: '由牛顿第二定律，合外力等于质量与加速度的乘积。', formula: `a = F/m = ${fmt(force)}/${fmt(mass)} = ${fmt(acceleration)} m/s²`, seriesIds: ['trajectory'] },
                { id: 'velocity', title: '求末速度', explanation: '物体从静止出发，末速度等于加速度乘以时间。', formula: `v = at = ${fmt(acceleration)}×${fmt(duration)} = ${fmt(signedVelocity)} m/s`, seriesIds: ['velocity-time'] },
                { id: 'displacement', title: '求位移', explanation: '从静止出发的匀加速位移由 ½at² 给出。', formula: `x = ½at² = ½×${fmt(acceleration)}×${fmt(duration)}² = ${fmt(signedDisplacement)} m`, seriesIds: ['trajectory'] }
            ],
            scene: buildScene(result),
            controls: makeControls('newton-second-law')
        }
    };
}

function buildProblem(draft: ProblemDraft, force: number, mass: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'newton-second-law',
        bodies: [{ id: 'block', mass: { value: mass, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        environment: { gravity: { enabled: false }, ground: { enabled: false } },
        constraints: { newtonSecondLaw: { force, includeFriction: false } },
        timeConfig: { duration, sampleCount: 200 }
    };
}

function buildScene(result: SimulationResult): SceneData {
    const trajectory = result.trajectories[0]?.map(p => ({ x: p.t, y: p.position.x, t: p.t })) ?? [];
    const velocity = result.trajectories[0]?.map(p => ({ x: p.t, y: p.velocity.x, t: p.t })) ?? [];
    return {
        xLabel: '时间', yLabel: '位移', xUnit: 's', yUnit: 'm', unit: '',
        series: [
            { id: 'trajectory', label: '位移-时间', kind: 'trajectory', points: trajectory },
            { id: 'velocity-time', label: '速度-时间', kind: 'guide', points: velocity }
        ]
    };
}
