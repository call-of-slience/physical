import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveInterference(draft: ProblemDraft): SolveResult {
    const lambdaCheck = validateParameter(draft, 'double-slit-interference', 'wavelengthNm');
    if (!lambdaCheck.ok) return lambdaCheck;
    const slitCheck = validateParameter(draft, 'double-slit-interference', 'slitSeparationMm');
    if (!slitCheck.ok) return slitCheck;
    const screenCheck = validateParameter(draft, 'double-slit-interference', 'screenDistanceM');
    if (!screenCheck.ok) return screenCheck;
    const wavelengthNm = lambdaCheck.value;
    const slitSeparationMm = slitCheck.value;
    const screenDistanceM = screenCheck.value;

    const outcome = runCore(buildProblem(draft, wavelengthNm, slitSeparationMm, screenDistanceM));
    if (!outcome.ok) return outcome;
    const spacing = maxValue(outcome.result, 'deltaYmm');
    if (spacing === null) return fail('CORE_INCONSISTENT', '引擎未返回相邻亮纹间距');

    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '相邻亮纹间距', quantity: quantity(spacing, 'mm') }],
            steps: [
                { id: 'spacing', title: '计算条纹间距', explanation: '杨氏双缝相邻亮纹间距由波长、缝屏距离和缝距共同决定。', formula: `Δy = λL/d = ${fmt(wavelengthNm)}×10⁻⁹×${fmt(screenDistanceM)}/(${fmt(slitSeparationMm)}×10⁻³) = ${fmt(spacing)} mm`, seriesIds: ['fringes'] },
                { id: 'bright', title: '确定亮纹位置', explanation: '第 k 级亮纹满足相邻间距为 Δy 的等间距排列。', formula: `x_k = kΔy = k×${fmt(spacing)} mm (k=0,±1,±2,...)`, seriesIds: ['fringes'] }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('double-slit-interference')
        }
    };
}

function buildProblem(draft: ProblemDraft, wavelengthNm: number, slitSeparationMm: number, screenDistanceM: number): PhysicsProblem {
    return {
        id: draft.id, title: draft.statement, model: 'interference',
        bodies: [{ id: 'light', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { interference: { wavelengthNm, slitSeparationMm, screenDistanceM } },
        timeConfig: { duration: 1, sampleCount: 1 }
    };
}

function buildScene(result: SimulationResult): SceneData {
    const curve = result.charts?.['x_t'];
    const fringePoints = result.trajectories[0]?.map(point => ({ x: point.position.x, y: 0 })) ?? [];
    return {
        xLabel: '屏上位置', yLabel: '相对光强', xUnit: 'mm', yUnit: '', unit: '',
        series: [
            { id: 'fringes', label: '光强分布与明纹', kind: 'trajectory', points: curve?.points.map(point => ({ x: point.x, y: point.y })) ?? fringePoints }
        ]
    };
}
