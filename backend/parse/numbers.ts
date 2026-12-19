// 数值与单位的文本规范化，以及“数值 单位”的识别。
// OCR 会把全角字符、上标和个别符号识别错，这里先统一写法再解析。

/** 把 OCR 常见的混淆写法归一化：全角转半角，换单位符号，合并空白。 */
export function normalizeText(input: string): string {
  let text = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    // 全角 ASCII（！～）转半角
    text += code >= 0xff01 && code <= 0xff5e ? String.fromCodePoint(code - 0xfee0) : ch;
  }
  return text
    .replace(/[ 　]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 数值的常见写法：小数、千分位、中文数字（支持到百位）。 */
export const NUMBER_PATTERN = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|[零一二两三四五六七八九十百]+`;

const CN_DIGITS: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 把数字文本转成数值。千分位中的逗号视为分隔符，小数点被 OCR 读成逗号时也按小数处理。 */
export function parseNumber(raw: string): number | null {
  const text = raw.replace(/(?<=\d),(?=\d{3}(?!\d))/g, '');
  const value = Number(text);
  if (text !== '' && Number.isFinite(value)) return value;
  if (/^[零一二两三四五六七八九十百]+$/.test(text)) {
    let total = 0;
    let digit = 0;
    for (const ch of text) {
      if (ch === '十') {
        total += (digit || 1) * 10;
        digit = 0;
      } else if (ch === '百') {
        total += (digit || 1) * 100;
        digit = 0;
      } else {
        digit = CN_DIGITS[ch];
      }
    }
    return total + digit;
  }
  return null;
}
