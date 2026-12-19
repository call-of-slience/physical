import type { ProblemDraft, SolvedProblem, ParseResult, SolveResult, SceneData } from '../../shared/contracts';
import { projectileExample } from '../../shared/projectile-example';
import { parameterUnits, supportsSymbolicInput } from '../../shared/parameter-fields';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let drafts: ProblemDraft[] = [];
let current: SolvedProblem | null = null;
let reviewDraft: ProblemDraft | null = null;
let originalDraft: ProblemDraft | null = null;
let deferredPrompt: any = null;
let isOfflineExample = false;
let photoUrl: string | null = null;
let activeScene: SceneData | null = null;

function setReviewPhoto(file?: File) {
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = file ? URL.createObjectURL(file) : null;
  const image = $<HTMLImageElement>('review-photo');
  image.hidden = !photoUrl;
  if (photoUrl) image.src = photoUrl;
  else image.removeAttribute('src');
}

function show(section: 'input' | 'select' | 'review' | 'result') {
  for (const id of ['input', 'select', 'review', 'result'] as const) {
    $<HTMLElement>(id).hidden = id !== section;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setBusy(busy: boolean, message = '正在识别题目…') {
  const status = $('status');
  status.hidden = !busy;
  status.textContent = busy ? message : '';
}

function setError(message: string) {
  const el = $('error');
  el.hidden = false;
  el.textContent = message;
}

function clearError() {
  const el = $('error');
  el.hidden = true;
  el.textContent = '';
}

async function parseText(text: string, previousDraft?: ProblemDraft) {
  if (!previousDraft) setReviewPhoto();
  clearError();
  setBusy(true);
  try {
    const response = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) {
      let detail = '';
      try {
        const result = await response.json() as ParseResult;
        if (!result.ok) detail = `${result.error.code}：${result.error.message}`;
      } catch {}
      throw new Error(detail || `HTTP ${response.status}：解析服务返回失败`);
    }
    const result = await response.json() as ParseResult;
    if (!result.ok) {
      setError(`识别失败 ${result.error.code}：${result.error.message}`);
      setBusy(false);
      return;
    }
    if (previousDraft) {
      if (result.drafts.length !== 1) {
        setError('请只保留当前一道题的完整题干，再重新识别。');
        setBusy(false);
        return;
      }
      const updated = { ...result.drafts[0], id: previousDraft.id, source: previousDraft.source, statement: text };
      drafts = drafts.map(draft => draft.id === updated.id ? updated : draft);
      setBusy(false);
      openReview(updated);
      return;
    }
    drafts = result.drafts;
  } catch (error) {
    setError(error instanceof TypeError
      ? '连接失败：无法连接解析服务，请检查网络后重试。'
      : `识别失败：${error instanceof Error ? error.message : '解析服务不可用'}。请重试。`);
    setBusy(false);
    return;
  }
  setBusy(false);
  openDraftSelection();
}

async function parsePhoto(file: File) {
  setReviewPhoto(file);
  const ai = document.querySelector<HTMLInputElement>('input[name="photo-mode"][value="ai"]')?.checked;
  clearError();
  setBusy(true, ai ? '正在用 AI 识别照片…' : '正在读取照片…');
  try {
    const form = new FormData();
    form.append('photo', file);
    const response = await fetch(ai ? '/api/parse/ai' : '/api/parse', { method: 'POST', body: form });
    if (!response.ok) {
      let detail = '';
      try {
        const result = await response.json() as ParseResult;
        if (!result.ok) detail = `${result.error.code}：${result.error.message}`;
      } catch {}
      throw new Error(detail || `HTTP ${response.status}：解析服务返回失败`);
    }
    const result = await response.json() as ParseResult;
    if (!result.ok) {
      setError(`识别失败 ${result.error.code}：${result.error.message}`);
      setBusy(false);
      return;
    }
    drafts = result.drafts;
  } catch (error) {
    setError(error instanceof TypeError
      ? '连接失败：无法连接解析服务，请检查网络后重试。'
      : `识别失败：${error instanceof Error ? error.message : '照片解析服务不可用'}。请重试。`);
    setBusy(false);
    return;
  }
  setBusy(false);
  openDraftSelection();
}

function openDraftSelection() {
  const list = $('draft-list');
  list.innerHTML = '';
  drafts.forEach((draft, index) => {
    const article = document.createElement('article');
    article.className = 'draft';
    const summary = draft.source === 'photo' && supportsSymbolicInput(draft.topic)
      ? draft.questions.join('、') : draft.statement;
    article.innerHTML = `<div><p class="kicker">题目 ${index + 1}</p><h2>${escapeHtml(topicLabel(draft.topic))}</h2><p>${escapeHtml(summary)}</p></div><button class="primary" type="button">选择这题</button>`;
    article.querySelector('button')?.addEventListener('click', () => openReview(draft));
    list.append(article);
  });
  show('select');
  $('select-title').focus();
}

function openReview(draft: ProblemDraft) {
  reviewDraft = structuredClone(draft);
  $<HTMLTextAreaElement>('review-statement').value = draft.statement;
  $('reparse').hidden = true;
  const symbolic = supportsSymbolicInput(draft.topic);
  const rawText = $<HTMLDetailsElement>('review-text');
  rawText.open = !symbolic || draft.source !== 'photo';
  rawText.querySelector('summary')!.hidden = !symbolic || draft.source !== 'photo';
  const values = $<HTMLDetailsElement>('optional-values');
  values.open = !symbolic || Object.keys(draft.parameters).length > 0;
  values.querySelector('summary')!.hidden = !symbolic;
  const unknown = draft.topic === 'unknown';
  $('review-submit').textContent = unknown ? '重新识别题干' : '确认并求解';
  const warning = $('warnings');
  const reviewWarnings = unknown
    ? ['这道题还无法匹配当前支持的题型。请核对题干并补齐已知条件和所求量，再重新识别。']
    : draft.warnings;
  warning.hidden = reviewWarnings.length === 0;
  warning.innerHTML = reviewWarnings.map(item => `<p>${symbolic ? '' : '提示：'}${escapeHtml(item)}</p>`).join('');
  const questionWrap = $('questions');
  questionWrap.hidden = draft.questions.length === 0;
  questionWrap.innerHTML = `<label>题目选项（可多选）</label>${draft.questions.map(question => `<label class="check"><input type="checkbox" checked data-question="${escapeHtml(question)}"><span>${escapeHtml(question)}</span></label>`).join('')}`;
  const params = $('review-parameters');
  if (symbolic) {
    questionWrap.innerHTML = '<strong>本题求解</strong><ol>' + draft.questions.map((q, i) =>
      `<li><span>${['1', '2', '3 (i)', '3 (ii)'][i]}</span>${escapeHtml(q)}</li>`).join('') + '</ol>';
  }
  const units = draft.topic === 'unknown' ? {} : parameterUnits[draft.topic];
  const fields = { ...units, ...Object.fromEntries(Object.entries(draft.parameters).map(([key, quantity]) => [key, quantity.unit])) };
  params.innerHTML = Object.entries(fields).map(([key, unit]) => {
    const description = descriptionFor(key, draft.topic);
    const option = symbolic ? 'placeholder="留空用字母"' : 'required';
    return `<label><span>${escapeHtml(labelFor(key, draft.topic))}</span>${description ? `<small class="parameter-description">${escapeHtml(description)}</small>` : ''}<span class="number-field"><input type="number" step="any" ${option} value="${draft.parameters[key]?.value ?? ''}" data-param="${escapeHtml(key)}" data-unit="${escapeHtml(unit)}"><span>${escapeHtml(displayUnit(unit))}</span></span></label>`;
  }).join('');
  show('review');
  $('review-title').focus();
}

function labelFor(key: string, topic: ProblemDraft['topic']) {
  if (supportsSymbolicInput(topic)) return ({
    length: '杆长 l', gravity: '重力加速度 g', mass: '总质量 m', angle: '分裂半角 θ', massRatio: '质量比 k',
  } as Record<string, string>)[key] ?? key;
  return ({
    height: '高度', speed: '初速度', gravity: '重力加速度', mass: '质量', charge: '电荷量',
    field: '磁感应强度', n1: '入射介质折射率', n2: '折射介质折射率', angle: topic === 'inclined-plane' ? '倾角' : '入射角',
    initialVelocity: '初速度', acceleration: '加速度', duration: '时长',
    radius: '半径', angularVelocity: '角速度',
    m1: '物体 1 质量', m2: '物体 2 质量', v1: '物体 1 碰前速度', v2: '物体 2 碰前速度',
    f1: '分力 1', f2: '分力 2', angleDeg: '两力夹角',
    force: '合力', emf: '电动势', internalResistance: '内阻', resistance: '外电阻',
    moles: '物质的量', initialPressure: '初始压强', initialVolume: '初始体积',
    wavelengthNm: '波长', slitSeparationMm: '缝距', screenDistanceM: '屏距',
    workFunction: '逸出功',
    electricFieldY: '电场强度（沿 y 轴）', magneticFieldZ: '磁感应强度（沿 z 轴）',
    springConstant: '弹簧劲度系数',
    amplitude: '振幅',
    restitution: '恢复系数',
    frictionCoefficient: '动摩擦因数',
    length: topic === 'vertical-circle-rod'
      ? '杆长'
      : topic === 'vertical-circle-rope'
        ? '绳长'
        : topic === 'resistance-law'
          ? '导线长度'
          : '长度',
    diameter: '导线直径',
    slitWidth: '缝宽',
    wavelength: '光波长',
    screenDist: '缝屏距离',
    initialSpeed: '最低点初速度',
  } as Record<string, string>)[key] ?? key;
}

function descriptionFor(key: string, topic: ProblemDraft['topic']) {
  return ({
    'rod-release-split': {
      angle: '每部分速度与反弹速度的夹角，介于 0° 和 90° 之间',
      massRatio: '两部分的质量之比。最小能量和间距另按 k = 1 计算。',
    },
    'collision-inelastic': {
      m1: '物体 1 的质量；物体 1 在碰撞前位于左侧',
      m2: '物体 2 的质量；与物体 1 共线碰撞',
      v1: '碰撞前向右为正，向左为负',
      v2: '碰撞前向右为正，向左为负',
      restitution: '恢复系数；0 表示完全非弹性，接近 1 表示越接近完全弹性',
    },
    'sliding-friction': {
      frictionCoefficient: '水平接触面的动摩擦因数；用于计算正压力与摩擦力',
      mass: '物体的质量',
      gravity: '重力加速度；正常值约为 9.8 m/s²',
    },
    'resistance-law': {
      length: '室温下铜导线沿长度方向的尺寸',
      diameter: '铜导线圆截面的直径',
    },
    'single-slit': {
      slitWidth: '单缝的宽度',
      wavelength: '入射单色可见光的真空波长',
      screenDist: '缝到观察屏的垂直距离',
    },
    'vertical-circle-rod': {
      length: '轻杆的长度；杆可提供拉力，也可提供推力',
      initialSpeed: '物体经过最低点时的初速度',
      mass: '随圆周运动小球的质量',
      gravity: '重力加速度；正常值约为 9.8 m/s²',
    },
    'vertical-circle-rope': {
      length: '轻绳的长度，即圆周运动半径',
      initialSpeed: '物体经过最低点时的初速度',
      mass: '随圆周运动小球的质量',
      gravity: '重力加速度；正常值约为 9.8 m/s²',
    },
  } as Record<string, Record<string, string>>)[topic]?.[key];
}

$<HTMLFormElement>('text-form').addEventListener('submit', event => {
  event.preventDefault();
  void parseText($<HTMLTextAreaElement>('statement').value);
});

$<HTMLButtonElement>('camera-button').addEventListener('click', () => $('camera').click());
$<HTMLButtonElement>('file-button').addEventListener('click', () => $('file').click());
document.querySelectorAll<HTMLInputElement>('input[name="photo-mode"]').forEach(input => {
  input.addEventListener('change', () => {
    $('ai-photo-note').hidden = input.value !== 'ai';
  });
});
$<HTMLInputElement>('camera').addEventListener('change', event => {
  const file = (event.target as HTMLInputElement).files?.[0];
  $<HTMLInputElement>('camera').value = '';
  if (file) void parsePhoto(file);
});
$<HTMLInputElement>('file').addEventListener('change', event => {
  const file = (event.target as HTMLInputElement).files?.[0];
  $<HTMLInputElement>('file').value = '';
  if (file) void parsePhoto(file);
});
$<HTMLButtonElement>('example').addEventListener('click', () => openOfflineExample());
$('rod-example').addEventListener('click', () => {
  const text = [
    '长为 l 的轻杆竖直放置，下端固定在水平地面，顶端小球质量为 m。受微扰后由静止下摆，杆力为零时小球脱离轻杆。重力加速度为 g，忽略摩擦和空气阻力。',
    '（1）求首次落地速率 v。',
    '（2）求落地速度与水平面夹角 α 的正切值。',
    '（3）碰撞后竖直分速度反向，水平分速度不变。小球立即分裂成两部分，速度方向均与反弹速度成 θ 角，质量比为 k。求释放能量 E 与 k 的关系。能量最小时，若两部分同时落地，求落点间距 d。',
  ].join('\n');
  $<HTMLTextAreaElement>('statement').value = text;
  void parseText(text);
});
$('review-statement').addEventListener('input', () => {
  $('reparse').hidden = !reviewDraft || reviewDraft.topic === 'unknown'
    || $<HTMLTextAreaElement>('review-statement').value === reviewDraft.statement;
});
$('reparse').addEventListener('click', () => {
  if (reviewDraft) void parseText($<HTMLTextAreaElement>('review-statement').value, reviewDraft);
});

$<HTMLFormElement>('review-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!reviewDraft) return;
  if (reviewDraft.topic === 'unknown') {
    void parseText($<HTMLTextAreaElement>('review-statement').value, reviewDraft);
    return;
  }
  const draft = structuredClone(reviewDraft);
  draft.statement = $<HTMLTextAreaElement>('review-statement').value;
  if (draft.statement !== reviewDraft.statement && supportsSymbolicInput(draft.topic)) {
    void parseText(draft.statement, reviewDraft);
    return;
  }
  if (!supportsSymbolicInput(draft.topic)) {
    draft.questions = [...document.querySelectorAll<HTMLInputElement>('#questions input:checked')].map(input => input.dataset.question ?? '');
  }
  document.querySelectorAll<HTMLInputElement>('#review-parameters input[data-param]').forEach(input => {
    const key = input.dataset.param;
    if (!key) return;
    if (!input.value) delete draft.parameters[key];
    else draft.parameters[key] = { value: input.valueAsNumber, unit: input.dataset.unit ?? '' };
  });
  void solve(draft);
});

$<HTMLButtonElement>('review-back').addEventListener('click', () => show('select'));

async function solve(draft: ProblemDraft) {
  clearError();
  setBusy(true, '正在求解并生成场景…');
  try {
    const response = await fetch('/api/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
    if (!response.ok) {
      let detail = '';
      try {
        const result = await response.json() as SolveResult;
        if (!result.ok) detail = `${result.error.code}：${result.error.message}`;
      } catch {}
      throw new Error(detail || `HTTP ${response.status}：求解服务返回失败`);
    }
    const result = await response.json() as SolveResult;
    if (!result.ok) {
      setError(`求解失败 ${result.error.code}：${result.error.message}。题目已保留，可修改后重试。`);
      setBusy(false);
      show('review');
      return;
    }
    openResult(result.solution, false, current === null);
  } catch (error) {
    setError(error instanceof TypeError
      ? '连接失败：无法连接求解服务，请检查网络后重试。题目已保留。'
      : `求解失败：${error instanceof Error ? error.message : '求解服务不可用'}。题目已保留，可重试。`);
    setBusy(false);
    if (!current) show('review');
    else $('error').scrollIntoView({ block: 'center' });
  } finally {
    setBusy(false);
  }
}

function openOfflineExample() {
  openResult(structuredClone(projectileExample), true, true);
}

function solveOfflineExample(draft: ProblemDraft) {
  clearError();
  const solution = structuredClone(projectileExample);
  solution.draft = structuredClone(draft);
  const h = draft.parameters.height?.value ?? 20;
  const v = draft.parameters.speed?.value ?? 10;
  const g = draft.parameters.gravity?.value ?? 10;
  if (!(h > 0 && v >= 0 && g > 0)) {
    setError('离线示例参数无效：高度和重力加速度必须大于 0，初速度不能为负。');
    return;
  }
  const time = Math.sqrt(2 * h / g);
  const range = v * time;
  solution.answers = [
    { label: '落地时间', quantity: { value: Number(time.toFixed(2)), unit: 's' } },
    { label: '水平射程', quantity: { value: Number(range.toFixed(2)), unit: 'm' } },
  ];
  solution.steps = [
    { id: 'fall', title: '求落地时间', explanation: '初始竖直速度为零，代入高度和重力加速度。', formula: `t = √(2h/g) = ${formatNumber(time)} s`, seriesIds: ['ground'] },
    { id: 'range', title: '求水平射程', explanation: '将水平速度乘以落地时间。', formula: `x = v₀t = ${formatNumber(range)} m`, seriesIds: ['trajectory'] },
  ];
  solution.scene.series = [
    { id: 'ground', label: '地面', kind: 'guide', points: [{ x: 0, y: 0 }, { x: range, y: 0 }] },
    { id: 'trajectory', label: '小球轨迹', kind: 'trajectory', points: Array.from({ length: 21 }, (_, i) => {
      const t = time * i / 20;
      return { x: v * t, y: h - 0.5 * g * t * t, t };
    }) },
  ];
  openResult(solution, true, false);
}

function openResult(solution: SolvedProblem, offlineExample = false, resetOriginal = false) {
  current = solution;
  if (resetOriginal || !originalDraft) originalDraft = structuredClone(solution.draft);
  isOfflineExample = offlineExample;
  $('result-topic').textContent = topicLabel(solution.draft.topic);
  $('result-statement').textContent = solution.draft.statement;
  const source = $<HTMLDetailsElement>('result-source');
  source.open = !solution.expressions;
  source.querySelector('summary')!.hidden = !solution.expressions;
  $('answers').classList.toggle('exact', !!solution.expressions);
  $('answers').innerHTML = solution.expressions ? solution.expressions.map(({ label, formula }) => {
    const q = solution.answers.find(answer => answer.label === label)?.quantity;
    const value = q ? `<output>≈ ${formatNumber(q.value)} ${q.unit === '1' ? '' : escapeHtml(displayUnit(q.unit))}</output>` : '';
    return `<article><p>${escapeHtml(label)}</p><strong>${escapeHtml(formula)}</strong>${value}</article>`;
  }).join('') : solution.answers.map(answer => {
    const constraint = solution.draft.topic.startsWith('vertical-circle-') && isConstraintAnswer(answer.label);
    const value = formatAnswerValue(answer.quantity.value, constraint);
    return `<article${constraint ? ' class="constraint-answer"' : ''}><p>${escapeHtml(answer.label)}</p><strong>${value} <small>${escapeHtml(displayUnit(answer.quantity.unit))}</small></strong></article>`;
  }).join('');
  renderSteps(solution);
  renderViews(solution);
  renderControls(solution);
  show('result');
  $('result-title').focus();
}

function topicLabel(topic: string) {
  return ({
    'horizontal-projectile': '平抛运动',
    'uniform-magnetic-field': '匀强磁场',
    'plane-refraction': '平面折射',
    'uniform-accelerated': '一维匀变速运动',
    'newton-second-law': '牛顿第二定律',
    circuit: '闭合电路',
    'gas-law-isothermal': '等温气体压缩',
    'double-slit-interference': '双缝干涉',
    'photoelectric-threshold': '光电效应阈频',
    'uniform-linear': '一维匀速运动',
    'uniform-electric-field': '匀强电场中的粒子偏转',
    'spring-oscillator': '弹簧振子',
    'inclined-plane': '光滑斜面下滑',
    'uniform-circular-motion': '匀速圆周运动',
    'collision-elastic': '一维完全弹性碰撞',
    'force-composition': '两共点力的合成',
    'em-combined-field': '匀强电磁场中的粒子运动',
    'collision-inelastic': '一维非弹性碰撞',
    'sliding-friction': '滑动摩擦力',
    'resistance-law': '电阻定律',
    'single-slit': '单缝衍射',
    'vertical-circle-rod': '轻杆竖直圆周运动',
    'vertical-circle-rope': '轻绳竖直圆周运动',
    'rod-release': '轻杆脱离与落地',
    'rod-release-split': '轻杆脱离、反弹与分裂',
    unknown: '待确认题目',
  } as Record<string, string>)[topic] ?? '物理题';
}

function renderSteps(solution: SolvedProblem) {
  const wrap = $('steps');
  wrap.innerHTML = '';
  solution.steps.forEach((step, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'step';
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `<span class="step-index">${index + 1}</span><span><strong>${escapeHtml(step.title)}</strong><span>${escapeHtml(step.explanation)}</span>${step.formula ? `<code>${escapeHtml(step.formula)}</code>` : ''}</span>`;
    button.addEventListener('click', () => highlightSeries(step.seriesIds, index));
    wrap.append(button);
  });
}

function renderViews(solution: SolvedProblem) {
  const views = $('views');
  views.hidden = !solution.secondaryScene;
  views.replaceChildren();
  if (solution.secondaryScene) {
    for (const [index, scene] of [solution.scene, solution.secondaryScene].entries()) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = index ? '俯视图' : '侧视图';
      button.addEventListener('click', () => {
        renderPlot(scene);
        highlightSeries([]);
      });
      views.append(button);
    }
  }
  const preview = Object.entries(solution.previewParameters ?? {});
  $('preview-note').hidden = !preview.length;
  $('preview-note').textContent = '绘图示例 · ' + preview.map(([key, q]) =>
    `${labelFor(key, solution.draft.topic)} = ${q.value}${q.unit === '1' ? '' : ' ' + displayUnit(q.unit)}`
  ).join('，');
  renderPlot(solution.scene);
}

function renderPlot(scene: SceneData) {
  activeScene = scene;
  $('scene-caption').hidden = !scene.caption;
  $('scene-caption').textContent = scene.caption ?? '';
  $('views').querySelectorAll('button').forEach((button, index) =>
    button.setAttribute('aria-pressed', String(index === (scene === current?.scene ? 0 : 1))));
  const plot = $('plot');
  plot.innerHTML = '';
  const width = scene.caption ? 430 : 680;
  const height = scene.caption ? (scene === current?.scene ? 380 : 290) : 320;
  const padding = scene.caption ? { left: 74, right: 36, top: 38, bottom: 54 } : { left: 58, right: 24, top: 42, bottom: 56 };
  const xs = scene.series.flatMap(s => s.points.map(p => p.x));
  const ys = scene.series.flatMap(s => s.points.map(p => p.y));
  const minX = Math.min(0, ...xs);
  const maxX = Math.max(scene.caption ? 0 : 1, ...xs) || 1;
  const minY = Math.min(0, ...ys);
  const maxY = Math.max(scene.caption ? 0 : 1, ...ys) || 1;
  const sx = (x: number) => padding.left + (x - minX) / (maxX - minX) * (width - padding.left - padding.right);
  const sy = (y: number) => height - padding.bottom - (y - minY) / (maxY - minY) * (height - padding.top - padding.bottom);
  const grid = [0, .25, .5, .75, 1].map(v => {
    const x = padding.left + v * (width - padding.left - padding.right);
    const y = height - padding.bottom - v * (height - padding.top - padding.bottom);
    const xTick = formatNumber(minX + v * (maxX - minX));
    const yTick = formatNumber(minY + v * (maxY - minY));
    return `<line x1="${x}" y1="${padding.top}" x2="${x}" y2="${height - padding.bottom}" class="grid"/><line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" class="grid"/><text x="${x}" y="${height - padding.bottom + 23}" text-anchor="middle" class="axis tick">${xTick}</text><text x="${padding.left - 9}" y="${y}" text-anchor="end" dominant-baseline="middle" class="axis tick">${yTick}</text>`;
  }).join('');
  const lines = scene.series.map(series => {
    if (series.points.length === 1) {
      const point = series.points[0];
      return `<circle data-series="${series.id}" cx="${sx(point.x)}" cy="${sy(point.y)}" r="3" class="series ${series.kind}"/>`;
    }
    const d = series.points.map((p, i) => `${i ? 'L' : 'M'} ${sx(p.x)} ${sy(p.y)}`).join(' ');
    return `<path data-series="${series.id}" d="${d}" class="series ${series.kind}"/>`;
  }).join('');
  const markers = scene.caption ? scene.series.filter(s => s.kind !== 'guide').map(s => {
    const end = s.points.at(-1)!;
    return `<circle cx="${sx(end.x)}" cy="${sy(end.y)}" r="6" class="end-marker ${s.kind}"/>`;
  }).join('') : '';
  const xUnit = scene.xUnit ?? scene.unit;
  const yUnit = scene.yUnit ?? scene.unit;
  const xAxis = xUnit ? `${scene.xLabel}（${displayUnit(xUnit)}）` : scene.xLabel;
  const yAxis = yUnit ? `${scene.yLabel}（${displayUnit(yUnit)}）` : scene.yLabel;
  plot.innerHTML = `<svg viewBox="0 0 ${width} ${height}" aria-label="${escapeHtml(xAxis)}与${escapeHtml(yAxis)}图"><g>${grid}${lines}${markers}</g><text x="${width / 2}" y="${height - 8}" text-anchor="middle" class="axis">${escapeHtml(xAxis)}</text><text x="${padding.left}" y="24" class="axis">${escapeHtml(yAxis)}</text></svg>`;
  $('legend').innerHTML = scene.series.map(series => `<li><button type="button" aria-pressed="false" data-legend="${series.id}"><span class="swatch ${series.kind}"></span>${escapeHtml(series.label)}</button></li>`).join('');
  document.querySelectorAll<HTMLButtonElement>('[data-legend]').forEach(button => button.addEventListener('click', () => highlightSeries([button.dataset.legend ?? ''])));
}

function highlightSeries(ids: string[], selectedStep?: number) {
  if (current?.secondaryScene && ids.length) {
    const view = current.secondaryScene.series.some(s => ids.includes(s.id)) ? current.secondaryScene : current.scene;
    if (view !== activeScene) renderPlot(view);
  }
  if (selectedStep !== undefined && activeScene?.caption && window.matchMedia('(max-width: 720px)').matches) {
    $('plot').scrollIntoView({ block: 'center' });
  }
  document.querySelectorAll<SVGElement>('[data-series]').forEach(series => series.classList.toggle('active', ids.includes(series.dataset.series ?? '')));
  document.querySelectorAll<HTMLButtonElement>('[data-legend]').forEach(button => {
    button.setAttribute('aria-pressed', String(ids.includes(button.dataset.legend ?? '')));
  });
  document.querySelectorAll<HTMLButtonElement>('.step').forEach(button => {
    button.classList.remove('active');
    button.setAttribute('aria-pressed', 'false');
  });
  const activeIndex = selectedStep ?? current?.steps.findIndex(step => step.seriesIds.some(id => ids.includes(id))) ?? -1;
  const activeStep = document.querySelectorAll<HTMLButtonElement>('.step')[activeIndex];
  activeStep?.classList.add('active');
  activeStep?.setAttribute('aria-pressed', 'true');
}

function renderControls(solution: SolvedProblem) {
  const form = $<HTMLFormElement>('controls');
  form.hidden = solution.controls.length === 0;
  const note = $('control-note');
  note.hidden = !solution.expressions;
  note.textContent = solution.previewParameters
    ? '空白量暂用示例值绘图。点击“应用参数”将这些值代入公式，点击“恢复原题”可回到字母解。'
    : '改变质量比只影响给定质量比的释放能量。俯视图始终展示等质量、同时落地的情况。';
  if (!solution.previewParameters && !solution.secondaryScene) note.hidden = true;
  $('sliders').innerHTML = solution.controls.map(control => {
    const quantity = solution.draft.parameters[control.key] ?? solution.previewParameters?.[control.key];
    const unit = quantity?.unit ?? '';
    const output = unit ? `${quantity?.value ?? 0} ${displayUnit(unit)}` : String(quantity?.value ?? 0);
    const label = solution.draft.topic.startsWith('vertical-circle-') ? labelFor(control.key, solution.draft.topic) : control.label;
    const slider = `<input type="range" aria-label="${escapeHtml(label)}" data-control="${control.key}" data-unit="${escapeHtml(unit)}" min="${control.min}" max="${control.max}" step="${control.step}" value="${quantity?.value ?? control.min}">`;
    if (solution.expressions) {
      const edit = `<input type="number" required step="any" data-entry="${control.key}" min="${control.min}" max="${control.max}" value="${quantity.value}">`;
      return `<div class="precise-control"><label>${escapeHtml(label)} ${edit} ${unit === '1' ? '' : escapeHtml(displayUnit(unit))}</label>${slider}</div>`;
    }
    return `<label><span class="slider-label">${escapeHtml(label)} <output>${escapeHtml(output)}</output></span>${slider}</label>`;
  }).join('');
  document.querySelectorAll<HTMLInputElement>('[data-entry]').forEach(input => input.addEventListener('input', () => {
    const slider = input.closest('.precise-control')?.querySelector<HTMLInputElement>('[data-control]');
    if (slider && input.validity.valid) slider.value = input.value;
  }));
  document.querySelectorAll<HTMLInputElement>('[data-control]').forEach(input => input.addEventListener('input', () => {
    const entry = input.parentElement?.querySelector<HTMLInputElement>('[data-entry]');
    if (entry) entry.value = input.value;
    const unit = input.dataset.unit;
    input.parentElement?.querySelector('output')?.replaceChildren(document.createTextNode(unit ? `${input.value} ${displayUnit(unit)}` : input.value));
  }));
}

$<HTMLFormElement>('controls').addEventListener('submit', event => {
  event.preventDefault();
  if (!current) return;
  const draft = structuredClone(current.draft);
  document.querySelectorAll<HTMLInputElement>('[data-control]').forEach(input => {
    const key = input.dataset.control;
    const entry = input.parentElement?.querySelector<HTMLInputElement>('[data-entry]');
    if (key) draft.parameters[key] = { value: entry?.valueAsNumber ?? Number(input.value), unit: input.dataset.unit ?? '' };
  });
  if (isOfflineExample) solveOfflineExample(draft);
  else void solve(draft);
});

$<HTMLButtonElement>('restore').addEventListener('click', () => {
  if (!originalDraft) return;
  if (isOfflineExample) solveOfflineExample(structuredClone(originalDraft));
  else void solve(structuredClone(originalDraft));
});

document.querySelectorAll<HTMLButtonElement>('.back-home').forEach(button => button.addEventListener('click', () => {
  setReviewPhoto();
  clearError();
  current = null;
  originalDraft = null;
  isOfflineExample = false;
  $<HTMLInputElement>('camera').value = '';
  $<HTMLInputElement>('file').value = '';
  show('input');
}));

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredPrompt = event;
  $('install').textContent = '安装应用';
});
$<HTMLButtonElement>('install').addEventListener('click', async () => {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
  } else {
    $<HTMLDialogElement>('install-help').showModal();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js'));
}

function escapeHtml(value: string) {
  const el = document.createElement('div');
  el.textContent = value;
  return el.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatNumber(value: number) {
  if (value !== 0 && (Math.abs(value) < 0.01 || Math.abs(value) >= 1e7)) {
    return Number(value.toPrecision(4)).toExponential();
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function isConstraintAnswer(label: string) {
  return /约束力|杆力|绳力|绳中张力|绳上张力|拉力|支持力|推力/.test(label);
}

function formatAnswerValue(value: number, constraint: boolean) {
  const formatted = formatNumber(value);
  if (constraint && value > 0) return `+${formatted}`;
  return formatted;
}

function displayUnit(unit: string) {
  if (unit === '1') return '无量纲';
  if (unit === 'deg') return '°';
  return unit;
}

const heroCanvas = $<HTMLCanvasElement>('hero-plot');
new ResizeObserver(() => drawHero(heroCanvas)).observe(heroCanvas);

function drawHero(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.scale(dpr, dpr);
  const points = projectileExample.scene.series.find(series => series.id === 'trajectory')!.points;
  const edge = { left: 28, right: width - 41, top: 23, bottom: height - 24 };
  const toX = (x: number) => edge.left + x / 20 * (edge.right - edge.left);
  const toY = (y: number) => edge.bottom - y / 20 * (edge.bottom - edge.top);
  ctx.strokeStyle = '#46597c';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#dce6f8';
  ctx.font = '11px system-ui';
  ctx.textAlign = 'center';
  for (const value of [0, 5, 10, 15, 20]) {
    const x = toX(value);
    const y = toY(value);
    ctx.beginPath();
    ctx.moveTo(x, edge.top);
    ctx.lineTo(x, edge.bottom);
    ctx.moveTo(edge.left, y);
    ctx.lineTo(edge.right, y);
    ctx.stroke();
    ctx.fillText(String(value), x, edge.bottom + 15);
    if (value > 0) ctx.fillText(String(value), edge.left - 13, y + 4);
  }
  ctx.fillText('x/m', edge.right + 23, edge.bottom + 15);
  ctx.fillText('y/m', edge.left - 10, edge.top - 11);
  ctx.strokeStyle = '#ffb35d';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(toX(points[0].x), toY(points[0].y));
  for (const point of points.slice(1)) ctx.lineTo(toX(point.x), toY(point.y));
  ctx.stroke();
  ctx.fillStyle = '#ffb35d';
  for (const point of points.filter((_, index) => index % 5 === 0)) {
    ctx.beginPath();
    ctx.arc(toX(point.x), toY(point.y), 3.4, 0, 2 * Math.PI);
    ctx.fill();
  }
}
