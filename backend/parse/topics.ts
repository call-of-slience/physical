// 题型的识别规则：判断题型的关键词，以及各参数在题面中的写法。
import type { Topic } from '../../shared/contracts.ts';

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
  supported?: (text: string, params?: Record<string, { value: number; unit: string }>) => boolean;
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

function forceAngleOutsideRange(text: string): boolean {
  const match = /(?:夹角|角度|theta|θ)\s*[=为是约取:：]?\s*(-?\d+(?:\.\d+)?)\s*[°度]?/i.exec(text);
  if (!match) return false;
  const angle = Number(match[1]);
  return !Number.isFinite(angle) || angle < 0 || angle > 180;
}

function collisionVelocitiesInWrongOrder(text: string, params?: Record<string, { value: number; unit: string }>): boolean {
  if (params?.v1 && params?.v2) return params.v1.value <= params.v2.value;
  const v1 = /(?:物体[一1]|v₁|v1).{0,16}?(?:速度|速率)?\s*[=为是约取:：]\s*(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(text);
  const v2 = /(?:物体[二2]|v₂|v2).{0,16}?(?:速度|速率)?\s*[=为是约取:：]\s*(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(text);
  if (v1 && v2) return Number(v1[1]) <= Number(v2[1]);
  return /(?:v1|v₁)\s*[<≤].{0,8}(?:v2|v₂)/u.test(text);
}

function hasXIncident(text: string): boolean {
  return /(?:沿[+＋]?x方向|沿\s*x\s*轴).{0,20}(?:射入|入射)|(?:粒子|带电粒子).{0,20}沿[+＋]?x方向/.test(text);
}

function hasYElectricField(text: string): boolean {
  return /沿[+＋]?y方向[^，,；;。磁]{0,24}(?:的)?(?:匀强)?电场|(?:匀强)?电场[^，,；;。磁]{0,24}沿[+＋]?y方向|(?:E_y|Ey)\s*[=为是约取:：]/i.test(text);
}

function hasZMagneticField(text: string): boolean {
  return /沿[+＋]?z方向[^，,；;。电]{0,24}(?:的)?(?:匀强)?磁场|(?:匀强)?磁场[^，,；;。电]{0,24}沿[+＋]?z方向|(?:B_z|Bz)\s*[=为是约取:：]/i.test(text);
}

function hasVerticalCircleContext(text: string): boolean {
  return /竖直.{0,12}圆周|圆周.{0,12}竖直/.test(text)
    && /小球|球体/.test(text)
    && /最低点/.test(text)
    && /(?:初速度|初速|初始速度|切向速度|切线速度|速率|速度|v₀|v0)/i.test(text)
    && /(?:从|由)\s*最低点|最低点.{0,20}(?:出发|开始|以|给|获得|速度|速率)/.test(text);
}

function isUnsupportedVerticalCircle(text: string, params?: Record<string, { value: number; unit: string }>): boolean {
  text = text.replace(/(?:不计|忽略|不考虑|无)(?:空气阻力|摩擦力)/g, '');
  return /(?:静止释放|由静止释放|从静止释放)/.test(text)
    || params?.initialSpeed?.value === 0
    || /(?:脱离|脱开|脱落|离开).{0,8}(?:轻杆|轻绳|杆|绳)|(?:轻杆|轻绳|杆|绳).{0,8}(?:脱离|脱开|脱落|离开)/.test(text)
    || /弹射|分裂|分离|爆炸|碰撞|变长|变短|长度变化|长度改变|可伸长|弹性绳|移动支点|支点运动|悬点运动|摩擦力|空气阻力|电场力|磁场力/.test(text);
}

function inelasticRestitutionOutsideRange(text: string, params?: Record<string, { value: number; unit: string }>): boolean {
  if (params?.restitution) {
    const e = params.restitution.value;
    return !Number.isFinite(e) || e < 0 || e >= 1;
  }
  const explicit = /(?:恢复系数|碰撞恢复系数|e)\s*[=为是约取:：]\s*(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)/i.exec(text);
  if (explicit) {
    const e = Number(explicit[1]);
    return !Number.isFinite(e) || e < 0 || e >= 1;
  }
  return false;
}

function inelasticRestitutionContradictsText(text: string, params?: Record<string, { value: number; unit: string }>): boolean {
  const sticking = /(?:完全非弹性|完全非弹性碰撞|粘连|黏连)/.test(text);
  if (sticking && params?.restitution && params.restitution.value !== 0) return true;
  if (sticking) {
    const explicit = /(?:恢复系数|碰撞恢复系数|e)\s*[=为是约取:：]\s*(-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)/i.exec(text);
    if (explicit && Number(explicit[1]) !== 0) return true;
  }
  if (/部分弹性/.test(text) && params?.restitution) {
    const e = params.restitution.value;
    if (e <= 0 || e >= 1) return true;
  }
  return false;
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
    supported: (text) => !/(?:复合场|电磁复合场|电场.{0,80}磁场|磁场.{0,80}电场)/.test(text),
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
    supported: (text) => /折射|折射率|折射介质|折射角/.test(text),
    params: [
      { key: 'n1', unit: '1', label: '入射介质的折射率', names: /^n\s*[1₁]$/, unitless: true },
      { key: 'n2', unit: '1', label: '折射介质的折射率', names: /^n\s*[2₂]$/, unitless: true },
      { key: 'angle', unit: 'deg', label: '入射角', names: /^(?:入射角|i)$/ },
    ],
  },
  {
    topic: 'uniform-accelerated',
    keywords: [[/匀变速/, 3], [/初速度/, 2], [/加速度/, 2], [/末速度|位移/, 1]],
    supported: (text) => (/匀变速/.test(text) && !/圆周/.test(text))
      || (/初速度|初速|v₀|v0/.test(text) && /加速度|a\s*[=为]/.test(text) && /时长|时间|运动/.test(text) && !/圆周/.test(text)),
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
      && /忽略重力/.test(text)
      && !/(?:复合场|电磁复合场|电场.{0,80}磁场|磁场.{0,80}电场)/.test(text),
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
  {
    topic: 'uniform-circular-motion',
    keywords: [[/匀速圆周运动|匀速圆周/, 3], [/圆周/, 2], [/角速度|半径|向心力/, 1]],
    supported: (text) => /匀速圆周运动|匀速圆周/.test(text)
      && !/匀变速/.test(text),
    params: [
      { key: 'radius', unit: 'm', label: '半径', names: /^(?:半径|R|r)$/ },
      { key: 'angularVelocity', unit: 'rad/s', label: '角速度', names: /^(?:角速度|ω|ω0|w)$/i },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
    ],
  },
  {
    topic: 'collision-elastic',
    keywords: [[/完全弹性碰撞|弹性碰撞/, 3], [/一维/, 2], [/碰撞前|碰撞后|碰撞/, 1]],
    supported: (text, params) => /完全弹性碰撞/.test(text)
      && !/(?:非弹性|非完全弹性|部分弹性|粘连|黏连|完全非弹性|恢复系数\s*[为=]?\s*(?:0|零))/u.test(text)
      && /一维|同一轴/.test(text)
      && /物体[一1].{0,12}左侧|左侧.{0,12}物体[一1]/.test(text)
      && !collisionVelocitiesInWrongOrder(text, params),
    params: [
      { key: 'm1', unit: 'kg', label: '物体1质量', names: /^(?:物体1质量|物体一质量|m₁|m1)$/ },
      { key: 'm2', unit: 'kg', label: '物体2质量', names: /^(?:物体2质量|物体二质量|m₂|m2)$/ },
      { key: 'v1', unit: 'm/s', label: '物体1碰前速度', names: /^(?:物体1碰前速度|物体一碰前速度|碰前速度v1|v₁|v1)$/ },
      { key: 'v2', unit: 'm/s', label: '物体2碰前速度', names: /^(?:物体2碰前速度|物体二碰前速度|碰前速度v2|v₂|v2)$/ },
    ],
  },
  {
    topic: 'force-composition',
    keywords: [[/共点力|共点分力|两分力共点|两共点分力|力的合成|合力/, 3], [/分力/, 2], [/夹角/, 1]],
    supported: (text) => /共点力|共点分力|两分力共点|两共点分力|力的合成/.test(text)
      && /分力/.test(text)
      && /夹角|夹角为|夹角θ|θ/.test(text)
      && !forceAngleOutsideRange(text),
    params: [
      { key: 'f1', unit: 'N', label: '分力1', names: /^(?:分力1|分力一|F₁|F1|力1)$/ },
      { key: 'f2', unit: 'N', label: '分力2', names: /^(?:分力2|分力二|F₂|F2|力2)$/ },
      { key: 'angleDeg', unit: 'deg', label: '两分力夹角', names: /^(?:夹角|夹角θ|两分力夹角|theta|θ)$/ },
    ],
  },
  {
    topic: 'em-combined-field',
    keywords: [[/复合场|电磁复合场|电场.{0,80}磁场|磁场.{0,80}电场/, 3], [/沿\+?x方向|沿\+?y方向|沿\+?z方向/, 2], [/带电粒子|忽略重力|磁场/, 1]],
    supported: (text) => /(?:复合场|电磁复合场|电场.{0,40}磁场|磁场.{0,40}电场)/.test(text)
      && /粒子|带电/.test(text)
      && /电场|E\s*[=为是]|E_y|Ey/.test(text)
      && /磁场|B\s*[=为是]|B_z|Bz/.test(text)
      && hasXIncident(text)
      && hasYElectricField(text)
      && hasZMagneticField(text)
      && /忽略重力/.test(text),
    params: [
      { key: 'charge', unit: 'C', label: '电荷量', names: /^(?:电荷量|电荷|电量|q)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'electricFieldY', unit: 'N/C', label: '沿y轴的电场强度', names: /^(?:沿y轴电场强度|y方向电场强度|电场强度|场强|E_y|Ey|E)$/i },
      { key: 'magneticFieldZ', unit: 'T', label: '沿z轴的磁感应强度', names: /^(?:沿z轴磁感应强度|z方向磁感应强度|磁感应强度|B_z|Bz|B)$/i },
      { key: 'speed', unit: 'm/s', label: '初速度', names: /^(?:初速度|初速|速率|速度|v₀|v0|v)$/ },
      { key: 'duration', unit: 's', label: '运动时长', names: /^(?:运动时长|时长|时间|t)$/ },
    ],
  },
  {
    topic: 'collision-inelastic',
    keywords: [[/非弹性碰撞|恢复系数|一维碰撞/, 3], [/碰撞前|碰撞后|碰撞/, 1], [/物体1|物体2/, 1]],
    supported: (text, params) => /(?:一维|同一轴)/.test(text)
      && /碰撞/.test(text)
      && !/完全弹性碰撞/.test(text)
      && /(?:非弹性碰撞|恢复系数|完全非弹性|部分弹性)/.test(text)
      && /物体[一1].{0,12}左侧|左侧.{0,12}物体[一1]/.test(text)
      && !inelasticRestitutionOutsideRange(text, params)
      && !inelasticRestitutionContradictsText(text, params)
      && !collisionVelocitiesInWrongOrder(text, params),
    params: [
      { key: 'm1', unit: 'kg', label: '物体1质量', names: /^(?:物体1质量|物体一质量|m₁|m1)$/ },
      { key: 'm2', unit: 'kg', label: '物体2质量', names: /^(?:物体2质量|物体二质量|m₂|m2)$/ },
      { key: 'v1', unit: 'm/s', label: '物体1碰前速度', names: /^(?:物体1碰前速度|物体一碰前速度|碰前速度v1|v₁|v1)$/ },
      { key: 'v2', unit: 'm/s', label: '物体2碰前速度', names: /^(?:物体2碰前速度|物体二碰前速度|碰前速度v2|v₂|v2)$/ },
      { key: 'restitution', unit: '1', label: '恢复系数', names: /^(?:恢复系数e|恢复系数|碰撞恢复系数|e)$/ , unitless: true },
    ],
  },
  {
    topic: 'sliding-friction',
    keywords: [[/水平匀速|匀速滑动|滑动摩擦力|动摩擦/, 3], [/水平拉力|水平面|拉力/, 2], [/动摩擦因数|摩擦因数/, 1]],
    supported: (text) => /(?:水平面|水平桌面)/.test(text)
      && /(?:水平拉力|水平方向拉力|沿[+＋]?x方向.{0,12}(?:拉力|拉))/u.test(text)
      && /匀速/.test(text)
      && /滑动|拉力/.test(text)
      && !/斜面|斜拉|斜向|与水平面夹角|静摩擦|静止不动|匀加速|加速运动/.test(text),
    params: [
      { key: 'frictionCoefficient', unit: '1', label: '动摩擦因数', names: /^(?:动摩擦因数|动摩擦系数|摩擦因数|摩擦系数|μ|mu)$/i, unitless: true },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:质量|m)$/ },
      { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
    ],
  },
  {
    topic: 'resistance-law',
    keywords: [[/电阻定律|铜导线|铜线|粗细均匀|圆截面/, 3], [/电阻/, 2], [/长度|直径/, 1]],
    supported: (text) => /铜/.test(text)
      && /(?:导线|线材|金属丝)/.test(text)
      && /(?:粗细均匀|圆截面|长度|直径)/.test(text)
      && /长度/.test(text)
      && /直径/.test(text)
      && /电阻/.test(text)
      && !/闭合电路|内阻|外电阻|电动势|路端电压/.test(text),
    params: [
      { key: 'length', unit: 'm', label: '长度', names: /^(?:导线长度|线长|长度|l|L)$/ },
      { key: 'diameter', unit: 'mm', label: '直径', names: /^(?:导线直径|直径|d|D)$/ },
    ],
  },
  {
    topic: 'single-slit',
    keywords: [[/单缝衍射|单缝/, 3], [/暗纹|衍射/, 2], [/缝宽|波长|屏距/, 1]],
    supported: (text, params) => /单缝衍射|单缝/.test(text)
      && /远场|夫琅禾费/.test(text)
      && /暗纹|暗条纹/.test(text)
      && /(?:最近|第一条|一级|第1条|第1级|第[一]条|第[一]级)/.test(text)
      && !/(?:第二|第2|二级|第2级|第三|第3|三级|第3级|第[二三]条|第[二三]级)/.test(text)
      && /缝宽|a\s*[=为是]/.test(text)
      && /波长|λ/.test(text)
      && /屏距|屏距离|L\s*[=为是]/.test(text)
      && (!params?.wavelength || (params.wavelength.value >= 380 && params.wavelength.value <= 780)),
    params: [
      { key: 'slitWidth', unit: 'mm', label: '缝宽', names: /^(?:单缝宽度|缝宽|狭缝宽度|狭缝宽|a)$/ },
      { key: 'wavelength', unit: 'nm', label: '波长', names: /^(?:波长|λ)$/ },
      { key: 'screenDist', unit: 'm', label: '屏距', names: /^(?:屏幕距离|屏距|屏距离|l|L)$/ },
    ],
  },
  {
    topic: 'vertical-circle-rod',
    keywords: [[/竖直.{0,12}圆周|圆周.{0,12}竖直/, 3], [/轻杆|轻质杆|刚性轻杆|轻质刚性杆|无质量.{0,4}杆/, 3], [/最低点|切向速度/, 2]],
    supported: (text, params) => hasVerticalCircleContext(text)
      && /轻杆|轻质杆|刚性轻杆|轻质刚性杆|无质量.{0,4}杆/.test(text)
      && !/轻绳|轻质绳|无质量.{0,4}绳/.test(text)
      && !isUnsupportedVerticalCircle(text, params),
    params: [
      { key: 'length', unit: 'm', label: '杆长', names: /^(?:(?:轻(?:质)?(?:杆|绳)|(?:无质量)?(?:杆|绳))(?:的)?长度|(?:轻(?:质)?(?:杆|绳)|(?:无质量)?(?:杆|绳))长|长度|圆周半径|半径|L|l|R|r)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:(?:小球|球体|球)(?:的)?质量|质量|m)$/ },
      { key: 'initialSpeed', unit: 'm/s', label: '最低点初速度', names: /^(?:最低点(?:处)?(?:的)?初速度|初始切向速度|切向初速度|切向速度|切线速度|初始速度|初速度|初速|速度|速率|v₀|v0|v)$/ },
      { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
    ],
  },
  {
    topic: 'vertical-circle-rope',
    keywords: [[/竖直.{0,12}圆周|圆周.{0,12}竖直/, 3], [/轻绳|轻质绳|无质量.{0,4}绳/, 3], [/最低点|切向速度/, 2]],
    supported: (text, params) => hasVerticalCircleContext(text)
      && /轻绳|轻质绳|无质量.{0,4}绳/.test(text)
      && !/轻杆|轻质杆|刚性轻杆|无质量.{0,4}杆/.test(text)
      && !isUnsupportedVerticalCircle(text, params),
    params: [
      { key: 'length', unit: 'm', label: '绳长', names: /^(?:(?:轻(?:质)?(?:杆|绳)|(?:无质量)?(?:杆|绳))(?:的)?长度|(?:轻(?:质)?(?:杆|绳)|(?:无质量)?(?:杆|绳))长|长度|圆周半径|半径|L|l|R|r)$/ },
      { key: 'mass', unit: 'kg', label: '质量', names: /^(?:(?:小球|球体|球)(?:的)?质量|质量|m)$/ },
      { key: 'initialSpeed', unit: 'm/s', label: '最低点初速度', names: /^(?:最低点(?:处)?(?:的)?初速度|初始切向速度|切向初速度|切向速度|切线速度|初始速度|初速度|初速|速度|速率|v₀|v0|v)$/ },
      { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
    ],
  },
];
