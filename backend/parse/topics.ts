// 题型的识别规则：判断题型的关键词，以及各参数在题面中的写法。
import type { Topic } from '../shared/contracts.ts';

export interface ParamSpec {
  /** 参数键，与 shared/README.md 的参数表一致。 */
  key: string;
  /** 规范单位。 */
  unit: string;
  /** 参数的中文名称，用于生成 warnings。 */
  label: string;
  /** 题面中该参数的符号或名称，如 m、v₀、高、质量。较长的名称写在前面。 */
  names: RegExp;
  /** 该参数是否没有单位（折射率）。 */
  unitless?: boolean;
}

export interface TopicSpec {
  topic: Topic;
  /** 关键词及权重，权重合计最高者胜出。 */
  keywords: [RegExp, number][];
  params: ParamSpec[];
  /** 首批章节范围之外的题面须拒绝识别。 */
  supported?: (text: string) => boolean;
}

/** 静止出发的牛顿定律题不得再给出非零初速度。 */
function hasNonzeroInitialVelocity(text: string): boolean {
  const nameAndValue = /(?:初速度|初速|v₀|v0).{0,16}/g;
  for (const match of text.matchAll(nameAndValue)) {
    const fragment = match[0];
    if (/[-−－—–~～]\s*(?:[1-9]|[一二三四五六七八九])/.test(fragment)) return true;
    if (/[=为是约取:：]\s*(?:[1-9]\d*(?:\.\d+)?|[一二三四五六七八九十百]+)/.test(fragment)) return true;
  }
  return /(?:初速度|初速)\s*(?:不为零|不等于零|非零)/.test(text);
}

export const TOPICS: TopicSpec[] = [
  {
    topic: 'horizontal-projectile',
    keywords: [[/平抛|水平抛/, 3], [/水平.{0,8}(速度|抛出|射出)/, 2], [/抛出/, 1], [/落地|落到|落回/, 1]],
    params: [
      { key: 'height', unit: 'm', label: '高度', names: /^(?:离地高度|高度|高|h)$/ },
      { key: 'speed', unit: 'm/s', label: '水平初速度', names: /^(?:水平初速度|初速度|水平速度|速度|v₀|v0|v)$/ },
      { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
    ],
  },
  {
    topic: 'uniform-magnetic-field',
    keywords: [[/磁场/, 3], [/磁感应强度/, 2], [/电荷|带电|粒子/, 1]],
    params: [
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'charge', unit: 'C', label: '电荷量', names: /^(?:电荷量|电荷|电量|q)$/ },
      { key: 'speed', unit: 'm/s', label: '速度', names: /^(?:速度|速率|v)$/ },
      { key: 'field', unit: 'T', label: '磁感应强度', names: /^(?:磁感应强度|B)$/ },
    ],
  },
  {
    topic: 'plane-refraction',
    keywords: [[/折射/, 3], [/入射/, 2]],
    params: [
      { key: 'n1', unit: '1', label: '入射介质的折射率', names: /^n\s*[1₁]$/, unitless: true },
      { key: 'n2', unit: '1', label: '折射介质的折射率', names: /^n\s*[2₂]$/, unitless: true },
      { key: 'angle', unit: 'deg', label: '入射角', names: /^(?:入射角|i)$/ },
    ],
  },
  {
    topic: 'uniform-accelerated',
    keywords: [[/匀变速/, 3], [/初速度/, 2], [/加速度/, 2], [/末速度|位移/, 1]],
    supported: (text) => /匀变速/.test(text)
      || (/初速度|初速|v₀|v0/.test(text) && /加速度|a\s*[=为]/.test(text) && /时长|时间|运动/.test(text)),
    params: [
      { key: 'initialVelocity', unit: 'm/s', label: '初速度', names: /^(?:初速度|初速|v₀|v0)$/ },
      { key: 'acceleration', unit: 'm/s²', label: '加速度', names: /^(?:加速度|a)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
  {
    topic: 'newton-second-law',
    keywords: [[/牛顿第二定律|恒定合力|合力/, 3], [/由静止|静止出发/, 3], [/加速度|末速度/, 1]],
    supported: (text) => /牛顿第二定律|恒定合力|合力/.test(text)
      && /由静止|静止出发|从静止/.test(text)
      && !hasNonzeroInitialVelocity(text),
    params: [
      { key: 'force', unit: 'N', label: '合力', names: /^(?:恒定合力|合力|力|F)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
  {
    topic: 'circuit',
    keywords: [[/闭合电路|路端电压|内阻|外电阻/, 3], [/电动势/, 2], [/电流/, 1]],
    supported: (text) => /闭合电路|路端电压/.test(text)
      && /电动势|E\s*[=为是]/.test(text)
      && /内阻|r\s*[=为是]/.test(text)
      && /外电阻|负载电阻|R\s*[=为是]|电阻/.test(text),
    params: [
      { key: 'emf', unit: 'V', label: '电动势', names: /^(?:电动势|电势差|E)$/ },
      { key: 'internalResistance', unit: 'Ω', label: '内阻', names: /^(?:内阻|r)$/ },
      { key: 'resistance', unit: 'Ω', label: '外电阻', names: /^(?:外电阻|负载电阻|电阻|R)$/ },
    ],
  },
  {
    topic: 'gas-law-isothermal',
    keywords: [[/等温/, 3], [/压缩/, 2], [/物质的量|摩尔数|初始压强|初始体积/, 2]],
    supported: (text) => /等温/.test(text)
      && /压缩/.test(text)
      && !/(?:膨胀|压缩至.{0,8}(?:三分之一|四分之一|0\.25|1\s*\/\s*[34])|体积.{0,12}(?:两倍|三倍)|压缩至.{0,12}(?:三分之二|2\s*\/\s*3))/u.test(text)
      && /压缩至.{0,16}(?:初始体积)?.{0,4}(?:一半|二分之一|1\s*\/\s*2|0\.5)/.test(text),
    params: [
      { key: 'moles', unit: 'mol', label: '物质的量', names: /^(?:物质的量|摩尔数|n)$/ },
      { key: 'initialPressure', unit: 'Pa', label: '初始压强', names: /^(?:初始压强|压强|p₀|p0|P0)$/ },
      { key: 'initialVolume', unit: 'm³', label: '初始体积', names: /^(?:初始体积|体积|V₀|V0)$/ },
    ],
  },
  {
    topic: 'double-slit-interference',
    keywords: [[/双缝|双缝干涉|相邻亮纹|明纹间距/, 3], [/波长/, 2], [/缝距/, 2], [/屏距/, 2]],
    supported: (text) => /双缝|双缝干涉/.test(text)
      && /相邻亮纹|明纹间距|亮纹间距/.test(text)
      && /波长|λ/.test(text)
      && /缝距|缝间距|d\s*[=为是]/.test(text)
      && /屏距|屏幕距离|L\s*[=为是]/.test(text),
    params: [
      { key: 'wavelengthNm', unit: 'nm', label: '波长', names: /^(?:波长|λ)$/ },
      { key: 'slitSeparationMm', unit: 'mm', label: '缝距', names: /^(?:双缝间距|缝间距|缝距|d)$/ },
      { key: 'screenDistanceM', unit: 'm', label: '屏距', names: /^(?:屏幕距离|屏距|l|L)$/ },
    ],
  },
  {
    topic: 'photoelectric-threshold',
    keywords: [[/光电效应|光电效应极限|极限频率|截止频率|逸出功/, 3], [/频率/, 1]],
    supported: (text) => /光电效应|光电效应极限/.test(text)
      && /极限频率|截止频率/.test(text)
      && /逸出功|脱出功|功函数|W\s*[=为是]/.test(text),
    params: [
      { key: 'workFunction', unit: 'eV', label: '逸出功', names: /^(?:逸出功|脱出功|功函数|W)$/ },
    ],
  },
  {
    topic: 'uniform-linear',
    keywords: [[/一维匀速|匀速直线运动/, 3], [/沿x轴/, 1]],
    supported: (text) => /(?:一维匀速|匀速直线运动)/.test(text) && /沿x轴/.test(text),
    params: [
      { key: 'initialVelocity', unit: 'm/s', label: '初速度', names: /^(?:初速度|初速|v₀|v0|v)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
  {
    topic: 'uniform-electric-field',
    keywords: [[/匀强电场/, 3], [/带电粒子|电荷量/, 1], [/沿\+?x方向|沿\+?y方向/, 1]],
    supported: (text) => /匀强电场/.test(text)
      && /粒子|带电/.test(text)
      && /沿\+?x方向/.test(text)
      && /沿\+?y方向/.test(text)
      && /忽略重力/.test(text),
    params: [
      { key: 'charge', unit: 'C', label: '电荷量', names: /^(?:电荷量|电荷|电量|q)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'electricFieldY', unit: 'N/C', label: '沿y轴的电场强度', names: /^(?:沿y轴电场强度|y方向电场强度|电场强度|场强|E_y|Ey|E)$/i },
      { key: 'speed', unit: 'm/s', label: '初速度', names: /^(?:初速度|初速|速度|v₀|v0|v)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
  {
    topic: 'spring-oscillator',
    keywords: [[/弹簧振子/, 3], [/无阻尼/, 1], [/正最大位移|最大位移处/, 1]],
    supported: (text) => /水平/.test(text)
      && /无阻尼/.test(text)
      && /弹簧振子/.test(text)
      && /正最大位移|最大位移处/.test(text)
      && /静止释放/.test(text),
    params: [
      { key: 'springConstant', unit: 'N/m', label: '弹簧劲度系数', names: /^(?:弹簧劲度系数|劲度系数|弹簧常量|弹簧系数|k)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'amplitude', unit: 'm', label: '振幅', names: /^(?:振幅|最大位移|A)$/ },
    ],
  },
  {
    topic: 'inclined-plane',
    keywords: [[/光滑斜面/, 3], [/由静止|从静止/, 1], [/下滑/, 1]],
    supported: (text) => /光滑斜面/.test(text)
      && /由静止|从静止/.test(text)
      && /下滑/.test(text),
    params: [
      { key: 'angle', unit: 'deg', label: '斜面倾角', names: /^(?:斜面倾角|倾角|θ|角度)$/ },
      { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
];
