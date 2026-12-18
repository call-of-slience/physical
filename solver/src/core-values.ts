import type { SimulationResult } from 'physics-core';

/**
 * 从 core 的 diagnostics.maxValues 中读取一个数值。
 *
 * maxValues 的类型是 Record<string, number>，读取结果为 number | undefined；
 * 适配器不使用类型断言，而是把「键缺失」当作引擎输出不完整来处理。
 * 返回 null 表示该键缺失或不是有限数。
 */
export function maxValue(result: SimulationResult, key: string): number | null {
    const value = result.diagnostics.maxValues[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return value;
}
