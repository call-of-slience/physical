import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

export function solveCircuit(draft: ProblemDraft): SolveResult {
    const emfCheck = validateParameter(draft, 'circuit', 'emf');
    if (!emfCheck.ok) return emfCheck;
    const internalCheck = validateParameter(draft, 'circuit', 'internalResistance');
    if (!internalCheck.ok) return internalCheck;
    const resistanceCheck = validateParameter(draft, 'circuit', 'resistance');
    if (!resistanceCheck.ok) return resistanceCheck;
    const emf = emfCheck.value;
    const internalResistance = internalCheck.value;
    const resistance = resistanceCheck.value;

    const outcome = runCore(buildProblem(draft, emf, internalResistance, resistance));
    if (!outcome.ok) return outcome;
    const pick = (key: string) => maxValue(outcome.result, key);
    const current = pick('current');
    const terminalVoltage = pick('terminalVoltage');
    const outputPower = pick('outputPower');
    if (current === null || terminalVoltage === null || outputPower === null) {
        return fail('CORE_INCONSISTENT', '引擎未返回电流、路端电压或输出功率');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '电流', quantity: quantity(current, 'A') },
                { label: '路端电压', quantity: quantity(terminalVoltage, 'V') },
                { label: '输出功率', quantity: quantity(outputPower, 'W') }
            ],
            steps: [
                { id: 'current', title: '求电流', explanation: '闭合电路电流等于电动势除以总电阻。', formula: `I = E/(R+r) = ${fmt(emf)}/(${fmt(resistance)}+${fmt(internalResistance)}) = ${fmt(current)} A`, seriesIds: ['voltage-load'] },
                { id: 'terminal', title: '求路端电压', explanation: '路端电压等于电动势减去内阻上的电压降。', formula: `U = E-Ir = ${fmt(emf)}-${fmt(current)}×${fmt(internalResistance)} = ${fmt(terminalVoltage)} V`, seriesIds: ['voltage-load'] },
                { id: 'power', title: '求输出功率', explanation: '外电阻消耗的功率可由 I²R 或 UI 求得。', formula: `P = I²R = ${fmt(current)}²×${fmt(resistance)} = ${fmt(outputPower)} W`, seriesIds: ['power-load'] }
            ],
            scene: buildScene(outcome.result),
            controls: makeControls('circuit')
        }
    };
}

function buildProblem(draft: ProblemDraft, emf: number, internalResistance: number, resistance: number): PhysicsProblem {
    return {
        id: draft.id, title: draft.statement, model: 'circuit',
        bodies: [{ id: 'circuit', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { circuit: { emf, internalResistance, resistors: [{ resistance, connection: 'series' }] } },
        timeConfig: { duration: 1, sampleCount: 1 }
    };
}

function buildScene(result: SimulationResult): SceneData {
    const u = result.charts?.['x_t'];
    const p = result.charts?.['y_t'];
    return {
        xLabel: '外电阻 R', yLabel: '路端电压 U', xUnit: 'Ω', yUnit: 'V', unit: '',
        series: [
            { id: 'voltage-load', label: '路端电压', kind: 'trajectory', points: u?.points.map(point => ({ x: point.x, y: point.y })) ?? [] },
            { id: 'power-load', label: '输出功率', kind: 'guide', points: p?.points.map(point => ({ x: point.x, y: point.y })) ?? [] }
        ]
    };
}
