// The crystal market and the two crystal pools (docs/systems/crystal-economy.md): the /admin settings, and on a real
// server: closed / guest / level / distance refusals, listing, partial and full buys, tax, claim box, cancel,
// time up, the cash shop spending bound crystals first, redeem and /admin gives into the right pool.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Db } from '../server/db';
import { CrystalMarket } from '../server/crystal-market';
import { ZONES } from '../src/shared/data/zones';
import { Terrain } from '../src/shared/sim/terrain';
import { checkCrystalMarket, codeCrystalMarket, crystalTax } from '../src/shared/crystalMarket';
import { ok, finish } from './check';

// ------------------------------------------------------------ pure rules
{
  const c = codeCrystalMarket();
  ok(!c.on && c.taxPct === 15 && c.priceMin === 1 && c.priceMax === 100_000 && c.minLot === 10 && c.slots === 10 && c.hours === 48 && c.minLevel === 20, 'code values as the owner chose, closed at first');
  const good = checkCrystalMarket({ on: true, taxPct: 20, priceMax: 100_000 }, true);
  ok('tuning' in good && JSON.stringify(good.tuning) === '{"on":true,"taxPct":20}', 'only what differs from the code is kept');
  ok('error' in checkCrystalMarket({ taxPct: 51 }, true), 'tax above 50 refused');
  ok('error' in checkCrystalMarket({ priceMin: 500, priceMax: 100 }, true), 'min above max refused');
  ok('error' in checkCrystalMarket({ nope: 1 }, true), 'unknown field refused');
  const loose = checkCrystalMarket({ taxPct: 999, slots: 3 }, false);
  ok('tuning' in loose && JSON.stringify(loose.tuning) === '{"slots":3}', 'a bad stored value is dropped on read');
  ok(crystalTax(6, 15) === 0 && crystalTax(50_000, 15) === 7500 && crystalTax(99, 15) === 14, 'tax rounds down');
}

// ------------------------------------------------------------ database: pools and expiry
{
  const dir = mkdtempSync(join(tmpdir(), 'multiverse-test-'));
  const db = new Db(join(dir, 'pool.db'));
  const raw = new DatabaseSync(join(dir, 'pool.db'));
  raw.prepare("INSERT INTO accounts (username, pass_hash, created_at) VALUES ('p', 'x', 0)").run();
  const id = Number((raw.prepare("SELECT id FROM accounts WHERE username = 'p'").get() as { id: number }).id);
  db.setCrystals(id, 100);
  ok(db.crystalsBoundAdd(id, 30) === 30 && db.crystalsBound(id) === 30 && db.crystals(id) === 100, 'two pools');
  ok(db.crystalsSpend(id, 20) && db.crystalsBound(id) === 10 && db.crystals(id) === 100, 'the shop spends bound first');
  ok(db.crystalsSpend(id, 25) && db.crystalsBound(id) === 0 && db.crystals(id) === 85, 'then the sellable ones');
  ok(!db.crystalsSpend(id, 86) && db.crystals(id) === 85, 'not more than both together');
  db.crystalsBoundAdd(id, 50);
  ok(!db.crystalsTakeSellable(id, 86) && db.crystalsTakeSellable(id, 85) && db.crystals(id) === 0 && db.crystalsBound(id) === 50, 'bound crystals can never be listed');
  ok(db.crystalsBoundAdd(id, -51) === null && db.crystalsBound(id) === 50, 'bound never below 0');
  // A listing whose time is up gives the rest back.
  let now = 1000;
  const m = new CrystalMarket(db, () => now);
  db.crystalListingInsert({ sellerAccount: id, sellerName: 'P', qty: 40, unit: 5, at: now, expiresAt: now + 10 });
  ok(m.expire().length === 0, 'nothing due yet');
  now += 10;
  const ended = m.expire();
  ok(ended.length === 1 && ended[0].qty === 40 && db.crystals(id) === 40 && m.expire().length === 0, 'time up: the crystals come back once');
  raw.close();
}

// ------------------------------------------------------------ the real server

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'multiverse-test-'));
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
const terrain = new Terrain(ZONES.nexus_city);
const npc = terrain.npcPos.crystal!;
let server: ChildProcess;
const startServer = () => spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_FILE }, stdio: ['ignore', 'ignore', 'inherit'],
});

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}

async function up(): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fetch(`${BASE}/api/me`);
      return;
    } catch {
      if (i > 100) throw new Error('test server did not start');
      await sleep(100);
    }
  }
}

function joinWorld(token: string, characterId: number) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`);
  const msgs: any[] = [];
  const ready = new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('join timed out')), 10_000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token, characterId }));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      msgs.push(m);
      if (m.t === 'snap') {
        clearTimeout(t);
        res();
      }
    };
  });
  let req = 0;
  const wait = async (t: string, r: number): Promise<any> => {
    for (let i = 0; i < 60; i++) {
      const m = msgs.find((x) => x.t === t && x.req === r);
      if (m) return m;
      await sleep(40);
    }
    return { ok: false, msg: 'no answer' };
  };
  /** One crystal market call, paced past the 300 ms limit. */
  const cmk = async (call: unknown, pace = true) => {
    if (pace) await sleep(320);
    const r = ++req;
    ws.send(JSON.stringify({ t: 'act', a: 'cmk', req: r, call }));
    return wait('cmk', r);
  };
  const buy = async (id: string, price: number) => {
    await sleep(320);
    const r = ++req;
    ws.send(JSON.stringify({ t: 'act', a: 'cashBuy', req: r, id, qty: 1, price }));
    return wait('cashBuy', r);
  };
  const redeem = async (code: string) => {
    await sleep(1050);
    const r = ++req;
    ws.send(JSON.stringify({ t: 'act', a: 'redeem', req: r, code }));
    return wait('redeemRes', r);
  };
  const state = () => msgs.filter((m) => m.t === 'cashState').at(-1)?.state ?? msgs.find((m) => m.t === 'welcome')?.cashState;
  let seq = 0;
  const me = () => {
    const you = msgs.find((m) => m.t === 'welcome').you;
    return msgs.filter((m) => m.t === 'snap').at(-1).players.find((p: any) => p.id === you) as { x: number; z: number };
  };
  /** Walks there step by step, the way a browser reports its walk (the server checks the speed and the walls). */
  const walk = async (path: { x: number; z: number }[]) => {
    for (const pos of path) {
      ws.send(JSON.stringify({ t: 'input', pos, seq: ++seq, move: null, aim: pos, basic: false, skills: [], dash: false, potion: null }));
      await sleep(130);
    }
    await sleep(300);
  };
  const box = () => msgs.filter((m) => m.t === 'cmkBox').at(-1)?.n;
  return { ws, ready, cmk, buy, redeem, state, box, me, walk, msgs };
}

async function run(): Promise<void> {
  server = startServer();
  await up();
  const reg = async (user: string) => (await api('POST', '/register', { username: user, password: 'secret123' })).data.token as string;
  const ownerTok = await reg('cmkowner');
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'cmkowner', 'owner'], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
  ok(cli.status === 0, `cmkowner is owner (exit ${cli.status} ${cli.stderr})`);
  const tokS = await reg('cmkseller');
  const tokB = await reg('cmkbuyer');
  const make = async (tok: string, name: string) => {
    await api('POST', '/characters', { name, classId: 'sword' }, tok);
    return ((await api('GET', '/characters', undefined, tok)).data as { id: number; name: string }[]).find((c) => c.name === name)!.id;
  };
  const sellerChar = await make(tokS, 'Seller');
  const buyerChar = await make(tokB, 'Buyer');
  const lowChar = await make(tokB, 'Newbie');
  const guest = await api('POST', '/guest', { name: 'Gusto', classId: 'mage' });

  const db = new DatabaseSync(DB_FILE);
  const accId = (u: string) => (db.prepare('SELECT id FROM accounts WHERE username = ?').get(u) as { id: number }).id;
  const S = accId('cmkseller');
  const Bid = accId('cmkbuyer');
  const pools = (id: number) => {
    const r = db.prepare('SELECT crystals, crystals_bound FROM accounts WHERE id = ?').get(id) as { crystals: number; crystals_bound: number };
    return [Number(r.crystals), Number(r.crystals_bound)];
  };

  // Levels and gold (the characters are offline now).
  const set = (id: number, level: number, gold: number) => {
    const r = db.prepare('SELECT data FROM characters WHERE id = ?').get(id) as { data: string };
    const d = JSON.parse(r.data);
    Object.assign(d, { level, gold, zone: 'nexus_city' });
    db.prepare('UPDATE characters SET data = ? WHERE id = ?').run(JSON.stringify(d), id);
  };
  /** The way from `from` to beside the crystal merchant, in half-unit steps round whatever is solid. */
  const toMerchant = (from: { x: number; z: number }): { x: number; z: number }[] => {
    const G2 = 0.5;
    const at = (i: number, j: number) => ({ x: from.x + i * G2, z: from.z + j * G2 });
    const prev = new Map<string, string>([['0,0', '']]);
    const queue: [number, number][] = [[0, 0]];
    for (let q = 0; q < queue.length && q < 40_000; q++) {
      const [i, j] = queue[q];
      const here = at(i, j);
      if (Math.hypot(here.x - npc.x, here.z - npc.z) <= 2) {
        const path: { x: number; z: number }[] = [];
        for (let k = `${i},${j}`; k !== '0,0'; k = prev.get(k)!) {
          const [a, b] = k.split(',').map(Number);
          path.unshift(at(a, b));
        }
        return path;
      }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${i + di},${j + dj}`;
        const next = at(i + di, j + dj);
        if (prev.has(k) || terrain.isBlocked(next.x, next.z, 0.45)) continue;
        prev.set(k, `${i},${j}`);
        queue.push([i + di, j + dj]);
      }
    }
    throw new Error('no way to the crystal merchant');
  };
  const goldOf = (id: number) => Number(JSON.parse((db.prepare('SELECT data FROM characters WHERE id = ?').get(id) as { data: string }).data).gold);
  set(sellerChar, 25, 1000);
  set(buyerChar, 25, 100_000);
  set(lowChar, 19, 100_000);
  set(guest.data.character.id, 25, 100_000);
  db.prepare('UPDATE accounts SET crystals = 200, crystals_bound = 40 WHERE id = ?').run(S);

  let A = joinWorld(tokS, sellerChar);
  let B = joinWorld(tokB, buyerChar);
  const G = joinWorld(guest.data.token, guest.data.character.id);
  await Promise.all([A.ready, B.ready, G.ready]);
  await sleep(200);
  const spawnB = B.me();
  const wayB = toMerchant(spawnB);
  await Promise.all([A.walk(toMerchant(A.me())), B.walk(wayB), G.walk(toMerchant(G.me()))]);
  ok(A.state()?.crystals === 240 && A.state()?.bound === 40, `welcome: total and bound crystals (${A.state()?.crystals}/${A.state()?.bound})`);

  // ---- closed
  let r = await A.cmk({ op: 'list' });
  ok(r.ok && r.view.total === 0, `closed: can look (${r.msg ?? ''})`);
  r = await A.cmk({ op: 'sell', qty: 50, unit: 100 });
  ok(!r.ok && r.msg.includes('ยังไม่เปิด') && pools(S)[0] === 200, `closed: cannot list (${r.msg})`);

  // ---- the owner opens it in /admin (the balance tab)
  const bal = await api('GET', '/admin/balance', undefined, ownerTok);
  const tuning = { ...(bal.data.tuning ?? {}), crystalMarket: { on: true, slots: 2 } };
  const saved = await api('POST', '/admin/balance', { tuning }, ownerTok);
  ok(saved.status === 200, `owner opens the market (${saved.status} ${saved.data.error ?? ''})`);
  const audit = db.prepare("SELECT details FROM admin_audit WHERE details LIKE '%ตลาดคริสตัล%'").all();
  ok(audit.length >= 1, 'the change is in the audit log');

  // ---- refusals
  r = await G.cmk({ op: 'list' });
  ok(r.ok, 'a guest can look');
  r = await G.cmk({ op: 'sell', qty: 50, unit: 100 });
  ok(!r.ok && r.msg.includes('Guest'), `a guest cannot trade (${r.msg})`);
  r = await A.cmk({ op: 'sell', qty: 9, unit: 100 });
  ok(!r.ok, `below the smallest lot (${r.msg})`);
  r = await A.cmk({ op: 'sell', qty: 50, unit: 100_001 });
  ok(!r.ok, `price above the range (${r.msg})`);
  r = await A.cmk({ op: 'sell', qty: 50.5, unit: 100 });
  ok(!r.ok, 'a fraction refused');
  r = await A.cmk({ op: 'sell', qty: 201, unit: 100 });
  ok(!r.ok && r.msg.includes('ไม่พอ') && pools(S)[0] === 200 && pools(S)[1] === 40, `bound crystals cannot be sold (${r.msg})`);

  // ---- listing
  r = await A.cmk({ op: 'sell', qty: 100, unit: 500 });
  ok(r.ok && pools(S)[0] === 100 && pools(S)[1] === 40 && r.view.mine.length === 1, `listed: taken from the sellable pool (${r.msg})`);
  r = await A.cmk({ op: 'list' }, false);
  ok(!r.ok && r.msg.includes('เร็วเกินไป'), 'two calls at once: refused');
  r = await A.cmk({ op: 'sell', qty: 50, unit: 300 });
  ok(r.ok && r.view.rows[0].unit === 300 && r.view.rows[1].unit === 500, 'cheapest first');
  r = await A.cmk({ op: 'sell', qty: 10, unit: 300 });
  ok(!r.ok && r.msg.includes('สูงสุด 2') && pools(S)[0] === 50, `all slots used (${r.msg})`);

  const list = (await B.cmk({ op: 'list' })).view.rows as { id: number; unit: number; qty: number }[];
  const dear = list.find((x) => x.unit === 500)!;
  const cheap = list.find((x) => x.unit === 300)!;
  r = await A.cmk({ op: 'buy', id: dear.id, qty: 1, unit: 500 });
  ok(!r.ok && r.msg.includes('บัญชีตัวเอง'), 'cannot buy your own');
  r = await B.cmk({ op: 'buy', id: dear.id, qty: 10, unit: 499 });
  ok(!r.ok && r.msg.includes('ราคาเปลี่ยน'), 'a stale price refused');
  r = await B.cmk({ op: 'buy', id: dear.id, qty: 101, unit: 500 });
  ok(!r.ok, 'more than is left refused');
  r = await B.cmk({ op: 'buy', id: dear.id, qty: -5, unit: 500 });
  ok(!r.ok && pools(Bid)[0] === 0, 'a negative amount refused');

  // ---- part of a listing
  r = await B.cmk({ op: 'buy', id: dear.id, qty: 40, unit: 500 });
  await sleep(200);
  ok(r.ok && pools(Bid)[0] === 40 && goldOf(buyerChar) === 80_000, `bought part: crystals in, gold out and saved (${r.msg} ${goldOf(buyerChar)})`);
  ok(r.view.rows.find((x: any) => x.id === dear.id)?.qty === 60, '60 left on sale');
  ok(B.state()?.crystals === 40, 'the buyer gets the new balance');
  ok(A.box() === 1 && A.msgs.some((m) => m.t === 'marketNote' && m.text.includes('ขาย')), 'the seller hears of it');
  r = await B.cmk({ op: 'buy', id: dear.id, qty: 60, unit: 500 });
  ok(r.ok && !r.view.rows.some((x: any) => x.id === dear.id) && pools(Bid)[0] === 100, 'bought the rest: listing gone');
  r = await B.cmk({ op: 'buy', id: dear.id, qty: 1, unit: 500 });
  ok(!r.ok, 'a sold out listing cannot be bought');
  db.prepare('UPDATE crystal_listings SET unit_price = 100000, qty_left = 50 WHERE id = ?').run(cheap.id);
  r = await B.cmk({ op: 'buy', id: cheap.id, qty: 50, unit: 100_000 });
  ok(!r.ok && r.msg.includes('ทองไม่พอ') && goldOf(buyerChar) === 50_000, `not enough gold (${r.msg} ${goldOf(buyerChar)})`);
  db.prepare('UPDATE crystal_listings SET unit_price = 300 WHERE id = ?').run(cheap.id);

  // ---- claim: 20,000 and 30,000 less 15%
  r = await A.cmk({ op: 'list' });
  ok(r.view.box.length === 2 && r.view.box[0].tax === 3000 && r.view.box[1].tax === 4500, 'two sales wait with their tax');
  r = await A.cmk({ op: 'claim', id: r.view.box[0].id });
  await sleep(200);
  ok(r.ok && goldOf(sellerChar) === 18_000 && A.box() === 1, `claimed one (${goldOf(sellerChar)})`);
  r = await A.cmk({ op: 'claim', id: -1 });
  await sleep(200);
  ok(r.ok && goldOf(sellerChar) === 43_500 && A.box() === 0, `claimed the rest (${goldOf(sellerChar)})`);
  r = await A.cmk({ op: 'claim', id: -1 });
  ok(!r.ok && goldOf(sellerChar) === 43_500, 'nothing to claim twice');

  // ---- cancel
  r = await B.cmk({ op: 'cancel', id: cheap.id });
  ok(!r.ok && pools(Bid)[0] === 100, "cannot cancel another account's listing");
  r = await A.cmk({ op: 'cancel', id: cheap.id });
  ok(r.ok && pools(S)[0] === 100 && r.view.mine.length === 0, `cancelled: the crystals are back (${pools(S)[0]})`);
  r = await A.cmk({ op: 'cancel', id: cheap.id });
  ok(!r.ok && pools(S)[0] === 100, 'not twice');

  // ---- level
  const L = joinWorld(tokB, lowChar);
  await L.ready;
  await sleep(200);
  await L.walk(toMerchant(L.me()));
  r = await L.cmk({ op: 'sell', qty: 20, unit: 10 });
  ok(!r.ok && r.msg.includes('เลเวล 20'), `below level 20 (${r.msg})`);
  L.ws.close();

  // ---- the cash shop spends bound crystals first
  const cash = await api('GET', '/admin/cash-shop', undefined, ownerTok);
  await api('POST', '/admin/cash-shop', { cfg: { open: true, items: {}, packages: [] }, base: { cfg: cash.data.cfg, cosShop: cash.data.cosShop } }, ownerTok);
  let c = await A.buy('stone:enhance', 100);
  ok(c.ok && pools(S)[1] === 0 && pools(S)[0] === 40, `100 = 40 bound + 60 sellable (${c.msg} ${pools(S)})`);

  // ---- redeem codes and /admin gives
  const made = await api('POST', '/admin/redeem/create', { code: 'BOUNDGEM', settings: { reward: { crystals: 25, gold: 0, items: [] }, perAccount: true } }, ownerTok);
  ok(made.status === 200, `a redeem code is made (${made.status} ${made.data.error ?? ''})`);
  const used = await A.redeem('BOUNDGEM');
  ok(used.ok && pools(S)[1] === 25 && pools(S)[0] === 40, `redeem goes into the bound pool (${used.msg} ${pools(S)})`);
  const give = (delta: number, pool?: string) => api('POST', `/admin/accounts/${S}/crystals`, { delta, pool }, ownerTok);
  const before = pools(S);
  ok((await give(10)).status === 200 && pools(S)[1] === before[1] + 10 && pools(S)[0] === before[0], 'admin give: bound unless told otherwise');
  ok((await give(7, 'sell')).status === 200 && pools(S)[0] === before[0] + 7, 'admin give: sellable when asked');
  ok((await give(-1000, 'sell')).status === 400 && (await give(5, 'x')).status === 400, 'admin: too many to take / unknown pool refused');

  // ---- sold while away
  await A.cmk({ op: 'sell', qty: 10, unit: 50 });
  A.ws.close();
  await sleep(400);
  const away = (await B.cmk({ op: 'list' })).view.rows.find((x: any) => x.unit === 50)!;
  await B.cmk({ op: 'buy', id: away.id, qty: 10, unit: 50 });
  A = joinWorld(tokS, sellerChar);
  await A.ready;
  await sleep(3600);
  await A.walk(toMerchant(A.me()));
  ok(A.msgs.some((m) => m.t === 'marketNote' && m.text.includes('ระหว่างที่ไม่อยู่')) && A.box() === 1, 'joining: told what sold and the box count');

  // ---- too far from the merchant: walk back to where it first stood
  ok(Math.hypot(spawnB.x - npc.x, spawnB.z - npc.z) > 5, 'the spawn point is out of reach of the merchant');
  await B.walk([...wayB.slice(0, -1).reverse(), spawnB]);
  r = await B.cmk({ op: 'list' });
  ok(!r.ok && r.msg.includes('ใกล้พ่อค้าคริสตัล'), `far away: refused (${r.msg})`);
  A.ws.close();
  B.ws.close();
  G.ws.close();
  db.close();
}

try {
  await run();
} catch (e) {
  ok(false, String(e));
} finally {
  server!?.kill();
  await sleep(300);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the file for a moment.
  }
}
finish('crystal-market');
