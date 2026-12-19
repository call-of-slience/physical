import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 力的合成 — 接入 core 的 `force-composition` 模型。
 *
 * 草稿参数：f1 (N)、f2 (N)、angleDeg (°)
 * 约定（shared/README.md）：两共点力，分力 1 沿 +x，分力 2 与其夹角在 0° 至 180°。
 * core 输入：constraints.forceComposition = { f1, f2, angleDeg }，f1AngleDeg 取默认的 0。
 * core 输出：合力大小与方向取自 diagnostics.maxValues 的 currentResultant 与 currentAngle。
 *
 * 题目只给出一个夹角，求该夹角下的合力；core 另外给出合力随夹角从 0° 到 180° 变化的曲线，
 * 图线画出整条曲线并标出当前夹角对应的位置，便于看出夹角如何影响合力。
 */
export function solveForceComposition(draft: ProblemDraft): SolveResult {
    const f1Check = validateParameter(draft, 'force-composition', 'f1');
    if (!f1Check.ok) return f1Check;
    const f2Check = validateParameter(draft, 'force-composition', 'f2');
    if (!f2Check.ok) return f2Check;
    const angleCheck = validateParameter(draft, 'force-composition', 'angleDeg');
    if (!angleCheck.ok) return angleCheck;
    const f1 = f1Check.value;
    const f2 = f2Check.value;
    const angleDeg = angleCheck.value;

    const outcome = runCore(buildProblem(draft, f1, f2, angleDeg));
    if (!outcome.ok) return outcome;

    const resultant = outcome.result.diagnostics.maxValues['currentResultant'];
    const direction = outcome.result.diagnostics.maxValues['currentAngle'];
    if (typeof resultant !== 'number' || !Number.isFinite(resultant) || resultant < 0) {
        return fail('CORE_INCONSISTENT', '引擎未给出有限的合力');
    }
    // 合力为 0 时方向没有定义（core 此时返回 0）
    const directionDeg = resultant > 0 && typeof direction === 'number' && Number.isFinite(direction) ? direction : null;
    const sweep = outcome.result.charts.F_theta?.points ?? [];
    if (sweep.length === 0) {
        return fail('CORE_INCONSISTENT', '引擎未给出合力随夹角变化的曲线');
    }

    return {
        ok: true,
        solution: {
            draft,
            answers: [
                { label: '合力', quantity: quantity(resultant, 'N') },
                ...(directionDeg === null ? [] : [{ label: '合力方向', quantity: quantity(directionDeg, '°') }])
            ],
            steps: [
                {
                    id: 'resultant',
                    title: '求合力大小',
                    explanation: '两个共点力按平行四边形定则合成：以两个分力为邻边作平行四边形，合力沿对角线，大小由余弦定理求得。',
                    formula: `F = √(F₁² + F₂² + 2F₁F₂cosθ) = √(${fmt(f1)}² + ${fmt(f2)}² + 2×${fmt(f1)}×${fmt(f2)}×cos${fmt(angleDeg)}°) = ${fmt(resultant)} N`,
                    seriesIds: ['resultant']
                },
                ...(directionDeg === null
                    ? []
                    : [
                          {
                              id: 'direction',
                              title: '求合力方向',
                              explanation: `合力与分力 1 的夹角 φ 由正切定理求得；分力 1 沿 +x，因此合力与 +x 方向的夹角也是 ${fmt(directionDeg)}°。`,
                              formula: `tanφ = F₂sinθ/(F₁ + F₂cosθ) → φ = ${fmt(directionDeg)}°`,
                              seriesIds: ['resultant']
                          }
                      ]),
                {
                    id: 'range',
                    title: '合力随夹角的变化',
                    explanation: `夹角从 0° 增大到 180° 时，合力从两分力之和 F₁ + F₂ = ${fmt(f1 + f2)} N 减小到两分力之差的绝对值 |F₁ − F₂| = ${fmt(Math.abs(f1 - f2))} N。`,
                    formula: `|F₁ − F₂| ≤ F ≤ F₁ + F₂`,
                    seriesIds: ['sweep']
                }
            ],
            scene: buildScene(sweep, angleDeg, resultant),
            controls: makeControls('force-composition')
        }
    };
}

function buildProblem(draft: ProblemDraft, f1: number, f2: number, angleDeg: number): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'force-composition',
        bodies: [{ id: 'point', mass: { value: 1, unit: 'kg' }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }],
        constraints: { forceComposition: { f1, f2, angleDeg } },
        timeConfig: { duration: 1, sampleCount: 360 }
    };
}

/**
 * 场景：合力大小随夹角变化的曲线，横轴为夹角、纵轴为合力大小，单位不同，
 * 因此填写 xUnit 与 yUnit，unit 留空。曲线取自 core 的 F_theta 图表；
 * 当前夹角对应的位置单独作为一条参考点图线，它与曲线使用同一对坐标轴，量纲相同。
 */
function buildScene(sweep: NonNullable<SimulationResult['charts']['F_theta']>['points'], angleDeg: number, resultant: number): SceneData {
    const points = sweep.map(point => ({ x: point.x, y: normalizeZero(point.y) }));
    return {
        xLabel: '两分力夹角',
        yLabel: '合力大小',
        xUnit: '°',
        yUnit: 'N',
        unit: '',
        series: [
            { id: 'sweep', label: '合力-夹角', kind: 'trajectory', points },
            { id: 'resultant', label: `夹角 ${fmt(angleDeg)}° 时的合力`, kind: 'guide', points: [{ x: angleDeg, y: normalizeZero(resultant) }] }
        ]
    };
}

function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
