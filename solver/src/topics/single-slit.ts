import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveSingleSlit(draft: ProblemDraft): SolveResult {
    const widthCheck = validateParameter(draft, 'single-slit', 'slitWidth');
    if (!widthCheck.ok) return widthCheck;
    const wavelengthCheck = validateParameter(draft, 'single-slit', 'wavelength');
    if (!wavelengthCheck.ok) return wavelengthCheck;
    const distanceCheck = validateParameter(draft, 'single-slit', 'screenDist');
    if (!distanceCheck.ok) return distanceCheck;
    const slitWidth = widthCheck.value;
    const wavelength = wavelengthCheck.value;
    const screenDist = distanceCheck.value;

    const outcome = runCore({
        id: draft.id,
        title: draft.statement,
        model: 'single-slit',
        bodies: [{ id: 'beam', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { singleSlit: { slitWidth, wavelength, screenDist } },
        environment: {},
        timeConfig: { duration: 1, sampleCount: 200 }
    } satisfies PhysicsProblem);
    if (!outcome.ok) return outcome;
    const sinTheta1 = outcome.result.diagnostics.maxValues.sinTheta1;
    const theta1Deg = outcome.result.diagnostics.maxValues.theta1Deg;
    const darkDistance = outcome.result.diagnostics.maxValues.x1mm;
    if (typeof sinTheta1 !== 'number' || typeof theta1Deg !== 'number' || typeof darkDistance !== 'number'
        || !Number.isFinite(sinTheta1) || !Number.isFinite(theta1Deg) || !Number.isFinite(darkDistance)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的暗纹角或暗纹位置');
    }
    if (sinTheta1 > 1) return fail('UNSOLVABLE', '给定缝宽与波长不满足单缝远场衍射的第一级暗纹条件');

    const intensity = outcome.result.charts.intensity_angle;
    const scenePoints = intensity?.points.map(point => {
        const theta = point.x * Math.PI / 180;
        return { x: normalizeZero(screenDist * Math.tan(theta) * 1000), y: point.y };
    }).sort((a, b) => a.x - b.x) ?? [];

    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '暗纹距离', quantity: quantity(darkDistance, 'mm') }],
            steps: [
                {
                    id: 'minimum',
                    title: '求第一级暗纹方向',
                    explanation: '单缝第一级暗纹满足缝宽与波长的干涉条件 sinθ₁=λ/a。',
                    formula: `sinθ₁ = λ/a = ${fmt(wavelength * 1e-9)} / ${fmt(slitWidth * 1e-3)} = ${fmt(sinTheta1)}`,
                    seriesIds: []
                },
                {
                    id: 'distance',
                    title: '求暗纹到中央亮纹的距离',
                    explanation: '远场近似下暗纹位置可用屏距与衍射角的正切关系求得。',
                    formula: `x₁ = L·tanθ₁ = ${fmt(screenDist)}·tan(${fmt(theta1Deg)}°) = ${fmt(darkDistance)} mm`,
                    seriesIds: ['intensity-position']
                }
            ],
            scene: {
                xLabel: '距中央亮纹位置',
                yLabel: '相对光强',
                xUnit: 'mm',
                yUnit: '',
                unit: '',
                series: [{ id: 'intensity-position', label: '屏上衍射光强', kind: 'trajectory', points: scenePoints }]
            },
            controls: makeControls('single-slit')
        }
    };
}

function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
