import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, Quantity, SolveResult, Topic } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { TOPIC_SPECS } from '../src/specs.ts';
import { makeDraft, q } from './helpers.ts';

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

function draft(topic: Topic, initialSpeed: number, patch: Partial<Record<'length' | 'mass' | 'gravity', Quantity>> = {}): ProblemDraft {
    return makeDraft(topic, {
        length: q(1, 'm'),
        mass: q(2, 'kg'),
        initialSpeed: q(initialSpeed, 'm/s'),
        gravity: q(10, 'm/s²'),
        ...patch
    });
}

function answersOf(result: SolveResult): Record<string, number> {
    if (!result.ok) throw new Error(result.error.message);
    return Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
}

function expectLinkedFiniteScene(result: SolveResult): void {
    if (!result.ok) throw new Error(result.error.message);
    const seriesIds = new Set(result.solution.scene.series.map(series => series.id));
    for (const step of result.solution.steps) {
        expect(step.seriesIds.every(id => seriesIds.has(id)), step.id).toBe(true);
    }
    expect(result.solution.scene).toMatchObject({ xUnit: 'rad', yUnit: 'N', unit: '' });
    const forceCurve = result.solution.scene.series.find(series => series.id === 'constraint-force-angle');
    expect(forceCurve).toBeDefined();
    expect(forceCurve!.points.length).toBeGreaterThan(100);
    for (const point of forceCurve!.points) {
        expect(Number.isFinite(point.x)).toBe(true);
        expect(Number.isFinite(point.y)).toBe(true);
    }
}

async function coreCalls(): Promise<PhysicsProblem[]> {
    const core = await import('physics-core');
    return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
}

describe('竖直圆周：轻杆双向约束', () => {
    afterEach(() => vi.clearAllMocks());

    it('v₀=√(4gr) 时独立手算最高点 v=0 且杆力为 −mg', () => {
        const g = 10;
        const r = 1;
        const m = 2;
        const result = solveProblem(draft('vertical-circle-rod', Math.sqrt(4 * g * r)));

        expect(answersOf(result)['最低点临界初速度']).toBeCloseTo(Math.sqrt(4 * g * r), 12);
        expect(answersOf(result)['最高点速率']).toBeCloseTo(0, 12);
        expect(answersOf(result)['最高点杆力']).toBeCloseTo(-m * g, 12);
        expectLinkedFiniteScene(result);
    });

    it('超过临界速度时杆力为正，说明杆可提供指向圆心的拉力', () => {
        const m = 2;
        const g = 10;
        const result = solveProblem(draft('vertical-circle-rod', Math.sqrt(8 * g)));
        expect(answersOf(result)['最高点速率']).toBeCloseTo(Math.sqrt(4 * g), 12);
        expect(answersOf(result)['最高点杆力']).toBeCloseTo(3 * m * g, 12);
    });

    it('低于 √(4gr) 时明确返回最高点不可达且不伪造答案/场景', () => {
        const result = solveProblem(draft('vertical-circle-rod', 6));
        expect(result).toMatchObject({
            ok: false,
            error: { code: 'UNSOLVABLE', message: expect.stringContaining('无法到达最高点') }
        });
    });
});

describe('竖直圆周：轻绳单向约束', () => {
    afterEach(() => vi.clearAllMocks());

    it('v₀=√(5gr) 时独立手算最高点 v=√(gr)、绳拉力为零', () => {
        const g = 10;
        const r = 1;
        const result = solveProblem(draft('vertical-circle-rope', Math.sqrt(5 * g * r)));

        expect(answersOf(result)['最低点临界初速度']).toBeCloseTo(Math.sqrt(5 * g * r), 12);
        expect(answersOf(result)['最高点速率']).toBeCloseTo(Math.sqrt(g * r), 12);
        expect(answersOf(result)['最高点绳拉力']).toBeCloseTo(0, 12);
        expectLinkedFiniteScene(result);
        if (result.ok) expect(result.solution.scene.series[0]!.points).toContainEqual({ x: Math.PI, y: 0 });
    });

    it('小尺度参数略低于绳临界值时不能返回负拉力', () => {
        const test = draft('vertical-circle-rope', Math.sqrt(0.005 - 1e-10), {
            length: q(0.01, 'm'), gravity: q(0.1, 'm/s²')
        });
        expect(solveProblem(test)).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
    });

    it('低于 √(5gr) 时明确说明绳不能保持绷紧且不返回最高点图线', () => {
        const result = solveProblem(draft('vertical-circle-rope', 6));
        expect(result).toMatchObject({
            ok: false,
            error: { code: 'UNSOLVABLE', message: expect.stringContaining('无法保持绷紧') }
        });
    });

    it('初速度不足以到达上半圆时明确答复最高点不可达', () => {
        const result = solveProblem(draft('vertical-circle-rope', 2));
        expect(result).toMatchObject({
            ok: false,
            error: { code: 'UNSOLVABLE', message: expect.stringContaining('初速度不足以到达最高点') }
        });
    });
});

describe('竖直圆周：physics-core 复用、图线与调参', () => {
    afterEach(() => vi.clearAllMocks());

    it('两类草稿都调用 vertical-circle core 模型并传入杆/绳约束', async () => {
        solveProblem(draft('vertical-circle-rod', 10));
        solveProblem(draft('vertical-circle-rope', 10));
        const calls = await coreCalls();
        expect(calls.some(problem => problem.model === 'vertical-circle'
            && problem.constraints?.verticalCircle?.modelType === 'rod')).toBe(true);
        expect(calls.some(problem => problem.model === 'vertical-circle'
            && problem.constraints?.verticalCircle?.modelType === 'rope')).toBe(true);
    });

    it('图线取 core 的约束力-角度数据，控件与规格范围一致', () => {
        const topic: Topic = 'vertical-circle-rope';
        const result = solveProblem(draft(topic, 10));
        expectLinkedFiniteScene(result);
        if (!result.ok) throw new Error(result.error.message);

        const spec = TOPIC_SPECS[topic];
        expect(result.solution.controls.map(control => control.key)).toEqual(spec.map(parameter => parameter.key));
        for (const control of result.solution.controls) {
            const parameter = spec.find(entry => entry.key === control.key)!;
            expect(control.min).toBe(parameter.min);
            expect(control.max).toBe(parameter.max);
        }
    });

    it('最低点初速度的合法边界为非负数；零速是合法输入但不能到达最高点', () => {
        const zeroSpeedRod = solveProblem(draft('vertical-circle-rod', 0));
        expect(zeroSpeedRod).toMatchObject({ ok: false, error: { code: 'UNSOLVABLE' } });
        const minSpeed = TOPIC_SPECS['vertical-circle-rope'].find(parameter => parameter.key === 'initialSpeed')!.min;
        expect(minSpeed).toBe(0);
    });
});
