// 把输入的文字拆成一道道题，并生成题目草稿。
import type { ProblemDraft, Quantity, Topic } from '../../shared/contracts.ts';
import { isReleaseStem, parseRodRelease } from './rod-release.ts';
import { extractParams } from './extract.ts';
import { normalizeText } from './numbers.ts';
import { detectTopic } from './topic.ts';

/** 题号的开头：`3.`、`3、`、`(3)`、`（3）`、`第3题`、`【3】`。 */
const ITEM_START = /^\s*(?:第\s*)?[(（【\[]?\s*(\d{1,2})\s*(?:[.．、,，)）】\]]|题(?![\d]))/;

/** 文本中最多允许的题目数量，避免异常输入导致生成过多草稿。 */
export const MAX_ITEMS = 20;

export interface SplitItem {
  /** 题目正文，不含题号。 */
  text: string;
  /** 题号，如“3.”；文本开头没有题号时为空字符串。 */
  number: string;
}

/** 按题号拆分文字。没有题号时，整段文字作为一道题。 */
export function splitItems(lines: string[]): SplitItem[] {
  const items: SplitItem[] = [];
  let current: SplitItem | null = null;
  for (const rawLine of lines) {
    const line = normalizeText(rawLine);
    if (!line) continue;
    const match = ITEM_START.exec(line);
    // OCR 可能把题号认错（如把“2.”认成“9.”），所以不要求题号连续递增。
    // 但题号之后必须紧跟文字：以数字开头的普通内容行（如“10 m/s 的速度”）不算新题。
    // OCR 可能在题号后多识别出标点（如把“3.”认成“3.,”），一并去掉。
    const rest = match ? line.slice(match[0].length).replace(/^[\s.,，、;；:：]+/, '') : '';
    const subquestion = /^\(\s*[123]\s*\)/.test(line) && current && isReleaseStem(current.text);
    const startsItem = !!match && !subquestion && /^[\u4e00-\u9fffA-Za-z(（]/.test(rest.trim());
    if (startsItem) {
      current = { text: '', number: match![1] };
      items.push(current);
    }
    if (!current) {
      current = { text: '', number: '' };
      items.push(current);
    }
    const body = startsItem ? rest : line;
    current.text += (current.text ? ' ' : '') + body.trim();
  }
  return items.filter((item) => item.text.trim().length > 0);
}

/** 题目的求解要求：题面中“求……”之后的部分。 */
function findQuestions(text: string): string[] {
  const questions: string[] = [];
  for (const match of text.matchAll(/(?:求|计算|问)[算取]?\s*([^。？?；;]*)[。？?；;]?/g)) {
    const question = match[1].trim().replace(/[.。,，、和及与]+$/, '');
    if (question) questions.push(...question.split(/(?:和|及与|以及|、)/).map((q) => q.trim()).filter(Boolean));
  }
  return questions;
}

/** 生成一道题的草稿。题型无法判断时 topic 为 unknown，参数留空。 */
export function buildDraft(item: SplitItem, source: ProblemDraft['source'], index: number): ProblemDraft {
  const statement = item.text.trim();
  const id = `${source}-${index + 1}`;
  const release = parseRodRelease(statement, source);
  if (release) return { id, source, statement, ...release };
  const warnings: string[] = [];
  const spec = isReleaseStem(statement) ? null : detectTopic(statement);
  let parameters: Record<string, Quantity> = {};
  let topic: Topic | 'unknown' = 'unknown';
  if (!spec) {
    warnings.push('无法判断题型，请核对题干和已知条件。');
  } else {
    topic = spec.topic;
    const extracted = extractParams(statement, spec);
    parameters = extracted.params;
    for (const param of extracted.missing) warnings.push(`未识别到${param.label}，请补充。`);
  }
  const questions = findQuestions(statement);
  if (questions.length === 0) warnings.push('未识别到求解要求，请在草稿中补充要计算的量。');
  return {
    id,
    source,
    statement,
    topic,
    parameters,
    questions,
    warnings,
  };
}

/** 把若干行文字整理成题目草稿列表。 */
export function parseLines(lines: string[], source: ProblemDraft['source']): ProblemDraft[] {
  return splitItems(lines).slice(0, MAX_ITEMS).map((item, index) => buildDraft(item, source, index));
}
