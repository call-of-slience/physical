import type { PhysicsProblem, SimulationResult } from 'physics-core';
import type { ProblemDraft, SceneData, SolveResult } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fmt } from '../format.ts';
import { fail, makeControls, quantity, validateParameter } from '../specs.ts';

/**
 * 水平无阻尼弹簧振子 — 接入 core 的 `spring-oscillator` 模型。
 *
 * 草稿参数：springConstant (N/m)、mass (kg)、amplitude (m)
 * core 输入：弹簧固定在原点、原长为 0，振子位于 (A, 0) 并由静止释放
 * core 输出：角频率取自 core 给出的公式变量，周期由角频率换算。
 *
 * 周期 T = 2π√(m/k) 与振幅无关，振幅只决定图线的起伏大小。
 * core 没有把周期作为数值输出（只在说明文字里保留了 4 位小数），
 * 因此这里读取 core 计算出的角频率 ω，再按 T = 2π/ω 换算，不在本目录重算物理量。
 *
 * 图线取自 core 的轨迹而不是 core 的 x_t 图表：x_t 给出的是相对平衡位置的位移大小（恒为非负），
 * 直接使用会画成一条始终在零上方的曲线，与振子围绕平衡位置往复运动的实际情况不符。
 */
export function solveSpringOscillator(draft: ProblemDraft): SolveResult {
    const constantCheck = validateParameter(draft, 'spring-oscillator', 'springConstant');
    if (!constantCheck.ok) return constantCheck;
    const massCheck = validateParameter(draft, 'spring-oscillator', 'mass');
    if (!massCheck.ok) return massCheck;
    const amplitudeCheck = validateParameter(draft, 'spring-oscillator', 'amplitude');
    if (!amplitudeCheck.ok) return amplitudeCheck;
    const springConstant = constantCheck.value;
    const mass = massCheck.value;
    const amplitude = amplitudeCheck.value;

    // 第一遍：只为取得角频率，它与时长无关，因此用最少的采样点
    const first = runCore(buildProblem(draft, springConstant, mass, amplitude, 1, 1));
    if (!first.ok) return first;
    const omega = readAngularFrequency(first.result);
    if (omega === null || omega <= 0) {
        return fail('CORE_INCONSISTENT', '引擎未返回有效的角频率，周期无定义');
    }
    const period = (2 * Math.PI) / omega;

    // 第二遍：恰好两个周期，图线完整呈现两次往复
    const second = runCore(buildProblem(draft, springConstant, mass, amplitude, 2 * period, 400));
    if (!second.ok) return second;
    const result = second.result;
    if (!result.trajectories[0]?.length) return fail('CORE_INCONSISTENT', '引擎未返回振动轨迹');

    return {
        ok: true,
        solution: {
            draft,
            answers: [{ label: '周期', quantity: quantity(period, 's') }],
            steps: [
                {
                    id: 'angular-frequency',
                    title: '求角频率',
                    explanation: '弹簧振子的角频率由劲度系数与质量决定，与振幅无关。',
                    formula: `ω = √(k/m) = √(${fmt(springConstant)}/${fmt(mass)}) = ${fmt(omega)} rad/s`,
                    seriesIds: []
                },
                {
                    id: 'period',
                    title: '求周期',
                    explanation: '周期等于 2π 除以角频率。',
                    formula: `T = 2π/ω = 2π/${fmt(omega)} = ${fmt(period)} s`,
                    seriesIds: ['trajectory']
                },
                {
                    id: 'motion',
                    title: '读出振动过程',
                    explanation: `振子从正的最大位移 ${fmt(amplitude)} m 处由静止释放，每经过半个周期经过平衡位置一次，一个周期后回到出发点。`,
                    formula: `x(t) = ${fmt(amplitude)}·cos(${fmt(omega)}t) m`,
                    seriesIds: ['trajectory']
                }
            ],
            scene: buildScene(result),
            controls: makeControls('spring-oscillator')
        }
    };
}

/**
 * 从 core 的公式记录中读取角频率 ω。
 *
 * core 把 ω 作为「周期」公式的变量记录（T = 2π/ω 的输入），而不是「角频率」公式的变量，
 * 后者只登记 k 与 m。这里不按公式的中文名称定位，而是在所有公式的变量中查找 ω，
 * 避免依赖 core 的显示文案。缺失或不是有限数时返回 null。
 */
function readAngularFrequency(result: SimulationResult): number | null {
    for (const formula of result.explanation.formulas) {
        const entry = formula.variables['ω'];
        if (entry && typeof entry.value === 'number' && Number.isFinite(entry.value)) return entry.value;
    }
    return null;
}

function buildProblem(
    draft: ProblemDraft,
    springConstant: number,
    mass: number,
    amplitude: number,
    duration: number,
    sampleCount: number
): PhysicsProblem {
    return {
        id: draft.id,
        title: draft.statement,
        model: 'spring-oscillator',
        bodies: [
            {
                id: 'oscillator',
                mass: { value: mass, unit: 'kg' },
                position: { x: amplitude, y: 0 },
                velocity: { x: 0, y: 0 }
            }
        ],
        constraints: { spring: { springConstant, naturalLength: 0, anchorPoint: { x: 0, y: 0 } } },
        timeConfig: { duration, sampleCount }
    };
}

/** 场景：位移-时间图线，位移带符号（相对平衡位置），与答案同源 */
function buildScene(result: SimulationResult): SceneData {
    const points = result.trajectories[0]?.map(point => ({
        x: point.t,
        y: normalizeZero(point.position.x),
        t: point.t
    })) ?? [];
    return {
        xLabel: '时间',
        yLabel: '位移',
        xUnit: 's',
        yUnit: 'm',
        unit: '',
        series: [{ id: 'trajectory', label: '位移-时间', kind: 'trajectory', points }]
    };
}

/** 把 -0 归一化为 0，避免输出 "-0" */
function normalizeZero(value: number): number {
    return value === 0 ? 0 : value;
}
