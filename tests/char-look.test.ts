// The modular character's look (docs/systems/modular-char.md) against a real game server on a free port with a
// throwaway database: checked on both creation endpoints, saved and read back, the one-time dressing of an old
// character, and everyone seeing it in the snapshot.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { cleanLook, defaultLook, randomLook } from '../src/shared/data/charLook';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}

const PORT = await freePort();
const BASE = `http://localhost:${PORT}`;
const server: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_FILE },
  stdio: ['ignore', 'ignore', 'inherit'],
});

async function stopServer(): Promise<void> {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((r) => server.once('exit', r));
  }
  rmSync(dir, { recursive: true, force: true });
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}

/** Joins with a character and resolves with the first snapshot. */
function firstSnap(token: string, characterId: number): Promise<any> {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`);
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.t !== 'snap') return;
      clearTimeout(t);
      ws.close();
      res(m);
    };
  });
}

async function run(): Promise<void> {
  // ---------------------------------------------------------- the lists alone
  const look = { g: 'w', hair: 'l3', hc: 6, tone: 't4', eyes: 'e2', ec: 3, mouth: 'm2' };
  ok(JSON.stringify(cleanLook(look)) === JSON.stringify(look), 'a good look is kept as it is');
  ok(cleanLook({ ...look, hair: 'zz' }) === null, 'unknown hair refused');
  ok(cleanLook({ ...look, hc: 99 }) === null, 'hair colour out of the palette refused');
  ok(cleanLook({ ...look, ec: 1.5 }) === null, 'eye colour must be a whole index');
  ok(cleanLook({ ...look, g: 'x' }) === null, 'unknown gender refused');
  ok(cleanLook({ ...look, tone: 't9' }) === null, 'unknown skin tone refused');
  ok(cleanLook(defaultLook('w')) !== null && cleanLook(randomLook()) !== null, 'default and random looks are valid');

  for (let i = 0; ; i++) {
    try {
      await fetch(`${BASE}/api/me`);
      break;
    } catch {
      if (i > 100) throw new Error('test server did not start');
      await sleep(100);
    }
  }

  // ---------------------------------------------------------- guest creation
  ok((await api('POST', '/guest', { name: 'ผิดหน้าตา', classId: 'sword', look: { ...look, hair: 'zz' } })).status === 400, 'guest: bad look refused');
  const g = await api('POST', '/guest', { name: 'หน้าตาGuest', classId: 'mage', look });
  ok(g.status === 201 && g.data.character?.look?.hair === 'l3', `guest: made with its look (${g.status})`);
  const gl = await api('GET', '/characters', undefined, g.data.token);
  ok(gl.data[0]?.look?.tone === 't4', 'guest: the look is in the character list');

  // ---------------------------------------------------------- account creation
  const reg = await api('POST', '/register', { username: 'looktester', password: 'secret123' });
  const tok: string = reg.data.token;
  ok((await api('POST', '/characters', { name: 'ผิดอีกตัว', classId: 'sword', look: { ...look, mouth: 'm99' } }, tok)).status === 400, 'account: bad look refused');
  const made = await api('POST', '/characters', { name: 'มีหน้าตา', classId: 'sword', look }, tok);
  ok(made.status === 201 && made.data.look?.g === 'w', `account: made with its look (${made.status})`);
  const old = await api('POST', '/characters', { name: 'ตัวเก่า', classId: 'gunslinger' }, tok);
  ok(old.status === 201 && !old.data.look, 'account: no look sent = made without one (an old browser)');

  // ---------------------------------------------------------- dressing an old character, once
  const dressLook = { ...defaultLook('m'), hair: 's4', hc: 2 };
  ok((await api('POST', `/characters/${old.data.id}/look`, { look: { ...dressLook, eyes: 'nope' } }, tok)).status === 400, 'dress: bad look refused');
  ok((await api('POST', `/characters/${old.data.id}/look`, { look: dressLook }, g.data.token)).status === 409, "dress: another account's character refused");
  const dressed = await api('POST', `/characters/${old.data.id}/look`, { look: dressLook }, tok);
  ok(dressed.status === 200 && dressed.data.look?.hair === 's4', `dress: the old character gets its look (${dressed.status})`);
  ok((await api('POST', `/characters/${old.data.id}/look`, { look: defaultLook('w') }, tok)).status === 409, 'dress: only once');
  ok((await api('POST', `/characters/${made.data.id}/look`, { look: dressLook }, tok)).status === 409, 'dress: not over a look chosen at creation');

  // ---------------------------------------------------------- in the world: saved, and sent to everyone
  const snap = await firstSnap(tok, made.data.id);
  const meSnap = snap.players?.find((p: any) => p.name === 'มีหน้าตา');
  ok(meSnap?.lk?.hair === 'l3' && meSnap?.lk?.hc === 6, 'the snapshot carries the look');
  await sleep(500);
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  const row = db.prepare('SELECT data FROM characters WHERE id = ?').get(made.data.id) as { data: string };
  ok(JSON.parse(row.data).look?.mouth === 'm2', 'the look stays in the save after playing');
  db.close();
}

try {
  await run();
} catch (e) {
  ok(false, `threw: ${(e as Error).message}`);
} finally {
  await stopServer();
}
finish('char-look');
