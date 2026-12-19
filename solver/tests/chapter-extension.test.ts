import { describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

describe('扩展章节独立手算', () => {
    it.each([
        [10, 2, 3, 16, 39],
        [10, -2, 3, 4, 21],
        [-4, 3, 2, 2, -2],
        [-3, 0, 2, -3, -6]
    ])('匀变速 v₀=%s a=%s t=%s：答案与 core 轨迹端点一致', (v0, acceleration, duration, expectedVelocity, expectedDisplacement) => {
        const draft = makeDraft('uniform-accelerated', {
            initialVelocity: q(v0, 'm/s'),
            acceleration: q(acceleration, 'm/s²'),
            duration: q(duration, 's')
        });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answers = Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
        const [trajectory] = result.solution.scene.series;
        const endpoint = trajectory?.points.at(-1);
        expect(answers['末速度']).toBeCloseTo(expectedVelocity, 10);
        expect(answers['位移']).toBeCloseTo(expectedDisplacement, 10);
        expect(endpoint?.x).toBeCloseTo(duration, 10);
        expect(endpoint?.y).toBeCloseTo(answers['位移']!, 10);
        expect(trajectory?.points[0]).toMatchObject({ x: 0, y: 0 });
        expect(result.solution.scene.xUnit).toBe('s');
        expect(result.solution.scene.yUnit).toBe('m');
        expect(result.solution.scene.series).toHaveLength(1);
        expect(result.solution.steps.every(step => step.seriesIds.every(id =>
            result.solution.scene.series.some(series => series.id === id)
        ))).toBe(true);
    });

    it('牛顿第二定律：a=F/m，静止起步末速度和位移', () => {
        const draft = makeDraft('newton-second-law', { force: q(12, 'N'), mass: q(3, 'kg'), duration: q(4, 's') });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answers = Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
        expect(answers['加速度']).toBeCloseTo(4, 10);
        expect(answers['末速度']).toBeCloseTo(16, 10);
        expect(answers['位移']).toBeCloseTo(32, 10);
        expect(result.solution.scene.series).toHaveLength(1);
        expect(result.solution.scene.series[0]?.points.at(-1)?.y).toBeCloseTo(answers['位移']!, 10);
        expect(result.solution.scene.yUnit).toBe('m');
        expect(result.solution.steps.every(step => step.seriesIds.every(id =>
            result.solution.scene.series.some(series => series.id === id)
        ))).toBe(true);
    });

    it('闭合电路：I=E/(R+r)，U=E-Ir', () => {
        const draft = makeDraft('circuit', { emf: q(12, 'V'), internalResistance: q(2, 'Ω'), resistance: q(4, 'Ω') });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answers = Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
        expect(answers['电流']).toBeCloseTo(2, 10);
        expect(answers['路端电压']).toBeCloseTo(8, 10);
        expect(answers['输出功率']).toBeCloseTo(16, 10);
        expect(result.solution.scene.series.map(series => series.id)).toEqual(['voltage-load']);
        expect(result.solution.scene.yUnit).toBe('V');
        expect(result.solution.steps.every(step => step.seriesIds.every(id =>
            result.solution.scene.series.some(series => series.id === id)
        ))).toBe(true);
    });

    it('等温气体：V减半时 p加倍，温度不变', () => {
        const draft = makeDraft('gas-law-isothermal', { moles: q(1, 'mol'), initialPressure: q(100000, 'Pa'), initialVolume: q(0.02, 'm³') });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answers = Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
        expect(answers['终态压强']).toBeCloseTo(200000, 10);
        expect(answers['终态体积']).toBeCloseTo(0.01, 10);
        expect(answers['温度']).toBeCloseTo(240.55809477988933, 10);
    });

    it('双缝干涉：Δy=λL/d', () => {
        const draft = makeDraft('double-slit-interference', { wavelengthNm: q(600, 'nm'), slitSeparationMm: q(1, 'mm'), screenDistanceM: q(2, 'm') });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answer = result.solution.answers.find(item => item.label === '相邻亮纹间距')!;
        expect(answer.quantity.value).toBeCloseTo(1.2, 10);
    });

    it('光电效应：ν0=W0/h', () => {
        const draft = makeDraft('photoelectric-threshold', { workFunction: q(2, 'eV') });
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const answer = result.solution.answers.find(item => item.label === '极限频率')!;
        expect(answer.quantity.value).toBeCloseTo(483.6, 1);
    });
});

describe('扩展章节场景和步骤引用', () => {
    it('所有题型的步骤只引用已存在的曲线，场景单位匹配所绘曲线', () => {
        const drafts = [
            makeDraft('uniform-accelerated', { initialVelocity: q(-2, 'm/s'), acceleration: q(1, 'm/s²'), duration: q(3, 's') }),
            makeDraft('newton-second-law', { force: q(-4, 'N'), mass: q(2, 'kg'), duration: q(3, 's') }),
            makeDraft('circuit', { emf: q(12, 'V'), internalResistance: q(2, 'Ω'), resistance: q(4, 'Ω') }),
            makeDraft('gas-law-isothermal', { moles: q(1, 'mol'), initialPressure: q(100000, 'Pa'), initialVolume: q(0.02, 'm³') }),
            makeDraft('double-slit-interference', { wavelengthNm: q(600, 'nm'), slitSeparationMm: q(1, 'mm'), screenDistanceM: q(2, 'm') }),
            makeDraft('photoelectric-threshold', { workFunction: q(2, 'eV') })
        ];

        for (const draft of drafts) {
            const result = solveProblem(draft);
            expect(result.ok, draft.topic).toBe(true);
            if (!result.ok) continue;
            const ids = new Set(result.solution.scene.series.map(series => series.id));
            for (const step of result.solution.steps) {
                expect(step.seriesIds.every(id => ids.has(id)), `${draft.topic}/${step.id}`).toBe(true);
            }
        }

        const circuit = solveProblem(drafts[2]!);
        if (circuit.ok) {
            expect(circuit.solution.scene).toMatchObject({ xUnit: 'Ω', yUnit: 'V' });
            expect(circuit.solution.scene.series.map(series => series.id)).toEqual(['voltage-load']);
        }
    });
});

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

describe('扩展章节复用 physics-core', () => {
    async function calls(): Promise<PhysicsProblem[]> {
        const core = await import('physics-core');
        return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
    }

    it.each([
        ['uniform-accelerated', { initialVelocity: q(5, 'm/s'), acceleration: q(2, 'm/s²'), duration: q(2, 's') }, 'uniform-accelerated'],
        ['newton-second-law', { force: q(10, 'N'), mass: q(2, 'kg'), duration: q(3, 's') }, 'newton-second-law'],
        ['circuit', { emf: q(6, 'V'), internalResistance: q(1, 'Ω'), resistance: q(5, 'Ω') }, 'circuit'],
        ['gas-law-isothermal', { moles: q(1, 'mol'), initialPressure: q(100000, 'Pa'), initialVolume: q(0.024, 'm³') }, 'gas-law'],
        ['double-slit-interference', { wavelengthNm: q(500, 'nm'), slitSeparationMm: q(0.5, 'mm'), screenDistanceM: q(1.5, 'm') }, 'interference'],
        ['photoelectric-threshold', { workFunction: q(2.5, 'eV') }, 'photoelectric']
    ] as const)('使用 core 模型 %s', async (topic, parameters, model) => {
        vi.clearAllMocks();
        const draft: ProblemDraft = makeDraft(topic, parameters);
        const result = solveProblem(draft);
        expect(result.ok).toBe(true);
        const problems = await calls();
        expect(problems.length).toBeGreaterThan(0);
        expect(problems.every(problem => problem.model === model)).toBe(true);
    });
});
