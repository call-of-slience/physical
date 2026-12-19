import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveGasLaw(draft: ProblemDraft): SolveResult {
    const molesCheck = validateParameter(draft, 'gas-law-isothermal', 'moles');
    if (!molesCheck.ok) return molesCheck;
    const pressureCheck = validateParameter(draft, 'gas-law-isothermal', 'initialPressure');
    if (!pressureCheck.ok) return pressureCheck;
    const volumeCheck = validateParameter(draft, 'gas-law-isothermal', 'initialVolume');
    if (!volumeCheck.ok) return volumeCheck;
    const n = molesCheck.value;
    const p0 = pressureCheck.value;
    const v0 = volumeCheck.value;

    const outcome = runCore(buildProblem(draft, n, p0, v0));
    if (!outcome.ok) return outcome;
    const pick = (key: string) => maxValue(outcome.result, key);
    const finalPressure = pick('finalPressurePa');
    const finalVolume = pick('finalVolumeM3');
    const finalTemperature = pick('finalTemperatureK');
    const initialTemperature = pick('initialTemperatureK');
    if (finalPressure === null || finalVolume === null || finalTemperature === null || initialTemperature === null) {
        return fail('CORE_INCONSISTENT', '引擎未返回完整的气体状态量');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '终态压强', quantity: quantity(finalPressure, 'Pa') },
                { label: '终态体积', quantity: quantity(finalVolume, 'm³') },
                { label: '温度', quantity: quantity(finalTemperature, 'K') }
            ],
            steps: [
                { id: 'state', title: '求初态温度', explanation: '由理想气体状态方程计算初态温度。', formula: `T₀ = p₀V₀/(nR) = ${fmt(p0)}×${fmt(v0)}/(${fmt(n)}×8.314) = ${fmt(initialTemperature)} K`, seriesIds: ['isothermal'] },
                { id: 'boyle', title: '等温压缩', explanation: '等温过程中压强与体积成反比，体积减半则压强加倍。', formula: `p₂ = p₁V₁/V₂ = ${fmt(p0)}×${fmt(v0)}/${fmt(finalVolume)} = ${fmt(finalPressure)} Pa`, seriesIds: ['isothermal'] },
                { id: 'temperature', title: '确认温度不变', explanation: '题目指定等温过程，终态温度等于初态温度。', formula: `T₂ = T₁ = ${fmt(initialTemperature)} K`, seriesIds: ['isothermal'] }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('gas-law-isothermal')
        }
    };
}

function buildProblem(draft: ProblemDraft, n: number, p0: number, v0: number): PhysicsProblem {
    return {
        id: draft.id, title: draft.statement, model: 'gas-law',
        bodies: [{ id: 'gas', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { gasLaw: { moles: n, mode: 'isothermal', initialPressure: p0, initialVolume: v0 } },
        timeConfig: { duration: 1, sampleCount: 1 }
    };
}

function buildScene(result: SimulationResult): SceneData {
    const curve = result.charts?.['x_t'];
    return {
        xLabel: '体积 V', yLabel: '压强 p', xUnit: 'L', yUnit: 'kPa', unit: '',
        series: [{ id: 'isothermal', label: '等温曲线', kind: 'trajectory', points: curve?.points.map(point => ({ x: point.x, y: point.y })) ?? [] }]
    };
}
