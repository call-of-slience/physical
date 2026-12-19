import { PhysicsError, solveProblem as coreSolveProblem } from 'physics-core';
import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { SolveResult } from '../../shared/contracts.ts';

export type { Topic } from '../../shared/contracts.ts';

/**
 * 调用 physics-core 的求解入口。
 *
 * 适配器和分阶段模型复用同一个 core 入口。
 * core 抛出的 PhysicsError 在这里被翻译成 SolveResult 的失败分支，
 * 因此本模块及其调用方都不会向上一层抛出异常。
 */
export function runCore(problem: PhysicsProblem): { ok: true; result: SimulationResult } | Extract<SolveResult, { ok: false }> {
    try {
        return { ok: true, result: coreSolveProblem(problem) };
    } catch (error) {
        if (error instanceof PhysicsError) {
            return { ok: false, error: { code: error.code, message: error.message } };
        }
        if (error instanceof Error) {
            return { ok: false, error: { code: 'CORE_ERROR', message: `物理引擎内部错误: ${error.message}` } };
        }
        return { ok: false, error: { code: 'CORE_ERROR', message: '物理引擎内部错误' } };
    }
}
