import { describe, expect, it } from 'vitest';
import type { ProblemDraft, SolvedProblem } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 匀强磁场 — 手算验收。
 *
 * 期望值全部由公式独立手算，不引用求解器或 physics-core 的输出：
 *   洛伦兹力  F = |q|vB
 *   回旋半径  r = mv/(|q|B)
 *   回旋周期  T = 2πm/(|q|B)
 *
 * 约定（shared/README.md）：初速度沿 +x，磁场沿 z 轴。
 * 偏转方向由 F = qv×B 决定：v 沿 +x、B 沿 +z 时 v×B 沿 −y，正电荷向 −y 偏转。
 */

function magnetic(mass: number, charge: number, speed: number, field: number): ProblemDraft {
    return makeDraft('uniform-magnetic-field', {
        mass: q(mass, 'kg'),
        charge: q(charge, 'C'),
        speed: q(speed, 'm/s'),
        field: q(field, 'T')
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

function trajectoryOf(solution: SolvedProblem) {
    const trajectory = solution.scene.series.find(series => series.id === 'trajectory');
    if (!trajectory) throw new Error('缺少轨迹');
    return trajectory.points;
}

describe('匀强磁场', () => {
    describe('答案', () => {
        it('m=10⁻²⁶ kg, q=1.6×10⁻¹⁹ C, v=10⁶ m/s, B=0.01 T：r = 6.25 m，T = 2π×10⁻⁵/1.6 s', () => {
            const solution = solveOk(magnetic(1e-26, 1.6e-19, 1e6, 0.01));
            // r = 10⁻²⁶·10⁶ / (1.6×10⁻¹⁹·0.01) = 10⁻²⁰ / 1.6×10⁻²¹ = 6.25
            expect(answerOf(solution, '回旋半径').value).toBeCloseTo(6.25, 10);
            // T = 2π·10⁻²⁶ / (1.6×10⁻¹⁹·0.01) = 2π·10⁻²⁰ / 1.6×10⁻²¹ = 2π×10⁻⁵/1.6
            expect(answerOf(solution, '回旋周期').value).toBeCloseTo((2 * Math.PI * 1e-5) / 1.6, 10);
        });

        it('洛伦兹力 F = |q|vB = 1.6×10⁻¹⁵ N', () => {
            const solution = solveOk(magnetic(1e-26, 1.6e-19, 1e6, 0.01));
            // F = 1.6×10⁻¹⁹ · 10⁶ · 0.01 = 1.6×10⁻¹⁵
            expect(answerOf(solution, '洛伦兹力').value).toBeCloseTo(1.6e-15, 10);
        });

        it('选一组让手算结果为整数的数据：m=2, q=1, v=3, B=4 → r = 1.5 m，T = π s，F = 12 N', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            // r = 2·3/(1·4) = 1.5
            expect(answerOf(solution, '回旋半径').value).toBeCloseTo(1.5, 12);
            // T = 2π·2/(1·4) = π
            expect(answerOf(solution, '回旋周期').value).toBeCloseTo(Math.PI, 12);
            // F = 1·3·4 = 12
            expect(answerOf(solution, '洛伦兹力').value).toBeCloseTo(12, 12);
        });

        it('电荷取负号时半径、周期、力的大小都不变', () => {
            const positive = solveOk(magnetic(1e-26, 1.6e-19, 1e6, 0.01));
            const negative = solveOk(magnetic(1e-26, -1.6e-19, 1e6, 0.01));
            for (const label of ['回旋半径', '回旋周期', '洛伦兹力']) {
                expect(answerOf(negative, label).value).toBeCloseTo(answerOf(positive, label).value, 12);
            }
        });

        it('答案带正确的单位', () => {
            const solution = solveOk(magnetic(1e-26, 1.6e-19, 1e6, 0.01));
            expect(answerOf(solution, '洛伦兹力').unit).toBe('N');
            expect(answerOf(solution, '回旋半径').unit).toBe('m');
            expect(answerOf(solution, '回旋周期').unit).toBe('s');
        });
    });

    describe('偏转方向与场景轨迹', () => {
        it('正电荷、B 沿 +z：向 −y 偏转，圆心在 (0, −r)', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const center = solution.scene.series.find(series => series.id === 'center');
            expect(center?.points[0]?.x).toBeCloseTo(0, 9);
            expect(center?.points[0]?.y).toBeCloseTo(-1.5, 9);
        });

        it('负电荷、B 沿 +z：向 +y 偏转，圆心在 (0, +r)', () => {
            const solution = solveOk(magnetic(2, -1, 3, 4));
            const center = solution.scene.series.find(series => series.id === 'center');
            expect(center?.points[0]?.y).toBeCloseTo(1.5, 9);
        });

        it('磁场反向等价于电荷反号：圆心落在相反一侧', () => {
            const reversedField = solveOk(magnetic(2, 1, 3, -4));
            const reversedCharge = solveOk(magnetic(2, -1, 3, 4));
            const fieldCenter = reversedField.scene.series.find(series => series.id === 'center')?.points[0];
            const chargeCenter = reversedCharge.scene.series.find(series => series.id === 'center')?.points[0];
            expect(fieldCenter?.y).toBeCloseTo(chargeCenter?.y ?? Number.NaN, 12);
            expect(fieldCenter?.y).toBeCloseTo(1.5, 9);
        });

        it('轨迹每一点到圆心的距离都等于半径', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const points = trajectoryOf(solution);
            expect(points.length).toBeGreaterThan(30);
            for (const point of points) {
                // 圆心 (0, −1.5)，半径 1.5
                expect(Math.hypot(point.x, point.y + 1.5)).toBeCloseTo(1.5, 9);
            }
        });

        it('轨迹从原点出发，绕行一周后回到原点', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const points = trajectoryOf(solution);
            const first = points[0];
            const last = points.at(-1);
            expect(first).toMatchObject({ x: 0, y: 0, t: 0 });
            expect(last?.x).toBeCloseTo(0, 9);
            expect(last?.y).toBeCloseTo(0, 9);
            // 一个周期 T = π s
            expect(last?.t).toBeCloseTo(Math.PI, 9);
        });

        it('正电荷先向 −y 偏转（起始段 y 递减、x 递增）', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const points = trajectoryOf(solution);
            // 起点速度沿 +x，受力沿 −y：最初 y 变小、x 变大
            const early = points[10];
            expect(early!.x).toBeGreaterThan(0);
            expect(early!.y).toBeLessThan(0);
        });

        it('时间 t 以秒为单位且单调递增', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const points = trajectoryOf(solution);
            for (let i = 1; i < points.length; i++) {
                expect(points[i]!.t!).toBeGreaterThan(points[i - 1]!.t!);
            }
        });
    });

    describe('步骤', () => {
        it('包含求洛伦兹力、半径、周期、偏转方向四步', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            expect(solution.steps.map(step => step.id)).toEqual(['lorentz', 'radius', 'period', 'direction']);
            for (const step of solution.steps) {
                expect(step.title.length).toBeGreaterThan(0);
                expect(step.explanation.length).toBeGreaterThan(0);
            }
        });

        it('公式中代入的数值与结果都是手算值', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            // F = |q|vB = 1 × 3 × 4 = 12
            expect(solution.steps[0]?.formula).toContain('12 N');
            // r = mv/(|q|B) = 1.5 m
            expect(solution.steps[1]?.formula).toContain('1.5 m');
        });

        it('偏转方向的说明与电荷符号一致', () => {
            const positive = solveOk(magnetic(2, 1, 3, 4)).steps.find(step => step.id === 'direction');
            const negative = solveOk(magnetic(2, -1, 3, 4)).steps.find(step => step.id === 'direction');
            expect(positive?.explanation).toContain('−y');
            expect(negative?.explanation).toContain('+y');
        });

        it('每个步骤引用的 seriesId 都存在于场景中', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            const ids = new Set(solution.scene.series.map(series => series.id));
            for (const step of solution.steps) {
                for (const id of step.seriesIds) expect(ids.has(id)).toBe(true);
            }
        });
    });

    describe('调参', () => {
        it('速率加倍：半径加倍，周期不变', () => {
            const base = solveOk(magnetic(2, 1, 3, 4));
            const faster = solveOk(magnetic(2, 1, 6, 4));
            // r = 2·6/(1·4) = 3
            expect(answerOf(faster, '回旋半径').value).toBeCloseTo(3, 12);
            expect(answerOf(faster, '回旋半径').value).toBeCloseTo(2 * answerOf(base, '回旋半径').value, 12);
            expect(answerOf(faster, '回旋周期').value).toBeCloseTo(answerOf(base, '回旋周期').value, 12);
        });

        it('磁感应强度加倍：半径与周期都减半', () => {
            const base = solveOk(magnetic(2, 1, 3, 4));
            const stronger = solveOk(magnetic(2, 1, 3, 8));
            expect(answerOf(stronger, '回旋半径').value).toBeCloseTo(0.75, 12);
            expect(answerOf(stronger, '回旋周期').value).toBeCloseTo(Math.PI / 2, 12);
            expect(answerOf(stronger, '回旋半径').value).toBeCloseTo(answerOf(base, '回旋半径').value / 2, 12);
        });

        it('给出质量、电荷量、速度、磁感应强度四个控件，且当前值在范围内', () => {
            const solution = solveOk(magnetic(2, 1, 3, 4));
            expect(solution.controls.map(control => control.key)).toEqual(['mass', 'charge', 'speed', 'field']);
            const current: Record<string, number> = { mass: 2, charge: 1, speed: 3, field: 4 };
            for (const control of solution.controls) {
                expect(control.label.length).toBeGreaterThan(0);
                expect(control.min).toBeLessThanOrEqual(current[control.key]!);
                expect(control.max).toBeGreaterThanOrEqual(current[control.key]!);
                expect(control.step).toBeGreaterThan(0);
            }
        });

        it('控件范围覆盖真实粒子的量级（电子、质子）', () => {
            const solution = solveOk(magnetic(1e-26, 1.6e-19, 1e6, 0.01));
            const byKey = Object.fromEntries(solution.controls.map(control => [control.key, control]));
            expect(byKey['mass']!.min).toBeLessThanOrEqual(9.11e-31);
            expect(byKey['mass']!.max).toBeGreaterThanOrEqual(1.67e-27);
            expect(byKey['charge']!.min).toBeLessThanOrEqual(-1.6e-19);
            expect(byKey['charge']!.max).toBeGreaterThanOrEqual(1.6e-19);
            expect(byKey['speed']!.max).toBeGreaterThanOrEqual(1e7);
            expect(byKey['field']!.min).toBeLessThan(0);
        });
    });
});
