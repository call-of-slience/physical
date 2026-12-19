import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, Quantity, SolveResult, Topic } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

const draft = (topic: Topic, parameters: Record<string, Quantity>): ProblemDraft => makeDraft(topic, parameters);

function answersOf(result: SolveResult): Record<string, number> {
    if (!result.ok) throw new Error(result.error.message);
    return Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
}

function answerValue(result: SolveResult, label: string): number {
    const value = answersOf(result)[label];
    if (value === undefined) throw new Error(`缺少答案「${label}」`);
    return value;
}

function seriesOf(result: SolveResult, id: string) {
    if (!result.ok) throw new Error(result.error.message);
    const series = result.solution.scene.series.find(entry => entry.id === id);
    if (!series) throw new Error(`缺少图线「${id}」`);
    return series;
}

function expectFiniteLinked(result: SolveResult): void {
    if (!result.ok) throw new Error(result.error.message);
    const ids = new Set(result.solution.scene.series.map(series => series.id));
    expect(ids.size).toBe(result.solution.scene.series.length);
    for (const step of result.solution.steps) {
        expect(step.seriesIds.every(id => ids.has(id)), step.id).toBe(true);
        expect(step.formula === undefined || step.formula.length > 0, step.id).toBe(true);
    }
    expect(result.solution.steps.some(step => step.seriesIds.length > 0)).toBe(true);
    for (const series of result.solution.scene.series) {
        expect(series.points.length).toBeGreaterThan(0);
        for (const point of series.points) {
            expect(Number.isFinite(point.x), `${series.id} x`).toBe(true);
            expect(Number.isFinite(point.y), `${series.id} y`).toBe(true);
        }
    }
}

async function coreCalls(): Promise<PhysicsProblem[]> {
    const core = await import('physics-core');
    return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
}

describe('一维非弹性碰撞：恢复系数与动量守恒', () => {
    afterEach(() => vi.clearAllMocks());

    it('e=0 完全非弹性碰撞时，两物体共速为动量除以总质量', () => {
        const result = solveProblem(draft('collision-inelastic', {
            m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s'), restitution: q(0, '')
        }));
        expect(answerValue(result, '物体 1 碰后速度')).toBeCloseTo(2, 12);
        expect(answerValue(result, '物体 2 碰后速度')).toBeCloseTo(2, 12);
        expect(answerValue(result, '物体 1 碰后速度')).toBeCloseTo((2 * 3 + 1 * 0) / 3, 12);
        expectFiniteLinked(result);
    });

    it('恢复系数为 0.5 时独立核对两式手算结果', () => {
        const [m1, m2, v1, v2, e] = [2, 1, 3, 0, 0.5];
        const result = solveProblem(draft('collision-inelastic', {
            m1: q(m1, 'kg'), m2: q(m2, 'kg'), v1: q(v1, 'm/s'), v2: q(v2, 'm/s'), restitution: q(e, '')
        }));
        const expected1 = ((m1 - e * m2) * v1 + (1 + e) * m2 * v2) / (m1 + m2);
        const expected2 = ((m2 - e * m1) * v2 + (1 + e) * m1 * v1) / (m1 + m2);
        expect(answerValue(result, '物体 1 碰后速度')).toBeCloseTo(expected1, 12);
        expect(answerValue(result, '物体 2 碰后速度')).toBeCloseTo(expected2, 12);
        expect(m1 * expected1 + m2 * expected2).toBeCloseTo(m1 * v1 + m2 * v2, 12);
    });

    it('恢复系数接近 1 时速度接近弹性碰撞但保持 e<1', () => {
        const result = solveProblem(draft('collision-inelastic', {
            m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s'), restitution: q(0.999, '')
        }));
        expect(answerValue(result, '物体 1 碰后速度')).toBeCloseTo(1.001, 12);
        expect(answerValue(result, '物体 2 碰后速度')).toBeCloseTo(3.998, 12);
    });

    it('速度图线碰撞前后不混量纲，终点与答案一致', () => {
        const result = solveProblem(draft('collision-inelastic', {
            m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s'), restitution: q(0.5, '')
        }));
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm/s', unit: '' });
        expect(seriesOf(result, 'velocity1').points.at(-1)?.y).toBe(answerValue(result, '物体 1 碰后速度'));
        expect(seriesOf(result, 'velocity2').points.at(-1)?.y).toBe(answerValue(result, '物体 2 碰后速度'));
        expectFiniteLinked(result);
    });

    it('经 core 的 collision-inelastic 模型求解并传入恢复系数', async () => {
        solveProblem(draft('collision-inelastic', {
            m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s'), restitution: q(0.5, '')
        }));
        const calls = await coreCalls();
        expect(calls.some(problem => problem.model === 'collision-inelastic'
            && problem.constraints?.collision?.restitution === 0.5)).toBe(true);
    });

    it('v1 <= v2 时返回 UNSOLVABLE', () => {
        for (const [v1, v2] of [[0, 0], [3, 3], [2, 5]]) {
            const result = solveProblem(draft('collision-inelastic', {
                m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(v1!, 'm/s'), v2: q(v2!, 'm/s'), restitution: q(0.5, '')
            }));
            expect(result).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        }
    });
});

describe('滑动摩擦力：水平面 μmg 与匀速拉力', () => {
    afterEach(() => vi.clearAllMocks());

    it('m=2 kg、g=10 m/s²、μ=0.3 时 N=20 N、f=F=6 N', () => {
        const result = solveProblem(draft('sliding-friction', {
            frictionCoefficient: q(0.3, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²')
        }));
        expect(answerValue(result, '滑动摩擦力')).toBeCloseTo(6, 12);
        expect(answerValue(result, '拉力')).toBeCloseTo(6, 12);
        expectFiniteLinked(result);
    });

    it('μ=0 时摩擦力与拉力都为 0', () => {
        const result = solveProblem(draft('sliding-friction', {
            frictionCoefficient: q(0, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²')
        }));
        expect(answerValue(result, '滑动摩擦力')).toBe(0);
        expect(answerValue(result, '拉力')).toBe(0);
    });

    it('f-N 图线是直线，斜率等于 μ且横纵轴都是力', () => {
        const result = solveProblem(draft('sliding-friction', {
            frictionCoefficient: q(0.4, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²')
        }));
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: 'N', yUnit: 'N', unit: '' });
        const points = seriesOf(result, 'friction-normal').points;
        expect(points[0]?.y).toBeCloseTo(0, 12);
        const mid = points[Math.floor(points.length / 2)]!;
        expect(mid.y / mid.x).toBeCloseTo(0.4, 10);
        expectFiniteLinked(result);
    });

    it('经 core 的 sliding-friction 模型求解并固定匀速模式', async () => {
        solveProblem(draft('sliding-friction', {
            frictionCoefficient: q(0.3, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²')
        }));
        const calls = await coreCalls();
        expect(calls.some(problem => problem.model === 'sliding-friction'
            && problem.constraints?.slidingFriction?.uniformMotion === true
            && problem.environment?.gravity?.value === 10)).toBe(true);
    });

    it('质量、μ、重力加速度非法值被拒绝', () => {
        for (const parameters of [
            { frictionCoefficient: q(-0.1, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²') },
            { frictionCoefficient: q(0.3, ''), mass: q(0, 'kg'), gravity: q(10, 'm/s²') },
            { frictionCoefficient: q(0.3, ''), mass: q(2, 'kg'), gravity: q(-10, 'm/s²') }
        ]) {
            expect(solveProblem(draft('sliding-friction', parameters))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
    });
});

describe('铜导线电阻定律：R=ρL/S', () => {
    afterEach(() => vi.clearAllMocks());

    it('L=1 m、d=1 mm 时独立用铜电阻率公式', () => {
        const result = solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(1, 'mm') }));
        const rho = 1.68e-8;
        const d = 1e-3;
        const area = Math.PI * (d / 2) ** 2;
        const expected = rho * 1 / area;
        expect(answerValue(result, '电阻')).toBeCloseTo(expected, 12);
        expectFiniteLinked(result);
    });

    it('长度加倍时电阻加倍，直径加倍时电阻减至四分之一', () => {
        const base = solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(1, 'mm') }));
        const doubleLength = solveProblem(draft('resistance-law', { length: q(2, 'm'), diameter: q(1, 'mm') }));
        const doubleDiameter = solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(2, 'mm') }));
        expect(answerValue(doubleLength, '电阻')).toBeCloseTo(answerValue(base, '电阻') * 2, 12);
        expect(answerValue(doubleDiameter, '电阻')).toBeCloseTo(answerValue(base, '电阻') / 4, 12);
    });

    it('R-L 场景使用长度 m 与电阻 Ω，量纲不混', () => {
        const result = solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(1, 'mm') }));
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: 'm', yUnit: 'Ω', unit: '' });
        expect(seriesOf(result, 'resistance-length').points.length).toBeGreaterThan(50);
        expectFiniteLinked(result);
    });

    it('经 core 的 resistance-law 模型求解并固定 Cu 材料', async () => {
        solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(1, 'mm') }));
        const calls = await coreCalls();
        expect(calls.some(problem => problem.model === 'resistance-law'
            && problem.constraints?.resistanceLaw?.material === 'Cu'
            && problem.constraints.resistanceLaw.length === 1
            && problem.constraints.resistanceLaw.diameter === 1)).toBe(true);
    });

    it('长度或直径为非法值时拒绝', () => {
        expect(solveProblem(draft('resistance-law', { length: q(0, 'm'), diameter: q(1, 'mm') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('resistance-law', { length: q(1, 'm'), diameter: q(-1, 'mm') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });
});

describe('单缝衍射：第一级暗纹与中央亮纹', () => {
    afterEach(() => vi.clearAllMocks());

    it('a=0.1 mm、λ=500 nm、L=1 m 时暗纹距离为 5 mm', () => {
        const result = solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(1, 'm') }));
        expect(answerValue(result, '暗纹距离')).toBeCloseTo(5, 10);
        expectFiniteLinked(result);
    });

    it('暗纹公式满足 sinθ=λ/a，并独立转换到屏上坐标', () => {
        const a = 0.1e-3;
        const lambda = 500e-9;
        const L = 1;
        const sinTheta = lambda / a;
        const x = L * Math.tan(Math.asin(sinTheta)) * 1000;
        const result = solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(L, 'm') }));
        expect(Math.abs(answerValue(result, '暗纹距离') - x)).toBeLessThan(1e-4);
        if (!result.ok) throw new Error(result.error.message);
        expect(result.solution.scene).toMatchObject({ xUnit: 'mm', yUnit: '', unit: '' });
    });

    it('屏上图线横轴为 mm、纵轴为相对光强，不混角度量纲', () => {
        const result = solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(1, 'm') }));
        if (!result.ok) throw new Error(result.error.message);
        const points = seriesOf(result, 'intensity-position').points;
        expect(points.some(point => point.x > 0)).toBe(true);
        expect(points.some(point => point.x < 0)).toBe(true);
        for (const point of points) {
            expect(point.y).toBeGreaterThanOrEqual(0);
            expect(point.y).toBeLessThanOrEqual(1);
        }
        expectFiniteLinked(result);
    });

    it('经 core 的 single-slit 模型求解并传入三参数', async () => {
        solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(1, 'm') }));
        const calls = await coreCalls();
        expect(calls.some(problem => problem.model === 'single-slit'
            && problem.constraints?.singleSlit?.slitWidth === 0.1
            && problem.constraints.singleSlit.wavelength === 500
            && problem.constraints.singleSlit.screenDist === 1)).toBe(true);
    });

    it('缝宽、波长或屏距非法时拒绝', () => {
        expect(solveProblem(draft('single-slit', { slitWidth: q(0, 'mm'), wavelength: q(500, 'nm'), screenDist: q(1, 'm') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(300, 'nm'), screenDist: q(1, 'm') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('single-slit', { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(0, 'm') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });
});
