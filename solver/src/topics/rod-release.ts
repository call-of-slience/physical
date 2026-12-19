import type { ProblemDraft, Quantity, SceneData, SolveResult, SolvedProblem } from '../../../shared/contracts.ts';
import { runCore } from '../core-bridge.ts';
import { fail, makeControls, quantity, TOPIC_SPECS, validateParameter } from '../specs.ts';

type ReleaseTopic = 'rod-release' | 'rod-release-split';
const previewValues: Record<string, number> = { length: 1, gravity: 10, mass: 2, angle: 30, massRatio: 1 };

function flight(draft: ProblemDraft, mass: number, gravity: number, duration: number,
    position: { x: number; y: number }, velocity: { x: number; y: number }) {
    const outcome = runCore({
        id: draft.id, title: draft.statement, model: 'projectile',
        bodies: [{ id: 'ball', mass: { value: mass, unit: 'kg' }, position, velocity }],
        environment: { gravity: { enabled: true, value: gravity, unit: 'm/s²' }, ground: { enabled: true, y: 0 } },
        timeConfig: { duration, sampleCount: 160 }
    });
    if (!outcome.ok) return outcome;
    const path = outcome.result.trajectories[0];
    const last = path?.at(-1);
    if (!path || !last || !(last.t > 0) || !(Math.abs(last.position.y) < 1e-8)
        || !(last.velocity.y < 0) || !Number.isFinite(last.velocity.x)) {
        return fail('CORE_INCONSISTENT', '抛体轨迹没有在地面终止');
    }
    return { ok: true as const, path, last };
}

/** 杆力过零时交接给抛体模型。微扰大小未知，故圆弧按角度采样，不标绝对时间。 */
export function solveRodRelease(draft: ProblemDraft, topic: ReleaseTopic): SolveResult {
    const preview: Record<string, Quantity> = {};
    for (const spec of TOPIC_SPECS[topic]) {
        if (!Object.hasOwn(draft.parameters, spec.key)) {
            preview[spec.key] = quantity(previewValues[spec.key]!, spec.unit);
            continue;
        }
        const checked = validateParameter(draft, topic, spec.key);
        if (!checked.ok) return checked;
        if (draft.parameters[spec.key]?.unit !== spec.unit) {
            return fail('INVALID_PARAMETER', `${spec.label} 的单位应为 ${spec.unit}`);
        }
    }
    const params = { ...preview, ...draft.parameters };
    const length = params.length!.value;
    const g = params.gravity!.value;
    const mass = topic === 'rod-release-split' ? params.mass!.value : 1;
    const cos = 2 / 3;
    const sin = Math.sqrt(1 - cos ** 2);
    const phi = Math.acos(cos);
    const speed = Math.sqrt(2 * g * length * (1 - cos));
    const release = { x: length * sin, y: length * cos };
    const timeScale = Math.sqrt(2 * length / g);
    const fall = flight(draft, mass, g, timeScale, release, { x: speed * cos, y: -speed * sin });
    if (!fall.ok) return fall;
    const vx = fall.last.velocity.x;
    const vy = -fall.last.velocity.y;
    const v = Math.hypot(vx, vy);
    const arc = Array.from({ length: 51 }, (_, i) => ({
        x: length * Math.sin(phi * i / 50), y: length * Math.cos(phi * i / 50)
    }));
    const scene: SceneData = {
        caption: '侧视 · 从最高点到首次触地',
        xLabel: '水平距离', yLabel: '离地高度', unit: 'm',
        series: [
            { id: 'rod', label: '脱离时的杆', kind: 'guide', points: [{ x: 0, y: 0 }, release] },
            { id: 'swing', label: '下摆', kind: 'trajectory', points: arc },
            { id: 'fall', label: '脱杆后', kind: 'ray', points: fall.path.map(p => ({
                x: p.position.x, y: p === fall.last ? 0 : p.position.y, t: p.t
            })) }
        ]
    };

    const solution: SolvedProblem = {
        draft, scene, controls: makeControls(topic),
        ...(Object.keys(preview).length ? { previewParameters: preview } : {}),
        answers: [],
        expressions: [
            { label: '首次落地速率', formula: 'v = √(2gl)' },
            { label: '落地夹角的正切', formula: 'tan α = √23 / 2' }
        ],
        steps: [
            {
                id: 'release', title: '找到脱杆位置',
                explanation: '从竖直向上量起杆的转角 φ。忽略微扰能量，由机械能守恒得 u² = 2gl(1 − cos φ)。杆力降为零时，重力的径向分量恰好提供向心力。',
                formula: 'u²/l = g cos φ，故 cos φ = 2/3，h = 2l/3',
                seriesIds: ['swing', 'rod']
            },
            {
                id: 'impact', title: '求首次落地速率',
                explanation: '杆力始终垂直于速度，脱离后只有重力做功。从最高点到地面一共下降了一个杆长。',
                formula: 'mgl = mv²/2，v = √(2gl)',
                seriesIds: ['swing', 'fall']
            },
            {
                id: 'angle', title: '分解落地速度',
                explanation: '沿切线脱离时 u² = 2gl/3。水平速度保持不变，向下的速度由总速率和水平分量确定。',
                formula: 'vₓ² = u² cos²φ = 8gl/27，vᵧ² = 46gl/27，tan α = |vᵧ/vₓ| = √23 / 2',
                seriesIds: ['fall']
            }
        ]
    };
    // 只有题设已给出相应的量，才显示带数值的答案。
    if (!preview.length && !preview.gravity) solution.answers.push({ label: '首次落地速率', quantity: quantity(v, 'm/s') });
    solution.answers.push({ label: '落地夹角的正切', quantity: quantity(vy / vx, '1') });
    if (topic === 'rod-release') return { ok: true, solution };

    const k = params.massRatio!.value;
    const tan = Math.tan(params.angle!.value * Math.PI / 180);
    const kinetic = mass * v ** 2 / 2;
    const minimum = kinetic * tan ** 2;
    // 展开成非负项，避免 k≈1 且角度很小时相减损失精度。
    const energy = minimum + kinetic * (k - 1) ** 2 * (1 + tan ** 2) / (4 * k);

    // 最小能量要求质量相等。同时落地使相对速度只沿水平横向。
    // 两部分向前、向上的投影相同，复用一次抛体求解，再补上横向匀速分量。
    const bounce = flight(draft, mass / 2, g, 2 * timeScale, { x: 0, y: 0 }, { x: vx, y: vy });
    if (!bounce.ok) return bounce;
    const sideways = v * tan;
    const distance = 2 * sideways * bounce.last.t;
    const paths = (sign: number) => bounce.path.map(p => ({ x: p.position.x, y: sign * sideways * p.t, t: p.t }));
    solution.secondaryScene = {
        caption: '俯视 · 等质量、同时落地',
        xLabel: '向前距离', yLabel: '横向位移', unit: 'm',
        series: [
            { id: 'left', label: '左侧碎片', kind: 'trajectory', points: paths(1) },
            { id: 'right', label: '右侧碎片', kind: 'ray', points: paths(-1) },
            { id: 'spacing', label: '落点间距 d', kind: 'guide', points: [
                { x: bounce.last.position.x, y: distance / 2 }, { x: bounce.last.position.x, y: -distance / 2 }
            ] }
        ]
    };
    solution.expressions!.push(
        { label: '给定质量比的释放能量', formula: 'E(k) = mgl [(1+k)² / (4k cos²θ) − 1]' },
        { label: '最小释放能量', formula: 'k = 1，Eₘᵢₙ = mgl tan²θ' },
        { label: '等质量同时落地的间距', formula: 'd = 8l √(23/27) tan θ' }
    );
    if (!preview.length && !preview.angle && !preview.gravity && !preview.mass) {
        if (!preview.massRatio) solution.answers.push({ label: '给定质量比的释放能量', quantity: quantity(energy, 'J') });
        solution.answers.push({ label: '最小释放能量', quantity: quantity(minimum, 'J') });
    }
    if (!preview.length && !preview.angle) {
        solution.answers.push({ label: '等质量同时落地的间距', quantity: quantity(distance, 'm') });
    }
    solution.steps.push(
        {
            id: 'momentum', title: '反弹后沿速度方向分解动量',
            explanation: '碰撞仅反转竖直分速度，速率仍为 v。分裂时忽略外冲量。两部分与反弹速度都成 θ 角，垂直于反弹速度的动量互相抵消，沿反弹速度的动量之和为 mv。',
            formula: 'm₁u₁ = m₂u₂ = mv / (2 cos θ)，k = m₁/m₂',
            seriesIds: ['left', 'right']
        },
        {
            id: 'energy', title: '用动能增量求最小释放能量',
            explanation: '用分裂后的总动能减去反弹动能。交换两部分只把 k 换成 1/k。因为 k + 1/k ≥ 2，等质量时能量最小。',
            formula: 'E = mgl [(1+k)² / (4k cos²θ) − 1] ≥ mgl tan²θ',
            seriesIds: ['left', 'right']
        },
        {
            id: 'spacing', title: '从俯视图求两落点间距',
            explanation: '等质量时，两部分各多出一个垂直于反弹速度的分量，大小为 v tan θ，方向相反。同时落地要求竖直初速相同，所以这对分量必须水平，指向原运动平面的两侧。共同飞行时间 T = 2v sin α/g。',
            formula: 'sin α = √(23/27)，d = 2v tan θ · T = 8l √(23/27) tan θ',
            seriesIds: ['spacing']
        }
    );
    return { ok: true, solution };
}
