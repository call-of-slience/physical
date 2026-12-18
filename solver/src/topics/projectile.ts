import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 平抛运动 — 接入 core 的 `projectile` 模型。
 *
 * 草稿参数：height (m)、speed (m/s)、gravity (m/s²)
 * core 输入：发射点 (0, h)，初速 (v₀, 0)，重力 g，地面 y = 0
 * core 输出：飞行时间与射程取自 diagnostics.maxValues；轨迹止于落地。
 *
 * 先用一个足够长的模拟时长求出飞行时间，再以恰好覆盖落地的时间范围重新采样，
 * 使轨迹均匀铺满整个飞行过程（core 的轨迹止于落地）。
 */
export function solveProjectile(draft: ProblemDraft): SolveResult {
    const checked_height = validateParameter(draft, 'horizontal-projectile', 'height');
    if (!checked_height.ok) return checked_height;
    const height = checked_height.value;
    const checked_speed = validateParameter(draft, 'horizontal-projectile', 'speed');
    if (!checked_speed.ok) return checked_speed;
    const speed = checked_speed.value;
    const checked_gravity = validateParameter(draft, 'horizontal-projectile', 'gravity');
    if (!checked_gravity.ok) return checked_gravity;
    const gravity = checked_gravity.value;
    // 先由 core 求一次，得到飞行时间的精确值
    const first = runCore(buildProblem(draft, height, speed, gravity, 1e3));
    if (!first.ok) return first;
    const flightTime = maxValue(first.result, 'flightTime');
    if (flightTime === null || flightTime <= 0) {
        return fail('UNSOLVABLE', '物体不会落地，无法求出飞行时间与射程');
    }

    // 再以恰好覆盖落地的时间范围重新采样，轨迹均匀铺满整个飞行过程
    const second = runCore(buildProblem(draft, height, speed, gravity, flightTime * (1 + 1e-9)));
    if (!second.ok) return second;
    const result = second.result;

    const range = maxValue(result, 'range');
    if (range === null) return fail('UNSOLVABLE', '射程无法定义');

    const landing = result.trajectories[0]?.at(-1);
    const landingSpeed = Math.hypot(landing?.velocity.x ?? 0, landing?.velocity.y ?? 0);

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '落地时间', quantity: quantity(flightTime, 's') },
                { label: '水平射程', quantity: quantity(range, 'm') },
                { label: '落地速率', quantity: quantity(landingSpeed, 'm/s') }
            ],
            steps: [
                {
                    id: 'fall',
                    title: '求落地时间',
                    explanation: '竖直方向是自由落体运动，落地时下落高度等于 h，代入 h = ½gt²。',
                    formula: `t = √(2h/g) = √(2×${fmt(height)}/${fmt(gravity)}) = ${fmt(flightTime)} s`,
                    seriesIds: ['ground']
                },
                {
                    id: 'range',
                    title: '求水平射程',
                    explanation: '水平方向是匀速直线运动，射程等于初速度乘以落地时间。',
                    formula: `x = v₀t = ${fmt(speed)} × ${fmt(flightTime)} = ${fmt(range)} m`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'landing',
                    title: '求落地速率',
                    explanation: '落地时竖直分速度 v_y = g·t，水平分速度仍为 v₀，合速度由勾股定理求得。',
                    formula: `v = √(v₀² + (gt)²) = ${fmt(landingSpeed)} m/s`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(result, range, height),
            controls: makeControls('horizontal-projectile')
        }
    };
}

function buildProblem(draft: ProblemDraft, height: number, speed: number, gravity: number, duration: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'projectile',
        bodies: [
            {
                id: 'ball',
                mass: { value: 1, unit: 'kg' },
                position: { x: 0, y: height },
                velocity: { x: speed, y: 0 }
            }
        ],
        environment: { gravity: { enabled: true, value: gravity, unit: 'm/s²' }, ground: { enabled: true, y: 0 } },
        constraints: { projectile: { angleDeg: 0 } },
        timeConfig: { duration, sampleCount: 200 }
    };
}

/** 场景：地面导引线 + 轨迹；轨迹点直接取自 core 的采样 */
function buildScene(result: SimulationResult, range: number, height: number): SceneData {
    const points = result.trajectories[0]?.map(point => ({ x: point.position.x, y: point.position.y, t: point.t })) ?? [];
    const pad = Math.max(range, height) * 0.1;
    return {
        xLabel: '水平位移',
        yLabel: '距地高度',
        unit: 'm',
        series: [
            { id: 'ground', label: '地面', kind: 'guide', points: [{ x: 0, y: 0 }, { x: range + pad, y: 0 }] },
            { id: 'trajectory', label: '小球轨迹', kind: 'trajectory', points }
        ]
    };
}
