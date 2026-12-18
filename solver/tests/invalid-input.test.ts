import { describe, expect, it } from 'vitest';
import type { ProblemDraft, Quantity } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { makeDraft, q } from './helpers.ts';

/** 无效输入：任何情况下都返回 { ok: false }，不抛异常，且给出 code 与 message */

function expectFailure(draft: unknown, code: string): void {
    let result: ReturnType<typeof solveProblem> | undefined;
    expect(() => {
        result = solveProblem(draft as ProblemDraft);
    }).not.toThrow();
    expect(result).toBeDefined();
    if (result!.ok) throw new Error(`期望失败 (${code})，实际求解成功`);
    expect(result!.error.code).toBe(code);
    expect(result!.error.message.length).toBeGreaterThan(0);
}

const valid: Record<string, ProblemDraft> = {
    'horizontal-projectile': makeDraft('horizontal-projectile', {
        height: q(20, 'm'),
        speed: q(10, 'm/s'),
        gravity: q(10, 'm/s²')
    }),
    'uniform-magnetic-field': makeDraft('uniform-magnetic-field', {
        mass: q(2, 'kg'),
        charge: q(1, 'C'),
        speed: q(3, 'm/s'),
        field: q(4, 'T')
    }),
    'plane-refraction': makeDraft('plane-refraction', { n1: q(1, ''), n2: q(1.5, ''), angle: q(30, '°') })
};

/**
 * 把某道有效题的一个参数替换成任意值（包括格式错误的值），用于检验求解器是否拒绝它。
 * 这里有意绕过 Quantity 类型：被测对象正是「调用方传来不符合契约的参数」的情形。
 */
function withParameter(topic: keyof typeof valid, key: string, value: unknown): ProblemDraft {
    const parameters: Record<string, unknown> = { ...valid[topic]!.parameters, [key]: value };
    return { ...valid[topic]!, parameters: parameters as Record<string, Quantity> };
}

/** 从某道有效题中删掉一个参数 */
function withoutParameter(topic: keyof typeof valid, key: string): ProblemDraft {
    const parameters = { ...valid[topic]!.parameters };
    delete parameters[key];
    return { ...valid[topic]!, parameters };
}

describe('无效输入', () => {
    describe('草稿本身', () => {
        it('null / undefined / 非对象', () => {
            expectFailure(null, 'INVALID_DRAFT');
            expectFailure(undefined, 'INVALID_DRAFT');
            expectFailure(42, 'INVALID_DRAFT');
            expectFailure('题目', 'INVALID_DRAFT');
        });

        it('缺少 parameters', () => {
            expectFailure({ ...valid['horizontal-projectile']!, parameters: undefined }, 'INVALID_DRAFT');
        });

        it('题型为 unknown', () => {
            expectFailure({ ...valid['horizontal-projectile']!, topic: 'unknown' }, 'UNKNOWN_TOPIC');
        });

        it('题型不受支持', () => {
            expectFailure({ ...valid['horizontal-projectile']!, topic: 'black-body' as never }, 'UNKNOWN_TOPIC');
        });
    });

    describe('缺少参数', () => {
        it('平抛：height / speed / gravity', () => {
            for (const key of ['height', 'speed', 'gravity']) {
                expectFailure(withoutParameter('horizontal-projectile', key), 'INVALID_PARAMETER');
            }
        });

        it('磁场：mass / charge / speed / field', () => {
            for (const key of ['mass', 'charge', 'speed', 'field']) {
                expectFailure(withoutParameter('uniform-magnetic-field', key), 'INVALID_PARAMETER');
            }
        });

        it('折射：n1 / n2 / angle', () => {
            for (const key of ['n1', 'n2', 'angle']) {
                expectFailure(withoutParameter('plane-refraction', key), 'INVALID_PARAMETER');
            }
        });
    });

    describe('参数值不是有限数（对应解析时留空的数值）', () => {
        it('value 为 undefined / NaN / 字符串 / null', () => {
            for (const value of [undefined, Number.NaN, '20', null]) {
                expectFailure(withParameter('horizontal-projectile', 'height', { value: value as number, unit: 'm' }), 'INVALID_PARAMETER');
            }
        });

        it('value 为 ±Infinity', () => {
            expectFailure(withParameter('horizontal-projectile', 'speed', { value: Number.POSITIVE_INFINITY, unit: 'm/s' }), 'INVALID_PARAMETER');
            expectFailure(withParameter('uniform-magnetic-field', 'field', { value: Number.NEGATIVE_INFINITY, unit: 'T' }), 'INVALID_PARAMETER');
        });

        it('参数项不是对象', () => {
            expectFailure(withParameter('plane-refraction', 'n2', 1.5 as never), 'INVALID_PARAMETER');
            expectFailure(withParameter('plane-refraction', 'n2', null as never), 'INVALID_PARAMETER');
        });
    });

    describe('取值不满足物理要求', () => {
        it('平抛：高度、初速度、重力加速度必须大于 0', () => {
            for (const key of ['height', 'speed', 'gravity']) {
                expectFailure(withParameter('horizontal-projectile', key, { value: 0, unit: '' }), 'INVALID_PARAMETER');
                expectFailure(withParameter('horizontal-projectile', key, { value: -1, unit: '' }), 'INVALID_PARAMETER');
            }
        });

        it('磁场：质量与速度必须大于 0', () => {
            for (const key of ['mass', 'speed']) {
                expectFailure(withParameter('uniform-magnetic-field', key, { value: 0, unit: '' }), 'INVALID_PARAMETER');
                expectFailure(withParameter('uniform-magnetic-field', key, { value: -2, unit: '' }), 'INVALID_PARAMETER');
            }
        });

        it('磁场：电荷量与磁感应强度不能为 0', () => {
            expectFailure(withParameter('uniform-magnetic-field', 'charge', { value: 0, unit: 'C' }), 'INVALID_PARAMETER');
            expectFailure(withParameter('uniform-magnetic-field', 'field', { value: 0, unit: 'T' }), 'INVALID_PARAMETER');
        });

        it('磁场：电荷量与磁感应强度允许取负值（表示方向）', () => {
            expect(solveProblem(withParameter('uniform-magnetic-field', 'charge', { value: -1, unit: 'C' })).ok).toBe(true);
            expect(solveProblem(withParameter('uniform-magnetic-field', 'field', { value: -4, unit: 'T' })).ok).toBe(true);
        });

        it('折射：折射率不能小于 1', () => {
            for (const key of ['n1', 'n2']) {
                expectFailure(withParameter('plane-refraction', key, { value: 0, unit: '' }), 'INVALID_PARAMETER');
                expectFailure(withParameter('plane-refraction', key, { value: 0.99, unit: '' }), 'INVALID_PARAMETER');
                expectFailure(withParameter('plane-refraction', key, { value: -1.5, unit: '' }), 'INVALID_PARAMETER');
            }
        });

        it('折射：入射角必须在 0° 到 89° 之间', () => {
            expectFailure(withParameter('plane-refraction', 'angle', { value: -1, unit: '°' }), 'INVALID_PARAMETER');
            expectFailure(withParameter('plane-refraction', 'angle', { value: 90, unit: '°' }), 'INVALID_PARAMETER');
            expectFailure(withParameter('plane-refraction', 'angle', { value: 89.5, unit: '°' }), 'INVALID_PARAMETER');
            expectFailure(withParameter('plane-refraction', 'angle', { value: 180, unit: '°' }), 'INVALID_PARAMETER');
        });

        it('折射：入射角 89° 是有效输入', () => {
            expect(solveProblem(withParameter('plane-refraction', 'angle', { value: 89, unit: '°' })).ok).toBe(true);
        });
    });

    describe('失败结果不泄露为成功结果', () => {
        it('失败结果只有 ok 与 error 两个字段', () => {
            const result = solveProblem(withoutParameter('plane-refraction', 'n1'));
            if (result.ok) throw new Error('期望失败');
            expect(Object.keys(result).sort()).toEqual(['error', 'ok']);
            expect(Object.keys(result.error).sort()).toEqual(['code', 'message']);
        });

        it('三个题型的有效基准题都能求解', () => {
            for (const topic of Object.keys(valid) as Array<keyof typeof valid>) {
                const result = solveProblem(valid[topic]!);
                expect(result.ok, topic).toBe(true);
            }
        });
    });
});
