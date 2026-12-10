// Player bots, PR 3, over a real game server (free port, throwaway database, BOT_STEP_MS fast): bots walk in town once the
// owner switches them on; a normal player sees them exactly like players (no `sn`, nothing that says bot anywhere in what
// it receives, the same snapshot keys), counted in "ในแมพนี้" and the CH window; a viewer with the `bots` tool gets the
// staff lines; the /admin card shows real players and bots apart; "ปิดบอททั้งหมดทันที" takes every bot away.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-town-test-'));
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
  env: { ...process.env, PORT: String(PORT), DB_FILE, BOT_STEP_MS: '100' },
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

function joinWorld(token: string, characterId: number) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`);
  const msgs: any[] = [];
  const raw: string[] = [];
  const ready = new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
    ws.onmessage = (e) => {
      raw.push(String(e.data));
      const m = JSON.parse(String(e.data));
      msgs.push(m);
      if (m.t === 'snap') {
        clearTimeout(t);
        res();
      }
    };
  });
  const act = (o: object) => ws.send(JSON.stringify({ t: 'act', ...o }));
  const snap = () => msgs.filter((m) => m.t === 'snap').at(-1);
  const you = () => msgs.find((m) => m.t === 'welcome')?.you as number;
  return { ws, msgs, raw, ready, act, snap, you };
}

async function account(user: string, name: string) {
  const tok = (await api('POST', '/register', { username: user, password: 'secret123' })).data.token as string;
  await api('POST', '/characters', { name, classId: 'sword' }, tok);
  const chars = (await api('GET', '/characters', undefined, tok)).data as { id: number; name: string }[];
  return { tok, char: chars.find((c) => c.name === name)!.id };
}

/** Waits until `f` is true (checked every 100 ms), up to `ms`. */
async function until(f: () => boolean, ms = 8000): Promise<boolean> {
  for (let t = 0; t < ms; t += 100) {
    if (f()) return true;
    await sleep(100);
  }
  return f();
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
  const owner = await account('owner1', 'Boss');
  const plain = await account('plain1', 'Plainy');
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'owner1', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli.status === 0, 'owner1 is owner');

  // ---- the switch off (the code's value): a player alone in town sees nobody
  const P = joinWorld(plain.tok, plain.char);
  await P.ready;
  await sleep(500);
  ok(P.snap().here === 1 && P.snap().players.length === 1, 'switch off: alone in town (here 1)');

  // ---- the owner adds names and switches bots on, full hour graph
  const gen = await api('POST', '/admin/bots/roster/generate', { n: 15 }, owner.tok);
  ok(gen.status === 200 && gen.data.added === 15, 'roster of 15 names');
  const cfg = { ...gen.data.config, on: true, hours: Array(24).fill(100), perChTown: 6 };
  ok((await api('POST', '/admin/bots/config', { config: cfg }, owner.tok)).status === 200, 'switch on');

  // ---- the player now sees bots, exactly like players
  ok(await until(() => P.snap().players.length >= 4), `bots appear around the player (${P.snap().players.length - 1} others)`);
  const s = P.snap();
  const others = s.players.filter((p: any) => p.id !== P.you());
  ok(s.here === s.players.length || s.here >= others.length + 1, `"ในแมพนี้" counts them (here ${s.here})`);
  const allowed = new Set(['id', 'x', 'z', 'fx', 'fz', 'mv', 'alive', 'hp', 'dash', 'bf', 'bs', 'gd', 'pg', 'name', 'cls', 'lv', 'maxHp', 'aura', 'orbs', 'cos', 'mnt', 'toad', 'psv', 'wpn', 'arm', 'lk']);
  ok(P.msgs.filter((m) => m.t === 'snap').every((m) => m.players.every((p: any) => Object.keys(p).every((k) => allowed.has(k)))), 'a normal player never gets `sn` or any other extra field');
  const me = s.players.find((p: any) => p.id === P.you());
  const sameCore = ['id', 'x', 'z', 'fx', 'fz', 'mv', 'alive', 'hp', 'dash'];
  ok(others.every((p: any) => sameCore.every((k) => k in p) && sameCore.every((k) => k in me)), 'bots carry the same fields as a real player');
  ok(others.every((p: any) => typeof p.name === 'string' && p.cls && p.lv >= 1 && p.maxHp > 0 && p.wpn), 'each comes with a look: name, class, level, max HP, weapon');
  const ids = s.players.map((p: any) => p.id);
  ok(ids.every((id: number, i: number) => i === 0 || id > ids[i - 1]), 'players listed in id order (bots mixed in, nothing at the end)');
  ok(!P.raw.some((t) => /bot|บอท/i.test(t)), 'nothing the player received says bot');

  // ---- the CH window counts real players + bots
  P.act({ a: 'chList' });
  await until(() => P.msgs.some((m) => m.t === 'channels'));
  const view = P.msgs.filter((m) => m.t === 'channels').at(-1)?.view;
  const row = view?.list.find((r: any) => r.ch === view.ch);
  ok(row && row.n === s.here && row.n <= 20, `CH window row = real + bots (${row?.n}, here ${s.here})`);

  // ---- the owner (bots tool) sees the staff lines
  const O = joinWorld(owner.tok, owner.char);
  await O.ready;
  ok(await until(() => (O.snap()?.players ?? []).some((p: any) => p.sn === 'BOT')), 'the owner sees "BOT" under bots');
  ok(O.snap().players.filter((p: any) => p.sn).every((p: any) => p.sn === 'BOT' && p.id !== O.you()), 'only on bots, never on real players');
  ok(O.snap().players.find((p: any) => p.id === P.you() || p.name === 'Plainy')?.sn === undefined, 'the real player has no line');
  ok(typeof O.snap().online === 'number' && /^บอท \d+$/.test(O.snap().sn ?? ''), `the owner’s whole-server count has its bot line (${O.snap().sn})`);
  ok(O.snap().online === 2, 'the whole-server count is still real players only (2)');
  ok(!P.raw.some((t) => /bot|บอท/i.test(t)), 'the player still received nothing that says bot');

  // ---- /admin: real players and bots apart
  const st = await api('GET', '/admin/bots', undefined, owner.tok);
  ok(st.data.live.online > 0 && st.data.live.real === 2, `live: ${st.data.live.online} bots, 2 real players`);
  ok(st.data.live.maps.some((m: any) => m.id === 'nexus_city' && m.real >= 1 && m.bots > 0 && m.shown === m.bots), 'per CH: real and bots columns, bots shown where real players are');
  ok(st.data.roster.filter((b: any) => b.lastPlayed).length >= st.data.live.online, 'bots that came online have last_played (removing them now only retires)');
  const online = await api('GET', '/admin/online', undefined, owner.tok);
  ok(online.data.players.length === 2 && online.data.zones.every((z: any) => z.count <= 2), '/admin online: real players only');

  // ---- emergency stop: every bot gone at once
  ok((await api('POST', '/admin/bots/stop', { mode: 'now' }, owner.tok)).data.live.online === 0, 'stop now → no bot online');
  ok(await until(() => P.snap().players.length === 2 && P.snap().here === 2), 'the player sees only the real players again');

  P.ws.close();
  O.ws.close();
}

try {
  await run();
} finally {
  server.kill();
  await new Promise((r) => server.once('exit', r));
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may hold the file */ }
}
finish('bots-town-server');
