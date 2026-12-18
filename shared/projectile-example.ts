import type { ProblemDraft, SolvedProblem } from './contracts.ts';

export const projectileDraft: ProblemDraft = {
  id: 'example-projectile',
  source: 'text',
  statement: '从高 20 m 处以 10 m/s 的速度水平抛出小球，取 g = 10 m/s²，求落地时间和水平射程。',
  topic: 'horizontal-projectile',
  parameters: {
    height: { value: 20, unit: 'm' },
    speed: { value: 10, unit: 'm/s' },
    gravity: { value: 10, unit: 'm/s²' },
  },
  questions: ['落地时间', '水平射程'],
  warnings: [],
};

export const projectileExample: SolvedProblem = {
  draft: projectileDraft,
  answers: [
    { label: '落地时间', quantity: { value: 2, unit: 's' } },
    { label: '水平射程', quantity: { value: 20, unit: 'm' } },
  ],
  steps: [
    { id: 'fall', title: '求落地时间', explanation: '初始竖直速度为零，代入高度和重力加速度。', formula: 't = √(2h/g) = 2 s', seriesIds: ['ground'] },
    { id: 'range', title: '求水平射程', explanation: '将水平速度乘以落地时间。', formula: 'x = v₀t = 20 m', seriesIds: ['trajectory'] },
  ],
  scene: {
    xLabel: '水平位移',
    yLabel: '距地高度',
    unit: 'm',
    series: [
      { id: 'ground', label: '地面', kind: 'guide', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }] },
      { id: 'trajectory', label: '小球轨迹', kind: 'trajectory', points: Array.from({ length: 21 }, (_, i) => {
        const t = i / 10;
        return { x: 10 * t, y: 20 - 5 * t * t, t };
      }) },
    ],
  },
  controls: [
    { key: 'height', label: '高度', min: 1, max: 100, step: 1 },
    { key: 'speed', label: '初速度', min: 1, max: 50, step: 1 },
    { key: 'gravity', label: '重力加速度', min: 1, max: 30, step: 0.1 },
  ],
};
