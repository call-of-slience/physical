// 本地中文 OCR：tesseract.js（WASM，worker 线程）+ sharp（照片解码与预处理）。
// 模型和引擎都随 npm ci 安装，识别过程不联网。
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorker, OEM, type Page, type Worker } from 'tesseract.js';
import sharp from 'sharp';

const require = createRequire(import.meta.url);

/** 一张照片允许的最大字节数和像素数，超出则拒绝，避免解码时占用过多内存。 */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_PIXELS = 40 * 1024 * 1024;

export type OcrErrorCode = 'OCR_UNAVAILABLE' | 'PHOTO_UNREADABLE';

export class OcrError extends Error {
  readonly code: OcrErrorCode;

  constructor(code: OcrErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = 'OcrError';
  }
}

export interface OcrTextLine {
  text: string;
  confidence: number;
}

let langDir: string | null = null;
let workerPromise: Promise<Worker> | null = null;

// 两个语言包位于不同的目录，而 tesseract.js 只接受一个 langPath，
// 所以首次识别时把两个 traineddata.gz 复制到一个临时目录。
function languageDirectory(): string {
  if (langDir) return langDir;
  try {
    const packs = ['chi_sim', 'eng'].map((code) => ({
      code,
      dir: (require(`@tesseract.js-data/${code}`) as { langPath: string }).langPath,
    }));
    const dir = mkdtempSync(join(tmpdir(), 'physical-recognition-ocr-'));
    for (const pack of packs) {
      copyFileSync(join(pack.dir, `${pack.code}.traineddata.gz`), join(dir, `${pack.code}.traineddata.gz`));
    }
    langDir = dir;
    return dir;
  } catch {
    throw new OcrError('OCR_UNAVAILABLE', 'OCR 语言模型不可用，请重新执行 npm ci。');
  }
}

function getWorker(): Promise<Worker> {
  workerPromise ??= createWorker('chi_sim+eng', OEM.LSTM_ONLY, {
    langPath: languageDirectory(),
    gzip: true,
    // 模型已随依赖安装，不读写缓存文件。
    cacheMethod: 'none',
    errorHandler: () => {},
  }).catch((error: unknown) => {
    workerPromise = null;
    throw new OcrError('OCR_UNAVAILABLE', 'OCR 引擎启动失败。', { cause: error });
  });
  return workerPromise;
}

/** 释放引擎和临时目录。识别结束或进程退出时调用。 */
export async function closeOcr(): Promise<void> {
  const pending = workerPromise;
  const dir = langDir;
  workerPromise = null;
  langDir = null;
  if (pending) await pending.then((worker) => worker.terminate()).catch(() => {});
  if (dir) rmSync(dir, { recursive: true, force: true });
}

/** 把照片整理成适合识别的灰度图：按 EXIF 方向摆正、转灰度、拉伸对比度。 */
export async function preparePhoto(bytes: Uint8Array): Promise<Buffer> {
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PHOTO_PIXELS });
    const meta = await image.metadata();
    if (!meta.width || !meta.height || meta.pages > 1) throw new Error('unsupported image');
    // 文字过小时识别率明显下降，因此把短边不足 1200 像素的图片放大到该尺寸，最多放大 2 倍。
    const scale = Math.min(2, Math.max(1, 1200 / Math.min(meta.width, meta.height)));
    return await image
      .rotate()
      .resize({ width: Math.round(meta.width * scale), height: Math.round(meta.height * scale) })
      .grayscale()
      .normalise()
      .sharpen({ sigma: 1 })
      .png()
      .toBuffer();
  } catch (error) {
    if (error instanceof OcrError) throw error;
    throw new OcrError('PHOTO_UNREADABLE', '无法读取这张照片，请换一张更清晰的照片重试。', { cause: error });
  }
}

/** 识别一张已预处理的照片，返回每一行文字及其置信度（0–100）。 */
export async function recognizeLines(prepared: Buffer): Promise<OcrTextLine[]> {
  const worker = await getWorker();
  let data: Page;
  try {
    ({ data } = await worker.recognize(prepared, {}, { text: true, blocks: true }));
  } catch (error) {
    await closeOcr();
    throw new OcrError('OCR_UNAVAILABLE', 'OCR 识别失败，请重试。', { cause: error });
  }
  const lines: OcrTextLine[] = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        // 中文行内的空格是 OCR 加入的分隔，不属于题目文字。
        const text = line.text.replace(/\s+/g, '');
        if (text) lines.push({ text, confidence: line.confidence });
      }
    }
  }
  return lines;
}
