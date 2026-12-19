import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

type ConstraintType = 'rod' | 'rope';

export function solveVerticalCircleRod(draft: ProblemDraft): SolveResult {
    return solveVerticalCircle(draft, 'rod', 'vertical-circle-rod');
}

export function solveVerticalCircleRope(draft: ProblemDraft): SolveResult {
    return solveVerticalCircle(draft, 'rope', 'vertical-circle-rope');
}

function solveVerticalCircle(draft: ProblemDraft, modelType: ConstraintType, topic: 'vertical-circle-rod' | 'vertical-circle-rope'): SolveResult {
    const lengthCheck = validateParameter(draft, topic, 'length');
    if (!lengthCheck.ok) return lengthCheck;
    const massCheck = validateParameter(draft, topic, 'mass');
    if (!massCheck.ok) return massCheck;
    const speedCheck = validateParameter(draft, topic, 'initialSpeed');
    if (!speedCheck.ok) return speedCheck;
    const gravityCheck = validateParameter(draft, topic, 'gravity');
    if (!gravityCheck.ok) return gravityCheck;

    const length = lengthCheck.value;
    const mass = massCheck.value;
    const initialSpeed = speedCheck.value;
    const gravity = gravityCheck.value;
    const outcome = runCore(buildProblem(draft, modelType, length, mass, initialSpeed, gravity));
    if (!outcome.ok) return outcome;

    const passesTop = outcome.result.diagnostics.flags?.passesTop;
    if (typeof passesTop !== 'boolean') {
        return fail('CORE_INCONSISTENT', '引擎未返回是否通过最高点的判定');
    }
    const criticalFactor = modelType === 'rod' ? 4 : 5;
    const criticalSpeed = Math.sqrt(criticalFactor * gravity * length);
    // core 使用固定绝对容差。小半径时需避免刚低于临界值的绳出现负拉力。
    if (!passesTop || initialSpeed < criticalSpeed * (1 - 8 * Number.EPSILON)) {
        const ropeDetached = modelType === 'rope'
            && outcome.result.keyframes.some(keyframe => keyframe.label === '脱离圆周');
        return fail(
            'UNSOLVABLE',
            modelType === 'rod'
                ? `最低点初速度不足，无法到达最高点。轻杆的临界速度为 √(4gr) ≈ ${fmt(criticalSpeed)} m/s。`
                : ropeDetached
                    ? `轻绳在最高点前松弛，无法保持绷紧通过最高点。最低点临界速度为 √(5gr) ≈ ${fmt(criticalSpeed)} m/s。`
                    : `轻绳模型的初速度不足以到达最高点。最低点临界速度为 √(5gr) ≈ ${fmt(criticalSpeed)} m/s。`
        );
    }

    const rawTopSpeed = maxValue(outcome.result, 'vTop');
    const topSpeedSq = maxValue(outcome.result, 'vTopSq');
    const constraintForce = topConstraintForce(outcome.result, modelType);
    if (rawTopSpeed === null || rawTopSpeed < 0 || topSpeedSq === null || constraintForce === null) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的最高点速率或约束力');
    }
    const speedTolerance = Number.EPSILON * 16 * Math.max(initialSpeed ** 2, 4 * gravity * length);
    const topSpeed = Math.abs(topSpeedSq) <= speedTolerance ? 0 : rawTopSpeed;
    const signedConstraintForce = normalizeZero(constraintForce, mass * gravity);

    const constraintLabel = modelType === 'rod' ? '杆力' : '绳拉力';
    const forceFormula = modelType === 'rod' ? 'N_top = m(v_top²/r − g)' : 'T_top = m(v_top²/r − g)';
    const sceneId = 'constraint-force-angle';
    const scene = buildScene(outcome.result, modelType, signedConstraintForce);
    if (!scene) return fail('CORE_INCONSISTENT', '引擎未返回有效的约束力-角度图线');

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '最低点临界初速度', quantity: quantity(criticalSpeed, 'm/s') },
                { label: '最高点速率', quantity: quantity(topSpeed, 'm/s') },
                { label: `最高点${constraintLabel}`, quantity: quantity(signedConstraintForce, 'N') }
            ],
            steps: [
                {
                    id: 'critical-speed',
                    title: '判断能否通过最高点',
                    explanation: modelType === 'rod'
                        ? '轻杆能提供拉力或支持力；从最低点出发到最高点升高 2r，由机械能守恒和 v_top ≥ 0 得到临界初速度。'
                        : '轻绳只能提供拉力；最高点临界时绳拉力为零，向心力完全由重力提供，再由机械能守恒得到最低点临界初速度。',
                    formula: modelType === 'rod'
                        ? `v₀,crit = √(4gr) = √(4×${fmt(gravity)}×${fmt(length)}) = ${fmt(criticalSpeed)} m/s`
                        : `v₀,crit = √(5gr) = √(5×${fmt(gravity)}×${fmt(length)}) = ${fmt(criticalSpeed)} m/s`,
                    seriesIds: [sceneId]
                },
                {
                    id: 'top-speed',
                    title: '求最高点速率',
                    explanation: topSpeed === 0
                        ? '这是轻杆的临界极限。理想情况下小球无限接近最高点，速率趋于零。要实际越过该点，初速度需大于临界值。'
                        : '小球能到达最高点，最高点速率由机械能守恒确定。',
                    formula: `v_top = √(v₀²−4gr) = ${fmt(topSpeed)} m/s`,
                    seriesIds: [sceneId]
                },
                {
                    id: 'constraint-force',
                    title: `求最高点${constraintLabel}`,
                    explanation: modelType === 'rod'
                        ? '向心方向取正，杆力允许正负；正值指向圆心，负值表示杆提供背离圆心的支持力。'
                        : '绳只能拉不能推，最高点拉力非负；临界初速度时最高点拉力为零。',
                    formula: `${forceFormula} = ${fmt(signedConstraintForce)} N`,
                    seriesIds: [sceneId]
                }
            ],
            scene,
            controls: makeControls(topic)
        }
    };
}

function buildProblem(
    draft: ProblemDraft,
    modelType: ConstraintType,
    length: number,
    mass: number,
    initialSpeed: number,
    gravity: number
): PhysicsProblem {
    const duration = (2 * Math.PI * length) / Math.max(initialSpeed, Math.sqrt(gravity * length));
    return {
        id: draft.id,
        title: draft.statement,
        model: 'vertical-circle',
        bodies: [{
            id: 'ball',
            mass: { value: mass, unit: 'kg' },
            position: { x: 0, y: 0 },
            velocity: { x: initialSpeed, y: 0 }
        }],
        constraints: {
            verticalCircle: { length, mass, modelType, initialSpeed, gravity }
        },
        timeConfig: { duration, sampleCount: 200 }
    };
}

function topConstraintForce(result: SimulationResult, modelType: ConstraintType): number | null {
    const expectedName = modelType === 'rod' ? '杆力 N' : '绳/环张力 T';
    const force = result.charts.force_diagram?.forces.find(entry => entry.name === expectedName);
    if (!force || !Number.isFinite(force.vector.y)) return null;
    return -force.vector.y;
}

function buildScene(result: SimulationResult, modelType: ConstraintType, topForce: number): SceneData | null {
    const points = result.charts.tension_angle?.points;
    if (!points || points.length === 0 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
        return null;
    }
    const label = modelType === 'rod' ? '杆力（向心为正）' : '绳拉力';
    return {
        xLabel: '角度 θ（0 为最低点，π 为最高点）',
        yLabel: label,
        xUnit: 'rad',
        yUnit: 'N',
        unit: '',
        series: [{
            id: 'constraint-force-angle',
            label: `${label}-角度`,
            kind: 'trajectory',
            // core 的等间隔角度网格不一定经过 π，插入受力图给出的确切最高点。
            points: [...points.filter(point => point.x !== Math.PI), { x: Math.PI, y: topForce }]
                .sort((a, b) => a.x - b.x)
                .map(point => ({ x: point.x, y: normalizeZero(point.y) }))
        }]
    };
}

function normalizeZero(value: number, scale = 1): number {
    return Math.abs(value) <= Number.EPSILON * 16 * Math.max(scale, 1) ? 0 : value;
}
