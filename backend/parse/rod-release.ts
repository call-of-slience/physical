import type { ProblemDraft } from '../../shared/contracts.ts';
import { findQuantity } from './extract.ts';
import { normalizeText, NUMBER_PATTERN, parseNumber } from './numbers.ts';
import type { ParamSpec } from './topics.ts';

const flightParams: ParamSpec[] = [
  { key: 'length', unit: 'm', label: '杆长', names: /^(?:长|长度|杆长|半径|[lLℓ])$/ },
  { key: 'gravity', unit: 'm/s²', label: '重力加速度', names: /^(?:重力加速度|g)$/ },
];
const splitParams: ParamSpec[] = [
  ...flightParams,
  { key: 'mass', unit: 'kg', label: '小球质量', names: /^(?:质量|m)$/ },
  { key: 'angle', unit: 'deg', label: '分裂半角', names: /^(?:θ|theta|分裂半角|偏转角)$/ },
  { key: 'massRatio', unit: '1', label: '质量比', names: /^(?:质量之?比|k)$/, unitless: true },
];

export function isReleaseStem(statement: string): boolean {
  const text = statement.replace(/\s/g, '');
  return /轻(?:质)?杆|无质量.{0,3}杆/.test(text)
    && /[竖坚]直(?:向上|放置|立|摆放|静止)|直立|最高点|杆竖直|竖直.{0,5}轻杆/.test(text)
    && /小球|球体/.test(text) && !/最低点/.test(text);
}

type ReleaseDraft = Pick<ProblemDraft, 'topic' | 'parameters' | 'questions' | 'warnings'>;

const ratioExpression = new RegExp(
  String.raw`(?:质量之?比(?:为|是|等于|[=:])?(?:k[=:])?|(?<![A-Za-z])k[=:])\+?(${NUMBER_PATTERN})[/:]\+?(${NUMBER_PATTERN})(?![\d.A-Za-z/:])`
);

function splitMassRatio(text: string): number | undefined {
  const matched = ratioExpression.exec(text);
  if (!matched) return undefined;
  const a = parseNumber(matched[1]);
  const b = parseNumber(matched[2]);
  return a !== null && b !== null && b !== 0 ? a / b : undefined;
}

/** 最高点释放是一个连续过程，单独判定以免把碰撞或落地当成其他单题。 */
export function parseRodRelease(statement: string, source: ProblemDraft['source']): ReleaseDraft | null {
  if (!isReleaseStem(statement)) return null;
  const text = normalizeText(statement).replace(/\s/g, '');
  const conditions = text.replace(/(?:不计|忽略|不考虑|无)(?:空气阻力|摩擦力?|阻力)(?:[和及与、](?:空气阻力|摩擦力?|阻力))?/g, '');
  if (/有摩擦|空气阻力|不脱离|不分离|静止不动|移动支点|支点移动|初速(?:度)?不为零|粘连|非弹性|局限于|仅在原竖直平面|离地(?:面)?(?:高度)?[为=]?\d|悬在|悬于/.test(conditions)) return null;
  const zero = /(?:杆力|弹力|作用力|支持力|约束力)(?:首次)?(?:减小到|变为|等于|为|降至|=)(?:0(?![.\d])|零)/.test(text);
  const groundPivot = /(?:底端|下端|支点|转轴|铰点|枢轴).{0,18}(?:地面|地板)|(?:地面|地板).{0,15}(?:转轴|铰点|枢轴|固定点|支点)/.test(text);
  const release = groundPivot && /静止|微扰|轻微扰动/.test(text) && zero && /脱离|离开轻杆|脱杆|与杆分离/.test(text);
  // 低分辨率中文 OCR 可能把“静止”“弹力”各读错一个字。只在独立条件同时出现时建议该模型。
  const photoCandidate = source === 'photo' && /[竖坚]直/.test(text) && /扰动|[从由].止开始/.test(text)
    && /(?:弹.|杆力)为(?:0(?![.\d])|零)/.test(text) && /小球脱离/.test(text)
    && (groundPivot || /下.{0,5}连接.{0,8}水平/.test(text)) && /地面|落地|水平|正切/.test(text);
  if (!release && !photoCandidate) return null;

  const split = /分裂|分成两部分|裂成两部分|炸裂/.test(text);
  if (split) {
    const rebound = /(?:竖直|竖向).{0,20}(?:相反|反向).{0,24}水平.{0,15}(?:不变|相等|保持)|弹性(?:反弹|碰撞)|原速反弹/.test(text);
    const angle = /(?:方向|速度).{0,22}(?:均|都|各|分别|相同).{0,35}(?:角|θ)|(?:相同|等)角/.test(text);
    const weakSplit = photoCandidate && /弹射/.test(text) && /方向相反/.test(text) && /水平方向/.test(text)
      && /分裂前/.test(text) && /速度方向/.test(text) && /最小/.test(text) && /时刻相同|刻相同|同时落地/.test(text);
    if ((!rebound || !angle) && !weakSplit) return null;
    if (/角度不同|夹角不同|不同时落地|分裂后.{0,18}(?:同一|原)竖直平面|竖直.{0,12}大小不等|水平.{0,10}(?:反向|减半|改变|不相等)/.test(text)) return null;
  }
  const parameters: ProblemDraft['parameters'] = {};
  const warnings = [
    '请确认杆下端固定在地面，小球从竖直最高点静止下摆，杆力为零时脱离。未填的量保留为字母。',
  ];
  if (split) warnings.push('分裂模型要求反弹只反转竖直分速度，两部分与反弹速度的夹角都为 θ。间距按能量最小且同时落地计算。');
  const fields = split ? splitParams : flightParams;
  for (const spec of fields) {
    const ratio = spec.key === 'massRatio' ? splitMassRatio(text) : undefined;
    const value = ratio !== undefined && Number.isFinite(ratio)
      ? { value: ratio, unit: spec.unit }
      : findQuantity(text, spec, { allowOcrComparison: false });
    if (value) parameters[spec.key] = value;
  }
  const questions = ['首次落地速率', '落地夹角的正切'];
  if (split) questions.push('释放能量与质量比的关系', '最小能量下同时落地的间距');
  return { topic: split ? 'rod-release-split' : 'rod-release', parameters, questions, warnings };
}
