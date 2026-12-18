import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult, SolvedProblem } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { maxValue } from '../core-values.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 平面折射 — 接入 core 的 `refraction` 模型。
 *
 * 草稿参数：n1、n2 (无量纲)、angle (deg，从法线量起)
 * 约定（shared/README.md）：入射光从 y > 0 一侧射向 y = 0 界面。
 *
 * 全反射：n₁ > n₂ 且入射角 ≥ 临界角时不存在折射光。core 用 -1 作为「无定义」哨兵，
 * 并以 totalInternalReflection 标志给出真实状态；适配器据此分支，不把哨兵当作角度使用。
 */
export function solveRefraction(draft: ProblemDraft): SolveResult {
    const checked_n1 = validateParameter(draft, 'plane-refraction', 'n1');
    if (!checked_n1.ok) return checked_n1;
    const n1 = checked_n1.value;
    const checked_n2 = validateParameter(draft, 'plane-refraction', 'n2');
    if (!checked_n2.ok) return checked_n2;
    const n2 = checked_n2.value;
    const checked_angle = validateParameter(draft, 'plane-refraction', 'angle');
    if (!checked_angle.ok) return checked_angle;
    const angle = checked_angle.value;

    const outcome = runCore(buildProblem(draft, n1, n2, angle));
    if (!outcome.ok) return outcome;
    const values = readRefractionValues(outcome.result);
    if (values === null) {
        return fail('CORE_INCONSISTENT', '引擎未返回折射计算所需的结果');
    }

    // 哨兵 -1 表示 n₁ ≤ n₂，不存在临界角
    const criticalAngle = values.criticalAngleDeg === SENTINEL_UNDEFINED ? undefined : values.criticalAngleDeg;

    if (criticalAngle !== undefined && criticalAngle <= 0) {
        return fail('CORE_INCONSISTENT', '引擎给出的临界角不是正数');
    }

    /*
     * 是否全反射由入射角与临界角比较决定，而不直接采用 core 的标志位。
     *
     * 教材定义：光从光密介质射向光疏介质 (n₁ > n₂)，且入射角不小于临界角 θ_c。
     * core 以 sinθ₂ ≥ 1 判定，而 sinθ₂ = (n₁/n₂)·sinθ₁ 在 θ₁ = θ_c 时恰好等于 1，
     * 浮点误差会让它落在 1 的任意一侧：实测 (n₁=2, θ₁=30°) 得 0.9999999999999999，
     * 被判为折射 (θ₂ = 89.9999°)；而 (n₁=√2, θ₁=45°) 得 1，被判为全反射。
     * 同一物理情形不应因折射率的取值不同而得到相反结论，故这里按定义统一判定。
     */
    const tir = criticalAngle !== undefined && angle + CRITICAL_ANGLE_TOLERANCE_DEG >= criticalAngle;

    if (tir) {
        // 全反射只可能发生在 n₁ > n₂ 时，此时临界角一定存在（上面的判定已要求 criticalAngle 有值）
        if (criticalAngle === undefined) {
            return fail('CORE_INCONSISTENT', '发生全反射但引擎未给出临界角');
        }
        return {
            ok: true,
            solution: {
                draft,
                answers: buildAnswers(angle, values, true, criticalAngle),
                steps: buildSteps(n1, n2, angle, values, true, criticalAngle),
                scene: buildScene(angle, values, true),
                controls: makeControls('plane-refraction')
            }
        };
    }

    // 非全反射时折射角必须是真实角度；若为哨兵值则属于引擎输出自相矛盾
    if (values.refractionAngleDeg === SENTINEL_UNDEFINED) {
        return fail('CORE_INCONSISTENT', '引擎报告未发生全反射但未给出折射角');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: buildAnswers(angle, values, false, criticalAngle),
            steps: buildSteps(n1, n2, angle, values, false, criticalAngle),
            scene: buildScene(angle, values, false),
            controls: makeControls('plane-refraction')
        }
    };
}

function buildProblem(draft: ProblemDraft, n1: number, n2: number, angle: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'refraction',
        bodies: [{ id: 'light', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { refraction: { n1, n2, incidentAngleDeg: angle } },
        timeConfig: { duration: 1, sampleCount: 1 }
    };
}

/** core 用 -1 表示「该角度在此配置下无定义」：全反射时的折射角，或 n₁ ≤ n₂ 时的临界角 */
const SENTINEL_UNDEFINED = -1;

/** 判定入射角是否到达临界角时允许的浮点误差（度） */
const CRITICAL_ANGLE_TOLERANCE_DEG = 1e-9;

/** core 的 diagnostics.maxValues 中与折射相关的量 */
interface RefractionValues {
    readonly sinTheta1: number;
    readonly sinTheta2: number;
    readonly refractionAngleDeg: number;
    readonly criticalAngleDeg: number;
    readonly totalInternalReflection: number;
}

/** 从 core 结果中取出折射所需的全部数值；任一缺失则返回 null */
function readRefractionValues(result: SimulationResult): RefractionValues | null {
    const pick = (key: string) => maxValue(result, key);
    const sinTheta1 = pick('sinTheta1');
    const sinTheta2 = pick('sinTheta2');
    const refractionAngleDeg = pick('refractionAngleDeg');
    const criticalAngleDeg = pick('criticalAngleDeg');
    const totalInternalReflection = pick('totalInternalReflection');
    if (sinTheta1 === null || sinTheta2 === null || refractionAngleDeg === null || criticalAngleDeg === null) {
        return null;
    }
    if (totalInternalReflection === null) return null;
    return { sinTheta1, sinTheta2, refractionAngleDeg, criticalAngleDeg, totalInternalReflection };
}

/**
 * 答案列表。全反射时折射角不存在，因此不输出该项，
 * 以免把 0、-1 或 NaN 之类的占位值当成真实角度显示。
 */
function buildAnswers(
    angle: number,
    values: RefractionValues,
    tir: boolean,
    criticalAngle: number | undefined
): SolvedProblem['answers'] {
    const answers: SolvedProblem['answers'] = [{ label: '入射角', quantity: quantity(angle, '°') }];
    if (!tir) answers.push({ label: '折射角', quantity: quantity(values.refractionAngleDeg, '°') });
    if (criticalAngle !== undefined) answers.push({ label: '临界角', quantity: quantity(criticalAngle, '°') });
    answers.push({ label: '反射角', quantity: quantity(angle, '°') });
    return answers;
}

function buildSteps(
    n1: number,
    n2: number,
    angle: number,
    values: RefractionValues,
    tir: boolean,
    criticalAngle: number | undefined
): SolvedProblem['steps'] {
    const steps: SolvedProblem['steps'] = [
        {
            id: 'snell',
            title: '折射定律',
            explanation: '入射角与折射角满足 Snell 定律：n₁sinθ₁ = n₂sinθ₂。两边同时除以 n₂ 即得 sinθ₂。',
            formula: `sinθ₂ = (n₁/n₂)·sinθ₁ = ${fmt(n1 / n2)} × ${fmt(values.sinTheta1)} = ${fmt(values.sinTheta2)}`,
            // 全反射时不存在折射光线，这一步只引用入射光线
            seriesIds: tir ? ['incident'] : ['incident', 'refracted']
        }
    ];

    if (criticalAngle !== undefined) {
        steps.push({
            id: 'critical',
            title: '求临界角',
            explanation: '光从光密介质射向光疏介质（n₁ > n₂）时存在临界角，令 θ₂ = 90° 即 sinθ₂ = 1 求得。',
            formula: `θ_c = arcsin(n₂/n₁) = arcsin(${fmt(n2 / n1)}) = ${fmt(criticalAngle)}°`,
            seriesIds: ['normal']
        });
    }

    if (tir) {
        steps.push({
            id: 'tir',
            title: '发生全反射',
            explanation:
                `入射角 θ₁ = ${fmt(angle)}° 不小于临界角 θ_c = ${fmt(criticalAngle ?? Number.NaN)}°，` +
                `Snell 定律给出的 sinθ₂ ≥ 1，折射角无解，这种现象叫做全反射：` +
                `入射光全部反射回原介质，反射角等于入射角。`,
            formula: `θ₁ = ${fmt(angle)}° ≥ θ_c = ${fmt(criticalAngle ?? Number.NaN)}°`,
            seriesIds: ['incident', 'reflected']
        });
    } else {
        steps.push({
            id: 'refraction-angle',
            title: '求折射角',
            explanation: 'sinθ₂ 小于 1，折射角有解，取反正弦即得。界面同时反射一部分光，反射角等于入射角。',
            formula: `θ₂ = arcsin(${fmt(values.sinTheta2)}) = ${fmt(values.refractionAngleDeg)}°`,
            seriesIds: ['incident', 'refracted', 'reflected']
        });
    }
    return steps;
}

/** 场景：界面、法线以及入射/反射/折射光线，均以入射点为原点、长度为 1 */
function buildScene(angle: number, values: RefractionValues, tir: boolean): SceneData {
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const length = 1;
    const sin1 = Math.sin(rad(angle));
    const cos1 = Math.cos(rad(angle));
    const sin2 = tir ? 0 : Math.sin(rad(values.refractionAngleDeg));
    const cos2 = tir ? 1 : Math.cos(rad(values.refractionAngleDeg));

    const series: SceneData['series'] = [
        { id: 'interface', label: '界面', kind: 'guide', points: [{ x: -1.5, y: 0 }, { x: 1.5, y: 0 }] },
        { id: 'normal', label: '法线', kind: 'guide', points: [{ x: 0, y: -1.5 }, { x: 0, y: 1.5 }] },
        {
            id: 'incident',
            label: '入射光线',
            kind: 'ray',
            points: [
                { x: -length * sin1, y: length * cos1 },
                { x: 0, y: 0 }
            ]
        }
    ];

    // 无论是否全反射，界面都会反射；反射角恒等于入射角
    series.push({
        id: 'reflected',
        label: '反射光线',
        kind: 'ray',
        points: [
            { x: 0, y: 0 },
            { x: length * sin1, y: length * cos1 }
        ]
    });

    if (!tir) {
        series.push({
            id: 'refracted',
            label: '折射光线',
            kind: 'ray',
            points: [
                { x: 0, y: 0 },
                { x: length * sin2, y: -length * cos2 }
            ]
        });
    }

    return { xLabel: 'x', yLabel: 'y', unit: '', series };
}
