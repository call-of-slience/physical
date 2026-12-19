import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solvePhotoelectric(draft: ProblemDraft): SolveResult {
    const workCheck = validateParameter(draft, 'photoelectric-threshold', 'workFunction');
    if (!workCheck.ok) return workCheck;
    const workFunction = workCheck.value;
    const outcome = runCore(buildProblem(draft, workFunction));
    if (!outcome.ok) return outcome;
    const threshold = maxValue(outcome.result, 'thresholdFrequency_THz');
    if (threshold === null) return fail('CORE_INCONSISTENT', '引擎未返回极限频率');

    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '极限频率', quantity: quantity(threshold, 'THz') }],
            steps: [
                { id: 'threshold', title: '计算极限频率', explanation: '极限频率满足光子能量恰好等于逸出功，即 hν₀ = W₀。', formula: `ν₀ = W₀/h = ${fmt(workFunction)} eV / h = ${fmt(threshold)} THz`, seriesIds: ['uc-nu'] },
                { id: 'equation', title: '写出光电方程', explanation: '频率不低于极限频率时才发生光电效应，最大初动能随频率线性增加。', formula: `hν = ${fmt(workFunction)} eV + E_k`, seriesIds: ['uc-nu'] }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('photoelectric-threshold')
        }
    };
}

function buildProblem(draft: ProblemDraft, workFunction: number): PhysicsProblem {
    return {
        id: draft.id, title: draft.statement, model: 'photoelectric',
        bodies: [{ id: 'cathode', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { photoelectric: { workFunction } },
        timeConfig: { duration: 1, sampleCount: 20 }
    };
}

function buildScene(result: SimulationResult): SceneData {
    const curve = result.charts?.['x_t'];
    return {
        xLabel: '入射光频率 ν', yLabel: '截止电压 Uc', xUnit: 'THz', yUnit: 'V', unit: '',
        series: [{ id: 'uc-nu', label: '截止电压-频率', kind: 'trajectory', points: curve?.points.map(point => ({ x: point.x, y: point.y })) ?? [] }]
    };
}
