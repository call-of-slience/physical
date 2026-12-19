import { describe, expect, it, vi } from 'vitest';
import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, Quantity, SolveResult, Topic } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { TOPIC_SPECS } from '../src/specs.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 下一批四个题型的验收。
 *
 * 期望值全部来自独立的手算，不引用求解器或 core 的输出。
 * 同时核对「答案与图线同源同向」：场景曲线的终点必须等于对应的答案，每张图只含同量纲的图线。
 */

const draft = (topic: Topic, parameters: Record<string, Quantity>): ProblemDraft =>
    makeDraft(topic, parameters);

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

/** 图线终点的 y 值；场景必须恰好有一条图线 */
function curveEndpoint(result: SolveResult): { x: number; y: number } | undefined {
    if (!result.ok) throw new Error(result.error.message);
    expect(result.solution.scene.series).toHaveLength(1);
    return result.solution.scene.series[0]?.points.at(-1);
}

function expectLinkableSteps(result: SolveResult): void {
    if (!result.ok) throw new Error(result.error.message);
    const ids = new Set(result.solution.scene.series.map(series => series.id));
    for (const step of result.solution.steps) {
        expect(step.seriesIds.every(id => ids.has(id)), step.id).toBe(true);
    }
    // 至少有一步联动到图线，否则步骤与场景无法联动
    expect(result.solution.steps.some(step => step.seriesIds.length > 0)).toBe(true);
}

describe('匀速直线运动：x = v₀t', () => {
    it.each([
        [5, 4, 20],
        [-3, 2, -6],
        [12.5, 0.8, 10]
    ])('v₀=%s m/s、t=%s s 时位移为 %s m，图线终点与答案一致', (velocity, duration, expected) => {
        const result = solveProblem(draft('uniform-linear', { initialVelocity: q(velocity, 'm/s'), duration: q(duration, 's') }));
        expect(answersOf(result)['位移']).toBeCloseTo(expected, 12);
        const endpoint = curveEndpoint(result);
        expect(endpoint?.x).toBeCloseTo(duration, 12);
        expect(endpoint?.y).toBeCloseTo(expected, 12);
        expect(result.ok && result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm', unit: '' });
        expectLinkableSteps(result);
    });

    it('位移带符号：core 的 x_t 图表给出的是路程，不能用它作为答案', () => {
        const result = solveProblem(draft('uniform-linear', { initialVelocity: q(-3, 'm/s'), duration: q(2, 's') }));
        expect(answersOf(result)['位移']).toBe(-6);
    });

    it('速度为 0 时物体静止，位移为 0', () => {
        const result = solveProblem(draft('uniform-linear', { initialVelocity: q(0, 'm/s'), duration: q(2, 's') }));
        expect(answersOf(result)['位移']).toBe(0);
        expect(curveEndpoint(result)?.y).toBe(0);
    });
});

describe('匀强电场：a = qE/m，y = ½at²', () => {
    it.each([
        // [q, m, E, v, t, 期望 a, 期望 y]
        [1, 1, 2, 3, 2, 2, 4],
        [-0.5, 1, 3, 4, 1, -1.5, -0.75],
        [1, 1, -2, 3, 2, -2, -4],
        [-1, 1, -2, 3, 2, 2, 4]
    ])('q=%s C、m=%s kg、E=%s N/C、v₀=%s m/s、t=%s s 时 a=%s m/s²、y=%s m', (charge, mass, field, speed, duration, expectedA, expectedY) => {
        const result = solveProblem(draft('uniform-electric-field', {
            charge: q(charge, 'C'),
            mass: q(mass, 'kg'),
            electricFieldY: q(field, 'N/C'),
            speed: q(speed, 'm/s'),
            duration: q(duration, 's')
        }));
        const answers = answersOf(result);
        expect(answers['加速度']).toBeCloseTo(expectedA, 12);
        expect(answers['偏移']).toBeCloseTo(expectedY, 12);
        const endpoint = curveEndpoint(result);
        expect(endpoint?.x).toBeCloseTo(duration, 12);
        expect(endpoint?.y).toBeCloseTo(expectedY, 12);
        expect(result.ok && result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm', unit: '' });
        expectLinkableSteps(result);
    });

    it('电荷与电场同号时向 +y 偏转，异号时向 −y 偏转', () => {
        const same = solveProblem(draft('uniform-electric-field', {
            charge: q(1, 'C'), mass: q(1, 'kg'), electricFieldY: q(1, 'N/C'), speed: q(1, 'm/s'), duration: q(1, 's')
        }));
        const opposite = solveProblem(draft('uniform-electric-field', {
            charge: q(-1, 'C'), mass: q(1, 'kg'), electricFieldY: q(1, 'N/C'), speed: q(1, 'm/s'), duration: q(1, 's')
        }));
        expect(answersOf(same)['偏移']).toBeCloseTo(0.5, 12);
        expect(answersOf(opposite)['偏移']).toBeCloseTo(-0.5, 12);
        expect(curveEndpoint(same)?.y).toBeCloseTo(0.5, 12);
        expect(curveEndpoint(opposite)?.y).toBeCloseTo(-0.5, 12);
    });

    it('电子在电场中的偏转：q=-1.6×10⁻¹⁹ C、m=9.11×10⁻³¹ kg、E=10³ N/C、t=10⁻⁶ s', () => {
        // a = qE/m = -1.6e-19 × 1e3 / 9.11e-31 = -1.75631...×10¹⁴ m/s²；y = ½at² = -8.7816×10⁻² m
        const result = solveProblem(draft('uniform-electric-field', {
            charge: q(-1.6e-19, 'C'), mass: q(9.11e-31, 'kg'), electricFieldY: q(1e3, 'N/C'), speed: q(1e6, 'm/s'), duration: q(1e-6, 's')
        }));
        const expectedA = (-1.6e-19 * 1e3) / 9.11e-31;
        expect(answersOf(result)['加速度']).toBeCloseTo(expectedA, 12);
        expect(answersOf(result)['偏移']).toBeCloseTo(0.5 * expectedA * 1e-12, 12);
    });
});

describe('弹簧振子：T = 2π√(m/k)', () => {
    it.each([
        // [k, m, A, 期望周期]
        [200, 2, 0.1, 2 * Math.PI * Math.sqrt(2 / 200)],
        [50, 0.5, 0.2, 2 * Math.PI * Math.sqrt(0.5 / 50)],
        [100, 4, 0.05, 2 * Math.PI * Math.sqrt(4 / 100)],
        [20, 5, 0.3, 2 * Math.PI * Math.sqrt(5 / 20)]
    ])('k=%s N/m、m=%s kg、A=%s m 时周期为 %s s', (springConstant, mass, amplitude, expected) => {
        const result = solveProblem(draft('spring-oscillator', {
            springConstant: q(springConstant, 'N/m'), mass: q(mass, 'kg'), amplitude: q(amplitude, 'm')
        }));
        expect(answersOf(result)['周期']).toBeCloseTo(expected, 12);
        expect(result.ok && result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm', unit: '' });
        expectLinkableSteps(result);
    });

    it('周期与振幅无关', () => {
        const solve = (amplitude: number) => answerValue(solveProblem(draft('spring-oscillator', {
            springConstant: q(50, 'N/m'), mass: q(0.5, 'kg'), amplitude: q(amplitude, 'm')
        })), '周期');
        expect(solve(0.05)).toBeCloseTo(solve(0.5), 12);
    });

    it('从正的最大位移处静止释放：t=0 时 x=+A，T/4 时过平衡位置，T/2 时 x=−A，T 时回到 +A', () => {
        const amplitude = 0.3;
        const result = solveProblem(draft('spring-oscillator', {
            springConstant: q(50, 'N/m'), mass: q(2, 'kg'), amplitude: q(amplitude, 'm')
        }));
        if (!result.ok) throw new Error(result.error.message);
        const period = answersOf(result)['周期']!;
        const points = result.solution.scene.series[0]!.points;
        const at = (fraction: number) => points.reduce((best, point) =>
            Math.abs(point.x - fraction * period) < Math.abs(best.x - fraction * period) ? point : best, points[0]!);
        expect(points[0]).toMatchObject({ x: 0, y: amplitude });
        expect(at(0.25).y).toBeCloseTo(0, 12);
        expect(at(0.5).y).toBeCloseTo(-amplitude, 12);
        expect(at(1).y).toBeCloseTo(amplitude, 12);
        // 图线画满两个周期，终点回到正的最大位移
        expect(points.at(-1)?.x).toBeCloseTo(2 * period, 10);
        expect(points.at(-1)?.y).toBeCloseTo(amplitude, 12);
    });

    it('位移带符号：图线围绕平衡位置往复，而不是始终在零上方', () => {
        const result = solveProblem(draft('spring-oscillator', {
            springConstant: q(50, 'N/m'), mass: q(2, 'kg'), amplitude: q(0.3, 'm')
        }));
        if (!result.ok) throw new Error(result.error.message);
        const ys = result.solution.scene.series[0]!.points.map(point => point.y);
        expect(Math.min(...ys)).toBeCloseTo(-0.3, 10);
        expect(Math.max(...ys)).toBeCloseTo(0.3, 10);
    });
});

describe('光滑斜面下滑：a = g·sinθ，s = ½at²', () => {
    it.each([
        // [θ, g, t, 期望 a, 期望 s]
        [30, 10, 2, 5, 10],
        [37, 10, 1, 10 * Math.sin((37 * Math.PI) / 180), 5 * Math.sin((37 * Math.PI) / 180)],
        [45, 9.8, 3, 9.8 * Math.SQRT1_2, 0.5 * 9.8 * Math.SQRT1_2 * 9],
        [60, 10, 1.5, 10 * Math.sin((60 * Math.PI) / 180), 0.5 * 10 * Math.sin((60 * Math.PI) / 180) * 2.25]
    ])('θ=%s°、g=%s m/s²、t=%s s 时 a=%s m/s²、s=%s m', (angle, gravity, duration, expectedA, expectedS) => {
        const result = solveProblem(draft('inclined-plane', {
            angle: q(angle, '°'), gravity: q(gravity, 'm/s²'), duration: q(duration, 's')
        }));
        const answers = answersOf(result);
        expect(answers['加速度']).toBeCloseTo(expectedA, 12);
        expect(answers['位移']).toBeCloseTo(expectedS, 12);
        const endpoint = curveEndpoint(result);
        expect(endpoint?.x).toBeCloseTo(duration, 12);
        expect(endpoint?.y).toBeCloseTo(expectedS, 12);
        expect(result.ok && result.solution.scene).toMatchObject({ xUnit: 's', yUnit: 'm', unit: '' });
        expectLinkableSteps(result);
    });

    it('倾角为 90° 时等效于自由落体：a = g', () => {
        const result = solveProblem(draft('inclined-plane', { angle: q(90, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }));
        expect(answersOf(result)['加速度']).toBeCloseTo(10, 12);
        expect(answersOf(result)['位移']).toBeCloseTo(20, 12);
    });

    it('位移从零开始随时间增大，沿斜面向下取正', () => {
        const result = solveProblem(draft('inclined-plane', { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }));
        if (!result.ok) throw new Error(result.error.message);
        const ys = result.solution.scene.series[0]!.points.map(point => point.y);
        expect(ys[0]).toBe(0);
        for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1]!);
    });
});

describe('下一批题型的合法边界', () => {
    it('匀速：速度可以取负值或 0，时长必须大于 0', () => {
        expect(solveProblem(draft('uniform-linear', { initialVelocity: q(-50, 'm/s'), duration: q(0.1, 's') })).ok).toBe(true);
        expect(solveProblem(draft('uniform-linear', { initialVelocity: q(0, 'm/s'), duration: q(100, 's') })).ok).toBe(true);
        expect(solveProblem(draft('uniform-linear', { initialVelocity: q(5, 'm/s'), duration: q(0, 's') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });

    it('电场：电荷量与电场强度可以取负值，但不能为 0；质量必须大于 0', () => {
        const base = { mass: q(1, 'kg'), electricFieldY: q(2, 'N/C'), speed: q(3, 'm/s'), duration: q(1, 's') };
        expect(solveProblem(draft('uniform-electric-field', { ...base, charge: q(-1, 'C') })).ok).toBe(true);
        expect(solveProblem(draft('uniform-electric-field', { ...base, charge: q(0, 'C') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('uniform-electric-field', { charge: q(1, 'C'), mass: q(1, 'kg'), speed: q(3, 'm/s'), duration: q(1, 's'), electricFieldY: q(0, 'N/C') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('uniform-electric-field', { ...base, charge: q(1, 'C'), mass: q(0, 'kg') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });

    it('弹簧：劲度系数、质量与振幅都必须大于 0（core 对 k=0 不报错但返回 NaN）', () => {
        const base = { springConstant: q(50, 'N/m'), mass: q(0.5, 'kg'), amplitude: q(0.1, 'm') };
        for (const key of ['springConstant', 'mass', 'amplitude'] as const) {
            expect(solveProblem(draft('spring-oscillator', { ...base, [key]: q(0, '') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
            expect(solveProblem(draft('spring-oscillator', { ...base, [key]: q(-1, '') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        }
    });

    it('斜面：倾角必须大于 0° 且不超过 90°，重力加速度必须大于 0', () => {
        const base = { gravity: q(10, 'm/s²'), duration: q(2, 's') };
        expect(solveProblem(draft('inclined-plane', { ...base, angle: q(90, '°') })).ok).toBe(true);
        expect(solveProblem(draft('inclined-plane', { ...base, angle: q(0, '°') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('inclined-plane', { ...base, angle: q(-30, '°') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('inclined-plane', { ...base, angle: q(90.1, '°') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
        expect(solveProblem(draft('inclined-plane', { angle: q(30, '°'), gravity: q(0, 'm/s²'), duration: q(2, 's') }))).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMETER' } });
    });
});

describe('下一批题型的无效输入', () => {
    const BASE: Record<string, Record<string, Quantity>> = {
        'uniform-linear': { initialVelocity: q(5, 'm/s'), duration: q(4, 's') },
        'uniform-electric-field': {
            charge: q(1, 'C'), mass: q(1, 'kg'), electricFieldY: q(2, 'N/C'), speed: q(3, 'm/s'), duration: q(2, 's')
        },
        'spring-oscillator': { springConstant: q(50, 'N/m'), mass: q(0.5, 'kg'), amplitude: q(0.1, 'm') },
        'inclined-plane': { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }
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

vi.mock('physics-core', async importOriginal => {
    const actual = await importOriginal<typeof import('physics-core')>();
    return { ...actual, solveProblem: vi.fn((problem: PhysicsProblem) => actual.solveProblem(problem)) };
});

describe('下一批题型复用 physics-core', () => {
    async function calls(): Promise<PhysicsProblem[]> {
        const core = await import('physics-core');
        return vi.mocked(core.solveProblem).mock.calls.map(call => call[0]);
    }

    it.each([
        ['uniform-linear', { initialVelocity: q(5, 'm/s'), duration: q(2, 's') }, 'uniform-linear'],
        ['uniform-electric-field', { charge: q(1, 'C'), mass: q(1, 'kg'), electricFieldY: q(2, 'N/C'), speed: q(3, 'm/s'), duration: q(2, 's') }, 'uniform-electric-field'],
        ['spring-oscillator', { springConstant: q(200, 'N/m'), mass: q(2, 'kg'), amplitude: q(0.1, 'm') }, 'spring-oscillator'],
        ['inclined-plane', { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }, 'inclined-plane']
    ] as const)('题型 %s 经 core 的 %s 模型求解', async (topic, parameters, model) => {
        vi.clearAllMocks();
        const result = solveProblem(draft(topic, parameters));
        expect(result.ok).toBe(true);
        const problems = await calls();
        expect(problems.length).toBeGreaterThan(0);
        expect(problems.every(problem => problem.model === model)).toBe(true);
    });

    it('匀速题把带符号的速度沿 x 轴传给 core', async () => {
        vi.clearAllMocks();
        solveProblem(draft('uniform-linear', { initialVelocity: q(-3, 'm/s'), duration: q(2, 's') }));
        const problems = await calls();
        for (const problem of problems) {
            expect(problem.bodies[0]?.velocity).toEqual({ x: -3, y: 0 });
            expect(problem.bodies[0]?.position).toEqual({ x: 0, y: 0 });
        }
    });

    it('电场题把电荷符号、电场 y 分量与沿 +x 的初速度原样传给 core', async () => {
        vi.clearAllMocks();
        solveProblem(draft('uniform-electric-field', {
            charge: q(-0.5, 'C'), mass: q(1, 'kg'), electricFieldY: q(-2, 'N/C'), speed: q(3, 'm/s'), duration: q(1, 's')
        }));
        const problems = await calls();
        expect(problems).toHaveLength(1);
        expect(problems[0]?.bodies[0]?.charge?.value).toBe(-0.5);
        expect(problems[0]?.environment?.electricField?.fieldVector).toEqual({ x: 0, y: -2 });
        expect(problems[0]?.bodies[0]?.velocity).toEqual({ x: 3, y: 0 });
    });

    it('弹簧题不开启阻尼，振子位于正的最大位移处且初速度为 0', async () => {
        vi.clearAllMocks();
        solveProblem(draft('spring-oscillator', { springConstant: q(200, 'N/m'), mass: q(2, 'kg'), amplitude: q(0.1, 'm') }));
        const problems = await calls();
        expect(problems.length).toBeGreaterThan(0);
        for (const problem of problems) {
            expect(problem.environment?.airResistance?.enabled).not.toBe(true);
            expect(problem.constraints?.spring).toMatchObject({ springConstant: 200, naturalLength: 0, anchorPoint: { x: 0, y: 0 } });
            expect(problem.bodies[0]?.position).toEqual({ x: 0.1, y: 0 });
            expect(problem.bodies[0]?.velocity).toEqual({ x: 0, y: 0 });
        }
    });

    it('斜面题使用光滑斜面且不指定斜面长度，物体由静止释放', async () => {
        vi.clearAllMocks();
        solveProblem(draft('inclined-plane', { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }));
        const problems = await calls();
        expect(problems).toHaveLength(1);
        expect(problems[0]?.constraints?.inclinedPlane).toEqual({ angle: 30, frictionCoefficient: 0 });
        expect(problems[0]?.environment?.gravity?.value).toBe(10);
        expect(problems[0]?.bodies[0]?.velocity).toEqual({ x: 0, y: 0 });
    });

    it('斜面题若指定斜面长度，物体会停在底端而使位移被截断', async () => {
        // 说明适配器不传 inclineLength 的原因：斜面长 5 m 时，物体在 t≈1.4 s 就滑到底并停住
        const core = await import('physics-core');
        const withLength = core.solveProblem({
            id: 'length', model: 'inclined-plane',
            bodies: [{ id: 'block', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
            constraints: { inclinedPlane: { angle: 30, frictionCoefficient: 0, inclineLength: 5 } },
            environment: { gravity: { enabled: true, value: 10 } },
            timeConfig: { duration: 2, sampleCount: 200 }
        });
        expect(withLength.charts.x_t?.points.at(-1)?.y).toBeCloseTo(5, 12);
        // 不指定长度时，2 s 内沿斜面下滑 10 m
        const withoutLength = solveProblem(draft('inclined-plane', { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') }));
        expect(answersOf(withoutLength)['位移']).toBeCloseTo(10, 12);
    });
});
