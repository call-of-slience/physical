import { describe, expect, it } from 'vitest';
import type { ProblemDraft, SolvedProblem } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 平抛运动 — 手算验收。
 *
 * 期望值全部由公式独立手算，不引用求解器或 physics-core 的输出：
 *   落地时间  t = √(2h/g)
 *   水平射程  x = v₀t
 *   落地速率  v = √(v₀² + (gt)²)
 */

function projectile(height: number, speed: number, gravity: number): ProblemDraft {
    return makeDraft('horizontal-projectile', {
        height: q(height, 'm'),
        speed: q(speed, 'm/s'),
        gravity: q(gravity, 'm/s²')
    });
}

function solveOk(draft: ProblemDraft): SolvedProblem {
    const result = solveProblem(draft);
    if (!result.ok) throw new Error(`求解失败: ${result.error.code} ${result.error.message}`);
    return result.solution;
}

function answerOf(solution: SolvedProblem, label: string): { value: number; unit: string } {
    const answer = solution.answers.find(entry => entry.label === label);
    if (!answer) throw new Error(`缺少答案: ${label}`);
    return answer.quantity;
}

describe('平抛运动', () => {
    describe('答案', () => {
        it('h=20 m, v₀=10 m/s, g=10 m/s²：t = 2 s，x = 20 m', () => {
            const solution = solveOk(projectile(20, 10, 10));
            // t = √(2·20/10) = √4 = 2
            expect(answerOf(solution, '落地时间').value).toBeCloseTo(2, 10);
            // x = 10·2 = 20
            expect(answerOf(solution, '水平射程').value).toBeCloseTo(20, 10);
        });

        it('h=45 m, v₀=20 m/s, g=10 m/s²：t = 3 s，x = 60 m，v = √1300 ≈ 36.056 m/s', () => {
            const solution = solveOk(projectile(45, 20, 10));
            // t = √(2·45/10) = √9 = 3
            expect(answerOf(solution, '落地时间').value).toBeCloseTo(3, 10);
            // x = 20·3 = 60
            expect(answerOf(solution, '水平射程').value).toBeCloseTo(60, 10);
            // v = √(20² + (10·3)²) = √(400 + 900) = √1300
            expect(answerOf(solution, '落地速率').value).toBeCloseTo(Math.sqrt(1300), 10);
        });

        it('g=9.8 m/s² 时使用题目给定的重力加速度：h=19.6 m → t = 2 s', () => {
            const solution = solveOk(projectile(19.6, 5, 9.8));
            // t = √(2·19.6/9.8) = √4 = 2；x = 5·2 = 10
            expect(answerOf(solution, '落地时间').value).toBeCloseTo(2, 10);
            expect(answerOf(solution, '水平射程').value).toBeCloseTo(10, 10);
        });

        it('答案带正确的单位', () => {
            const solution = solveOk(projectile(20, 10, 10));
            expect(answerOf(solution, '落地时间').unit).toBe('s');
            expect(answerOf(solution, '水平射程').unit).toBe('m');
            expect(answerOf(solution, '落地速率').unit).toBe('m/s');
        });
    });

    describe('步骤', () => {
        it('包含求时间、射程、落地速率三步，顺序正确', () => {
            const solution = solveOk(projectile(20, 10, 10));
            expect(solution.steps.map(step => step.id)).toEqual(['fall', 'range', 'landing']);
            for (const step of solution.steps) {
                expect(step.title.length).toBeGreaterThan(0);
                expect(step.explanation.length).toBeGreaterThan(0);
                expect(step.formula).toContain('=');
            }
        });

        it('公式中代入的数值与结果都是手算值', () => {
            const solution = solveOk(projectile(45, 20, 10));
            // t = √(2h/g) = √(2×45/10) = 3
            expect(solution.steps[0]?.formula).toContain('3 s');
            // x = v₀t = 20 × 3 = 60
            expect(solution.steps[1]?.formula).toContain('60 m');
        });

        it('每个步骤引用的 seriesId 都存在于场景中', () => {
            const solution = solveOk(projectile(20, 10, 10));
            const ids = new Set(solution.scene.series.map(series => series.id));
            for (const step of solution.steps) {
                for (const id of step.seriesIds) expect(ids.has(id)).toBe(true);
            }
        });
    });

    describe('场景轨迹', () => {
        it('轨迹从发射点 (0, h) 出发，落地于 (x, 0)', () => {
            const solution = solveOk(projectile(20, 10, 10));
            const trajectory = solution.scene.series.find(series => series.id === 'trajectory');
            if (!trajectory) throw new Error('缺少轨迹');
            const first = trajectory.points[0];
            const last = trajectory.points.at(-1);
            expect(first).toMatchObject({ x: 0, y: 20, t: 0 });
            expect(last?.x).toBeCloseTo(20, 9);
            expect(last?.y).toBeCloseTo(0, 9);
            expect(last?.t).toBeCloseTo(2, 9);
        });

        it('轨迹上每一点都满足抛物线 y = h − g x²/(2v₀²)', () => {
            const solution = solveOk(projectile(20, 10, 10));
            const trajectory = solution.scene.series.find(series => series.id === 'trajectory');
            if (!trajectory) throw new Error('缺少轨迹');
            expect(trajectory.points.length).toBeGreaterThan(10);
            for (const point of trajectory.points) {
                // 消去 t：x = v₀t → y = h − g x²/(2v₀²) = 20 − x²/20
                expect(point.y).toBeCloseTo(20 - (point.x * point.x) / 20, 9);
                expect(point.y).toBeGreaterThanOrEqual(-1e-9);
            }
        });

        it('包含地面导引线', () => {
            const solution = solveOk(projectile(20, 10, 10));
            const ground = solution.scene.series.find(series => series.id === 'ground');
            expect(ground?.kind).toBe('guide');
            expect(ground?.points.every(point => point.y === 0)).toBe(true);
        });
    });

    describe('调参', () => {
        it('初速度加倍，射程加倍，落地时间不变', () => {
            const base = solveOk(projectile(20, 10, 10));
            const faster = solveOk(projectile(20, 20, 10));
            expect(answerOf(faster, '落地时间').value).toBeCloseTo(answerOf(base, '落地时间').value, 10);
            expect(answerOf(faster, '水平射程').value).toBeCloseTo(2 * answerOf(base, '水平射程').value, 10);
        });

        it('高度变为 4 倍，落地时间变为 2 倍', () => {
            const base = solveOk(projectile(20, 10, 10));
            const higher = solveOk(projectile(80, 10, 10));
            // t = √(2·80/10) = 4，是原来的 2 倍
            expect(answerOf(higher, '落地时间').value).toBeCloseTo(4, 10);
            expect(answerOf(higher, '落地时间').value).toBeCloseTo(2 * answerOf(base, '落地时间').value, 10);
        });

        it('给出高度、初速度、重力加速度三个控件，且当前值在范围内', () => {
            const solution = solveOk(projectile(20, 10, 10));
            expect(solution.controls.map(control => control.key)).toEqual(['height', 'speed', 'gravity']);
            const current: Record<string, number> = { height: 20, speed: 10, gravity: 10 };
            for (const control of solution.controls) {
                expect(control.label.length).toBeGreaterThan(0);
                expect(control.min).toBeLessThanOrEqual(current[control.key]!);
                expect(control.max).toBeGreaterThanOrEqual(current[control.key]!);
                expect(control.step).toBeGreaterThan(0);
            }
        });
    });
});
