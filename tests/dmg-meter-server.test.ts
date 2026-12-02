// The damage meter on the real server (owner 2026-12-02, docs/systems/dmg-meter.md): with the code's default (staff only),
// a staff account that opens the window gets its numbers in its own snapshot (only on a change, about once a second);
// a plain player who asks gets nothing, ever; closing stops it. Runs its own game server on a free port with a throwaway database.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { finish, ok } from './check';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-dmeter-test-'));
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
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  /** Every snapshot field `dm` this connection got, and any `dm` anywhere in its messages. */
  const dms = () => msgs.filter((m) => m.t === 'snap' && m.me?.dm).map((m) => m.me.dm);
  const anyDm = () => msgs.some((m) => JSON.stringify(m).includes('"dm":'));
  const welcome = () => msgs.find((m) => m.t === 'welcome');
  return { ws, ready, send, dms, anyDm, welcome };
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
  const staff = await account('dmstaff', 'Meterowner');
  const plain = await account('dmplain', 'Plainplayer');
  const db = new DatabaseSync(DB_FILE);
  db.prepare("UPDATE accounts SET admin_role = 'owner' WHERE username = 'dmstaff'").run();
  db.close();

  const S = joinWorld(staff.tok, staff.id);
  const P = joinWorld(plain.tok, plain.id);
  await Promise.all([S.ready, P.ready]);
  ok(S.welcome()?.dmStaff === true && !P.welcome()?.dmStaff, 'welcome says the staff account has the meter tool, the plain one not');

  S.send({ t: 'act', a: 'dmeter', op: 'open' });
  P.send({ t: 'act', a: 'dmeter', op: 'open' });
  P.send({ t: 'act', a: 'dmeter', op: 'bogus' });
  await sleep(1500);
  const got = S.dms();
  ok(got.length >= 1 && Array.isArray(got[0].a?.rows) && Array.isArray(got[0].f?.rows), 'staff (code default: staff only) opening the meter gets its numbers in its own snapshot');
  ok(got.length <= 2, `only when it changed, about once a second: not every snapshot (${got.length})`);
  ok(!P.anyDm(), 'a non-staff player asking for it is refused: no meter numbers are ever sent to them');
  S.send({ t: 'act', a: 'dmeter', op: 'close' });
  S.send({ t: 'act', a: 'dmeter', op: 'reset' });
  await sleep(300);
  const n = S.dms().length;
  await sleep(1500);
  ok(S.dms().length === n, 'closed: nothing more is sent (a reset while closed sends nothing either)');
  S.ws.close();
  P.ws.close();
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
finish('dmg-meter-server');
