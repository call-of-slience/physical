import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, Quantity, SolveResult, Topic } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { TOPIC_SPECS } from '../src/specs.ts';
import { gyroPeriodsOf, sampleCountFor } from '../src/topics/em-combined-field.ts';
import { makeDraft, q } from './helpers.ts';

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

/**
 * 第三批四个题型的验收：匀速圆周运动、一维完全弹性碰撞、力的合成、电磁复合场。
 *
 * 期望值全部来自独立的手算，不引用求解器或 core 的输出。
 * 同时核对「答案与图线同源同向」：场景曲线与答案取自同一来源，每张图只含同量纲的图线。
 */

const draft = (topic: Topic, parameters: Record<string, Quantity>): ProblemDraft => makeDraft(topic, parameters);

function answersOf(result: SolveResult): Record<string, number> {
    if (!result.ok) throw new Error(result.error.message);
    return Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
}

/** 读取指定标签的答案；答案缺失时直接报错，而不是得到 undefined */
function answerValue(result: SolveResult, label: string): number {
    const value = answersOf(result)[label];
    if (value === undefined) throw new Error(`缺少答案「${label}」`);
    return value;
}

function seriesOf(result: SolveResult, id: string) {
    if (!result.ok) throw new Error(result.error.message);
    const series = result.solution.scene.series.find(entry => entry.id === id);
    if (series === undefined) throw new Error(`缺少图线「${id}」`);
    return series;
}

function expectLinkableSteps(result: SolveResult): void {
    if (!result.ok) throw new Error(result.error.message);
    const ids = new Set(result.solution.scene.series.map(series => series.id));
    expect(ids.size).toBe(result.solution.scene.series.length);
    for (const step of result.solution.steps) {
        expect(step.seriesIds.every(id => ids.has(id)), step.id).toBe(true);
        expect(step.formula === undefined || step.formula.length > 0, step.id).toBe(true);
    }
    // 至少有一步联动到图线，否则步骤与场景无法联动
    expect(result.solution.steps.some(step => step.seriesIds.length > 0)).toBe(true);
}

/** 图线上的每个点都必须是有限数 */
function expectFinitePoints(result: SolveResult): void {
    if (!result.ok) throw new Error(result.error.message);
    for (const series of result.solution.scene.series) {
        expect(series.points.length).toBeGreaterThan(0);
        for (const point of series.points) {
            expect(Number.isFinite(point.x), `${series.id} x`).toBe(true);
            expect(Number.isFinite(point.y), `${series.id} y`).toBe(true);
        }
    }
}

describe('匀速圆周运动：v = ωr，T = 2π/ω，F = mω²r', () => {
    it.each([
        // [r, ω, m, 期望 v, 期望 T, 期望 F]
        [0.5, 4, 2, 2, Math.PI / 2, 16],
        [1, 2 * Math.PI, 0.5, 2 * Math.PI, 1, 2 * Math.PI * Math.PI],
        [2, 3, 0.5, 6, (2 * Math.PI) / 3, 9],
        [0.25, 10, 1.2, 2.5, Math.PI / 5, 30]
    ])('r=%s m、ω=%s rad/s、m=%s kg 时 v=%s m/s、T=%s s、F=%s N', (radius, omega, mass, expectedSpeed, expectedPeriod, expectedForce) => {
        const result = solveProblem(draft('uniform-circular-motion', {
            radius: q(radius, 'm'), angularVelocity: q(omega, 'rad/s'), mass: q(mass, 'kg')
        }));
        const answers = answersOf(result);
        expect(answers['线速度']).toBeCloseTo(expectedSpeed, 12);
        expect(answers['周期']).toBeCloseTo(expectedPeriod, 12);
        expect(answers['向心力']).toBeCloseTo(expectedForce, 12);
        expectLinkableSteps(result);
        expectFinitePoints(result);
    });

    it('轨迹是恰好一周的圆：从 (r, 0) 出发，逆时针经 (0, r)、(−r, 0)、(0, −r) 回到出发点', () => {
        const radius = 2;
        const result = solveProblem(draft('uniform-circular-motion', {
            radius: q(radius, 'm'), angularVelocity: q(3, 'rad/s'), mass: q(1, 'kg')
        }));
        if (!result.ok) throw new Error(result.error.message);
        const points = seriesOf(result, 'trajectory').points;
        // 图线单位相同（x、y 都是 m）：填写 unit，不填写 xUnit / yUnit
        expect(result.solution.scene).toMatchObject({ xLabel: 'x', yLabel: 'y', unit: 'm' });
        expect(result.solution.scene).not.toHaveProperty('xUnit');
        expect(result.solution.scene).not.toHaveProperty('yUnit');
        expect(points[0]).toMatchObject({ x: radius, y: 0 });
        expect(points.at(-1)?.x).toBeCloseTo(radius, 9);
        expect(points.at(-1)?.y).toBeCloseTo(0, 9);
        for (const point of points) expect(Math.hypot(point.x, point.y)).toBeCloseTo(radius, 9);
        const at = (fraction: number) => points[Math.round(fraction * (points.length - 1))]!;
        expect(at(0.25)).toMatchObject({ x: expect.closeTo(0, 9), y: expect.closeTo(radius, 9) });
        expect(at(0.5)).toMatchObject({ x: expect.closeTo(-radius, 9), y: expect.closeTo(0, 9) });
        expect(at(0.75)).toMatchObject({ x: expect.closeTo(0, 9), y: expect.closeTo(-radius, 9) });
    });

    it('圆心标记在原点，半径为 0.01 m 时轨迹仍是一个完整的圆', () => {
        const result = solveProblem(draft('uniform-circular-motion', {
            radius: q(0.01, 'm'), angularVelocity: q(1000, 'rad/s'), mass: q(1000, 'kg')
        }));
        if (!result.ok) throw new Error(result.error.message);
        expect(seriesOf(result, 'center').points).toEqual([{ x: 0, y: 0 }]);
        for (const point of seriesOf(result, 'trajectory').points) expect(Math.hypot(point.x, point.y)).toBeCloseTo(0.01, 9);
        expect(answersOf(result)['向心力']).toBeCloseTo(1000 * 1000 * 1000 * 0.01, 6);
    });
});

describe('一维完全弹性碰撞：动量守恒 + 动能守恒', () => {
    it.each([
        // [m1, m2, v1, v2, 期望 v1', 期望 v2']
        // 手算：v1' = ((m1−m2)v1 + 2m2v2)/(m1+m2)，v2' = (2m1v1 + (m2−m1)v2)/(m1+m2)
        [1, 1, 4, 0, 0, 4],                 // 等质量：交换速度
        [2, 1, 3, 0, 1, 4],
        [1, 2, 3, 0, -1, 2],                // 撞击静止的更重物体后反弹
        [1, 1, 3, -3, -3, 3],               // 相向而行，等质量交换速度
        [3, 1, 2, 1, 1.5, 2.5],             // 追赶：v1 > v2 > 0
        [1, 5, 4, 1, -1, 2],
        [0.5, 2, -1, -4, -5.8, -2.8],        // 两者都向左运动，物体 1 在左侧且向右相对更快
        [2, 3, 6, -2, -3.6, 4.4]
    ])('m₁=%s、m₂=%s、v₁=%s、v₂=%s 时 v₁′=%s m/s、v₂′=%s m/s', (m1, m2, v1, v2, expected1, expected2) => {
        const result = solveProblem(draft('collision-elastic', {
            m1: q(m1, 'kg'), m2: q(m2, 'kg'), v1: q(v1, 'm/s'), v2: q(v2, 'm/s')
        }));
        const answers = answersOf(result);
        expect(answers['物体 1 碰后速度']).toBeCloseTo(expected1, 12);
        expect(answers['物体 2 碰后速度']).toBeCloseTo(expected2, 12);
        expectLinkableSteps(result);
        expectFinitePoints(result);
    });

    it('碰后速度带符号：速度为 0 时不输出 -0，也不丢掉负号', () => {
        const exchanged = solveProblem(draft('collision-elastic', { m1: q(1, 'kg'), m2: q(1, 'kg'), v1: q(0, 'm/s'), v2: q(-4, 'm/s') }));
        // 等质量交换速度：物体 1 得到 v2 = −4，物体 2 得到 v1 = 0
        expect(answersOf(exchanged)['物体 1 碰后速度']).toBe(-4);
        expect(answersOf(exchanged)['物体 2 碰后速度']).toBe(0);
        expect(Object.is(answersOf(exchanged)['物体 2 碰后速度'], 0)).toBe(true);
    });

    it('碰后动量与碰前相等，碰后动能与碰前相等', () => {
        const [m1, m2, v1, v2] = [2, 3, 6, -2];
        const result = solveProblem(draft('collision-elastic', {
            m1: q(m1, 'kg'), m2: q(m2, 'kg'), v1: q(v1, 'm/s'), v2: q(v2, 'm/s')
        }));
        const after1 = answerValue(result, '物体 1 碰后速度');
        const after2 = answerValue(result, '物体 2 碰后速度');
        expect(m1 * after1 + m2 * after2).toBeCloseTo(m1 * v1 + m2 * v2, 12);
        expect(0.5 * m1 * after1 ** 2 + 0.5 * m2 * after2 ** 2).toBeCloseTo(0.5 * m1 * v1 ** 2 + 0.5 * m2 * v2 ** 2, 12);
    });

    it('速度-时间图线：碰撞前是碰前速度，碰撞后是碰后速度，终点与答案一致', () => {
        const result = solveProblem(draft('collision-elastic', {
            m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s')
        }));
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm/s', unit: '' });
        const first = seriesOf(result, 'velocity1').points;
        const second = seriesOf(result, 'velocity2').points;
        // 碰撞发生在 t = 1 s，图线覆盖 0 ~ 2 s
        expect(first[0]).toMatchObject({ x: 0, y: 3 });
        expect(second[0]).toMatchObject({ x: 0, y: 0 });
        expect(first.at(-1)).toMatchObject({ x: 2, y: 1 });
        expect(second.at(-1)).toMatchObject({ x: 2, y: 4 });
        for (const point of first) expect(point.y).toBe(point.x < 1 ? 3 : 1);
        for (const point of second) expect(point.y).toBe(point.x < 1 ? 0 : 4);
    });

    it('v1 ≤ v2 时两物体不会碰撞，返回 UNSOLVABLE 而不是给出碰后速度', () => {
        const base = { m1: q(2, 'kg'), m2: q(1, 'kg') };
        for (const [v1, v2] of [[0, 0], [3, 3], [2, 5], [-1, 0], [-4, -2]] as const) {
            const result = solveProblem(draft('collision-elastic', { ...base, v1: q(v1, 'm/s'), v2: q(v2, 'm/s') }));
            expect(result).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
            if (!result.ok) expect(result.error.message).toContain('v1 > v2');
        }
    });
});

describe('力的合成：F = √(F₁² + F₂² + 2F₁F₂cosθ)', () => {
    it.each([
        // [F1, F2, θ, 期望 F, 期望 φ（合力与 F1 的夹角，°）]
        [3, 4, 90, 5, Math.atan2(4, 3) * 180 / Math.PI],
        [3, 4, 0, 7, 0],                                 // 同向
        [3, 4, 180, 1, 180],                             // 反向，F2 更大
        [4, 3, 180, 1, 0],                               // 反向，F1 更大
        [1, 1, 60, Math.sqrt(3), 30],
        [5, 5, 120, 5, 60],
        [6, 2, 60, 2 * Math.sqrt(13), Math.atan2(2 * Math.sin(Math.PI / 3), 6 + 2 * 0.5) * 180 / Math.PI],
        [2, 3, 53, Math.sqrt(4 + 9 + 12 * Math.cos((53 * Math.PI) / 180)), Math.atan2(3 * Math.sin((53 * Math.PI) / 180), 2 + 3 * Math.cos((53 * Math.PI) / 180)) * 180 / Math.PI]
    ])('F₁=%s N、F₂=%s N、θ=%s° 时 F=%s N、φ=%s°', (f1, f2, angleDeg, expected, expectedDirection) => {
        const result = solveProblem(draft('force-composition', {
            f1: q(f1, 'N'), f2: q(f2, 'N'), angleDeg: q(angleDeg, '°')
        }));
        const answers = answersOf(result);
        expect(answers['合力']).toBeCloseTo(expected, 12);
        expect(answers['合力方向']).toBeCloseTo(expectedDirection, 12);
        expectLinkableSteps(result);
        expectFinitePoints(result);
    });

    it('90° 时合成 3 N 与 4 N 得 5 N，合力沿两分力构成的矩形对角线', () => {
        const result = solveProblem(draft('force-composition', { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') }));
        expect(answersOf(result)['合力']).toBeCloseTo(5, 12);
    });

    it('图线是合力随夹角从 0° 到 180° 的变化，当前夹角处标出合力，终点与答案一致', () => {
        const result = solveProblem(draft('force-composition', { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') }));
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: '°', yUnit: 'N', unit: '' });
        const sweep = seriesOf(result, 'sweep').points;
        expect(sweep[0]).toMatchObject({ x: 0, y: 7 });
        expect(sweep.at(-1)).toMatchObject({ x: 180, y: 1 });
        // 曲线随夹角单调减小，90° 处等于答案 5 N
        for (let i = 1; i < sweep.length; i++) expect(sweep[i]!.y).toBeLessThan(sweep[i - 1]!.y);
        const middle = sweep.reduce((best, point) => (Math.abs(point.x - 90) < Math.abs(best.x - 90) ? point : best), sweep[0]!);
        expect(middle.y).toBeCloseTo(5, 12);
        expect(seriesOf(result, 'resultant').points).toEqual([{ x: 90, y: 5 }]);
    });

    it('夹角为 0° 或 180° 时，图线端点与当前夹角的标记重合', () => {
        for (const [angleDeg, expected] of [[0, 7], [180, 1]] as const) {
            const result = solveProblem(draft('force-composition', { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(angleDeg, '°') }));
            if (!result.ok) throw new Error(result.error.message);
            expect(seriesOf(result, 'resultant').points).toEqual([{ x: angleDeg, y: expected }]);
            expect(answersOf(result)['合力']).toBeCloseTo(expected, 12);
        }
    });
});

describe('电磁复合场：F = qE + qv×B', () => {
    /**
     * 带电粒子沿 +x 入射、电场沿 y、磁场沿 z 时的解析解（漂移 + 回旋），用于手算对照：
     *   ω = qB_z/m（带符号），v_E = E_y/B_z（沿 x 的漂移速度），a = v₀ − v_E
     *   x = v_E·t + a·sin(ωt)/ω，  y = a·(cos(ωt) − 1)/ω
     *   v_x = v_E + a·cos(ωt)，   v_y = −a·sin(ωt)
     */
    function analytic(charge: number, mass: number, electricFieldY: number, magneticFieldZ: number, speed: number, duration: number) {
        const omega = (charge * magneticFieldZ) / mass;
        const drift = electricFieldY / magneticFieldZ;
        const amplitude = speed - drift;
        return {
            x: drift * duration + (amplitude * Math.sin(omega * duration)) / omega,
            y: (amplitude * (Math.cos(omega * duration) - 1)) / omega,
            speed: Math.hypot(drift + amplitude * Math.cos(omega * duration), amplitude * Math.sin(omega * duration))
        };
    }

    const solve = (charge: number, mass: number, electricFieldY: number, magneticFieldZ: number, speed: number, duration: number) =>
        solveProblem(draft('em-combined-field', {
            charge: q(charge, 'C'),
            mass: q(mass, 'kg'),
            electricFieldY: q(electricFieldY, 'N/C'),
            magneticFieldZ: q(magneticFieldZ, 'T'),
            speed: q(speed, 'm/s'),
            duration: q(duration, 's')
        }));

    it('后端代表题：q=−3 C、m=2 kg、E_y=−2 N/C、B_z=1 T、v₀=4 m/s、t=3 s', () => {
        // 手算：电场力 qE_y = (−3)×(−2) = 6 N（沿 +y），洛伦兹力 −qv₀B_z = −(−3)×4×1 = 12 N（沿 +y），粒子向 +y 偏转。
        // ω = qB_z/m = −1.5 rad/s，漂移速度 v_E = E_y/B_z = −2 m/s，回旋振幅 a = v₀ − v_E = 6 m/s。
        // x = v_E·t + a·sin(ωt)/ω = −6 + 6×sin(−4.5)/(−1.5) = −6 + 4×sin 4.5 = −9.910120 m
        // y = a·(cos ωt − 1)/ω = 6×(cos 4.5 − 1)/(−1.5) = 4×(1 − cos 4.5) = 4.843183 m
        // 末速率由能量守恒独立求出：½mv² − ½mv₀² = qE_y·y，即 v = √(v₀² + 2qE_y·y/m)
        const result = solve(-3, 2, -2, 1, 4, 3);
        const answers = answersOf(result);
        const y = 4 * (1 - Math.cos(4.5));
        const expected = analytic(-3, 2, -2, 1, 4, 3);
        // 数值积分的相位误差约为 3.7×10⁻⁴ rad，回旋半径 4 m，末位置的每个分量误差不超过 1.5×10⁻³ m。
        // 本机实测：x 偏差 1.6×10⁻⁴ m，y 偏差 7.4×10⁻⁴ m。容差取 1×10⁻³ m，在预测上限以内。
        const positionTolerance = 1e-3;
        expect(Math.abs(answers['末位置 x']! - (-6 + 4 * Math.sin(4.5)))).toBeLessThan(positionTolerance);
        expect(Math.abs(answers['末位置 y']! - y)).toBeLessThan(positionTolerance);
        expect(Math.abs(answers['末速率']! - Math.sqrt(16 + (2 * 6 * y) / 2))).toBeLessThan(positionTolerance);
        // 与解析解一致（同上，误差来自数值积分）
        expect(Math.abs(answers['末位置 x']! - expected.x)).toBeLessThan(positionTolerance);
        expect(Math.abs(answers['末位置 y']! - expected.y)).toBeLessThan(positionTolerance);
        expect(Math.abs(answers['末速率']! - expected.speed)).toBeLessThan(positionTolerance);
        expectLinkableSteps(result);
        expectFinitePoints(result);
    });

    it.each([
        // [q, m, E_y, B_z, v₀, t]
        [1, 1, 2, 1, 3, 1],
        [-1, 1, 2, 1, 3, 1],
        [1, 1, -2, 1, 3, 1],
        [1, 1, 2, -1, 3, 1],
        [-1, 1, -2, -1, 3, 1],
        [2, 0.5, 1, 0.5, 1, 2],
        [1, 1, 0, 1, 1, Math.PI]              // 只加磁场：半周期后回到 x 轴，速率为常数
    ])('q=%s、m=%s、E_y=%s、B_z=%s、v₀=%s、t=%s 时末位置与末速率与解析解一致', (charge, mass, electricFieldY, magneticFieldZ, speed, duration) => {
        const result = solve(charge, mass, electricFieldY, magneticFieldZ, speed, duration);
        const answers = answersOf(result);
        const expected = analytic(charge, mass, electricFieldY, magneticFieldZ, speed, duration);
        const positionScale = Math.max(Math.hypot(expected.x, expected.y), speed * duration);
        const speedScale = Math.max(expected.speed, speed, Math.abs(electricFieldY / magneticFieldZ));
        expect(Math.hypot(answers['末位置 x']! - expected.x, answers['末位置 y']! - expected.y) / positionScale).toBeLessThan(1e-3);
        expect(Math.abs(answers['末速率']! - expected.speed) / speedScale).toBeLessThan(1e-3);
        // 单图同量纲：x、y 都是长度
        expect(result.ok && result.solution.scene).toMatchObject({ xLabel: 'x', yLabel: 'y', unit: 'm' });
        expectLinkableSteps(result);
    });

    it('电场力与洛伦兹力反向时粒子向 +y 偏转，同向时向 −y 偏转', () => {
        // q = 1、B = 1：洛伦兹力 −qv₀B 沿 −y，大小为 v₀；电场力 qE_y 沿 E_y 的方向
        const towardPositiveY = solve(1, 1, 3, 1, 1, 1);      // F_E = 3 N > F_B = 1 N，合力沿 +y
        const towardNegativeY = solve(1, 1, -3, 1, 1, 1);     // F_E = −3 N 与 F_B 同向，合力沿 −y
        expect(answerValue(towardPositiveY, '末位置 y')).toBeGreaterThan(0);
        expect(answerValue(towardNegativeY, '末位置 y')).toBeLessThan(0);
        expect(seriesOf(towardPositiveY, 'trajectory').points.at(-1)?.y).toBeGreaterThan(0);
        expect(seriesOf(towardNegativeY, 'trajectory').points.at(-1)?.y).toBeLessThan(0);
    });

    it('轨迹终点的 x、y 与答案相同', () => {
        const result = solve(-3, 2, -2, 1, 4, 3);
        if (!result.ok) throw new Error(result.error.message);
        const endpoint = seriesOf(result, 'trajectory').points.at(-1);
        const answers = answersOf(result);
        expect(endpoint?.x).toBeCloseTo(answers['末位置 x']!, 12);
        expect(endpoint?.y).toBeCloseTo(answers['末位置 y']!, 12);
    });

    describe('速度选择器边界', () => {
        // E_y = 2 N/C、B_z = 1 T 时选择速度 v = E_y/B_z = 2 m/s
        const straight = (charge: number, speed: number, electricFieldY = 2, magneticFieldZ = 1) => solve(charge, 1, electricFieldY, magneticFieldZ, speed, 1);

        it('v₀ = E_y/B_z 时电场力与洛伦兹力抵消，粒子沿直线匀速运动，与电荷无关', () => {
            // 直线运动时数值积分的偏转小于 10⁻⁹ m，来自旁路电场与积分误差
            for (const charge of [1, -1, 3, -0.5]) {
                const result = straight(charge, 2);
                expect(answersOf(result)['末位置 x']).toBeCloseTo(2, 8);
                expect(answersOf(result)['末位置 y']).toBeCloseTo(0, 8);
                expect(answersOf(result)['末速率']).toBeCloseTo(2, 8);
            }
        });

        it('电场或磁场取负时，直线条件随 E_y/B_z 的符号改变', () => {
            // 入射速率沿 +x（非负），只有 E_y/B_z > 0 时才可能满足直线条件；
            // E_y 与 B_z 同号时 v = E_y/B_z > 0，异号时为负，v₀ = +|E_y/B_z| 的粒子不沿直线运动。
            for (const [electricFieldY, magneticFieldZ, selectorSpeed] of [[2, 1, 2], [-2, -1, 2], [4, 2, 2]] as const) {
                const result = straight(1, selectorSpeed, electricFieldY, magneticFieldZ);
                expect(answersOf(result)['末位置 y']).toBeCloseTo(0, 8);
                expect(answersOf(result)['末位置 x']).toBeCloseTo(selectorSpeed, 8);
            }
            for (const [electricFieldY, magneticFieldZ] of [[-2, 1], [2, -1]] as const) {
                // E_y/B_z = −2：v₀ = 2 时电场力与洛伦兹力同向，粒子偏转
                const result = straight(1, 2, electricFieldY, magneticFieldZ);
                const expected = analytic(1, 1, electricFieldY, magneticFieldZ, 2, 1);
                expect(Math.abs(expected.y)).toBeGreaterThan(0.1);
                // 数值积分的相位误差约为 5×10⁻⁴ rad，回旋半径 4 m，位置误差小于 2×10⁻³ m
                expect(answersOf(result)['末位置 y']).toBeCloseTo(expected.y, 2);
            }
        });

        it('v₀ = −E_y/B_z 时（E_y 与 B_z 异号、v₀ 沿 +x）粒子不沿直线运动', () => {
            // core 把 |v₀ + E_y/B_z| 很小的情形也当作速度选择器，直线解只对 v₀ = E_y/B_z 成立。
            // 这里 E_y/B_z = −2，v₀ = 2：电场力 qE_y = −2 N，洛伦兹力 −qv₀B_z = −2 N，两力同向，粒子向 −y 偏转。
            const result = straight(1, 2, -2, 1);
            const expected = analytic(1, 1, -2, 1, 2, 1);
            expect(expected.y).toBeLessThan(-0.1);
            // 偏转约 1.84 m，相位误差带来的偏差小于 2×10⁻³ m（相对误差 1×10⁻³）
            expect(answersOf(result)['末位置 y']).toBeCloseTo(expected.y, 3);
            expect(answersOf(result)['末位置 x']).toBeCloseTo(expected.x, 3);
        });

        it('v₀ 与 E_y/B_z 相差 1% 以内时，core 会按直线解处理，适配器改为数值积分并给出真实的偏转', () => {
            // v₀ = 1.99 m/s，E_y/B_z = 2 m/s：电场力 2 N 向上，洛伦兹力 1.99 N 向下，合力 0.01 N 沿 +y，粒子向上偏转
            const result = straight(1, 1.99);
            const expected = analytic(1, 1, 2, 1, 1.99, 1);
            // 偏转约 4.6 mm，是真实的偏转，不能被当作直线运动忽略
            expect(expected.y).toBeGreaterThan(0.004);
            expect(answersOf(result)['末位置 y']).toBeCloseTo(expected.y, 6);
            expect(Math.abs(answersOf(result)['末位置 y']!)).toBeGreaterThan(1e-3);
        });
    });

    describe('采样数与积分上限', () => {
        it('采样数由回旋周期数决定：每周期步数不少于 200，且不少于 150√周期数', () => {
            // 周期数 P = |q|B·t/(2πm)
            expect(sampleCountFor(0)).toBe(200);
            expect(sampleCountFor(0.5)).toBe(200);
            expect(sampleCountFor(1)).toBe(200);
            expect(sampleCountFor(4)).toBe(1200);       // 150×2 = 300 步/周期 × 4 个周期
            expect(sampleCountFor(16)).toBe(9600);      // 600 步/周期 × 16 个周期
            expect(sampleCountFor(76)).toBe(99408);     // 1308 步/周期，仍在预算内
            expect(sampleCountFor(76.4)).toBeNull();    // 超出 10 万步
            expect(sampleCountFor(1000)).toBeNull();
            expect(sampleCountFor(Number.POSITIVE_INFINITY)).toBeNull();
        });

        it('周期数只取决于 |q|、|B|、t 与 m，与场和电荷的符号无关', () => {
            expect(gyroPeriodsOf(-3, -1, 3, 2)).toBeCloseTo(gyroPeriodsOf(3, 1, 3, 2), 12);
            expect(gyroPeriodsOf(1.6e-19, 0.01, 1e-6, 9.11e-31)).toBeCloseTo((1.6e-19 * 0.01 * 1e-6) / (2 * Math.PI * 9.11e-31), 12);
        });

        it('超出采样上限的组合在积分之前返回 UNSOLVABLE，不调用 core', async () => {
            const core = await import('physics-core');
            vi.clearAllMocks();
            // 电子在 0.01 T 的磁场中，1 μs 内约 280 个回旋周期
            const result = solve(-1.6e-19, 9.11e-31, 1e3, 0.01, 1e5, 1e-6);
            expect(result).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
            if (!result.ok) {
                expect(result.error.message).toContain('缩短运动时长');
                expect(result.error.message).toContain('磁感应强度');
            }
            expect(vi.mocked(core.solveProblem).mock.calls.length).toBe(0);
        });

        it('预算内与预算外的边界：同一粒子在 76 个周期时可解，76.4 个周期时不可解', () => {
            // m = 0.02 kg、B = 1 T、t = 3 s，取 |q| 使周期数分别为 76 与 76.4
            const chargeFor = (periods: number) => (periods * 2 * Math.PI * 0.02) / 3;
            const inside = solve(-chargeFor(76), 0.02, -2, 1, 4, 3);
            const outside = solve(-chargeFor(76.4), 0.02, -2, 1, 4, 3);
            expect(inside.ok).toBe(true);
            if (inside.ok) {
                const points = inside.solution.scene.series[0]!.points;
                expect(points.length).toBeLessThanOrEqual(4096);
                expect(points[0]?.t).toBe(0);
                expect(points.at(-1)?.t).toBe(3);
            }
            expect(outside).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        });

        it('预算上限附近的精度：76 个周期时末位置与末速率与解析解的相对误差小于 1e-3', () => {
            // 这与「预算内与预算外」用同一组参数，但 v₀ ≠ E_y/B_z，粒子确实在回旋
            const chargeFor = (periods: number) => (periods * 2 * Math.PI * 0.02) / 3;
            for (const periods of [1, 10, 40, 76]) {
                for (const sign of [1, -1]) {
                    const charge = sign * chargeFor(periods);
                    const result = solve(charge, 0.02, -2, 1, 4, 3);
                    const answers = answersOf(result);
                    const expected = analytic(charge, 0.02, -2, 1, 4, 3);
                    const positionScale = Math.hypot(expected.x, expected.y);
                    expect(Math.hypot(answers['末位置 x']! - expected.x, answers['末位置 y']! - expected.y) / positionScale).toBeLessThan(1e-3);
                    expect(Math.abs(answers['末速率']! - expected.speed) / expected.speed).toBeLessThan(1e-3);
                }
            }
        });

        it('只加磁场时速率不变：磁场力不做功', () => {
            // B_z = 1 T、m = 1 kg、q = 1 C，回旋周期 2π s；在任意时刻速率都等于入射速率
            for (const [speed, duration] of [[1, Math.PI], [2, 1], [0.5, 7]] as const) {
                const result = solve(1, 1, 0, 1, speed, duration);
                // 磁场力不做功，速率守恒到浮点精度
                expect(answersOf(result)['末速率']).toBeCloseTo(speed, 8);
            }
        });

        it('电场力做功改变动能：½mv² − ½mv₀² = qE_y·y', () => {
            const [charge, mass, electricFieldY, speed, duration] = [-3, 2, -2, 4, 3];
            const result = solve(charge, mass, electricFieldY, 1, speed, duration);
            const answers = answersOf(result);
            const work = charge * electricFieldY * answers['末位置 y']!;
            expect(0.5 * mass * answers['末速率']! ** 2 - 0.5 * mass * speed ** 2).toBeCloseTo(work, 6);
        });

        it('单次求解的耗时随采样数增长，10 万步以内小于 1 s', () => {
            // 本机实测：约 200 步 0.3 ms、4750 步 2 ms、37960 步 20 ms、99408 步 56 ms（中位数）。
            // 断言只设宽松的上限，避免机器负载造成误报。
            const chargeFor = (periods: number) => (periods * 2 * Math.PI * 0.02) / 3;
            const started = performance.now();
            const result = solve(-chargeFor(76), 0.02, -2, 1, 4, 3);
            const elapsed = performance.now() - started;
            expect(result.ok).toBe(true);
            expect(elapsed).toBeLessThan(1000);
        });
    });
});

describe('第三批题型的联合边界', () => {
    it('碰撞：v1 取最小值 −100 m/s 或 v2 取最大值 100 m/s 时，另一速度在范围内取任何值都不会碰撞', () => {
        const base = { m1: q(2, 'kg'), m2: q(1, 'kg') };
        // v1 = −100 需要 v2 < −100 才能碰撞，而 v2 的下限是 −100
        for (const v2 of [-100, -50, 0, 100]) {
            expect(solveProblem(draft('collision-elastic', { ...base, v1: q(-100, 'm/s'), v2: q(v2, 'm/s') })))
                .toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        }
        // v2 = 100 需要 v1 > 100 才能碰撞，而 v1 的上限是 100
        for (const v1 of [-100, 0, 50, 100]) {
            expect(solveProblem(draft('collision-elastic', { ...base, v1: q(v1, 'm/s'), v2: q(100, 'm/s') })))
                .toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        }
    });

    it('碰撞：v1 = 100 m/s、v2 = −100 m/s 时按公式求解，动量与动能守恒', () => {
        const [m1, m2, v1, v2] = [2, 1, 100, -100];
        const result = solveProblem(draft('collision-elastic', {
            m1: q(m1, 'kg'), m2: q(m2, 'kg'), v1: q(v1, 'm/s'), v2: q(v2, 'm/s')
        }));
        // v1' = ((2−1)×100 + 2×1×(−100))/3 = −100/3，v2' = (2×2×100 + (1−2)×(−100))/3 = 500/3
        expect(answersOf(result)['物体 1 碰后速度']).toBeCloseTo(-100 / 3, 9);
        expect(answersOf(result)['物体 2 碰后速度']).toBeCloseTo(500 / 3, 9);
    });

    it('复合场：电子质量与较大的磁感应强度或时长组合时超出采样上限，返回 UNSOLVABLE', () => {
        const electron = { charge: q(-1.6e-19, 'C'), mass: q(9.11e-31, 'kg'), electricFieldY: q(1e3, 'N/C'), speed: q(1e5, 'm/s') };
        // 1 μs 内：B = 0.01 T 时约 280 个回旋周期，B = 1 T 时约 2.8 万个
        for (const magneticFieldZ of [0.01, 0.1, 1, 10]) {
            expect(solveProblem(draft('em-combined-field', { ...electron, magneticFieldZ: q(magneticFieldZ, 'T'), duration: q(1e-6, 's') })))
                .toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        }
        // 缩短时长或减小磁感应强度后可解：B = 0.001 T、t = 1 μs 约 28 个周期
        expect(solveProblem(draft('em-combined-field', { ...electron, magneticFieldZ: q(0.001, 'T'), duration: q(1e-6, 's') })).ok).toBe(true);
        // 质子在 B = 1 T、t = 1 μs 时约 0.15 个周期，可解
        expect(solveProblem(draft('em-combined-field', {
            charge: q(1.6e-19, 'C'), mass: q(1.67e-27, 'kg'), electricFieldY: q(1e3, 'N/C'),
            magneticFieldZ: q(1, 'T'), speed: q(1e5, 'm/s'), duration: q(1e-6, 's')
        })).ok).toBe(true);
    });

    it('复合场：磁感应强度或时长的绝对值决定是否超预算，与符号无关', () => {
        const base = { charge: q(-1.6e-19, 'C'), mass: q(9.11e-31, 'kg'), electricFieldY: q(1e3, 'N/C'), speed: q(1e5, 'm/s') };
        for (const sign of [1, -1]) {
            expect(solveProblem(draft('em-combined-field', { ...base, magneticFieldZ: q(sign * 0.01, 'T'), duration: q(1e-6, 's') })))
                .toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
            expect(solveProblem(draft('em-combined-field', { ...base, magneticFieldZ: q(sign * 0.001, 'T'), duration: q(1e-6, 's') })).ok).toBe(true);
        }
    });
});

describe('第三批题型的合法边界', () => {
    it('圆周运动：半径、角速度与质量都必须大于 0（core 对 ω = 0 不报错，但周期为无穷大）', () => {
        const base = { radius: q(0.5, 'm'), angularVelocity: q(4, 'rad/s'), mass: q(2, 'kg') };
        for (const key of ['radius', 'angularVelocity', 'mass'] as const) {
            expect(solveProblem(draft('uniform-circular-motion', { ...base, [key]: q(0, '') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
            expect(solveProblem(draft('uniform-circular-motion', { ...base, [key]: q(-1, '') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
    });

    it('碰撞：质量必须大于 0，速度可以取负或 0', () => {
        const base = { v1: q(3, 'm/s'), v2: q(0, 'm/s') };
        for (const key of ['m1', 'm2'] as const) {
            expect(solveProblem(draft('collision-elastic', { ...base, m1: q(2, 'kg'), m2: q(1, 'kg'), [key]: q(0, 'kg') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
        expect(solveProblem(draft('collision-elastic', { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(0, 'm/s'), v2: q(-3, 'm/s') })).ok).toBe(true);
    });

    it('力的合成：分力必须大于 0，夹角在 0° 到 180° 之间（可以为 0° 或 180°）', () => {
        const base = { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') };
        for (const key of ['f1', 'f2'] as const) {
            expect(solveProblem(draft('force-composition', { ...base, [key]: q(0, 'N') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
            expect(solveProblem(draft('force-composition', { ...base, [key]: q(-1, 'N') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
        for (const angle of [0, 180]) expect(solveProblem(draft('force-composition', { ...base, angleDeg: q(angle, '°') })).ok).toBe(true);
        for (const angle of [-1, 181]) {
            expect(solveProblem(draft('force-composition', { ...base, angleDeg: q(angle, '°') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
    });

    it('复合场：电荷量与磁感应强度不能为 0，电场强度可以取负或 0，质量必须大于 0', () => {
        const base = {
            mass: q(2, 'kg'), electricFieldY: q(-2, 'N/C'), magneticFieldZ: q(1, 'T'), speed: q(4, 'm/s'), duration: q(3, 's')
        };
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(-3, 'C') })).ok).toBe(true);
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(0, 'C') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(-3, 'C'), magneticFieldZ: q(0, 'T') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        // 只加电场（B = 0）不属于复合场，已由匀强电场题覆盖
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(-3, 'C'), electricFieldY: q(0, 'N/C') })).ok).toBe(true);
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(-3, 'C'), electricFieldY: q(1e6, 'N/C') })).ok).toBe(true);
        expect(solveProblem(draft('em-combined-field', { ...base, charge: q(-3, 'C'), mass: q(0, 'kg') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });
});

describe('第三批题型的无效输入', () => {
    const BASE: Record<string, Record<string, Quantity>> = {
        'uniform-circular-motion': { radius: q(0.5, 'm'), angularVelocity: q(4, 'rad/s'), mass: q(2, 'kg') },
        'collision-elastic': { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s') },
        'force-composition': { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') },
        'em-combined-field': {
            charge: q(-3, 'C'), mass: q(2, 'kg'), electricFieldY: q(-2, 'N/C'), magneticFieldZ: q(1, 'T'), speed: q(4, 'm/s'), duration: q(3, 's')
        }
    };

    /** 断言求解失败、不抛异常，且失败结果只含 ok 与 error */
    function expectFailure(input: unknown): void {
        let result: SolveResult | undefined;
        expect(() => {
            result = solveProblem(input as ProblemDraft);
        }).not.toThrow();
        expect(result).toBeDefined();
        expect(result!.ok).toBe(false);
        if (result!.ok) return;
        expect(result!.error.code).toBe('INVALID_PARAMETER');
        expect(result!.error.message.length).toBeGreaterThan(0);
        expect(Object.keys(result!).sort()).toEqual(['error', 'ok']);
    }

    for (const [topic, base] of Object.entries(BASE)) {
        for (const spec of TOPIC_SPECS[topic as keyof typeof TOPIC_SPECS]) {
            it(`${topic}：缺少参数 ${spec.key} 时返回 INVALID_PARAMETER`, () => {
                const parameters: Record<string, Quantity> = { ...base };
                delete parameters[spec.key];
                expectFailure(makeDraft(topic as Topic, parameters));
            });

            it(`${topic}：参数 ${spec.key} 不是有限数时返回 INVALID_PARAMETER`, () => {
                // 解析时未识别到的数值会留空，对应 NaN；其余为不符合契约的取值
                for (const value of [Number.NaN, undefined, Number.POSITIVE_INFINITY, '5', null]) {
                    const parameters: Record<string, unknown> = { ...base, [spec.key]: { value: value as number, unit: spec.unit } };
                    expectFailure({ ...makeDraft(topic as Topic, base), parameters });
                }
            });
        }

        it(`${topic}：参数项不是对象时返回 INVALID_PARAMETER`, () => {
            const [key] = Object.keys(base);
            const parameters: Record<string, unknown> = { ...base, [key!]: 1.5 };
            expectFailure({ ...makeDraft(topic as Topic, base), parameters });
        });
    }
});

describe('第三批题型复用 physics-core', () => {
    async function calls(): Promise<PhysicsProblem[]> {
        const core = await import('physics-core');
        return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
    }

    afterEach(() => {
        vi.clearAllMocks();
    });

    it.each([
        ['uniform-circular-motion', { radius: q(0.5, 'm'), angularVelocity: q(4, 'rad/s'), mass: q(2, 'kg') }, 'uniform-circular-motion'],
        ['collision-elastic', { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s') }, 'collision-elastic'],
        ['force-composition', { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') }, 'force-composition'],
        ['em-combined-field', { charge: q(-3, 'C'), mass: q(2, 'kg'), electricFieldY: q(-2, 'N/C'), magneticFieldZ: q(1, 'T'), speed: q(4, 'm/s'), duration: q(3, 's') }, 'em-combined-field']
    ] as const)('题型 %s 经 core 的 %s 模型求解', async (topic, parameters, model) => {
        vi.clearAllMocks();
        const result = solveProblem(draft(topic, parameters));
        expect(result.ok).toBe(true);
        const problems = await calls();
        expect(problems.length).toBeGreaterThan(0);
        expect(problems.every(problem => problem.model === model)).toBe(true);
    });

    it('圆周运动题调用 core 两次：第一次只取周期，第二次以一个周期重新采样', async () => {
        vi.clearAllMocks();
        solveProblem(draft('uniform-circular-motion', { radius: q(0.5, 'm'), angularVelocity: q(4, 'rad/s'), mass: q(2, 'kg') }));
        const problems = await calls();
        expect(problems).toHaveLength(2);
        for (const problem of problems) {
            expect(problem.constraints?.circularMotion).toEqual({ center: { x: 0, y: 0 }, radius: 0.5, angularVelocity: 4 });
            expect(problem.bodies[0]?.mass.value).toBe(2);
        }
        // 第二次的时长恰为一个周期 T = 2π/ω = π/2
        expect(problems[1]?.timeConfig.duration).toBeCloseTo(Math.PI / 2, 12);
    });

    it('碰撞题把两个带符号的速度沿 x 轴传给 core，物体 1 在物体 2 左侧', async () => {
        vi.clearAllMocks();
        solveProblem(draft('collision-elastic', { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(-1, 'm/s') }));
        const problems = await calls();
        expect(problems).toHaveLength(1);
        const [first, second] = problems[0]!.bodies;
        expect(first?.velocity).toEqual({ x: 3, y: 0 });
        expect(second?.velocity).toEqual({ x: -1, y: 0 });
        expect(first!.position.x).toBeLessThan(second!.position.x);
        expect(problems[0]?.constraints?.collision?.restitution).toBeUndefined();
    });

    it('力的合成题把两个分力与夹角传给 core，分力 1 沿 +x', async () => {
        vi.clearAllMocks();
        solveProblem(draft('force-composition', { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(53, '°') }));
        const problems = await calls();
        expect(problems).toHaveLength(1);
        expect(problems[0]?.constraints?.forceComposition).toEqual({ f1: 3, f2: 4, angleDeg: 53 });
    });

    it('复合场题把电荷、电场 y 分量、磁场 z 分量与沿 +x 的初速度原样传给 core', async () => {
        vi.clearAllMocks();
        solveProblem(draft('em-combined-field', {
            charge: q(-3, 'C'), mass: q(2, 'kg'), electricFieldY: q(-2, 'N/C'), magneticFieldZ: q(1, 'T'), speed: q(4, 'm/s'), duration: q(3, 's')
        }));
        const problems = await calls();
        expect(problems).toHaveLength(1);
        expect(problems[0]?.bodies[0]?.charge?.value).toBe(-3);
        expect(problems[0]?.bodies[0]?.velocity).toEqual({ x: 4, y: 0 });
        expect(problems[0]?.environment?.magneticField?.fieldStrength).toBe(1);
        expect(problems[0]?.environment?.electricField?.fieldVector?.y).toBe(-2);
        // 旁路电场只加在 x 方向，量级可以忽略
        const bypass = problems[0]?.environment?.electricField?.fieldVector?.x ?? 1;
        expect(Math.abs(bypass)).toBeLessThan(1e-7);
    });
});
