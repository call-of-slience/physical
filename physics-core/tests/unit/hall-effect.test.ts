import { describe, it, expect } from 'vitest';
import type { PhysicsProblem } from '../../src/types/problem.js';
import { HallEffectModel } from '../../src/models/hall-effect.js';

function makeBody(id = 'b1', mass = 1) {
    return { id, mass: { value: mass, unit: 'kg' as const }, position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } };
}
function makeProblem(
    modelType: string,
    constraints: Record<string, unknown>,
    bodies: ReturnType<typeof makeBody>[] = [makeBody()]
): PhysicsProblem {
    return {
        id: 'test-' + modelType,
        model: modelType as PhysicsProblem['model'],
        bodies,
        constraints: constraints as unknown as PhysicsProblem['constraints'],
        timeConfig: { duration: 5, sampleCount: 100 },
        environment: {}
    };
}

describe('F8: HallEffectModel', () => {
    const model = new HallEffectModel();
    it('metadata ok', () => {
        expect(model.modelType).toBe('hall-effect');
    });
    it('chart ok', () => {
        const r = model.solve(
            makeProblem('hall-effect', {
                hallEffect: { current: 0.1, magneticField: 0.5, chargeDensity: 1e22, thickness: 1e-3 }
            })
        );
        expect(r.charts.x_t).toBeDefined();
        expect(r.charts.y_t).toBeDefined();
    });
});
