/** 题型参数规格：单位、有效取值范围与控件范围 */

import type { ProblemDraft, Quantity, SolveResult, SolvedProblem } from '../../shared/contracts.ts';

export type SupportedTopic = import('../../shared/contracts.ts').Topic;

const releaseParams = [
    { key: 'length', label: '杆长 l', unit: 'm', min: 0.01, max: 10, step: 0.01, sign: 'positive' },
    { key: 'gravity', label: '重力加速度 g', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' }
] as const;

export interface ParameterSpec {
    readonly key: string;
    readonly label: string;
    readonly unit: string;
    /** 有效取值范围的下界 */
    readonly min: number;
    /** 有效取值范围的上界 */
    readonly max: number;
    /** 控件步长 */
    readonly step: number;
    /**
     * 取值约束。
     * positive:    必须 > 0
     * nonnegative: 必须 ≥ 0（允许为 0，例如垂直入射时的入射角）
     * nonzero:     允许正负，但不能为 0（符号表示方向）
     */
    readonly sign: 'positive' | 'nonnegative' | 'nonzero' | 'signed';
}

/**
 * 参数规格。
 *
 * min/max 既是控件范围，也是求解器接受的取值范围，两者取自同一处，
 * 因此把控件拖到任一端都不会得到「参数无效」。
 *
 * 磁场题的质量、电荷量、速度跨越很多个数量级（电子约 9.11×10⁻³¹ kg），
 * 线性步长只用于微调；界面若要做大幅调节，宜配合数量级选择或直接输入数值。
 */
export const TOPIC_SPECS: Record<SupportedTopic, readonly ParameterSpec[]> = {
    'rod-release': releaseParams,
    'rod-release-split': [
        ...releaseParams,
        { key: 'mass', label: '总质量 m', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'angle', label: '分裂半角 θ', unit: 'deg', min: 0.01, max: 89.99, step: 0.01, sign: 'positive' },
        { key: 'massRatio', label: '质量比 k', unit: '1', min: 0.001, max: 1000, step: 0.001, sign: 'positive' }
    ],
    'horizontal-projectile': [
        { key: 'height', label: '高度', unit: 'm', min: 0.1, max: 100, step: 0.1, sign: 'positive' },
        { key: 'speed', label: '初速度', unit: 'm/s', min: 0.1, max: 50, step: 0.1, sign: 'positive' },
        { key: 'gravity', label: '重力加速度', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' }
    ],
    'uniform-magnetic-field': [
        { key: 'mass', label: '质量', unit: 'kg', min: 1e-31, max: 100, step: 1e-31, sign: 'positive' },
        { key: 'charge', label: '电荷量', unit: 'C', min: -1, max: 1, step: 1e-19, sign: 'nonzero' },
        { key: 'speed', label: '速度', unit: 'm/s', min: 1e-3, max: 3e7, step: 1e-3, sign: 'positive' },
        { key: 'field', label: '磁感应强度', unit: 'T', min: -10, max: 10, step: 0.001, sign: 'nonzero' }
    ],
    'plane-refraction': [
        { key: 'n1', label: '介质 1 折射率', unit: '', min: 1, max: 3, step: 0.01, sign: 'positive' },
        { key: 'n2', label: '介质 2 折射率', unit: '', min: 1, max: 3, step: 0.01, sign: 'positive' },
        // 上限 89°：90° 是沿界面传播的掠射，physics-core 也只接受 89° 及以下
        { key: 'angle', label: '入射角', unit: '°', min: 0, max: 89, step: 1, sign: 'nonnegative' }
    ],
    'uniform-accelerated': [
        { key: 'initialVelocity', label: '初速度', unit: 'm/s', min: -100, max: 100, step: 0.1, sign: 'signed' },
        { key: 'acceleration', label: '加速度', unit: 'm/s²', min: -30, max: 30, step: 0.1, sign: 'signed' },
        { key: 'duration', label: '运动时长', unit: 's', min: 0.1, max: 100, step: 0.1, sign: 'positive' }
    ],
    'newton-second-law': [
        { key: 'force', label: '合外力', unit: 'N', min: -100, max: 100, step: 0.1, sign: 'signed' },
        { key: 'mass', label: '质量', unit: 'kg', min: 0.01, max: 1000, step: 0.01, sign: 'positive' },
        { key: 'duration', label: '运动时长', unit: 's', min: 0.1, max: 100, step: 0.1, sign: 'positive' }
    ],
    circuit: [
        { key: 'emf', label: '电动势', unit: 'V', min: 0.1, max: 50, step: 0.1, sign: 'positive' },
        { key: 'internalResistance', label: '内阻', unit: 'Ω', min: 0, max: 10, step: 0.1, sign: 'nonnegative' },
        { key: 'resistance', label: '外电阻', unit: 'Ω', min: 0.1, max: 1e5, step: 0.1, sign: 'positive' }
    ],
    'gas-law-isothermal': [
        { key: 'moles', label: '物质的量', unit: 'mol', min: 0.01, max: 100, step: 0.01, sign: 'positive' },
        { key: 'initialPressure', label: '初始压强', unit: 'Pa', min: 1, max: 500000, step: 100, sign: 'positive' },
        { key: 'initialVolume', label: '初始体积', unit: 'm³', min: 1e-6, max: 10, step: 1e-6, sign: 'positive' }
    ],
    'double-slit-interference': [
        { key: 'wavelengthNm', label: '光波长', unit: 'nm', min: 380, max: 780, step: 1, sign: 'positive' },
        { key: 'slitSeparationMm', label: '缝距', unit: 'mm', min: 0.05, max: 5, step: 0.01, sign: 'positive' },
        { key: 'screenDistanceM', label: '缝屏距离', unit: 'm', min: 0.1, max: 10, step: 0.1, sign: 'positive' }
    ],
    'photoelectric-threshold': [
        { key: 'workFunction', label: '逸出功', unit: 'eV', min: 1, max: 7, step: 0.01, sign: 'positive' }
    ],
    'uniform-linear': [
        { key: 'initialVelocity', label: '速度', unit: 'm/s', min: -50, max: 50, step: 0.1, sign: 'signed' },
        { key: 'duration', label: '运动时长', unit: 's', min: 0.1, max: 100, step: 0.1, sign: 'positive' }
    ],
    // 电荷量与电场强度都可以取负（符号表示方向），但不能为 0：任一为 0 时电场力为零，
    // 粒子不发生偏转，题目所求的偏转没有意义。
    // 电荷量、质量、电场强度与速度跨越很多个数量级（电子约 9.11×10⁻³¹ kg），控件步长只适合微调，同磁场题。
    'uniform-electric-field': [
        { key: 'charge', label: '电荷量', unit: 'C', min: -10, max: 10, step: 1e-19, sign: 'nonzero' },
        { key: 'mass', label: '质量', unit: 'kg', min: 1e-31, max: 100, step: 1e-31, sign: 'positive' },
        { key: 'electricFieldY', label: '电场强度', unit: 'N/C', min: -1e6, max: 1e6, step: 1, sign: 'nonzero' },
        { key: 'speed', label: '初速度', unit: 'm/s', min: 1e-3, max: 3e7, step: 1e-3, sign: 'positive' },
        // 下限 1 μs：带电粒子的偏转发生在微秒量级，再短的时长使偏移小到无法在图上分辨
        { key: 'duration', label: '运动时长', unit: 's', min: 1e-6, max: 100, step: 1e-6, sign: 'positive' }
    ],
    // 劲度系数不能为 0：core 对 k = 0 不报错，但会返回 NaN 的位置。
    // 振幅不参与周期计算（T = 2π√(m/k) 与振幅无关），只决定图线的起伏大小。
    'spring-oscillator': [
        { key: 'springConstant', label: '劲度系数', unit: 'N/m', min: 0.1, max: 1000, step: 0.1, sign: 'positive' },
        { key: 'mass', label: '质量', unit: 'kg', min: 0.01, max: 100, step: 0.01, sign: 'positive' },
        { key: 'amplitude', label: '振幅', unit: 'm', min: 0.01, max: 1, step: 0.01, sign: 'positive' }
    ],
    // 倾角上限 90° 与 core 一致；0° 时物体不下滑，因此下限取 0.1°
    'inclined-plane': [
        { key: 'angle', label: '斜面倾角', unit: '°', min: 0.1, max: 90, step: 0.1, sign: 'positive' },
        { key: 'gravity', label: '重力加速度', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' },
        { key: 'duration', label: '运动时长', unit: 's', min: 0.1, max: 100, step: 0.1, sign: 'positive' }
    ],
    // 角速度必须大于 0：core 对 ω = 0 不报错，但周期 T = 2π/ω 为无穷大
    'uniform-circular-motion': [
        { key: 'radius', label: '半径', unit: 'm', min: 0.01, max: 100, step: 0.01, sign: 'positive' },
        { key: 'angularVelocity', label: '角速度', unit: 'rad/s', min: 0.01, max: 1000, step: 0.01, sign: 'positive' },
        { key: 'mass', label: '质量', unit: 'kg', min: 0.01, max: 1000, step: 0.01, sign: 'positive' }
    ],
    // 质量下限 0.001 kg 与 core 一致；速度带符号，沿同一轴（+x 向右）
    'collision-elastic': [
        { key: 'm1', label: '物体 1 质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'm2', label: '物体 2 质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'v1', label: '物体 1 碰前速度', unit: 'm/s', min: -100, max: 100, step: 0.1, sign: 'signed' },
        { key: 'v2', label: '物体 2 碰前速度', unit: 'm/s', min: -100, max: 100, step: 0.1, sign: 'signed' }
    ],
    // 夹角范围 0° ~ 180° 与 core 一致；分力 1 沿 +x
    'force-composition': [
        { key: 'f1', label: '分力 1', unit: 'N', min: 0.1, max: 1000, step: 0.1, sign: 'positive' },
        { key: 'f2', label: '分力 2', unit: 'N', min: 0.1, max: 1000, step: 0.1, sign: 'positive' },
        { key: 'angleDeg', label: '两分力夹角', unit: '°', min: 0, max: 180, step: 1, sign: 'nonnegative' }
    ],
    // 电场沿 y、磁场沿 z，都可以取负（符号表示方向）。磁场不能为 0：core 的 em-combined-field
    // 在 B = 0 时退化为纯电场偏转，与匀强电场题重复，题目名称中的「复合场」不再成立。
    // 电场可以为 0：只加磁场时粒子做匀速圆周运动，仍属于复合场模型的适用范围。
    // 质量下限 1e-31 kg，覆盖电子（约 9.11×10⁻³¹ kg），与磁场题、电场题一致。
    'em-combined-field': [
        // 电荷量范围与匀强电场题一致（后端代表题使用 q = −3 C）
        { key: 'charge', label: '电荷量', unit: 'C', min: -10, max: 10, step: 1e-19, sign: 'nonzero' },
        { key: 'mass', label: '质量', unit: 'kg', min: 1e-31, max: 100, step: 1e-31, sign: 'positive' },
        { key: 'electricFieldY', label: '电场强度', unit: 'N/C', min: -1e6, max: 1e6, step: 1, sign: 'signed' },
        { key: 'magneticFieldZ', label: '磁感应强度', unit: 'T', min: -10, max: 10, step: 0.001, sign: 'nonzero' },
        { key: 'speed', label: '初速度', unit: 'm/s', min: 1e-3, max: 3e7, step: 1e-3, sign: 'positive' },
        // 下限 1 μs：同匀强电场题，带电粒子的偏转发生在微秒量级
        { key: 'duration', label: '运动时长', unit: 's', min: 1e-6, max: 100, step: 1e-6, sign: 'positive' }
    ],
    'collision-inelastic': [
        { key: 'm1', label: '物体 1 质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'm2', label: '物体 2 质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'v1', label: '物体 1 碰前速度', unit: 'm/s', min: -100, max: 100, step: 0.1, sign: 'signed' },
        { key: 'v2', label: '物体 2 碰前速度', unit: 'm/s', min: -100, max: 100, step: 0.1, sign: 'signed' },
        { key: 'restitution', label: '恢复系数', unit: '', min: 0, max: 0.999, step: 0.01, sign: 'nonnegative' }
    ],
    'sliding-friction': [
        { key: 'frictionCoefficient', label: '动摩擦因数', unit: '', min: 0, max: 2, step: 0.01, sign: 'nonnegative' },
        { key: 'mass', label: '物体质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'gravity', label: '重力加速度', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' }
    ],
    'resistance-law': [
        { key: 'length', label: '导线长度', unit: 'm', min: 0.01, max: 100, step: 0.01, sign: 'positive' },
        { key: 'diameter', label: '导线直径', unit: 'mm', min: 0.1, max: 10, step: 0.1, sign: 'positive' }
    ],
    'single-slit': [
        { key: 'slitWidth', label: '缝宽', unit: 'mm', min: 0.005, max: 2, step: 0.005, sign: 'positive' },
        { key: 'wavelength', label: '光波长', unit: 'nm', min: 380, max: 780, step: 1, sign: 'positive' },
        { key: 'screenDist', label: '缝到屏距离', unit: 'm', min: 0.1, max: 20, step: 0.1, sign: 'positive' }
    ],
    'vertical-circle-rod': [
        { key: 'length', label: '轻杆长度', unit: 'm', min: 0.01, max: 10, step: 0.01, sign: 'positive' },
        { key: 'mass', label: '小球质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'initialSpeed', label: '最低点初速度', unit: 'm/s', min: 0, max: 50, step: 0.1, sign: 'nonnegative' },
        { key: 'gravity', label: '重力加速度', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' }
    ],
    'vertical-circle-rope': [
        { key: 'length', label: '轻绳长度', unit: 'm', min: 0.01, max: 10, step: 0.01, sign: 'positive' },
        { key: 'mass', label: '小球质量', unit: 'kg', min: 0.001, max: 1000, step: 0.001, sign: 'positive' },
        { key: 'initialSpeed', label: '最低点初速度', unit: 'm/s', min: 0, max: 50, step: 0.1, sign: 'nonnegative' },
        { key: 'gravity', label: '重力加速度', unit: 'm/s²', min: 0.1, max: 30, step: 0.1, sign: 'positive' }
    ]
};

/** 取某题型的参数规格；按 key 查找 */
export function specOf(topic: SupportedTopic, key: string): ParameterSpec | undefined {
    return TOPIC_SPECS[topic].find(spec => spec.key === key);
}

/** 生成调参控件 */
export function makeControls(topic: SupportedTopic): SolvedProblem['controls'] {
    return TOPIC_SPECS[topic].map(spec => ({ key: spec.key, label: spec.label, min: spec.min, max: spec.max, step: spec.step }));
}

/** 读取草稿中的一个数值参数；缺失或不是有限数时返回 undefined */
export function readNumber(draft: ProblemDraft, key: string): number | undefined {
    const entry = draft.parameters?.[key];
    if (!entry || typeof entry.value !== 'number' || !Number.isFinite(entry.value)) return undefined;
    return entry.value;
}

/** 参数校验的成功结果：该参数的数值 */
export interface ParameterValue {
    readonly ok: true;
    readonly value: number;
}

/** 参数校验的失败结果：SolveResult 的失败分支 */
type ParameterFailure = Extract<SolveResult, { ok: false }>;

/**
 * 按规格校验草稿中的一个参数：必须存在、是有限数、满足符号约束、落在有效范围内。
 * 有效范围与调参控件的范围是同一来源，因此控件能调到的值都可以求解。
 */
export function validateParameter(draft: ProblemDraft, topic: SupportedTopic, key: string): ParameterValue | ParameterFailure {
    const spec = specOf(topic, key);
    // 规格缺失属于求解器自身的错误，而不是输入错误
    if (spec === undefined) return fail('CORE_INCONSISTENT', `题型缺少参数 "${key}" 的规格`);
    const name = `${spec.label} "${key}"（单位 ${spec.unit || '无'}）`;

    const value = readNumber(draft, key);
    if (value === undefined) return fail('INVALID_PARAMETER', `参数 ${name} 缺失或不是有限数`);

    if (spec.sign === 'positive' && value <= 0) {
        return fail('INVALID_PARAMETER', `参数 ${name} 必须大于 0`);
    }
    if (spec.sign === 'nonnegative' && value < 0) {
        return fail('INVALID_PARAMETER', `参数 ${name} 不能为负数`);
    }
    if (spec.sign === 'nonzero' && value === 0) {
        return fail('INVALID_PARAMETER', `参数 ${name} 不能为 0`);
    }
    if (value < spec.min || value > spec.max) {
        return fail('INVALID_PARAMETER', `参数 ${name} 超出有效范围 ${spec.min} ~ ${spec.max}`);
    }
    return { ok: true, value };
}

/** 构造失败结果 */
export function fail(code: string, message: string): Extract<SolveResult, { ok: false }> {
    return { ok: false, error: { code, message } };
}

/** 构造带单位的量 */
export function quantity(value: number, unit: string): Quantity {
    return { value, unit };
}
