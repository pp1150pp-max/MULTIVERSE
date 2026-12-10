// Player bots, PR 5, over a real game server (free port, throwaway database, BOT_STEP_MS fast): with only the forest
// wanting bots, they come into town and head out to it; a real player the owner warps into the forest sees them there,
// farming, exactly like players (no `sn`, no extra field, nothing that says bot in anything received); the /admin card
// shows them on the farm map with their state; the switch off takes them all away.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-farm-test-'));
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
async function until(f: () => boolean | Promise<boolean>, ms = 8000): Promise<boolean> {
  for (let t = 0; t < ms; t += 100) {
    if (await f()) return true;
    await sleep(100);
  }
  return await f();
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

  // ---- bots that suit the forest (Lv 3–9), and only the forest wants any
  for (let i = 0; i < 8; i++) {
    const r = await api('POST', '/admin/bots/roster/add', { name: `Forester${i}`, level: 3 + (i % 7), habit: 'farm' }, owner.tok);
    ok(r.status === 200, `roster add ${i}`) ;
  }
  const base = (await api('GET', '/admin/bots', undefined, owner.tok)).data;
  const maps = Object.fromEntries(base.maps.map((m: any) => [m.id, m.id === 'emerald_forest' ? 6 : 0]));
  const cfg = { ...base.config, on: true, hours: Array(24).fill(100), maps, perChFarm: 6 };
  ok((await api('POST', '/admin/bots/config', { config: cfg }, owner.tok)).status === 200, 'switch on, forest 6, the rest 0');

  // ---- the player comes in (town) and the owner warps them into the forest
  const P = joinWorld(plain.tok, plain.char);
  await P.ready;
  ok(await until(async () => (await api('GET', '/admin/bots', undefined, owner.tok)).data.live.bots.filter((b: any) => b.zone === 'emerald_forest').length >= 4, 60_000),
    'bots head out to the forest on their own (walking to the gate in view of the player)');
  const tp = await api('POST', `/admin/characters/${plain.char}/teleport`, { zone: 'emerald_forest' }, owner.tok);
  ok(tp.status === 200, `owner warps the player into the forest (${tp.status} ${tp.data?.error ?? ''})`);
  ok(await until(() => P.snap()?.zone === 'emerald_forest' || P.msgs.some((m) => m.t === 'zone' && m.zone === 'emerald_forest')), 'the player is in the forest');
  ok(await until(() => (P.snap()?.players ?? []).length >= 3, 15_000), `bots appear in the forest around the player (${(P.snap()?.players ?? []).length - 1} others)`);
  await sleep(3000);
  const s = P.snap();
  const others = s.players.filter((p: any) => p.id !== P.you());
  const allowed = new Set(['id', 'x', 'z', 'fx', 'fz', 'mv', 'alive', 'hp', 'dash', 'bf', 'bs', 'gd', 'pg', 'name', 'cls', 'lv', 'maxHp', 'aura', 'orbs', 'cos', 'mnt', 'toad', 'psv', 'wpn', 'arm', 'lk']);
  ok(P.msgs.filter((m) => m.t === 'snap').every((m) => m.players.every((p: any) => Object.keys(p).every((k) => allowed.has(k)))), 'a normal player never gets `sn` or any other extra field');
  ok(others.every((p: any) => typeof p.name === 'string' && p.cls && p.lv >= 1 && p.maxHp > 0 && p.wpn), 'each comes with a look like a player');
  ok(s.here === s.players.length || s.here > s.players.length, `"ในแมพนี้" counts them (here ${s.here})`);
  ok(!P.raw.some((t) => /bot|บอท/i.test(t)), 'nothing the player received says bot');

  // ---- /admin: the forest row, the farm state
  const st = (await api('GET', '/admin/bots', undefined, owner.tok)).data;
  ok(st.live.maps.some((m: any) => m.id === 'emerald_forest' && m.real === 1 && m.bots > 0 && m.shown === m.bots), 'card: the forest CH with 1 real player and its bots shown');
  ok(st.live.bots.some((b: any) => b.zone === 'emerald_forest' && (b.state === 'farm' || b.state === 'rest')), 'card: bots in the forest are farming (or resting)');

  // ---- the player's own world: no loot from anything they didn't kill, their EXP unchanged
  const me0 = P.msgs.filter((m) => m.t === 'snap' && m.me?.exp !== undefined).at(-1)?.me?.exp;
  await sleep(4000);
  const me1 = P.msgs.filter((m) => m.t === 'snap' && m.me?.exp !== undefined).at(-1)?.me?.exp;
  ok(me0 === undefined || me1 === undefined || me0 === me1, 'standing still among farming bots: no EXP comes to the player');

  // ---- switch off: all gone
  ok((await api('POST', '/admin/bots/config', { config: { ...cfg, on: false, drainMin: 0 } }, owner.tok)).status === 200, 'switch off');
  ok(await until(() => P.snap().players.length === 1), 'the player is alone again');
  P.ws.close();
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
finish('bots-farm-server');
