// 从题面中提取参数：找到每个“数值 + 单位”，再根据它前面的符号或名称判断属于哪个参数。
import type { Quantity } from '../../shared/contracts.ts';
import { NUMBER_PATTERN, parseNumber } from './numbers.ts';
import type { ParamSpec, TopicSpec } from './topics.ts';

/** 名称与数值之间允许出现的文字，如“高 为 20 m”“速度 是 10 m/s”。
 * OCR 常把“=”认成“<”或“>”，这些写法也当作等号。 */
const LINK = String.raw`(?:为|是|等于|约为|约|取|[=<>:：]|\s){0,4}`;

/**
 * 数值左侧（跳过“为”“是”“=”等连接词）紧邻的文字。
 */
const ASSIGNMENT = LINK.replace('[=<>:：]', '[=:：]');

function leftContext(before: string, allowOcrComparison: boolean): string {
  return before.replace(new RegExp((allowOcrComparison ? LINK : ASSIGNMENT) + "$"), "");
}

/** 数值与其右侧名称之间的文字，如“10 m/s 的速度”中的“的”。 */
const RIGHT_LINK = String.raw`(?:的|之)?\s{0,2}`;

/** 返回参数在题面中的数值和单位；找不到时返回 null。 */
export function findQuantity(text: string, spec: ParamSpec, { allowOcrComparison = true } = {}): Quantity | null {
  const nameSource = spec.names.source.replace(/^\^/, "").replace(/\$$/, "");
  const leftPattern = new RegExp(nameSource + "$");
  const negativeSigns = /[-−－—–~～]+$/;
  // 名称在数值右侧时，它位于单位之后，因此先取出单位再匹配名称。
  const rightPattern = new RegExp("^\\s{0,3}" + RIGHT_LINK + "(?:" + nameSource + ")(?![A-Za-z₀-₉])");
  for (const match of text.matchAll(new RegExp(NUMBER_PATTERN, "g"))) {
    const rawBefore = text.slice(0, match.index);
    const signInMatch = /^[-−－—–~～]/.test(match[0]);
    const negative = !signInMatch && negativeSigns.test(rawBefore);
    const before = (negative || signInMatch)
      ? rawBefore.replace(/[-−－—–~～]+$/, "")
      : rawBefore;
    const after = text.slice(match.index + match[0].length);
    const namedLeft = leftPattern.test(leftContext(before, allowOcrComparison));
    const value = parseNumber(match[0]);
    if (value === null) continue;
    if (spec.unitless) {
      // 无单位的参数（折射率）：右侧不能紧跟数字或单位。
      if (!namedLeft || /^\s*[\dA-Za-z°]/.test(after)) continue;
      if (!allowOcrComparison && /^\s*[/:]/.test(after)) continue;
      return { value, unit: spec.unit };
    }
    // 依次尝试该参数的每一种单位写法（较长的在前），单位之后不能紧跟字母或数字，
    // 这样“m”不会误配“m/s”的前缀，而“20 m处”“20 m/s的”都能正确结束。
    const matched = matchUnit(after, spec.unit);
    if (!matched) continue;
    const rightAfter = matched.remainder.replace(/^\s{0,3}/, "");
    if (!namedLeft && !rightPattern.test(rightAfter)) continue;
    return { value: (negative || signInMatch) ? -Math.abs(value) : value, unit: matched.unit };
  }
  return null;
}

/**
 * 各参数可接受的单位写法，较长的写法排在前面。
 * 匹配时单位之后不能紧跟字母、数字或单位符号，所以“m”不会误配“m/s”的前缀，而“20 m处”“20 m/s的”都能正确结束。
 */
const UNIT_SPELLINGS: Record<string, string[]> = {
  m: ['m', '米'],
  s: ['s', '秒'],
  'm/s': ['m/s', '米/秒', '米每秒'],
  'm/s²': ['m/s²', 'm/s2', '米/秒²', '米/秒2'],
  'rad/s': ['rad/s', '弧度/秒', '弧度每秒'],
  'N/m': ['N/m', '牛/米'],
  'N/C': ['N/C', '牛/库仑', 'V/m', '伏/米'],
  kg: ['kg', '千克', '公斤'],
  C: ['C', '库仑', '库'],
  T: ['T', '特', '特斯拉'],
  N: ['N', '牛'],
  'Ω': ['Ω', '欧姆'],
  V: ['V', '伏', '伏特'],
  mol: ['mol', '摩尔'],
  Pa: ['Pa', '帕', '帕斯卡'],
  'm³': ['m³', 'm3', '立方米'],
  nm: ['nm', '纳米'],
  mm: ['mm', '毫米'],
  eV: ['eV', '电子伏', '电子伏特'],
  // OCR 常把“°”认成引号或字母 o。
  deg: ['°', 'º', '度', '“', '”', '‘', 'o', 'O', '"'],
};

/** 返回规范单位和单位匹配后剩余的文字；没有单位或单位不符时返回 null。 */
function matchUnit(after: string, canonical: string): { unit: string; remainder: string } | null {
  // OCR 常把单位里的“/”认成“y”或“1”，如“m/s”变成“mys”。只在单位字母之间还原。
  const rest = after
    .replace(/^\s{0,3}/, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/(?<=[a-z])[y1](?=[a-z²2])/g, '/');
  for (const spelling of UNIT_SPELLINGS[canonical]) {
    if (rest.startsWith(spelling) && !/^[A-Za-z0-9²./]/.test(rest.slice(spelling.length))) {
      return { unit: canonical, remainder: rest.slice(spelling.length) };
    }
  }
  return null;
}

export function extractParams(text: string, spec: TopicSpec): { params: Record<string, Quantity>; missing: ParamSpec[] } {
  const params: Record<string, Quantity> = {};
  const missing: ParamSpec[] = [];
  for (const param of spec.params) {
    const quantity = findQuantity(text, param);
    if (quantity) params[param.key] = quantity;
    else missing.push(param);
  }
  return { params, missing };
}
