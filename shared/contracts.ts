export type Topic =
  | 'horizontal-projectile'
  | 'uniform-magnetic-field'
  | 'plane-refraction'
  | 'uniform-accelerated'
  | 'newton-second-law'
  | 'circuit'
  | 'gas-law-isothermal'
  | 'double-slit-interference'
  | 'photoelectric-threshold'
  | 'uniform-linear'
  | 'uniform-electric-field'
  | 'spring-oscillator'
  | 'inclined-plane'
  | 'uniform-circular-motion'
  | 'collision-elastic'
  | 'force-composition'
  | 'em-combined-field'
  | 'collision-inelastic'
  | 'sliding-friction'
  | 'resistance-law'
  | 'single-slit'
  | 'vertical-circle-rod'
  | 'vertical-circle-rope'
  | 'rod-release'
  | 'rod-release-split';

export interface Quantity {
  value: number;
  unit: string;
}

export interface ProblemDraft {
  id: string;
  source: 'photo' | 'text';
  statement: string;
  topic: Topic | 'unknown';
  parameters: Record<string, Quantity>;
  questions: string[];
  warnings: string[];
}

export interface ScenePoint {
  x: number;
  y: number;
  t?: number;
}

export interface SceneData {
  caption?: string;
  xLabel: string;
  yLabel: string;
  unit: string;
  xUnit?: string;
  yUnit?: string;
  series: {
    id: string;
    label: string;
    kind: 'trajectory' | 'ray' | 'guide';
    points: ScenePoint[];
  }[];
}

export interface SolvedProblem {
  draft: ProblemDraft;
  answers: { label: string; quantity: Quantity }[];
  /** 精确表达式独立于已知数值，绝不把绘图示例值当作题设。 */
  expressions?: { label: string; formula: string }[];
  previewParameters?: Record<string, Quantity>;
  steps: { id: string; title: string; explanation: string; formula?: string; seriesIds: string[] }[];
  scene: SceneData;
  /** 同一过程的另一投影。所有投影使用互不重复的曲线 id。 */
  secondaryScene?: SceneData;
  controls: { key: string; label: string; min: number; max: number; step: number }[];
}

export type ParseResult =
  | { ok: true; drafts: ProblemDraft[] }
  | { ok: false; error: { code: string; message: string } };

export type SolveResult =
  | { ok: true; solution: SolvedProblem }
  | { ok: false; error: { code: string; message: string } };
