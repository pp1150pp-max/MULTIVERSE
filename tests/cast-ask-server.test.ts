// Asking for a skill cast (bug 2026-12-02, docs/systems/world-and-ui.md "หยุดตอนโจมตี"): the browser sends a skill key in
// the one input message it predicted the cast for (OnlineBackend.askCasts). Messages are read as they come, but the
// server's tick uses them later, so the key must not be wiped by a message without it that lands before that tick.
// Runs its own game server on a free port with a throwaway database.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { DatabaseSync } from 'node:sqlite';
import { finish, ok } from './check';
import { oldSkills } from './skills';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-castask-test-'));
const DB_FILE = join(dir, 'test.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PORT = await new Promise<number>((res, rej) => {
  const s = createServer();
  s.once('error', rej);
  s.listen(0, () => {
    const port = (s.address() as { port: number }).port;
    s.close(() => res(port));
  });
});
const BASE = `http://localhost:${PORT}`;
const server: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_FILE },
  stdio: ['ignore', 'ignore', 'inherit'],
});

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}

async function account(user: string, name: string) {
  const reg = await api('POST', '/register', { username: user, password: 'secret123' });
  const tok = reg.data.token as string;
  await api('POST', '/characters', { name, classId: 'mage' }, tok);
  const chars = (await api('GET', '/characters', undefined, tok)).data as { id: number }[];
  return { tok, id: chars[0]?.id };
}

function joinWorld(token: string, characterId: number) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`);
  const msgs: any[] = [];
  const ready = new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
    ws.on('open', () => ws.send(JSON.stringify({ t: 'join', token, characterId })));
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      msgs.push(m);
      if (m.t === 'snap') {
        clearTimeout(t);
        res();
      }
    });
  });
  const me = () => msgs.filter((m) => m.t === 'snap' && m.me).at(-1)?.me;
  const zone = () => msgs.filter((m) => m.t === 'welcome' || m.t === 'zone').at(-1)?.zone;
  let seq = 0;
  const input = (skills: string[], ask?: { stop: string[] }, dash = false) =>
    ws.send(JSON.stringify({ t: 'input', seq: ++seq, epoch: me()?.epoch, move: null, aim: { x: 10, z: 0 }, basic: false, skills, dash, potion: null, ...(ask ? { ask: true, stop: ask.stop } : {}) }));
  return { ws, ready, me, zone, input };
}

async function run(): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fetch(`${BASE}/api/me`);
      break;
    } catch {
      if (i > 100) throw new Error('test server did not start');
      await sleep(100);
    }
  }
  const reg = await api('POST', '/register', { username: 'castask1', password: 'secret123' });
  const tok = reg.data.token as string;
  await api('POST', '/characters', { name: 'Casta', classId: 'mage' }, tok);
  const charId = ((await api('GET', '/characters', undefined, tok)).data as { id: number }[])[0].id;
  // A level 10 mage with Fireball on Q, sent to a farm map by an owner (no casting in town).
  {
    const db = new DatabaseSync(DB_FILE);
    const row = db.prepare('SELECT data FROM characters WHERE id = ?').get(charId) as { data: string };
    const data = { ...JSON.parse(row.data), level: 10, skills: oldSkills('mage', 1) };
    db.prepare('UPDATE characters SET data = ? WHERE id = ?').run(JSON.stringify(data), charId);
    db.close();
  }
  const own = await api('POST', '/register', { username: 'castowner', password: 'secret123' });
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'castowner', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli.status === 0, 'castowner is owner');
  const C = joinWorld(tok, charId);
  await C.ready;
  await api('POST', `/admin/characters/${charId}/teleport`, { zone: 'emerald_forest' }, own.data.token as string);
  await sleep(800);
  ok(C.zone() === 'emerald_forest', `on the farm map (${C.zone()})`);
  ok(!(C.me()?.cd?.fireball > 0), 'Fireball ready to start with');

  // The browser asks for a cast in one message only (OnlineBackend.askCasts); the next ones, landing before the server's
  // tick, have no key. The server keeps the ask until its tick casts it (bug 2026-12-02: the second message wiped it).
  let cast = 0;
  for (let i = 0; i < 5 && !cast; i++) {
    C.input(['q'], { stop: ['q'] });
    C.input([], { stop: [] });
    C.input([], { stop: [] });
    await sleep(400);
    if (C.me()?.cd?.fireball > 0) cast = i + 1;
  }
  ok(cast === 1, `an ask followed at once by messages without it still casts, the first time (try ${cast})`);

  // Asked a little before the cooldown is up (castEarly, code 0.2 s): the server keeps it and casts once it's up.
  let left = C.me()?.cd?.fireball ?? 0;
  for (let i = 0; i < 200 && !(left > 0.08 && left < 0.16); i++) {
    await sleep(10);
    left = C.me()?.cd?.fireball ?? 0;
  }
  ok(left > 0.08 && left < 0.16, `caught the cooldown just before it's up (${left.toFixed(3)} s)`);
  C.input(['q'], { stop: ['q'] });
  for (let i = 0; i < 5; i++) {
    await sleep(34);
    C.input([], { stop: [] });
  }
  await sleep(300);
  ok(C.me()?.cd?.fireball > 1.5, `an early ask is cast when the cooldown is up (cd now ${C.me()?.cd?.fireball})`);

  // Asked far too early (the cooldown not up within the wait): dropped, not cast later by itself.
  await sleep(300);
  C.input(['q'], { stop: ['q'] });
  await sleep(1500);
  const before = C.me()?.cd?.fireball ?? 0;
  await sleep(1200);
  ok(before > 0 && (C.me()?.cd?.fireball ?? 0) <= 0, `an ask long before the cooldown is up is dropped (cd ${before.toFixed(2)} → ${(C.me()?.cd?.fireball ?? 0).toFixed(2)})`);

  // An ask with a stop and a dash in the same message (only a modified browser sends that): the dash wins, the stop never
  // starts, so the ask is dropped instead of casting afterwards with no stop at all.
  C.input(['q'], { stop: ['q'] }, true);
  for (let i = 0; i < 6; i++) {
    await sleep(34);
    C.input([], { stop: [] });
  }
  await sleep(300);
  ok((C.me()?.cd?.fireball ?? 0) <= 0, `an ask whose stop a dash cut off is not cast (cd ${C.me()?.cd?.fireball})`);

  // The key held in every message (an older browser, or while the server moves us) still casts once per cooldown.
  await sleep(4000);
  const cd0 = C.me()?.cd?.fireball ?? 0;
  ok(cd0 <= 0, `Fireball back before the held-key check (${cd0})`);
  for (let i = 0; i < 6; i++) {
    C.input(['q']);
    await sleep(34);
  }
  await sleep(200);
  ok(C.me()?.cd?.fireball > 0, 'a held key casts too');
  C.ws.close();
}

try {
  await run();
} catch (e) {
  ok(false, `test crashed: ${(e as Error).stack}`);
} finally {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((r) => server.once('exit', r));
  }
  rmSync(dir, { recursive: true, force: true });
}
finish('cast-ask-server');
