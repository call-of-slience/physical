import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 匀强磁场 — 接入 core 的 `uniform-magnetic-field` 模型。
 *
 * 草稿参数：mass (kg)、charge (C，带符号)、speed (m/s)、field (T，带符号)
 * 约定（shared/README.md）：初速度沿 +x，磁场沿 z 轴；field 的符号即 z 分量的正负。
 * core 输入：粒子位于原点，速度 (v₀, 0)，磁场 fieldStrength = field
 * core 输出：回旋半径与周期取自 diagnostics.maxValues。
 *
 * 回旋周期通常远小于 1 s，因此先用任意时长求出周期，再以恰好一个周期重新求解，
 * 使轨迹绕行一周后闭合。
 */
export function solveMagneticField(draft: ProblemDraft): SolveResult {
    const checked_mass = validateParameter(draft, 'uniform-magnetic-field', 'mass');
    if (!checked_mass.ok) return checked_mass;
    const mass = checked_mass.value;
    const checked_charge = validateParameter(draft, 'uniform-magnetic-field', 'charge');
    if (!checked_charge.ok) return checked_charge;
    const charge = checked_charge.value;
    const checked_speed = validateParameter(draft, 'uniform-magnetic-field', 'speed');
    if (!checked_speed.ok) return checked_speed;
    const speed = checked_speed.value;
    const checked_field = validateParameter(draft, 'uniform-magnetic-field', 'field');
    if (!checked_field.ok) return checked_field;
    const field = checked_field.value;
    // 第一遍：半径与周期在采样之前算出，与时长无关；用最少的采样点只为取得周期
    const first = runCore({ ...buildProblem(draft, mass, charge, speed, field, 1), timeConfig: { duration: 1, sampleCount: 1 } });
    if (!first.ok) return first;
    const radius = maxValue(first.result, 'cyclotronRadius');
    const period = maxValue(first.result, 'cyclotronPeriod');
    if (radius === null || period === null || radius <= 0 || period <= 0) {
        return fail('UNSOLVABLE', '粒子不做圆周运动，回旋半径与周期无定义');
    }

    // 第二遍：恰好一个周期，轨迹闭合
    const second = runCore(buildProblem(draft, mass, charge, speed, field, period));
    if (!second.ok) return second;
    const result = second.result;

    // 洛伦兹力大小 F = |q|vB（方向由左手定则判断，见 direction 步骤）
    const lorentzForce = Math.abs(charge) * speed * Math.abs(field);

    // 偏转方向：F = q v × B。v 沿 +x、B 沿 +z 时 v×B = (0,−1,0)，正电荷受力沿 −y（顺时针）。
    const clockwise = charge * field > 0;

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '洛伦兹力', quantity: quantity(lorentzForce, 'N') },
                { label: '回旋半径', quantity: quantity(radius, 'm') },
                { label: '回旋周期', quantity: quantity(period, 's') }
            ],
            steps: [
                {
                    id: 'lorentz',
                    title: '求洛伦兹力',
                    explanation: '速度垂直于磁场，洛伦兹力大小等于电荷量、速率与磁感应强度的乘积。',
                    formula: `F = |q|vB = ${fmt(Math.abs(charge))} × ${fmt(speed)} × ${fmt(Math.abs(field))} = ${fmt(lorentzForce)} N`,
                    seriesIds: []
                },
                {
                    id: 'radius',
                    title: '求回旋半径',
                    explanation: '洛伦兹力不做功，只改变速度方向；它提供向心力，由此解出半径。',
                    formula: `r = mv/(|q|B) = ${fmt(mass)}×${fmt(speed)}/(${fmt(Math.abs(charge))}×${fmt(Math.abs(field))}) = ${fmt(radius)} m`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'period',
                    title: '求回旋周期',
                    explanation: '周期等于圆周长除以速率，与速率大小无关。',
                    formula: `T = 2πm/(|q|B) = ${fmt(period)} s`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'direction',
                    title: '判断偏转方向',
                    explanation: `初速度沿 +x，磁场沿 z 轴${field > 0 ? '正向' : '负向'}，电荷为${charge > 0 ? '正' : '负'}。由左手定则（或 F = qv×B），粒子向${clockwise ? '−y' : '+y'} 方向偏转，沿${clockwise ? '顺时针' : '逆时针'}方向做圆周运动。`,
                    seriesIds: ['trajectory', 'center']
                }
            ],
            scene: buildScene(result, radius),
            controls: makeControls('uniform-magnetic-field')
        }
    };
}

function buildProblem(
    draft: ProblemDraft,
    mass: number,
    charge: number,
    speed: number,
    field: number,
    duration: number
): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'uniform-magnetic-field',
        bodies: [
            {
                id: 'particle',
                mass: { value: mass, unit: 'kg' },
                charge: { value: charge, unit: 'C' },
                position: { x: 0, y: 0 },
                velocity: { x: speed, y: 0 }
            }
        ],
        environment: { magneticField: { enabled: true, fieldStrength: field } },
        timeConfig: { duration, sampleCount: 360 }
    };
}

/** 场景：轨迹 + 圆心标记；轨迹点直接取自 core 的采样 */
function buildScene(result: SimulationResult, radius: number): SceneData {
    const points = result.trajectories[0]?.map(point => ({ x: point.position.x, y: point.position.y, t: point.t })) ?? [];
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const center = {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2
    };
    return {
        xLabel: 'x',
        yLabel: 'y',
        unit: 'm',
        series: [
            { id: 'center', label: '圆心', kind: 'guide', points: [center] },
            { id: 'trajectory', label: '粒子轨迹', kind: 'trajectory', points }
        ]
    };
}
