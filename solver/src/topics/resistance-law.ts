import type { PhysicsProblem } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveResistanceLaw(draft: ProblemDraft): SolveResult {
    const lengthCheck = validateParameter(draft, 'resistance-law', 'length');
    if (!lengthCheck.ok) return lengthCheck;
    const diameterCheck = validateParameter(draft, 'resistance-law', 'diameter');
    if (!diameterCheck.ok) return diameterCheck;
    const length = lengthCheck.value;
    const diameter = diameterCheck.value;

    const outcome = runCore({
        id: draft.id,
        title: draft.statement,
        model: 'resistance-law',
        bodies: [{ id: 'wire', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { resistanceLaw: { length, diameter, material: 'Cu', lengthRange: [0.2, 5], diameterRange: [0.5, 5], sampleCount: 60 } },
        environment: {},
        timeConfig: { duration: 1, sampleCount: 10 }
    } satisfies PhysicsProblem);
    if (!outcome.ok) return outcome;
    const resistance = outcome.result.diagnostics.maxValues.baseResistance;
    const resistivity = outcome.result.diagnostics.maxValues.resistivity;
    const crossSection = outcome.result.diagnostics.maxValues.crossSection;
    if (typeof resistance !== 'number' || typeof resistivity !== 'number' || typeof crossSection !== 'number'
        || !Number.isFinite(resistance) || !Number.isFinite(resistivity) || !Number.isFinite(crossSection)) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的电阻、电阻率或横截面积');
    }

    const curve = outcome.result.charts.R_L?.points ?? [];
    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '电阻', quantity: quantity(resistance, 'Ω') }],
            steps: [
                {
                    id: 'area',
                    title: '求横截面积',
                    explanation: '室温下铜导线是粗细均匀的圆截面导线，直径需先由 mm 换算为 m。',
                    formula: `S = π(d/2)² = π(${fmt(diameter / 1000)}/2)² = ${fmt(crossSection)} m²`,
                    seriesIds: []
                },
                {
                    id: 'resistance',
                    title: '由电阻定律求电阻',
                    explanation: '电阻与长度成正比，与横截面积成反比，铜的室温电阻率取 1.68×10⁻⁸ Ω·m。',
                    formula: `R = ρL/S = ${fmt(resistivity)}×${fmt(length)}/${fmt(crossSection)} = ${fmt(resistance)} Ω`,
                    seriesIds: ['resistance-length']
                }
            ],
            scene: {
                xLabel: '长度',
                yLabel: '电阻',
                xUnit: 'm',
                yUnit: 'Ω',
                unit: '',
                series: [{ id: 'resistance-length', label: '铜导线 R-L', kind: 'trajectory', points: curve.map(point => ({ x: point.x, y: point.y })) }]
            } satisfies SceneData,
            controls: makeControls('resistance-law')
        }
    };
}
