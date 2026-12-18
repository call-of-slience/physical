/** 数值 → 字符串，用于步骤的公式与解释 */

/**
 * 按有效数字格式化，去掉浮点噪声。
 * 0.30000000000000004 → "0.3"，1.0000000000000002 → "1"
 */
export function fmt(value: number, digits = 4): string {
    if (!Number.isFinite(value)) return '未定义';
    if (value === 0) return '0';
    const magnitude = Math.floor(Math.log10(Math.abs(value)));
    // 数量级很小或很大时用科学计数法，避免一长串 0
    if (magnitude >= 6 || magnitude <= -4) {
        return value.toExponential(digits - 1);
    }
    const decimals = Math.max(0, digits - 1 - magnitude);
    return Number(value.toFixed(decimals)).toString();
}
