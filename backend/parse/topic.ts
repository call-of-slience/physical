// 判断一道题属于哪种题型：统计各题型关键词的权重，最高者胜出。
import type { Topic } from '../../shared/contracts.ts';
import { TOPICS, type TopicSpec } from './topics.ts';
import { extractParams } from './extract.ts';

/** 题型得分需要达到的下限，低于它时视为无法判断。 */
const MIN_TOPIC_SCORE = 2;

export function detectTopic(text: string): TopicSpec | null {
  const mentionsVerticalConstraint = /竖直.{0,12}圆周|圆周.{0,12}竖直/.test(text)
    && /轻杆|轻质杆|刚性轻杆|轻质刚性杆|无质量.{0,4}杆|轻绳|轻质绳|无质量.{0,4}绳/.test(text);
  const hasSupportedVerticalConstraint = mentionsVerticalConstraint && TOPICS.some((spec) => {
    if (spec.topic !== 'vertical-circle-rod' && spec.topic !== 'vertical-circle-rope') return false;
    return !spec.supported || spec.supported(text, extractParams(text, spec).params);
  });
  if (mentionsVerticalConstraint && !hasSupportedVerticalConstraint) return null;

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
