import type { ProblemDraft, Quantity, Topic } from '../../shared/contracts.ts';

/** 构造一道题的草稿；参数按题型给出 */
export function makeDraft(topic: Topic, parameters: Record<string, Quantity>, overrides: Partial<ProblemDraft> = {}): ProblemDraft {
    return {
        id: `test-${topic}`,
        source: 'text',
        statement: '测试题',
        topic,
        parameters,
        questions: [],
        warnings: [],
        ...overrides
    };
}

export function q(value: number, unit: string): Quantity {
    return { value, unit };
}

/** 断言用的近似相等：相对误差在 1e-9 以内 */
export function closeTo(actual: number, expected: number, tolerance = 1e-9): boolean {
    if (expected === 0) return Math.abs(actual) <= tolerance;
    return Math.abs((actual - expected) / expected) <= tolerance;
}
