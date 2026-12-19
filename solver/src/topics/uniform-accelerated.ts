import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/** 一维匀变速运动：复用 core 的 uniform-accelerated 模型，以竖直分量表示直线运动。 */
export function solveUniformAccelerated(draft: ProblemDraft): SolveResult {
    const v0Check = validateParameter(draft, 'uniform-accelerated', 'initialVelocity');
    if (!v0Check.ok) return v0Check;
    const aCheck = validateParameter(draft, 'uniform-accelerated', 'acceleration');
    if (!aCheck.ok) return aCheck;
    const tCheck = validateParameter(draft, 'uniform-accelerated', 'duration');
    if (!tCheck.ok) return tCheck;
    const v0 = v0Check.value;
    const acceleration = aCheck.value;
    const duration = tCheck.value;

    const coreAcceleration = acceleration === 0 ? 0 : -Math.abs(acceleration);
    const outcome = runCore(buildProblem(draft, v0, coreAcceleration, duration));
    if (!outcome.ok) return outcome;
    const result = outcome.result;
    const finalPoint = result.trajectories[0]?.at(-1);
    if (!finalPoint) return fail('UNSOLVABLE', '引擎未给出运动终点');

    // 取竖直分量作为一维坐标，并保留用户给出的加速度符号。
    const finalVelocity = acceleration === 0 ? v0 : v0 + acceleration * duration;
    const displacement = v0 * duration + 0.5 * acceleration * duration * duration;

    if (!Number.isFinite(finalVelocity) || !Number.isFinite(displacement)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的末速度或位移');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '末速度', quantity: quantity(finalVelocity, 'm/s') },
                { label: '位移', quantity: quantity(displacement, 'm') }
            ],
            steps: [
                {
                    id: 'velocity',
                    title: '求末速度',
                    explanation: '匀变速直线运动的速度随时间线性变化。',
                    formula: `v = v₀ + at = ${fmt(v0)} + ${fmt(acceleration)}×${fmt(duration)} = ${fmt(finalVelocity)} m/s`,
                    seriesIds: ['velocity-time']
                },
                {
                    id: 'displacement',
                    title: '求位移',
                    explanation: '位移由初速度项与匀加速项共同决定。',
                    formula: `x = v₀t + ½at² = ${fmt(v0)}×${fmt(duration)} + ½×${fmt(acceleration)}×${fmt(duration)}² = ${fmt(displacement)} m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(result, displacement),
            controls: makeControls('uniform-accelerated')
        }
    };
}

function buildProblem(draft: ProblemDraft, v0: number, acceleration: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'uniform-accelerated',
        bodies: [{ id: 'particle', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: v0 } }],
        environment: {
            gravity: { enabled: true, value: Math.abs(acceleration) },
            ground: { enabled: false, y: 0 }
        },
        timeConfig: { duration, sampleCount: 200 }
    };
}

function buildScene(result: SimulationResult, displacement: number): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: point.position.y,
        t: point.t
    })) ?? [];
    const vPoints = result.trajectories[0]?.map(point => ({ x: point.t, y: point.velocity.y, t: point.t })) ?? [];
    const pad = Math.max(Math.abs(displacement), 1) * 0.05;
    return {
        xLabel: '时间',
        yLabel: '位移',
        xUnit: 's',
        yUnit: 'm',
        unit: '',
        series: [
            { id: 'velocity-time', label: '速度-时间', kind: 'guide', points: vPoints },
            { id: 'trajectory', label: '位移-时间', kind: 'trajectory', points: [{ x: 0, y: 0 }, ...points.map(p => ({ x: p.x, y: p.y, t: p.t })), { x: points.at(-1)?.x ?? 0, y: pad }] }
        ]
    };
}
