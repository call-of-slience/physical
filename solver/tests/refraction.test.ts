import { describe, expect, it } from 'vitest';
import type { ProblemDraft, SolvedProblem } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 平面折射 — 手算验收。
 *
 * 期望值全部由公式独立手算，不引用求解器或 physics-core 的输出：
 *   折射定律   n₁sinθ₁ = n₂sinθ₂
 *   临界角     θ_c = arcsin(n₂/n₁)，仅当 n₁ > n₂ 时存在
 *   全反射     n₁ > n₂ 且 θ₁ ≥ θ_c
 *
 * 约定（shared/README.md）：入射光从 y > 0 一侧射向 y = 0 界面，角度从法线量起。
 * 入射点在原点，法线沿 y 轴，光线长度为 1。
 */

function refraction(n1: number, n2: number, angle: number): ProblemDraft {
    return makeDraft('plane-refraction', {
        n1: q(n1, ''),
        n2: q(n2, ''),
        angle: q(angle, '°')
    });
}

function solveOk(draft: ProblemDraft): SolvedProblem {
    const result = solveProblem(draft);
    if (!result.ok) throw new Error(`求解失败: ${result.error.code} ${result.error.message}`);
    return result.solution;
}

function answerOf(solution: SolvedProblem, label: string): { value: number; unit: string } | undefined {
    return solution.answers.find(entry => entry.label === label)?.quantity;
}

function seriesOf(solution: SolvedProblem, id: string) {
    const series = solution.scene.series.find(entry => entry.id === id);
    if (!series) throw new Error(`缺少光线: ${id}`);
    return series;
}

const DEG = Math.PI / 180;

describe('平面折射', () => {
    describe('答案：一般折射', () => {
        it('空气→玻璃 n₁=1, n₂=1.5, θ₁=30°：sinθ₂ = 1/3，θ₂ ≈ 19.471°', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            // sinθ₂ = (1/1.5)·sin30° = (2/3)·(1/2) = 1/3
            expect(answerOf(solution, '折射角')?.value).toBeCloseTo(Math.asin(1 / 3) / DEG, 10);
        });

        it('空气→水 n₁=1, n₂=1.33, θ₁=45°：θ₂ = arcsin(√2/2.66) ≈ 32.12°', () => {
            const solution = solveOk(refraction(1, 1.33, 45));
            const sinTheta2 = Math.sin(45 * DEG) / 1.33;
            expect(answerOf(solution, '折射角')?.value).toBeCloseTo(Math.asin(sinTheta2) / DEG, 10);
        });

        it('光疏→光密时折射角小于入射角（向法线偏折）', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(answerOf(solution, '折射角')!.value).toBeLessThan(30);
        });

        it('光密→光疏、入射角小于临界角时折射角大于入射角（远离法线偏折）', () => {
            // n₁=1.5 → n₂=1，θ_c ≈ 41.81°，取 θ₁=30°
            const solution = solveOk(refraction(1.5, 1, 30));
            const theta2 = answerOf(solution, '折射角')?.value ?? Number.NaN;
            expect(theta2).toBeGreaterThan(30);
            // sinθ₂ = 1.5·sin30° = 0.75
            expect(theta2).toBeCloseTo(Math.asin(0.75) / DEG, 10);
        });

        it('垂直入射 θ₁=0°：折射角为 0°', () => {
            const solution = solveOk(refraction(1, 1.5, 0));
            expect(answerOf(solution, '折射角')?.value).toBeCloseTo(0, 12);
        });

        it('两种介质折射率相同时不偏折', () => {
            const solution = solveOk(refraction(1.33, 1.33, 40));
            expect(answerOf(solution, '折射角')?.value).toBeCloseTo(40, 10);
            expect(answerOf(solution, '临界角')).toBeUndefined();
        });

        it('入射角与反射角原样给出，单位为度', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(answerOf(solution, '入射角')).toEqual({ value: 30, unit: '°' });
            expect(answerOf(solution, '反射角')).toEqual({ value: 30, unit: '°' });
            expect(answerOf(solution, '折射角')?.unit).toBe('°');
        });

        it('n₁ ≤ n₂ 时不存在临界角，不输出该答案', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(answerOf(solution, '临界角')).toBeUndefined();
        });

        it('n₁ > n₂ 时给出临界角 θ_c = arcsin(n₂/n₁)', () => {
            const solution = solveOk(refraction(1.5, 1, 30));
            expect(answerOf(solution, '临界角')?.value).toBeCloseTo(Math.asin(1 / 1.5) / DEG, 10);
        });
    });

    describe('答案：全反射', () => {
        it('玻璃→空气 n₁=1.5, n₂=1, θ₁=60° > θ_c ≈ 41.81°：发生全反射', () => {
            const solution = solveOk(refraction(1.5, 1, 60));
            // sinθ₂ = 1.5·sin60° = 1.299 > 1，折射角无解
            expect(Math.sin(60 * DEG) * 1.5).toBeGreaterThan(1);
            expect(answerOf(solution, '折射角')).toBeUndefined();
            expect(answerOf(solution, '临界角')?.value).toBeCloseTo(Math.asin(1 / 1.5) / DEG, 10);
            expect(answerOf(solution, '反射角')).toEqual({ value: 60, unit: '°' });
        });

        it('全反射时不输出折射角，避免把占位值当成角度', () => {
            const solution = solveOk(refraction(1.5, 1, 60));
            const labels = solution.answers.map(answer => answer.label);
            expect(labels).not.toContain('折射角');
            // 每个输出的量都必须是有限数
            for (const answer of solution.answers) {
                expect(Number.isFinite(answer.quantity.value)).toBe(true);
            }
        });

        it('全反射时有说明全反射的步骤', () => {
            const solution = solveOk(refraction(1.5, 1, 60));
            const step = solution.steps.find(entry => entry.id === 'tir');
            expect(step?.title).toContain('全反射');
            expect(step?.explanation).toContain('全反射');
            expect(step?.explanation).toContain('60');
        });

        it('水→空气 n₁=1.33, n₂=1：θ_c ≈ 48.75°，50° 全反射而 45° 不全反射', () => {
            const critical = Math.asin(1 / 1.33) / DEG;
            expect(critical).toBeGreaterThan(45);
            expect(critical).toBeLessThan(50);
            expect(answerOf(solveOk(refraction(1.33, 1, 50)), '折射角')).toBeUndefined();
            expect(answerOf(solveOk(refraction(1.33, 1, 45)), '折射角')).toBeDefined();
        });

        it('入射角恰好等于临界角时发生全反射', () => {
            // n₁=2, n₂=1 → θ_c = 30°
            expect(answerOf(solveOk(refraction(2, 1, 30)), '折射角')).toBeUndefined();
            expect(answerOf(solveOk(refraction(2, 1, 29)), '折射角')).toBeDefined();
        });

        it('光疏→光密时无论入射角多大都不会全反射', () => {
            expect(answerOf(solveOk(refraction(1, 1.5, 89)), '折射角')).toBeDefined();
        });
    });

    describe('场景光线', () => {
        it('入射光线从 y > 0 一侧射向原点，与法线成 θ₁', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            const incident = seriesOf(solution, 'incident');
            expect(incident.kind).toBe('ray');
            const [start, end] = incident.points;
            // 终点在界面上的入射点
            expect(end).toMatchObject({ x: 0, y: 0 });
            // 起点在介质 1 中 (y > 0)，距原点 1，与法线 (y 轴) 成 30°
            expect(start!.y).toBeGreaterThan(0);
            expect(start!.x).toBeCloseTo(-Math.sin(30 * DEG), 12);
            expect(start!.y).toBeCloseTo(Math.cos(30 * DEG), 12);
            expect(Math.hypot(start!.x, start!.y)).toBeCloseTo(1, 12);
        });

        it('折射光线进入 y < 0 一侧，与法线成 θ₂，且与入射光在法线同一侧', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            const refracted = seriesOf(solution, 'refracted');
            const theta2 = Math.asin(1 / 3);
            const end = refracted.points.at(-1);
            expect(refracted.points[0]).toMatchObject({ x: 0, y: 0 });
            expect(end!.y).toBeCloseTo(-Math.cos(theta2), 12);
            // 入射光从 −x 侧射入，折射光在 +x 侧继续向下，不越过法线
            expect(end!.x).toBeCloseTo(Math.sin(theta2), 12);
            expect(end!.x).toBeGreaterThan(0);
        });

        it('反射光线回到 y > 0 一侧，反射角等于入射角', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            const reflected = seriesOf(solution, 'reflected');
            const end = reflected.points.at(-1);
            expect(reflected.points[0]).toMatchObject({ x: 0, y: 0 });
            expect(end!.x).toBeCloseTo(Math.sin(30 * DEG), 12);
            expect(end!.y).toBeCloseTo(Math.cos(30 * DEG), 12);
        });

        it('全反射时只有入射光线和反射光线，没有折射光线', () => {
            const solution = solveOk(refraction(1.5, 1, 60));
            const ids = solution.scene.series.map(series => series.id);
            expect(ids).toContain('incident');
            expect(ids).toContain('reflected');
            expect(ids).not.toContain('refracted');
            const end = seriesOf(solution, 'reflected').points.at(-1);
            expect(end!.x).toBeCloseTo(Math.sin(60 * DEG), 12);
            expect(end!.y).toBeCloseTo(Math.cos(60 * DEG), 12);
        });

        it('场景包含界面与法线两条导引线', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(seriesOf(solution, 'interface').kind).toBe('guide');
            expect(seriesOf(solution, 'normal').kind).toBe('guide');
            expect(seriesOf(solution, 'interface').points.every(point => point.y === 0)).toBe(true);
            expect(seriesOf(solution, 'normal').points.every(point => point.x === 0)).toBe(true);
        });
    });

    describe('步骤', () => {
        it('一般折射包含折射定律、求折射角两步，无临界角步骤', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(solution.steps.map(step => step.id)).toEqual(['snell', 'refraction-angle']);
            for (const step of solution.steps) {
                expect(step.title.length).toBeGreaterThan(0);
                expect(step.explanation.length).toBeGreaterThan(0);
            }
        });

        it('公式中的数值为手算值：sinθ₂ = (1/1.5)×0.5 = 0.3333，θ₂ = 19.47°', () => {
            const solution = solveOk(refraction(1, 1.5, 30));
            expect(solution.steps[0]?.formula).toContain('0.3333');
            expect(solution.steps[1]?.formula).toContain('19.47');
        });

        it('n₁ > n₂ 时增加求临界角一步', () => {
            const solution = solveOk(refraction(1.5, 1, 30));
            expect(solution.steps.map(step => step.id)).toEqual(['snell', 'critical', 'refraction-angle']);
            expect(solution.steps[1]?.formula).toContain('41.81');
        });

        it('每个步骤引用的 seriesId 都存在于场景中', () => {
            for (const angle of [30, 60]) {
                const solution = solveOk(refraction(1.5, 1, angle));
                const ids = new Set(solution.scene.series.map(series => series.id));
                for (const step of solution.steps) {
                    for (const id of step.seriesIds) expect(ids.has(id)).toBe(true);
                }
            }
        });
    });

    describe('调参', () => {
        it('给出 n1、n2、angle 三个控件，且当前值在范围内', () => {
            const solution = solveOk(refraction(1.5, 1, 30));
            expect(solution.controls.map(control => control.key)).toEqual(['n1', 'n2', 'angle']);
            const current: Record<string, number> = { n1: 1.5, n2: 1, angle: 30 };
            for (const control of solution.controls) {
                expect(control.label.length).toBeGreaterThan(0);
                expect(control.min).toBeLessThanOrEqual(current[control.key]!);
                expect(control.max).toBeGreaterThanOrEqual(current[control.key]!);
                expect(control.step).toBeGreaterThan(0);
            }
        });

        it('控件范围内可取到全反射：n1、n2 的范围覆盖 n₁ > n₂，angle 的范围超过临界角', () => {
            const solution = solveOk(refraction(1.5, 1, 30));
            const byKey = Object.fromEntries(solution.controls.map(control => [control.key, control]));
            expect(byKey['n1']!.max).toBeGreaterThan(byKey['n2']!.min);
            expect(byKey['angle']!.max).toBeGreaterThan(Math.asin(1 / 1.5) / DEG);
        });

        it('增大入射角时折射角单调增大（光疏→光密）', () => {
            const angles = [10, 20, 30, 40, 50].map(angle => answerOf(solveOk(refraction(1, 1.5, angle)), '折射角')!.value);
            for (let i = 1; i < angles.length; i++) {
                expect(angles[i]).toBeGreaterThan(angles[i - 1]!);
            }
        });
    });
});
