import type { ProblemDraft, SolveResult } from '../../shared/contracts.ts';
import { fail } from './specs.ts';
import { solveMagneticField } from './topics/magnetic-field.ts';
import { solveProjectile } from './topics/projectile.ts';
import { solveRefraction } from './topics/refraction.ts';

export type { SolveResult } from '../../shared/contracts.ts';

/**
 * 求解一道题：把 ProblemDraft 交给对应题型的适配器，返回 SolveResult。
 *
 * 任何无效输入都返回 { ok: false }，本函数不向调用方抛异常。
 */
export function solveProblem(draft: ProblemDraft): SolveResult {
    // 顶层防御：调用方可能传入残缺对象或非对象
    if (!draft || typeof draft !== 'object') {
        return fail('INVALID_DRAFT', '题目草稿必须是一个对象');
    }
    if (!draft.parameters || typeof draft.parameters !== 'object') {
        return fail('INVALID_DRAFT', '题目草稿缺少 parameters');
    }

    switch (draft.topic) {
        case 'horizontal-projectile':
            return solveProjectile(draft);
        case 'uniform-magnetic-field':
            return solveMagneticField(draft);
        case 'plane-refraction':
            return solveRefraction(draft);
        case 'unknown':
            return fail('UNKNOWN_TOPIC', '未能识别题型，无法求解');
        default:
            return fail('UNKNOWN_TOPIC', `不支持的题型: ${String(draft.topic)}`);
    }
}
