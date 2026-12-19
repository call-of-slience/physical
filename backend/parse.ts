// POST /api/parse：接收 JSON 文本或 multipart 照片，返回题目草稿（ParseResult）。
import type { ParseResult, ProblemDraft } from '../shared/contracts.ts';
import { MAX_PHOTO_BYTES, OcrError, preparePhoto, recognizeLines, retrySmallChinese } from './ocr/engine.ts';
import { buildDraft, parseLines } from './parse/draft.ts';
import { recognizeWithVision, VisionError } from './ocr/vision.ts';

/** 请求体上限：文本 64 KB，照片另按 MAX_PHOTO_BYTES 限制。 */
export const MAX_TEXT_BYTES = 64 * 1024;
export const MAX_TEXT_LENGTH = 5000;

type ParseErrorBody = Extract<ParseResult, { ok: false }>['error'];

/** 解析失败时返回的结构化错误。 */
export function parseError(status: number, code: string, message: string): Response {
  const body: ParseResult = { ok: false, error: { code, message } };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** 读取请求体，超过上限时拒绝。 */
async function readBody(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | Response> {
  if (Number(request.headers.get('content-length')) > limit) {
    return parseError(413, 'PAYLOAD_TOO_LARGE', '上传的内容过大。');
  }
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return parseError(413, 'PAYLOAD_TOO_LARGE', '上传的内容过大。');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function ok(drafts: ProblemDraft[]): Response {
  const body: ParseResult = { ok: true, drafts };
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** 请求体中的 JSON 文本。 */
async function parseJsonBody(body: Uint8Array): Promise<{ text: string } | Response> {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return parseError(400, 'INVALID_JSON', '请求体不是有效的 JSON。');
  }
  if (typeof json !== 'object' || json === null || typeof (json as { text?: unknown }).text !== 'string') {
    return parseError(400, 'INVALID_REQUEST', '请求体需要是包含 text 字符串字段的 JSON 对象。');
  }
  return { text: (json as { text: string }).text };
}

/** multipart 表单中的 photo 文件。 */
async function parseMultipartBody(request: Request, body: Uint8Array<ArrayBuffer>): Promise<Uint8Array | Response> {
  const type = request.headers.get('content-type') ?? '';
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(type);
  if (!boundary) return parseError(400, 'INVALID_REQUEST', 'multipart 请求缺少 boundary。');
  const form = new Response(body, { headers: { 'content-type': `multipart/form-data; boundary=${boundary[1] ?? boundary[2]}` } });
  let data: FormData;
  try {
    data = await form.formData();
  } catch {
    return parseError(400, 'INVALID_REQUEST', '无法读取 multipart 表单。');
  }
  const file = data.get('photo');
  if (!(file instanceof Blob)) return parseError(400, 'MISSING_PHOTO', '请在表单的 photo 字段中上传照片。');
  return new Uint8Array(await file.arrayBuffer());
}

/** 从文字生成草稿。文字为空或没有可识别内容时返回结构化错误。 */
export function parseText(text: string): ProblemDraft[] | Response {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) return parseError(422, 'EMPTY_INPUT', '没有可识别的题目文字。');
  const drafts = parseLines(lines, 'text');
  if (drafts.length === 0) return parseError(422, 'UNREADABLE_TEXT', '没有识别出题目，请检查文字内容。');
  return drafts;
}

/** 处理 POST /api/parse。 */
export async function handleParse(request: Request, mode: 'local' | 'ai' = 'local'): Promise<Response> {
  if (request.method !== 'POST') {
    return parseError(405, 'METHOD_NOT_ALLOWED', '请使用 POST 请求。');
  }
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (mode === 'ai' && type !== 'multipart/form-data') {
    return parseError(415, 'UNSUPPORTED_MEDIA_TYPE', 'AI 识题需要上传题目照片。');
  }
  if (type !== 'application/json' && type !== 'multipart/form-data') {
    return parseError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求需要是 application/json 或 multipart/form-data。');
  }
  const limit = type === 'application/json' ? MAX_TEXT_BYTES : MAX_PHOTO_BYTES + 64 * 1024;
  const body = await readBody(request, limit);
  if (body instanceof Response) return body;

  if (type === 'application/json') {
    const parsed = await parseJsonBody(body);
    if (parsed instanceof Response) return parsed;
    if (parsed.text.length > MAX_TEXT_LENGTH) {
      return parseError(413, 'PAYLOAD_TOO_LARGE', '题目文字过长，请一次输入较少的题目。');
    }
    const drafts = parseText(parsed.text);
    return drafts instanceof Response ? drafts : ok(drafts);
  }

  const photo = await parseMultipartBody(request, body);
  if (photo instanceof Response) return photo;
  if (photo.byteLength === 0) return parseError(422, 'EMPTY_PHOTO', '上传的照片是空文件。');
  if (photo.byteLength > MAX_PHOTO_BYTES) return parseError(413, 'PAYLOAD_TOO_LARGE', '照片不能超过 10 MB。');

  if (mode === 'ai') {
    try {
      const statements = await recognizeWithVision(photo);
      if (!statements.length) return parseError(422, 'NO_TEXT_FOUND', 'AI 没有从照片中读出题目。');
      const drafts = statements.map((statement, index) => {
        const draft = buildDraft({ text: statement.replace(/\s+/g, ' '), number: '' }, 'photo', index);
        if (statement.includes('［看不清］')) draft.warnings.push('照片有模糊内容，请按原题核对并补录。');
        return draft;
      });
      return ok(drafts);
    } catch (error) {
      if (error instanceof VisionError) return parseError(error.status, error.code, error.message);
      if (error instanceof OcrError) return parseError(422, error.code, error.message);
      return parseError(502, 'AI_FAILED', 'AI 识题失败，请重试或切回本地 OCR。');
    }
  }

  let lines: { text: string; confidence: number }[];
  try {
    lines = await recognizeLines(await preparePhoto(photo));
  } catch (error) {
    const code = error instanceof OcrError ? error.code : 'OCR_FAILED';
    const status = code === 'PHOTO_UNREADABLE' ? 422 : 503;
    return parseError(status, code, error instanceof Error ? error.message : 'OCR 识别失败。');
  }
  let drafts = parseLines(lines.map((line) => line.text), 'photo');
  if (!drafts.some(draft => draft.topic !== 'unknown')) {
    // 第二次识别失败时仍可核对和修改首次转写，绝不自动发送到 AI 服务。
    const retry = await retrySmallChinese(photo).catch(() => []);
    const candidates = parseLines(retry.map(line => line.text), 'photo');
    if (candidates.some(draft => draft.topic !== 'unknown') || !drafts.length) {
      drafts = candidates;
      for (const draft of drafts) draft.warnings.push('图片较小，部分字词和符号可能有误。请对照原图核对条件。');
    }
  }
  if (!drafts.length && !lines.length) {
    return parseError(422, 'NO_TEXT_FOUND', '照片中没有识别到文字，请拍清楚题目后再试。');
  }
  if (drafts.length === 0) {
    return parseError(422, 'UNREADABLE_PHOTO', '没有识别出题目，请拍清楚题目后再试。');
  }
  return ok(drafts);
}

