// Admin mode on the real server (owner 2026-12-04, src/shared/adminMode.ts, docs/systems/accounts-and-admin.md):
//  - an account that is not owner / GM gets no `adm` in its welcome, and every admin call is refused: nothing changes,
//    nothing is audited, it can't hide or move itself;
//  - an owner hides: the other player no longer gets it (players list, `here`); the owner still sees itself;
//    the switches are remembered and audited;
//  - the role taken away mid-session: the next admin call turns everything off and the owner shows again;
//  - a GM can do all of it like an owner (owner 2026-12-05).
// Runs its own game server on a free port with a throwaway database.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-admmode-test-'));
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
  await api('POST', '/characters', { name, classId: 'sword' }, tok);
  const chars = (await api('GET', '/characters', undefined, tok)).data as { id: number }[];
  return { tok, id: chars[0]?.id, accountId: reg.data.account?.id as number | undefined };
}

function role(user: string, r: string): void {
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', user, r], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli.status === 0, `admin-role ${user} ${r} (exit ${cli.status} ${cli.stderr})`);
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
  const welcome = () => msgs.find((m) => m.t === 'welcome');
  const you = () => msgs.filter((m) => m.t === 'welcome' || m.t === 'zone').at(-1)?.you;
  const last = () => msgs.filter((m) => m.t === 'snap').at(-1);
  const sees = (id: number) => !!last()?.players.some((p: any) => p.id === id);
  const me = () => last()?.players.find((p: any) => p.id === you()) as { x: number; z: number; hp: number } | undefined;
  const admin = (op: Record<string, unknown>) => ws.send(JSON.stringify({ t: 'act', a: 'admin', ...op }));
  const adminMsgs = () => msgs.filter((m) => m.t === 'admin');
  const zone = () => msgs.filter((m) => m.t === 'welcome' || m.t === 'zone').at(-1)?.zone;
  return { ws, ready, welcome, you, last, sees, me, admin, adminMsgs, zone, msgs };
}

function auditCount(): number {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action LIKE 'admin%'").get() as { n: number }).n;
  } finally {
    db.close();
  }
}
function savedMode(): string | null {
  const db = new DatabaseSync(DB_FILE, { readOnly: true });
  try {
    return (db.prepare("SELECT value FROM settings WHERE key LIKE 'adminMode:%'").get() as { value: string } | undefined)?.value ?? null;
  } finally {
    db.close();
  }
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
  const pa = await account('plain1', 'Plainy');
  const oa = await account('owner1', 'Owna');
  role('owner1', 'owner');
  const P = joinWorld(pa.tok, pa.id);
  await P.ready;
  const O = joinWorld(oa.tok, oa.id);
  await O.ready;
  await sleep(600);

  ok(P.welcome()?.adm === undefined, 'a player gets no admin mode in its welcome');
  ok(!!O.welcome()?.adm && O.welcome().adm.god === false, 'an owner gets admin mode (all off) in its welcome');
  ok(O.sees(P.you()) && P.sees(O.you()), 'both see each other to start with');

  // ---------------------------------------------------------- a player can't use any of it
  const zone0 = P.zone();
  const at0 = P.me()!;
  const audit0 = auditCount();
  for (const op of [
    { op: 'set', god: true, invis: true, speed: 3 },
    { op: 'warp', zone: 'nexus_city', ch: 2 },
    { op: 'warpPt', x: at0.x + 20, z: at0.z + 20 },
    { op: 'warpTo', name: 'Owna' },
    { op: 'heal' }, { op: 'kill' }, { op: 'respawn' },
  ]) P.admin(op);
  await sleep(800);
  const refusals = P.adminMsgs();
  ok(refusals.length === 7 && refusals.every((m) => m.msg && !m.st.god && !m.st.invis && m.st.speed === 1), `every admin call from a player is refused (${refusals.length} answers)`);
  ok(O.sees(P.you()), 'the player is still seen by others (not hidden)');
  const at1 = P.me()!;
  ok(P.zone() === zone0 && Math.hypot(at1.x - at0.x, at1.z - at0.z) < 0.5, 'the player did not move or change map');
  ok(auditCount() === audit0 && savedMode() === null, 'nothing audited or saved for the player');

  // ---------------------------------------------------------- an owner hides
  O.admin({ op: 'set', invis: true, god: true, speed: 2 });
  await sleep(800);
  const st = O.adminMsgs().at(-1)?.st;
  ok(st?.invis === true && st?.god === true && st?.speed === 2, `the owner's switches are on (${JSON.stringify(st)})`);
  ok(!P.sees(O.you()), 'the player no longer gets the invisible owner');
  ok(P.last()?.here === 1, `the player's count leaves the owner out (${P.last()?.here})`);
  ok(O.sees(O.you()) && O.sees(P.you()), 'the owner still sees itself and the player');
  ok(auditCount() > audit0, 'the owner\'s change is audited');
  ok(JSON.parse(savedMode() ?? '{}').invis === true, 'the switches are remembered for the account');

  // ---------------------------------------------------------- the role taken away mid-session
  role('owner1', 'none');
  O.admin({ op: 'heal' });
  await sleep(800);
  const last = O.adminMsgs().at(-1);
  ok(!!last?.msg && !last.st.invis && !last.st.god && last.st.speed === 1, 'a revoked owner is refused and everything turns off');
  ok(P.sees(O.you()), 'the player sees the former owner again');

  // ---------------------------------------------------------- a GM has all of it too (owner 2026-12-05: GM = owner by default)
  const ga = await account('gm1', 'Gemmy');
  role('gm1', 'gm');
  const G = joinWorld(ga.tok, ga.id);
  await G.ready;
  ok(!!G.welcome()?.adm, 'a GM gets admin mode in its welcome');
  G.admin({ op: 'set', invis: true, god: true, speed: 3 });
  G.admin({ op: 'heal' });
  await sleep(800);
  const gst = G.adminMsgs().find((m) => m.st?.invis)?.st;
  ok(gst?.god === true && gst?.speed === 3, `a GM's switches are on (${JSON.stringify(gst)})`);
  ok(!G.adminMsgs().some((m) => m.msg === 'ไม่มีสิทธิ์ใช้โหมด admin'), 'a GM is never refused');
  ok(!P.sees(G.you()), 'the player no longer gets the invisible GM');
  P.ws.close();
  O.ws.close();
  G.ws.close();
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
finish('admin-mode-server');
