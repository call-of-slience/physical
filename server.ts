import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { handleParse, parseError } from './backend/parse.ts';
import type { ProblemDraft } from './shared/contracts.ts';
import { solveProblem } from './solver/src/solve.ts';

const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/app.css', 'text/css; charset=utf-8'],
  ['/manifest.webmanifest', 'application/manifest+json'],
  ['/sw.js', 'text/javascript; charset=utf-8'],
  ['/icon-192.svg', 'image/svg+xml'],
  ['/icon-512.svg', 'image/svg+xml'],
]);

const port = Number(process.env.PORT ?? 4174);
const host = process.env.HOST ?? '127.0.0.1';
const server = createServer(async (incoming, outgoing) => {
  let response: Response;
  try {
    const url = new URL(incoming.url ?? '/', 'http://localhost');
    const method = incoming.method ?? 'GET';
    const aiParse = url.pathname === '/api/parse/ai';
    if (aiParse || url.pathname === '/api/parse' || url.pathname === '/api/solve') {
      if (method !== 'POST') {
        response = parseError(405, 'METHOD_NOT_ALLOWED', '请使用 POST 请求。');
      } else if (aiParse && incoming.headers['sec-fetch-site'] === 'cross-site') {
        response = parseError(403, 'CROSS_SITE_REQUEST', '请从物理随手解页面发起 AI 识题。');
      } else if (aiParse || url.pathname === '/api/parse') {
        const request = new Request(url, {
          method,
          headers: incoming.headers as Record<string, string>,
          body: Readable.toWeb(incoming),
          duplex: 'half',
        } as RequestInit);
        response = await handleParse(request, aiParse ? 'ai' : 'local');
      } else {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 64 * 1024) break;
          chunks.push(chunk);
        }
        if (size > 64 * 1024) {
          incoming.resume();
          response = parseError(413, 'PAYLOAD_TOO_LARGE', '题目草稿过大。');
        } else {
          let draft: ProblemDraft | undefined;
          try {
            draft = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            // The solver is only called for valid JSON.
          }
          if (draft === undefined) {
            response = parseError(400, 'INVALID_JSON', '请求体不是有效的 JSON。');
          } else {
            const solved = solveProblem(draft);
            response = Response.json(solved, { status: solved.ok ? 200 : 422 });
          }
        }
      }
    } else {
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      const type = assets.get(path);
      if ((method === 'GET' || method === 'HEAD') && type) {
        const body = await readFile(new URL(`./web/dist${path}`, import.meta.url));
        response = new Response(method === 'HEAD' ? null : body, {
          headers: { 'content-type': type, 'cache-control': 'no-cache' },
        });
      } else {
        response = new Response('Not found', { status: 404 });
      }
    }
  } catch (error) {
    console.error(error);
    response = parseError(500, 'INTERNAL_ERROR', '请求处理失败，请重试。');
  }
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
});

server.listen(port, host, () => console.log(`Physical: http://${host}:${port}`));
