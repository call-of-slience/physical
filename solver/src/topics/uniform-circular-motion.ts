import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 匀速圆周运动 — 接入 core 的 `uniform-circular-motion` 模型。
 *
 * 草稿参数：radius (m)、angularVelocity (rad/s)、mass (kg)
 * 约定（shared/README.md）：物体在水平面内做匀速圆周运动，求线速度、周期和向心力。
 * core 输入：圆心在原点，物体从 (r, 0) 出发，逆时针运动；不设置圆锥摆参数。
 * core 输出：线速度、周期与向心力取自 diagnostics.maxValues。
 *
 * 求解分两遍：第一遍只用 1 个采样点取得周期，第二遍以恰好一个周期重新求解，
 * 使轨迹绕行一周后闭合。只画一个周期，而不是任意时长，是因为题目没有给出时长。
 */
export function solveUniformCircularMotion(draft: ProblemDraft): SolveResult {
    const radiusCheck = validateParameter(draft, 'uniform-circular-motion', 'radius');
    if (!radiusCheck.ok) return radiusCheck;
    const omegaCheck = validateParameter(draft, 'uniform-circular-motion', 'angularVelocity');
    if (!omegaCheck.ok) return omegaCheck;
    const massCheck = validateParameter(draft, 'uniform-circular-motion', 'mass');
    if (!massCheck.ok) return massCheck;
    const radius = radiusCheck.value;
    const omega = omegaCheck.value;
    const mass = massCheck.value;

    // 第一遍：线速度、周期与向心力在采样之前算出，与时长无关
    const first = runCore(buildProblem(draft, radius, omega, mass, 1));
    if (!first.ok) return first;
    const speed = maxValue(first.result, 'maxSpeed');
    const period = maxValue(first.result, 'period');
    const centripetalForce = maxValue(first.result, 'centripetalForce');
    if (speed === null || period === null || centripetalForce === null || speed <= 0 || period <= 0) {
        return fail('UNSOLVABLE', '物体不做圆周运动，线速度、周期与向心力无定义');
    }

    // 第二遍：恰好一个周期，轨迹闭合
    const second = runCore(buildProblem(draft, radius, omega, mass, period));
    if (!second.ok) return second;

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '线速度', quantity: quantity(speed, 'm/s') },
                { label: '周期', quantity: quantity(period, 's') },
                { label: '向心力', quantity: quantity(centripetalForce, 'N') }
            ],
            steps: [
                {
                    id: 'speed',
                    title: '求线速度',
                    explanation: '线速度等于角速度与半径的乘积，方向沿圆周的切线。',
                    formula: `v = ωr = ${fmt(omega)}×${fmt(radius)} = ${fmt(speed)} m/s`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'period',
                    title: '求周期',
                    explanation: '周期等于圆周长除以线速度，也等于 2π 除以角速度。',
                    formula: `T = 2π/ω = 2π/${fmt(omega)} = ${fmt(period)} s`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'force',
                    title: '求向心力',
                    explanation: '向心力由合外力提供，方向始终指向圆心；大小等于质量、角速度的平方与半径的乘积。',
                    formula: `F = mω²r = ${fmt(mass)}×${fmt(omega)}²×${fmt(radius)} = ${fmt(centripetalForce)} N`,
                    seriesIds: ['trajectory', 'center']
                }
            ],
            scene: buildScene(second.result),
            controls: makeControls('uniform-circular-motion')
        }
    };
}

function buildProblem(draft: ProblemDraft, radius: number, omega: number, mass: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'uniform-circular-motion',
        bodies: [{ id: 'object', mass: { value: mass, unit: 'kg' }, position: { x: radius, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { circularMotion: { center: { x: 0, y: 0 }, radius, angularVelocity: omega } },
        timeConfig: { duration, sampleCount: 360 }
    };
}

/** 场景：一周的轨迹 + 圆心标记；轨迹点直接取自 core 的采样 */
function buildScene(result: SimulationResult): SceneData {
    const points = result.trajectories[0]?.map(point => ({ x: normalizeZero(point.position.x), y: normalizeZero(point.position.y), t: point.t })) ?? [];
    return {
        xLabel: 'x',
        yLabel: 'y',
        unit: 'm',
        series: [
            { id: 'center', label: '圆心', kind: 'guide', points: [{ x: 0, y: 0 }] },
            { id: 'trajectory', label: '物体轨迹', kind: 'trajectory', points }
        ]
    };
}

/** 把 -0 归一化为 0，避免圆周与坐标轴的交点输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
