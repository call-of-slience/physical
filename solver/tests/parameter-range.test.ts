import { describe, expect, it } from 'vitest';
import type { ProblemDraft, Quantity, Topic } from '../../shared/contracts.ts';
import { solveProblem } from '../src/solve.ts';
import { TOPIC_SPECS, makeControls } from '../src/specs.ts';
import { makeDraft, q } from './helpers.ts';

/**
 * 取值范围与调参。
 *
 * 每个参数的有效范围只有一处定义（TOPIC_SPECS），它同时是调参控件的范围。
 * 因此控件能调到的每个值都必须可以求解，控件之外的值必须被拒绝。
 */

const BASE: Record<string, Record<string, Quantity>> = {
    'rod-release': { length: q(1, 'm'), gravity: q(10, 'm/s²') },
    'rod-release-split': { length: q(1, 'm'), gravity: q(10, 'm/s²'), mass: q(2, 'kg'), angle: q(30, 'deg'), massRatio: q(2, '1') },
    'horizontal-projectile': { height: q(20, 'm'), speed: q(10, 'm/s'), gravity: q(10, 'm/s²') },
    'uniform-magnetic-field': { mass: q(2, 'kg'), charge: q(1, 'C'), speed: q(3, 'm/s'), field: q(4, 'T') },
    'plane-refraction': { n1: q(1.5, ''), n2: q(1, ''), angle: q(30, '°') },
    'uniform-linear': { initialVelocity: q(5, 'm/s'), duration: q(4, 's') },
    // 电子在匀强电场中的偏转，作为电场题基准
    'uniform-electric-field': {
        charge: q(1e-19, 'C'),
        mass: q(9.11e-31, 'kg'),
        electricFieldY: q(1e3, 'N/C'),
        speed: q(1e6, 'm/s'),
        duration: q(1e-6, 's')
    },
    'spring-oscillator': { springConstant: q(50, 'N/m'), mass: q(0.5, 'kg'), amplitude: q(0.1, 'm') },
    'inclined-plane': { angle: q(30, '°'), gravity: q(10, 'm/s²'), duration: q(2, 's') },
    'uniform-circular-motion': { radius: q(0.5, 'm'), angularVelocity: q(4, 'rad/s'), mass: q(2, 'kg') },
    'collision-elastic': { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s') },
    'force-composition': { f1: q(3, 'N'), f2: q(4, 'N'), angleDeg: q(90, '°') },
    // 宏观带电小球在电磁复合场中的运动，作为复合场题基准：3 s 内约 0.7 个回旋周期。
    // 电子在规格范围内有大量组合超出单次积分的采样上限，属于联合边界，
    // 在 chapter-extension-3.test.ts 中单独验收。
    'em-combined-field': {
        charge: q(-3, 'C'),
        mass: q(2, 'kg'),
        electricFieldY: q(-2, 'N/C'),
        magneticFieldZ: q(1, 'T'),
        speed: q(4, 'm/s'),
        duration: q(3, 's')
    },
    'collision-inelastic': { m1: q(2, 'kg'), m2: q(1, 'kg'), v1: q(3, 'm/s'), v2: q(0, 'm/s'), restitution: q(0.5, '') },
    'sliding-friction': { frictionCoefficient: q(0.3, ''), mass: q(2, 'kg'), gravity: q(10, 'm/s²') },
    'resistance-law': { length: q(1, 'm'), diameter: q(1, 'mm') },
    'single-slit': { slitWidth: q(0.1, 'mm'), wavelength: q(500, 'nm'), screenDist: q(1, 'm') },
    'vertical-circle-rod': { length: q(1, 'm'), mass: q(1, 'kg'), initialSpeed: q(50, 'm/s'), gravity: q(10, 'm/s²') },
    'vertical-circle-rope': { length: q(1, 'm'), mass: q(1, 'kg'), initialSpeed: q(50, 'm/s'), gravity: q(10, 'm/s²') }
};

function draft(topic: Topic, patch: Record<string, Quantity>): ProblemDraft {
    return makeDraft(topic, { ...BASE[topic]!, ...patch });
}

const TOPICS = Object.keys(BASE) as Topic[];

/**
 * 碰撞题的两个速度不是彼此独立的：只有 v1 > v2 时物体 1 才追得上物体 2，
 * 否则两物体不会碰撞，碰后速度无定义（返回 UNSOLVABLE，见 chapter-extension-3.test.ts）。
 * 因此把一个速度调到端点时，把另一个速度调到能与之碰撞的值。
 * v1 的最小值 −100 m/s 与 v2 的最大值 100 m/s 没有可配的另一速度
 * （分别需要 v2 < −100 m/s、v1 > 100 m/s，都超出范围），它们属于联合边界，
 * 在 chapter-extension-3.test.ts 中单独验收。
 */
const COMPANIONS: Record<string, Quantity> = {
    v1: q(-100, 'm/s'),      // v1 取最大值 100 时与 v2 = −100 碰撞
    v2: q(100, 'm/s')        // v2 取最小值 −100 时与 v1 = 100 碰撞
};

/** 取端点时无法满足联合约束、需要单独验收的 (题型, 参数, 端点) */
const JOINT_ONLY: string[] = [
    'collision-elastic:v1:min',
    'collision-elastic:v2:max',
    'collision-inelastic:v1:min',
    'collision-inelastic:v2:max',
    'em-combined-field:mass:min',
    'vertical-circle-rod:initialSpeed:min',
    'vertical-circle-rope:initialSpeed:min'
];

describe('取值范围', () => {
    describe('范围的两个端点都可以求解', () => {
        for (const topic of TOPICS) {
            for (const spec of TOPIC_SPECS[topic]) {
                for (const end of ['min', 'max'] as const) {
                    const value = spec[end];
                    // 碰撞题的 charge 与 field 不能为 0，而 0 不在它们的范围端点上
                    if (JOINT_ONLY.includes(`${topic}:${spec.key}:${end}`)) continue;
                    it(`${topic} ${spec.key} 取${end === 'min' ? '最小' : '最大'}值 ${value}`, () => {
                        const companion = (topic === 'collision-elastic' || topic === 'collision-inelastic')
                            && (spec.key === 'v1' || spec.key === 'v2')
                            ? { [spec.key === 'v1' ? 'v2' : 'v1']: COMPANIONS[spec.key]! }
                            : {};
                        expect(solveProblem(draft(topic, { ...companion, [spec.key]: q(value, spec.unit) })).ok).toBe(true);
                    });
                }
            }
        }
    });

    describe('超出范围的值被拒绝', () => {
        for (const topic of TOPICS) {
            for (const spec of TOPIC_SPECS[topic]) {
                it(`${topic} ${spec.key} 略大于最大值`, () => {
                    const beyond = spec.max + Math.max(Math.abs(spec.max), 1) * 1e-6;
                    expect(solveProblem(draft(topic, { [spec.key]: q(beyond, spec.unit) }))).toMatchObject({
                        ok: false,
                        error: { code: 'INVALID_PARAMETER' }
                    });
                });
                it(`${topic} ${spec.key} 略小于最小值`, () => {
                    const below = spec.min - Math.max(Math.abs(spec.min), 1) * 1e-6;
                    expect(solveProblem(draft(topic, { [spec.key]: q(below, spec.unit) }))).toMatchObject({
                        ok: false,
                        error: { code: 'INVALID_PARAMETER' }
                    });
                });
            }
        }

        it('磁场：速度超过光速被拒绝（洛伦兹力公式只适用于非相对论速度）', () => {
            // 3×10⁸ m/s 是光速，1e12 m/s 远超光速
            expect(solveProblem(draft('uniform-magnetic-field', { speed: q(1e12, 'm/s') }))).toMatchObject({
                ok: false,
                error: { code: 'INVALID_PARAMETER' }
            });
        });

        it('磁场：质量的取值范围覆盖电子与质子', () => {
            const electron = { mass: q(9.11e-31, 'kg'), charge: q(-1.6e-19, 'C'), speed: q(1e6, 'm/s'), field: q(0.01, 'T') };
            const proton = { mass: q(1.67e-27, 'kg'), charge: q(1.6e-19, 'C'), speed: q(1e5, 'm/s'), field: q(0.01, 'T') };
            expect(solveProblem(draft('uniform-magnetic-field', electron)).ok).toBe(true);
            expect(solveProblem(draft('uniform-magnetic-field', proton)).ok).toBe(true);
        });

        it('折射：折射率超过 core 接受的上限被拒绝', () => {
            expect(solveProblem(draft('plane-refraction', { n2: q(3.5, '') }))).toMatchObject({
                ok: false,
                error: { code: 'INVALID_PARAMETER' }
            });
        });
    });

    describe('调参控件', () => {
        it('每个题型的控件与参数规格一一对应', () => {
            for (const topic of TOPICS) {
                const controls = makeControls(topic);
                expect(controls.map(control => control.key)).toEqual(TOPIC_SPECS[topic].map(spec => spec.key));
                for (const control of controls) {
                    const spec = TOPIC_SPECS[topic].find(entry => entry.key === control.key)!;
                    expect(control.min).toBe(spec.min);
                    expect(control.max).toBe(spec.max);
                    expect(control.step).toBeGreaterThan(0);
                    expect(control.label.length).toBeGreaterThan(0);
                }
            }
        });

        it('求解结果中的控件与 makeControls 一致', () => {
            for (const topic of TOPICS) {
                const result = solveProblem(draft(topic, {}));
                if (!result.ok) throw new Error(result.error.message);
                expect(result.solution.controls).toEqual(makeControls(topic));
            }
        });

        it('入射角控件的上限不超过 core 接受的最大入射角', () => {
            // core 的 refraction 模型只接受 0°~89°
            const angle = makeControls('plane-refraction').find(control => control.key === 'angle')!;
            expect(angle.max).toBeLessThanOrEqual(89);
        });
    });
});
