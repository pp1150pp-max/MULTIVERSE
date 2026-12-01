// The crystal market (an exchange with buy and sell orders) and the two crystal pools (docs/systems/crystal-economy.md):
// the /admin settings and chart numbers; matching, escrow, tax, claim box, cancel and time up straight on the server
// class; and on a real server the wiring: refusals, notes, the claim box count, distance, the cash shop spending bound
// crystals first, redeem codes and /admin gives into the right pool.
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
import { checkCrystalMarket, codeCrystalMarket, crystalCandles, crystalTax } from '../src/shared/crystalMarket';
import { applyBalance } from '../src/shared/balance';
import type { MarketActor } from '../server/market';
import { ok, finish } from './check';

// ------------------------------------------------------------ pure rules
{
  const c = codeCrystalMarket();
  ok(!c.on && c.instant && c.chart && c.taxPct === 15 && c.priceMin === 1 && c.priceMax === 100_000 && c.minLot === 10 && c.slots === 10 && c.hours === 48 && c.depth === 5 && c.minLevel === 20, 'code values as the owner chose, closed at first');
  const good = checkCrystalMarket({ on: true, taxPct: 20, priceMax: 100_000 }, true);
  ok('tuning' in good && JSON.stringify(good.tuning) === '{"on":true,"taxPct":20}', 'only what differs from the code is kept');
  ok('error' in checkCrystalMarket({ taxPct: 51 }, true), 'tax above 50 refused');
  ok('error' in checkCrystalMarket({ priceMin: 500, priceMax: 100 }, true), 'min above max refused');
  ok('error' in checkCrystalMarket({ nope: 1 }, true), 'unknown field refused');
  ok('error' in checkCrystalMarket({ chart: 'yes' }, true) && 'error' in checkCrystalMarket({ depth: 21 }, true), 'a bad switch or depth refused');
  const loose = checkCrystalMarket({ taxPct: 999, slots: 3 }, false);
  ok('tuning' in loose && JSON.stringify(loose.tuning) === '{"slots":3}', 'a bad stored value is dropped on read');
  ok(crystalTax(6, 15) === 0 && crystalTax(50_000, 15) === 7500 && crystalTax(99, 15) === 14, 'tax rounds down');
}

// ------------------------------------------------------------ candles
{
  const H = 3_600_000;
  const now = Date.UTC(2026, 11, 2, 5, 30); // 12:30 in Thailand
  const at = (h: number, m = 0) => Date.UTC(2026, 11, 2, h, m);
  const k = crystalCandles([{ price: 10, qty: 1, at: at(2, 1) }, { price: 30, qty: 2, at: at(2, 2) }, { price: 20, qty: 3, at: at(2, 59) }, { price: 25, qty: 4, at: at(5, 10) }], null, now, 'h');
  ok(k.length === 4 && k[0].t === at(2) && k[0].open === 10 && k[0].high === 30 && k[0].low === 10 && k[0].close === 20 && k[0].vol === 6, `one hour's candle (${JSON.stringify(k[0])})`);
  ok(k[1].open === 20 && k[1].close === 20 && k[1].vol === 0 && k[3].open === 25 && k[3].vol === 4, 'quiet hours are flat at the price before; none before the first match');
  const old = crystalCandles([], 7, now, 'h');
  ok(old.length === 48 && old.every((x) => x.close === 7 && x.vol === 0) && old[47].t === at(5) && old[0].t === at(5) - 47 * H, '48 flat hours from the last price before');
  const d = crystalCandles([{ price: 5, qty: 1, at: Date.UTC(2026, 11, 1, 16, 59) }, { price: 9, qty: 1, at: Date.UTC(2026, 11, 1, 17, 0) }], null, now, 'd');
  ok(d.length === 2 && d[0].close === 5 && d[1].open === 9 && d[1].t === Date.UTC(2026, 11, 1, 17), 'days are cut at Thai midnight');
  ok(crystalCandles([], null, now, 'd').length === 0, 'never traded: no candles');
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
  raw.close();
}

// ------------------------------------------------------------ matching, straight on the server class
{
  const dir2 = mkdtempSync(join(tmpdir(), 'multiverse-test-'));
  const db = new Db(join(dir2, 'match.db'));
  const raw = new DatabaseSync(join(dir2, 'match.db'));
  let now = Date.UTC(2026, 11, 2, 5, 0);
  const market = new CrystalMarket(db, () => now);
  const settings = (o: object = {}) => applyBalance({ crystalMarket: { on: true, ...o } });
  settings();
  const actor = (name: string, gold: number, sellable: number): MarketActor => {
    raw.prepare("INSERT INTO accounts (username, pass_hash, created_at) VALUES (?, 'x', 0)").run(name);
    const accountId = Number((raw.prepare('SELECT id FROM accounts WHERE username = ?').get(name) as { id: number }).id);
    db.setCrystals(accountId, sellable);
    const player = { gold, level: 25, name, stash: { items: [], gold: 0, rows: 0 }, toData() { return { gold: this.gold }; } };
    return { accountId, charId: accountId * 100, guest: false, player, sim: { near: () => true, inventoryChanged: () => {} } } as unknown as MarketActor;
  };
  const A = actor('SellerAnn', 0, 500);
  const B = actor('SellerBob', 0, 500);
  const C = actor('BuyerCat', 1_000_000, 0);
  const run = (a: MarketActor, call: object) => market.handle(a, call);
  const have = (a: MarketActor) => db.crystals(a.accountId);
  const count = (sql: string) => Number((raw.prepare(sql).get() as { n: number }).n);
  /** Crystals on accounts and held by sell orders; gold on characters, held by buy orders, in claim boxes, and taxed away. */
  const totals = () => [
    [A, B, C].reduce((n, a) => n + have(a), 0) + count("SELECT COALESCE(SUM(qty_left), 0) AS n FROM crystal_orders WHERE status = 'open' AND side = 'sell'"),
    [A, B, C].reduce((n, a) => n + a.player.gold, 0) + count("SELECT COALESCE(SUM(qty_left * price), 0) AS n FROM crystal_orders WHERE status = 'open' AND side = 'buy'")
      + count('SELECT COALESCE(SUM(gold - tax), 0) AS n FROM crystal_payouts WHERE claimed_at IS NULL') + count('SELECT COALESCE(SUM(tax), 0) AS n FROM crystal_trades'),
  ];
  const start = totals();
  const same = (what: string) => ok(totals()[0] === start[0] && totals()[1] === start[1], `nothing made or lost: ${what} (${totals()} vs ${start})`);

  // ---- resting sell orders
  let o = run(A, { op: 'place', side: 'sell', price: 500, qty: 100 });
  ok(o.reply.ok && have(A) === 400 && o.reply.view!.mine.length === 1 && o.crystalsChanged?.[0] === A.accountId, `a sell order holds its crystals (${o.reply.msg})`);
  run(B, { op: 'place', side: 'sell', price: 400, qty: 50 });
  now += 1000;
  run(A, { op: 'place', side: 'sell', price: 400, qty: 20 });
  ok(o.reply.view!.bids.length === 0 && JSON.stringify(market.view(C.accountId, 'h').asks) === '[{"price":400,"qty":70},{"price":500,"qty":100}]', 'the board adds up each price, cheapest first');

  // ---- a buy order takes the best price first, the older first, at their prices
  o = run(C, { op: 'place', side: 'buy', price: 450, qty: 60 });
  ok(o.reply.ok && have(C) === 60 && C.player.gold === 1_000_000 - 60 * 400, `filled at 400, the difference back (${o.reply.msg} ${C.player.gold})`);
  ok(market.boxCount(B.accountId) === 1 && market.boxCount(A.accountId) === 1, 'both sellers have gold waiting');
  const bobBox = db.crystalBox(B.accountId)[0];
  ok(bobBox.qty === 50 && bobBox.gold === 20_000 && bobBox.tax === 3000, 'the older order at that price went first, 15% tax');
  ok(A.player.gold === 0 && o.filled!.length === 2 && o.boxChanged!.includes(A.accountId), 'the resting sellers are not paid into their characters');
  const notes = market.tell(B.accountId);
  ok(notes.length === 1 && notes[0].text.includes('ขายได้ 50 เม็ด ได้ 17,000 G') && market.tell(B.accountId).length === 0, 'told once what sold');
  same('after the first match');

  // ---- part rests
  o = run(C, { op: 'place', side: 'buy', price: 450, qty: 30 });
  ok(o.reply.ok && have(C) === 70 && o.reply.view!.mine[0].left === 20 && C.player.gold === 1_000_000 - 24_000 - 4000 - 20 * 450, `10 matched, 20 wait holding gold (${o.reply.msg})`);
  same('with a resting buy order');

  // ---- own orders
  o = run(C, { op: 'place', side: 'sell', price: 450, qty: 10 });
  ok(!o.reply.ok && o.reply.msg!.includes('ของคุณเอง') && have(C) === 70, 'a price order reaching an own order: refused');
  ok(!run(C, { op: 'quote', side: 'sell', qty: 5 }).reply.ok, 'selling at once into an own order: refused');

  // ---- selling into a resting buy order pays at once
  o = run(B, { op: 'place', side: 'sell', price: 100, qty: 10 });
  ok(o.reply.ok && B.player.gold === 4500 - 675 && have(C) === 80 && market.boxCount(B.accountId) === 1, `paid at the buyer's price straight away (${o.reply.msg} ${B.player.gold})`);
  ok(o.crystalsChanged!.includes(C.accountId) && market.tell(C.accountId)[0].text.includes('ซื้อได้ 10 เม็ด จ่าย 4,500 G'), 'the resting buyer is told');
  same('after selling into a buy order');

  // ---- at once
  o = run(B, { op: 'quote', side: 'sell', qty: 25 });
  ok(o.reply.ok && o.reply.quote!.qty === 10 && o.reply.quote!.gold === 4500 && o.reply.quote!.tax === 675, 'quote: only what is on the board');
  ok(!run(B, { op: 'instant', side: 'sell', qty: 10, gold: 4501 }).reply.ok, 'less than confirmed: refused');
  ok(!run(B, { op: 'instant', side: 'sell', qty: 25, gold: 0 }).reply.ok, 'fewer left than confirmed: refused');
  o = run(B, { op: 'instant', side: 'sell', qty: 10, gold: 4500 });
  ok(o.reply.ok && B.player.gold === 3825 * 2 && have(C) === 90, `sold at once (${o.reply.msg})`);
  o = run(B, { op: 'quote', side: 'sell', qty: 1 });
  ok(!o.reply.ok && o.reply.msg!.includes('ยังไม่มีคนตั้งราคาซื้อ'), 'nobody buying');
  ok(!run(C, { op: 'instant', side: 'buy', qty: 90, gold: 44_999 }).reply.ok, 'dearer than confirmed: refused');
  o = run(C, { op: 'instant', side: 'buy', qty: 90, gold: 45_000 });
  ok(o.reply.ok && have(C) === 180 && o.reply.view!.asks.length === 1, 'bought at once across prices');
  settings({ instant: false });
  ok(!run(C, { op: 'quote', side: 'buy', qty: 1 }).reply.ok && !run(C, { op: 'instant', side: 'buy', qty: 1, gold: 500 }).reply.ok, 'at once switched off');
  settings();
  same('after buying and selling at once');

  // ---- chart and 24-hour numbers, no names anywhere
  const view = market.view(C.accountId, 'h');
  ok(view.stats.last === 500 && view.stats.high === 500 && view.stats.low === 400 && view.stats.vol === 180 && view.stats.change === null, `24-hour numbers (${JSON.stringify(view.stats)})`);
  ok(view.candles.length === 1 && view.candles[0].vol === 180 && view.candles[0].open === 400, 'one candle');
  ok(!/Seller|Buyer/.test(JSON.stringify([view, market.view(A.accountId, 'd')])), 'no names in what is sent');
  settings({ chart: false, depth: 1 });
  ok(market.view(C.accountId, 'h').candles.length === 0 && market.view(C.accountId, 'h').asks.length === 1, 'chart off, one price a side');
  settings();

  // ---- refusals
  const bad = (a: MarketActor, call: object, why: string) => {
    const r = run(a, call).reply;
    ok(!r.ok, `refused: ${why} (${r.msg})`);
  };
  bad(A, { op: 'place', side: 'sell', price: 500, qty: 9 }, 'below the smallest order');
  bad(A, { op: 'place', side: 'sell', price: 100_001, qty: 10 }, 'price above the range');
  bad(A, { op: 'place', side: 'sell', price: 600, qty: 10.5 }, 'a fraction');
  bad(A, { op: 'place', side: 'x', price: 600, qty: 10 }, 'unknown side');
  bad(C, { op: 'instant', side: 'buy', qty: -5, gold: 0 }, 'a negative amount');
  db.crystalsBoundAdd(A.accountId, 10_000);
  bad(A, { op: 'place', side: 'sell', price: 600, qty: have(A) + 1 }, 'bound crystals cannot be sold');
  bad(C, { op: 'place', side: 'buy', price: 100_000, qty: 100 }, 'not enough gold');
  bad({ ...A, guest: true }, { op: 'place', side: 'sell', price: 600, qty: 10 }, 'a guest');
  ok(run({ ...A, guest: true }, { op: 'view' }).reply.ok, 'a guest can look');
  settings({ slots: 1 });
  bad(A, { op: 'place', side: 'sell', price: 600, qty: 10 }, 'all order slots used');
  settings({ minLevel: 30 });
  bad(A, { op: 'place', side: 'sell', price: 600, qty: 10 }, 'level too low');
  applyBalance({});
  bad(A, { op: 'place', side: 'sell', price: 600, qty: 10 }, 'market closed');
  same('after the refusals');

  // ---- cancel (allowed while closed) and the claim box
  const mineA = market.view(A.accountId, 'h').mine[0];
  bad(C, { op: 'cancel', id: mineA.id }, "another account's order");
  const before = have(A);
  o = run(A, { op: 'cancel', id: mineA.id });
  ok(o.reply.ok && have(A) === before + mineA.left, `a sell order cancelled: crystals back (${o.reply.msg})`);
  bad(A, { op: 'cancel', id: mineA.id }, 'cancelled twice');
  const gold = A.player.gold;
  const owed = db.crystalBox(A.accountId).reduce((n, r) => n + r.gold - r.tax, 0);
  o = run(A, { op: 'claim', id: -1 });
  ok(o.reply.ok && owed > 0 && A.player.gold === gold + owed && market.boxCount(A.accountId) === 0, `claimed ${owed}`);
  bad(A, { op: 'claim', id: -1 }, 'claimed twice');
  settings();
  same('after cancel and claim');

  // ---- a failed save puts everything back
  const write = db.writeCharacterAndStash.bind(db);
  db.writeCharacterAndStash = () => { throw new Error('disk full (on purpose)'); };
  const snap = [C.player.gold, have(C), count('SELECT COUNT(*) AS n FROM crystal_orders'), count('SELECT COUNT(*) AS n FROM crystal_trades')];
  const quiet = console.error;
  console.error = () => {};
  o = run(C, { op: 'place', side: 'buy', price: 100, qty: 10 });
  console.error = quiet;
  db.writeCharacterAndStash = write;
  ok(!o.reply.ok && JSON.stringify(snap) === JSON.stringify([C.player.gold, have(C), count('SELECT COUNT(*) AS n FROM crystal_orders'), count('SELECT COUNT(*) AS n FROM crystal_trades')]), 'rolled back');

  // ---- time up: nothing matches any more, a buy order's gold goes to the box, crystals come home
  run(C, { op: 'place', side: 'buy', price: 100, qty: 10 });
  run(B, { op: 'place', side: 'sell', price: 900, qty: 10 });
  const bobHad = have(B);
  now += 48 * 3_600_000;
  bad(A, { op: 'quote', side: 'sell', qty: 1 }, 'an order past its time cannot be matched');
  ok(market.view(A.accountId, 'h').bids.length === 0, 'nor shown on the board');
  const ended = market.expire();
  ok(ended.length === 2 && have(B) === bobHad + 10 && db.crystalBox(C.accountId).some((r) => r.kind === 'refund' && r.gold === 1000) && market.expire().length === 0, 'time up: given back once');
  same('after time up');
  ok(market.view(C.accountId, 'h').stats.vol === 0 && market.view(C.accountId, 'h').stats.last !== null, 'two days on: no volume today, the last price stays');
  applyBalance({});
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
  /** The way from `from` to the first spot `there` accepts, in half-unit steps round whatever is solid. */
  const wayTo = (from: { x: number; z: number }, there: (p: { x: number; z: number }) => boolean): { x: number; z: number }[] => {
    const G2 = 0.5;
    const at = (i: number, j: number) => ({ x: from.x + i * G2, z: from.z + j * G2 });
    const prev = new Map<string, string>([['0,0', '']]);
    const queue: [number, number][] = [[0, 0]];
    for (let q = 0; q < queue.length && q < 40_000; q++) {
      const [i, j] = queue[q];
      const here = at(i, j);
      if (there(here)) {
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
    throw new Error('no way there');
  };
  const toNpc = (p: { x: number; z: number }) => Math.hypot(p.x - npc.x, p.z - npc.z);
  const toMerchant = (from: { x: number; z: number }) => wayTo(from, (p) => toNpc(p) <= 2);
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
  await Promise.all([A, B, G].map((c) => c.walk(toMerchant(c.me()))));
  ok(A.state()?.crystals === 240 && A.state()?.bound === 40, `welcome: total and bound crystals (${A.state()?.crystals}/${A.state()?.bound})`);

  // ---- closed
  let r = await A.cmk({ op: 'view' });
  ok(r.ok && r.view.asks.length === 0, `closed: can look (${r.msg ?? ''})`);
  r = await A.cmk({ op: 'place', side: 'sell', price: 100, qty: 50 });
  ok(!r.ok && r.msg.includes('ยังไม่เปิด') && pools(S)[0] === 200, `closed: no order (${r.msg})`);

  // ---- the owner opens it in /admin (the balance tab)
  const bal = await api('GET', '/admin/balance', undefined, ownerTok);
  const tuning = { ...(bal.data.tuning ?? {}), crystalMarket: { on: true } };
  const saved = await api('POST', '/admin/balance', { tuning }, ownerTok);
  ok(saved.status === 200, `owner opens the market (${saved.status} ${saved.data.error ?? ''})`);
  const audit = db.prepare("SELECT details FROM admin_audit WHERE details LIKE '%ตลาดคริสตัล%'").all();
  ok(audit.length >= 1, 'the change is in the audit log');

  // ---- refusals and limits
  r = await G.cmk({ op: 'view' });
  ok(r.ok, 'a guest can look');
  r = await G.cmk({ op: 'place', side: 'buy', price: 100, qty: 10 });
  ok(!r.ok && r.msg.includes('Guest'), `a guest cannot trade (${r.msg})`);
  r = await A.cmk({ op: 'place', side: 'sell', price: 500, qty: 201 });
  ok(!r.ok && r.msg.includes('ไม่พอ') && pools(S)[0] === 200 && pools(S)[1] === 40, `bound crystals cannot be sold (${r.msg})`);
  r = await A.cmk({ op: 'view' });
  const quick = await A.cmk({ op: 'place', side: 'sell', price: 500, qty: 100 }, false);
  ok(r.ok && quick.ok, `looking never holds an order up (${quick.msg})`);
  r = await A.cmk({ op: 'cancel', id: 1 }, false);
  ok(!r.ok && r.msg.includes('เร็วเกินไป'), 'two orders at once: refused');
  ok(pools(S)[0] === 100 && A.state()?.crystals === 140, 'the sell order holds the crystals, the new balance is sent');

  // ---- buying at once, the seller hears of it
  r = await B.cmk({ op: 'quote', side: 'buy', qty: 40 });
  ok(r.ok && r.quote.gold === 20_000 && !r.view, `quote (${r.msg ?? ''})`);
  // Confirmed as fast as can be: the quote never holds its order up.
  r = await B.cmk({ op: 'instant', side: 'buy', qty: 40, gold: r.quote.gold }, false);
  await sleep(200);
  ok(r.ok && pools(Bid)[0] === 40 && goldOf(buyerChar) === 80_000, `bought: crystals in, gold out and saved (${r.msg} ${goldOf(buyerChar)})`);
  ok(r.view.asks[0].qty === 60 && !JSON.stringify(r.view).includes('Seller'), '60 left on the board, no names');
  ok(B.state()?.crystals === 40, 'the buyer gets the new balance');
  ok(A.box() === 1 && A.msgs.some((m) => m.t === 'marketNote' && m.text.includes('ขายได้ 40 เม็ด ได้ 17,000 G')), 'the seller hears of it');

  // ---- claim
  r = await A.cmk({ op: 'claim', id: -1 });
  await sleep(200);
  ok(r.ok && goldOf(sellerChar) === 18_000 && A.box() === 0, `claimed into the character and saved (${goldOf(sellerChar)})`);

  // ---- a resting buy order, filled from the other side, then cancelled
  r = await B.cmk({ op: 'place', side: 'buy', price: 300, qty: 30 });
  ok(r.ok && r.view.bids[0].qty === 30, `buy order on the board (${r.msg})`);
  await sleep(200);
  ok(goldOf(buyerChar) === 71_000, `its gold is taken and saved (${goldOf(buyerChar)})`);
  r = await A.cmk({ op: 'place', side: 'sell', price: 300, qty: 10 });
  await sleep(200);
  ok(r.ok && goldOf(sellerChar) === 20_550 && pools(Bid)[0] === 50 && B.state()?.crystals === 50, `matched: seller paid at once, buyer gets crystals (${r.msg} ${goldOf(sellerChar)})`);
  ok(B.msgs.some((m) => m.t === 'marketNote' && m.text.includes('ซื้อได้ 10 เม็ด')), 'the buyer hears of it');
  const bid = (await B.cmk({ op: 'view' })).view.mine[0];
  r = await B.cmk({ op: 'cancel', id: bid.id });
  ok(r.ok && B.box() === 1 && r.view.box[0].kind === 'refund' && r.view.box[0].gold === 6000, `cancelled: the gold waits in the box (${r.msg})`);
  r = await B.cmk({ op: 'claim', id: -1 });
  await sleep(200);
  ok(r.ok && goldOf(buyerChar) === 77_000, `refund claimed (${goldOf(buyerChar)})`);

  // ---- level
  const L = joinWorld(tokB, lowChar);
  await L.ready;
  await sleep(200);
  await L.walk(toMerchant(L.me()));
  r = await L.cmk({ op: 'place', side: 'buy', price: 10, qty: 20 });
  ok(!r.ok && r.msg.includes('เลเวล 20'), `below level 20 (${r.msg})`);
  L.ws.close();

  // ---- the cash shop spends bound crystals first
  const cash = await api('GET', '/admin/cash-shop', undefined, ownerTok);
  await api('POST', '/admin/cash-shop', { cfg: { open: true, items: {}, packages: [] }, base: { cfg: cash.data.cfg, cosShop: cash.data.cosShop } }, ownerTok);
  let c = await A.buy('stone:enhance', 100);
  ok(c.ok && pools(S)[1] === 0 && pools(S)[0] === 30, `100 = 40 bound + 60 sellable (${c.msg} ${pools(S)})`);

  // ---- redeem codes and /admin gives
  const made = await api('POST', '/admin/redeem/create', { code: 'BOUNDGEM', settings: { reward: { crystals: 25, gold: 0, items: [] }, perAccount: true } }, ownerTok);
  ok(made.status === 200, `a redeem code is made (${made.status} ${made.data.error ?? ''})`);
  const used = await A.redeem('BOUNDGEM');
  ok(used.ok && pools(S)[1] === 25 && pools(S)[0] === 30, `redeem goes into the bound pool (${used.msg} ${pools(S)})`);
  const give = (delta: number, pool?: string) => api('POST', `/admin/accounts/${S}/crystals`, { delta, pool }, ownerTok);
  const before = pools(S);
  ok((await give(10)).status === 200 && pools(S)[1] === before[1] + 10 && pools(S)[0] === before[0], 'admin give: bound unless told otherwise');
  ok((await give(7, 'sell')).status === 200 && pools(S)[0] === before[0] + 7, 'admin give: sellable when asked');
  ok((await give(-1000, 'sell')).status === 400 && (await give(5, 'x')).status === 400, 'admin: too many to take / unknown pool refused');

  // ---- matched while away (60 still for sale at 500)
  A.ws.close();
  await sleep(400);
  r = await B.cmk({ op: 'instant', side: 'buy', qty: 10, gold: 5000 });
  ok(r.ok, `bought from an offline seller (${r.msg})`);
  A = joinWorld(tokS, sellerChar);
  await A.ready;
  await sleep(3600);
  await A.walk(toMerchant(A.me()));
  ok(A.msgs.some((m) => m.t === 'marketNote' && m.text.includes('ระหว่างที่ไม่อยู่ ขายได้ 10 เม็ด ได้ 4,250 G')) && A.box() === 1, 'joining: told what sold and the box count');

  // ---- too far from the merchant: walk well away
  await B.walk(wayTo(B.me(), (p) => toNpc(p) >= 8));
  r = await B.cmk({ op: 'view' });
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
