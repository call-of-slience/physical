import { beforeEach, describe, expect, it, vi } from 'vitest';
import { solveProblem as coreSolve } from 'physics-core';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, SolvedProblem } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

vi.mock('physics-core', async load => {
    const actual = await load<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((p: PhysicsProblem) => actual.solveProblem(p)) };
});
beforeEach(() => vi.clearAllMocks());

const data = { length: q(1, 'm'), gravity: q(10, 'm/s²'), mass: q(2, 'kg'), angle: q(30, 'deg'), massRatio: q(2, '1') };
function solve(draft: ProblemDraft) {
    const result = solveProblem(draft);
    if (!result.ok) throw new Error(result.error.message);
    return result.solution;
}
function value(solution: SolvedProblem, label: string) {
    return solution.answers.find(a => a.label === label)?.quantity.value;
}

describe('轻杆从静止下摆，在弹力为零时脱离', () => {
    it('交接到 core 的位置、速度满足径向力和能量方程，斜抛到地即止', () => {
        const solution = solve(makeDraft('rod-release', { length: data.length, gravity: data.gravity }));
        expect(coreSolve).toHaveBeenCalledTimes(1);
        const input = vi.mocked(coreSolve).mock.calls[0]![0];
        expect(input.model).toBe('projectile');
        const ball = input.bodies[0]!;
        expect(ball.position.x).toBeCloseTo(Math.sqrt(5) / 3, 12);
        expect(ball.position.y).toBeCloseTo(2 / 3, 12);
        expect(ball.velocity.x).toBeCloseTo(Math.sqrt(80 / 27), 12);
        expect(ball.velocity.y).toBeCloseTo(-Math.sqrt(100 / 27), 12);
        const v2 = ball.velocity.x ** 2 + ball.velocity.y ** 2;
        expect(v2 - 10 * ball.position.y).toBeCloseTo(0, 12);
        expect(v2 / 2 + 10 * ball.position.y).toBeCloseTo(10, 12);
        const arc = solution.scene.series.find(s => s.id === 'swing')!.points;
        const path = solution.scene.series.find(s => s.id === 'fall')!.points;
        expect(arc[0]).toEqual({ x: 0, y: 1 });
        expect(path[0]!.x).toBeCloseTo(arc.at(-1)!.x, 12);
        expect(path[0]!.y).toBeCloseTo(arc.at(-1)!.y, 12);
        expect(path.at(-1)!.t).toBeCloseTo(0.22030936851471825, 12);
        expect(path.at(-1)!.y).toBe(0);
        expect(path.every(p => p.y >= 0)).toBe(true);
        expect(value(solution, '首次落地速率')).toBeCloseTo(Math.sqrt(20), 12);
        expect(value(solution, '落地夹角的正切')).toBeCloseTo(Math.sqrt(23) / 2, 12);
        expect(solution.secondaryScene).toBeUndefined();
    });

    it('字母题只显示能确定的数值，原稿不受演示参数影响', () => {
        const draft = makeDraft('rod-release-split', {});
        const solution = solve(draft);
        expect(draft.parameters).toEqual({});
        expect(solution.draft.parameters).toEqual({});
        expect(solution.previewParameters?.length).toEqual(q(1, 'm'));
        expect(solution.answers).toHaveLength(1);
        expect(value(solution, '落地夹角的正切')).toBeCloseTo(Math.sqrt(23) / 2, 12);
        expect(solution.expressions?.map(x => x.formula)).toEqual([
            'v = √(2gl)', 'tan α = √23 / 2', 'E(k) = mgl [(1+k)² / (4k cos²θ) − 1]',
            'k = 1，Eₘᵢₙ = mgl tan²θ', 'd = 8l √(23/27) tan θ'
        ]);
        const partial = solve(makeDraft('rod-release-split', { length: data.length, angle: data.angle }));
        expect(value(partial, '首次落地速率')).toBeUndefined();
        expect(value(partial, '最小释放能量')).toBeUndefined();
        expect(value(partial, '等质量同时落地的间距')).toBeCloseTo(4.262961354055752, 12);
    });

    it('质量比倒置时能量相同，等质量时最小，图中间距只对应最小值', () => {
        for (const k of [0.5, 1, 2]) {
            const solution = solve(makeDraft('rod-release-split', { ...data, massRatio: q(k, '1') }));
            expect(solution.previewParameters).toBeUndefined();
            expect(value(solution, '给定质量比的释放能量')).toBeCloseTo(k === 1 ? 20 / 3 : 10, 12);
            expect(value(solution, '最小释放能量')).toBeCloseTo(20 / 3, 12);
            expect(value(solution, '等质量同时落地的间距')).toBeCloseTo(4.262961354055752, 12);
        }
    });

    it('等时落地要求反向横向动量，两个投影与步骤引用一致', () => {
        const solution = solve(makeDraft('rod-release-split', data));
        expect(coreSolve).toHaveBeenCalledTimes(2);
        const vx = Math.sqrt(80 / 27);
        const vy = Math.sqrt(460 / 27);
        const rebound = vi.mocked(coreSolve).mock.calls[1]![0].bodies[0]!;
        expect(rebound.velocity.x).toBeCloseTo(vx, 12);
        expect(rebound.velocity.y).toBeCloseTo(vy, 12);
        const projected = solution.secondaryScene!.series;
        const left = projected.find(s => s.id === 'left')!.points.at(-1)!;
        const right = projected.find(s => s.id === 'right')!.points.at(-1)!;
        expect(left.t).toBeCloseTo(2 * vy / 10, 12);
        expect(left.t).toBe(right.t);
        expect(left.x).toBeCloseTo(vx * left.t!, 12);
        expect(left.x).toBe(right.x);
        expect(left.y).toBeCloseTo(-right.y, 12);
        expect(left.y / left.t!).toBeCloseTo(Math.sqrt(20 / 3), 12);
        expect(left.y - right.y).toBeCloseTo(value(solution, '等质量同时落地的间距')!, 12);
        const ids = [...solution.scene.series, ...projected].map(s => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const step of solution.steps) expect(step.seriesIds.every(id => ids.includes(id))).toBe(true);
    });

    it('改变 g 只会改变速度和能量，等时落点间距不变', () => {
        const solution = solve(makeDraft('rod-release-split', { ...data, gravity: q(20, 'm/s²') }));
        expect(value(solution, '首次落地速率')).toBeCloseTo(Math.sqrt(40), 12);
        expect(value(solution, '最小释放能量')).toBeCloseTo(40 / 3, 12);
        expect(value(solution, '等质量同时落地的间距')).toBeCloseTo(4.262961354055752, 12);
    });

    it.each([q(0, 'deg'), q(90, 'deg'), q(NaN, 'deg'), q(1, 'rad'), null])('拒绝非法夹角 %j，不取示例值', angle => {
        const draft = makeDraft('rod-release-split', { ...data, angle: angle! });
        expect(solveProblem(draft)).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(coreSolve).not.toHaveBeenCalled();
    });
});
