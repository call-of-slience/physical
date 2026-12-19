// 判断一道题属于哪种题型：统计各题型关键词的权重，最高者胜出。
import type { Topic } from '../../shared/contracts.ts';
import { TOPICS, type TopicSpec } from './topics.ts';
import { extractParams } from './extract.ts';

/** 题型得分需要达到的下限，低于它时视为无法判断。 */
const MIN_TOPIC_SCORE = 2;

export function detectTopic(text: string): TopicSpec | null {
  let best: TopicSpec | null = null;
  let bestScore = 0;
  let tied = false;
  for (const spec of TOPICS) {
    const extracted = spec.supported ? extractParams(text, spec).params : undefined;
    if (spec.supported && !spec.supported(text, extracted)) continue;
    let score = 0;
    for (const [pattern, weight] of spec.keywords) {
      if (pattern.test(text)) score += weight;
    }
    if (score > bestScore) {
      best = spec;
      bestScore = score;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  if (!best || bestScore < MIN_TOPIC_SCORE || tied) return null;
  return best;
}

export type { Topic };
