import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 光滑斜面下滑 — 接入 core 的 `inclined-plane` 模型。
 *
 * 草稿参数：angle (°)、gravity (m/s²)、duration (s)
 * core 输入：物体位于斜面顶端、由静止释放，摩擦系数为 0（光滑斜面）
 * core 输出：沿斜面的加速度取自 core 算出的加速度分量，位移取自轨迹终点沿斜面的分量。
 *
 * 不给 core 指定斜面长度：一旦指定，物体滑到底端就会停住，位移被截断在斜面长度以内，
 * 而题目只给出倾角、重力加速度和时长，物体在时长内不会滑出斜面。
 *
 * 位移与加速度都沿斜面向下取正，图线画的是同一条沿斜面位移-时间曲线，方向一致。
 */
export function solveInclinedPlane(draft: ProblemDraft): SolveResult {
    const angleCheck = validateParameter(draft, 'inclined-plane', 'angle');
    if (!angleCheck.ok) return angleCheck;
    const gravityCheck = validateParameter(draft, 'inclined-plane', 'gravity');
    if (!gravityCheck.ok) return gravityCheck;
    const durationCheck = validateParameter(draft, 'inclined-plane', 'duration');
    if (!durationCheck.ok) return durationCheck;
    const angle = angleCheck.value;
    const gravity = gravityCheck.value;
    const duration = durationCheck.value;

    const outcome = runCore(buildProblem(draft, angle, gravity, duration));
    if (!outcome.ok) return outcome;

    const trajectory = outcome.result.trajectories[0];
    const finalPoint = trajectory?.at(-1);
    const accelerationAlong = trajectory?.[0]?.acceleration;
    if (!finalPoint || !accelerationAlong) {
        return fail('CORE_INCONSISTENT', '引擎未返回运动终点或加速度');
    }
    const direction = inclineDirection(angle);
    const acceleration = normalizeZero(accelerationAlong.x * direction.x + accelerationAlong.y * direction.y);
    const displacement = normalizeZero(finalPoint.position.x * direction.x + finalPoint.position.y * direction.y);
    if (!Number.isFinite(acceleration) || !Number.isFinite(displacement)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的加速度或位移');
    }
    // 光滑斜面上 g > 0、θ > 0 时物体必然下滑；加速度为 0 说明引擎没有按预期求解
    if (acceleration <= 0) return fail('UNSOLVABLE', '物体没有沿斜面下滑，加速度与位移无定义');

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '加速度', quantity: quantity(acceleration, 'm/s²') },
                { label: '位移', quantity: quantity(displacement, 'm') }
            ],
            steps: [
                {
                    id: 'acceleration',
                    title: '求沿斜面的加速度',
                    explanation: '斜面光滑，物体不受摩擦力，沿斜面方向的合力等于重力沿斜面的分量。',
                    formula: `a = g·sinθ = ${fmt(gravity)}×sin${fmt(angle)}° = ${fmt(acceleration)} m/s²`,
                    seriesIds: []
                },
                {
                    id: 'displacement',
                    title: '求沿斜面的位移',
                    explanation: '物体由静止开始做匀加速直线运动，位移由匀加速位移公式求得。',
                    formula: `s = ½at² = ½×${fmt(acceleration)}×${fmt(duration)}² = ${fmt(displacement)} m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(outcome.result, direction),
            controls: makeControls('inclined-plane')
        }
    };
}

function buildProblem(draft: ProblemDraft, angle: number, gravity: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'inclined-plane',
        bodies: [{ id: 'block', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { inclinedPlane: { angle, frictionCoefficient: 0 } },
        environment: { gravity: { enabled: true, value: gravity, unit: 'm/s²' } },
        timeConfig: { duration, sampleCount: 200 }
    };
}

/** 沿斜面向下的单位向量（与 core 的 inclineDir 相同） */
function inclineDirection(angle: number): { x: number; y: number } {
    const radians = (angle * Math.PI) / 180;
    return { x: Math.cos(radians), y: -Math.sin(radians) };
}

/** 场景：沿斜面位移-时间图线，沿斜面向下取正，与答案同向 */
function buildScene(result: SimulationResult, direction: { x: number; y: number }): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: normalizeZero(point.position.x * direction.x + point.position.y * direction.y),
        t: point.t
    })) ?? [];
    return {
        xLabel: '时间',
        yLabel: '沿斜面位移',
        xUnit: 's',
        yUnit: 'm',
        unit: '',
        series: [{ id: 'trajectory', label: '沿斜面位移-时间', kind: 'trajectory', points }]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
