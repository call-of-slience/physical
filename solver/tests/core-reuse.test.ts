import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 实际复用 physics-core。
 *
 * 求解器自身不做物理计算：时间、射程、半径、周期、折射角都来自 core。
 * 这里拦截 core 的 solveProblem，确认每道题都经过它，并且传入的模型与参数正确。
 */

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

async function coreCalls(): Promise<PhysicsProblem[]> {
    const core = await import('physics-core');
    return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
}

const drafts: Record<string, ProblemDraft> = {
    'horizontal-projectile': makeDraft('horizontal-projectile', {
        height: q(45, 'm'),
        speed: q(20, 'm/s'),
        gravity: q(10, 'm/s²')
    }),
    'uniform-magnetic-field': makeDraft('uniform-magnetic-field', {
        mass: q(2, 'kg'),
        charge: q(-1, 'C'),
        speed: q(3, 'm/s'),
        field: q(4, 'T')
    }),
    'plane-refraction': makeDraft('plane-refraction', { n1: q(1.5, ''), n2: q(1, ''), angle: q(60, '°') })
};

describe('复用 physics-core', () => {
    afterEach(() => {
        vi.clearAllMocks();
    });

    it('平抛题经 core 的 projectile 模型求解，传入高度、初速度与重力加速度', async () => {
        const result = solveProblem(drafts['horizontal-projectile']!);
        expect(result.ok).toBe(true);
        const calls = await coreCalls();
        expect(calls.length).toBeGreaterThan(0);
        for (const problem of calls) {
            expect(problem.model).toBe('projectile');
            // 发射点 (0, h)，初速 (v₀, 0)
            expect(problem.bodies[0]?.position).toEqual({ x: 0, y: 45 });
            expect(problem.bodies[0]?.velocity).toEqual({ x: 20, y: 0 });
            expect(problem.environment?.gravity?.value).toBe(10);
        }
    });

    it('磁场题经 core 的 uniform-magnetic-field 模型求解，初速度沿 +x、磁场沿 z 轴', async () => {
        const result = solveProblem(drafts['uniform-magnetic-field']!);
        expect(result.ok).toBe(true);
        const calls = await coreCalls();
        expect(calls.length).toBeGreaterThan(0);
        for (const problem of calls) {
            expect(problem.model).toBe('uniform-magnetic-field');
            expect(problem.bodies[0]?.velocity).toEqual({ x: 3, y: 0 });
            // 电荷的符号与磁场的符号都原样传给 core
            expect(problem.bodies[0]?.charge?.value).toBe(-1);
            expect(problem.environment?.magneticField?.fieldStrength).toBe(4);
        }
    });

    it('折射题经 core 的 refraction 模型求解，传入两个折射率与入射角', async () => {
        const result = solveProblem(drafts['plane-refraction']!);
        expect(result.ok).toBe(true);
        const calls = await coreCalls();
        expect(calls.length).toBeGreaterThan(0);
        for (const problem of calls) {
            expect(problem.model).toBe('refraction');
            expect(problem.constraints?.refraction).toEqual({ n1: 1.5, n2: 1, incidentAngleDeg: 60 });
        }
    });

    it('答案中的数值与 core 直接计算的结果一致', async () => {
        const core = await import('physics-core');
        vi.clearAllMocks();
        const result = solveProblem(drafts['horizontal-projectile']!);
        if (!result.ok) throw new Error(result.error.message);
        const directly = core.solveProblem({
            id: 'direct',
            model: 'projectile',
            bodies: [{ id: 'ball', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 45 }, velocity: { x: 20, y: 0 } }],
            environment: { gravity: { enabled: true, value: 10 }, ground: { enabled: true, y: 0 } },
            timeConfig: { duration: 100 }
        });
        const byLabel = Object.fromEntries(result.solution.answers.map(answer => [answer.label, answer.quantity.value]));
        expect(byLabel['落地时间']).toBeCloseTo(directly.diagnostics.maxValues.flightTime!, 12);
        expect(byLabel['水平射程']).toBeCloseTo(directly.diagnostics.maxValues.range!, 12);
    });
});
