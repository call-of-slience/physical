import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/** 一维匀变速运动：以 core 竖直分量表示直线运动，必要时反转坐标映射。 */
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

    const direction = acceleration > 0 ? -1 : 1;
    const outcome = runCore(buildProblem(draft, direction * v0, acceleration, duration));
    if (!outcome.ok) return outcome;
    const result = outcome.result;
    const finalPoint = result.trajectories[0]?.at(-1);
    if (!finalPoint) return fail('UNSOLVABLE', '引擎未给出运动终点');

    const finalVelocity = normalizeZero(direction * finalPoint.velocity.y);
    const displacement = normalizeZero(direction * finalPoint.position.y);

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
                    seriesIds: ['trajectory']
                },
                {
                    id: 'displacement',
                    title: '求位移',
                    explanation: '位移由初速度项与匀加速项共同决定。',
                    formula: `x = v₀t + ½at² = ${fmt(v0)}×${fmt(duration)} + ½×${fmt(acceleration)}×${fmt(duration)}² = ${fmt(displacement)} m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(result, direction),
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
            gravity: acceleration === 0
                ? { enabled: false }
                : { enabled: true, value: Math.abs(acceleration) },
            ground: { enabled: false, y: 0 }
        },
        timeConfig: { duration, sampleCount: 200 }
    };
}

function buildScene(result: SimulationResult, direction: number): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: normalizeZero(direction * point.position.y),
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

function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
