// `npm run rig-editor`: the rig editor as a program on the owner's own computer (owner 2026-12-08,
// docs/plans/RIG_EDITOR_PLAN.md). A Vite dev server on this PC only (127.0.0.1), serving rig-editor.html, plus a tiny
// file API that reads and writes rig.json inside this repo. Not part of `npm run build` and never on the real server.
//
//   GET /rig-api/rigs/:id   the text of public/assets/sprites/player/<id>_rig/rig.json
//   PUT /rig-api/rigs/:id   writes it (must parse as a rig, else 400)
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseRig } from '../src/shared/rig/rigMath';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.RIG_EDITOR_PORT ?? 5180);
const BODY_MAX = 2 * 1024 * 1024;

const rigFile = (id: string) => join(ROOT, 'public/assets/sprites/player', `${id}_rig`, 'rig.json');

function reply(res: ServerResponse, code: number, body: string, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

/** Only this page may write: a request sent by another site in the same browser carries its own Origin. */
function sameSite(req: IncomingMessage): boolean {
  const o = req.headers.origin;
  return !o || o === `http://127.0.0.1:${PORT}` || o === `http://localhost:${PORT}`;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > BODY_MAX) {
        fail(new Error('too big'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
  });
}

async function rigApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const m = /^\/rig-api\/rigs\/([a-z0-9_]{1,32})$/.exec((req.url ?? '').split('?')[0]);
  if (!m) return reply(res, 404, 'no such rig api');
  const file = rigFile(m[1]);
  if (!existsSync(file)) return reply(res, 404, `no ${m[1]}_rig/rig.json`);
  if (req.method === 'GET') return reply(res, 200, readFileSync(file, 'utf8'), 'application/json; charset=utf-8');
  if (req.method !== 'PUT') return reply(res, 405, 'GET or PUT');
  if (!sameSite(req)) return reply(res, 403, 'other site');
  let text: string;
  try {
    text = await readBody(req);
    parseRig(JSON.parse(text));
  } catch (e) {
    return reply(res, 400, `not a rig: ${(e as Error).message}`);
  }
  writeFileSync(file, text, 'utf8');
  reply(res, 200, 'saved');
}

export default {
  root: ROOT,
  base: '/',
  // No CORS: only the page this server serves talks to the file API.
  server: { host: '127.0.0.1', port: PORT, strictPort: true, cors: false, open: '/rig-editor.html', watch: { ignored: ['**/art_templates/**', '**/server/data/**', '**/public/assets/sprites/**/rig.json'] } },
  plugins: [{
    name: 'rig-editor-files',
    configureServer(server: { middlewares: { use(fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void): void } }) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/' || req.url === '/index.html') {
          res.writeHead(302, { Location: '/rig-editor.html' });
          res.end();
          return;
        }
        if (!req.url?.startsWith('/rig-api/')) return next();
        rigApi(req, res).catch((e: Error) => reply(res, 500, e.message));
      });
    },
  }],
};
