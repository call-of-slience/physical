import type { ProblemDraft, SolveResult } from '../../shared/contracts.ts';
import { fail } from './specs.ts';
import { solveMagneticField } from './topics/magnetic-field.ts';
import { solveProjectile } from './topics/projectile.ts';
import { solveRefraction } from './topics/refraction.ts';
import { solveUniformAccelerated } from './topics/uniform-accelerated.ts';
import { solveNewtonSecondLaw } from './topics/newton-second-law.ts';
import { solveCircuit } from './topics/circuit.ts';
import { solveGasLaw } from './topics/gas-law.ts';
import { solveInterference } from './topics/interference.ts';
import { solvePhotoelectric } from './topics/photoelectric.ts';
import { solveUniformLinear } from './topics/uniform-linear.ts';
import { solveUniformElectricField } from './topics/uniform-electric-field.ts';
import { solveSpringOscillator } from './topics/spring-oscillator.ts';
import { solveInclinedPlane } from './topics/inclined-plane.ts';
import { solveUniformCircularMotion } from './topics/uniform-circular-motion.ts';
import { solveCollisionElastic } from './topics/collision-elastic.ts';
import { solveForceComposition } from './topics/force-composition.ts';
import { solveEmCombinedField } from './topics/em-combined-field.ts';
import { solveCollisionInelastic } from './topics/collision-inelastic.ts';
import { solveSlidingFriction } from './topics/sliding-friction.ts';
import { solveResistanceLaw } from './topics/resistance-law.ts';
import { solveSingleSlit } from './topics/single-slit.ts';
import { solveVerticalCircleRod, solveVerticalCircleRope } from './topics/vertical-circle.ts';
import { solveRodRelease } from './topics/rod-release.ts';

export type { SolveResult } from '../../shared/contracts.ts';

/**
 * 求解一道题：把 ProblemDraft 交给对应题型的适配器，返回 SolveResult。
 *
 * 任何无效输入都返回 { ok: false }，本函数不向调用方抛异常。
 */
export function solveProblem(draft: ProblemDraft): SolveResult {
    // 顶层防御：调用方可能传入残缺对象或非对象
    if (!draft || typeof draft !== 'object') {
        return fail('INVALID_DRAFT', '题目草稿必须是一个对象');
    }
    if (!draft.parameters || typeof draft.parameters !== 'object') {
        return fail('INVALID_DRAFT', '题目草稿缺少 parameters');
    }

    switch (draft.topic) {
        case 'rod-release':
        case 'rod-release-split':
            return solveRodRelease(draft, draft.topic);
        case 'horizontal-projectile':
            return solveProjectile(draft);
        case 'uniform-magnetic-field':
            return solveMagneticField(draft);
        case 'plane-refraction':
            return solveRefraction(draft);
        case 'uniform-accelerated':
            return solveUniformAccelerated(draft);
        case 'newton-second-law':
            return solveNewtonSecondLaw(draft);
        case 'circuit':
            return solveCircuit(draft);
        case 'gas-law-isothermal':
            return solveGasLaw(draft);
        case 'double-slit-interference':
            return solveInterference(draft);
        case 'photoelectric-threshold':
            return solvePhotoelectric(draft);
        case 'uniform-linear':
            return solveUniformLinear(draft);
        case 'uniform-electric-field':
            return solveUniformElectricField(draft);
        case 'spring-oscillator':
            return solveSpringOscillator(draft);
        case 'inclined-plane':
            return solveInclinedPlane(draft);
        case 'uniform-circular-motion':
            return solveUniformCircularMotion(draft);
        case 'collision-elastic':
            return solveCollisionElastic(draft);
        case 'force-composition':
            return solveForceComposition(draft);
        case 'em-combined-field':
            return solveEmCombinedField(draft);
        case 'collision-inelastic':
            return solveCollisionInelastic(draft);
        case 'sliding-friction':
            return solveSlidingFriction(draft);
        case 'resistance-law':
            return solveResistanceLaw(draft);
        case 'single-slit':
            return solveSingleSlit(draft);
        case 'vertical-circle-rod':
            return solveVerticalCircleRod(draft);
        case 'vertical-circle-rope':
            return solveVerticalCircleRope(draft);
        case 'unknown':
            return fail('UNKNOWN_TOPIC', '未能识别题型，无法求解');
        default:
            return fail('UNKNOWN_TOPIC', `不支持的题型: ${String(draft.topic)}`);
    }
}
