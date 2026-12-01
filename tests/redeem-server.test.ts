// Redeem codes (docs/systems/redeem-codes.md). First the pure parts (src/shared/redeem.ts): code cleaning,
// random codes, reward and settings checks. Then the real server with a throwaway database: /admin rights
// (GM looks, only the owner makes / edits / deletes), once per account / once per character, used twice,
// expired / not yet, full, level, account made too late, guests, a code switched off, the system switch
// (players told at once), two characters of one account at the same moment (given once), random batch
// codes one person each, delete, the audit, and wrong codes limited per account and then per IP.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { finish, ok } from './check';
import { checkRedeemCfg, checkRedeemSettings, checkReward, normCode, randomCode, REDEEM_ALPHABET } from '../src/shared/redeem';

// ------------------------------------------------------------ pure checks

const base = { note: '', reward: { crystals: 10, gold: 0, items: [] }, startAt: null, endAt: null, perAccount: true, maxUses: null, minLevel: 0, createdBefore: null, enabled: true };
{
  ok(normCode(' close-beta 2026 ') === 'CLOSEBETA2026', 'spaces / dashes dropped, upper case');
  ok(normCode('abc') === null && normCode('A'.repeat(25)) === null && normCode('ABCD!') === null && normCode('x'.repeat(5000)) === null && normCode(5) === null, 'bad codes refused');
  const r = randomCode();
  ok(r.length === 10 && [...r].every((c) => REDEEM_ALPHABET.includes(c)) && !/[0O1IL]/.test(r), `random code (${r})`);
  ok(new Set(Array.from({ length: 200 }, () => randomCode())).size === 200, '200 random codes all different');
  ok(typeof checkReward({ crystals: 0, gold: 0, items: [] }) === 'string', 'an empty reward refused');
  ok(typeof checkReward({ crystals: 100_001 }) === 'string', 'too many crystals refused');
  ok(typeof checkReward({ items: [{ kind: 'equip', baseId: 'sword_1', rarity: 'common', plus: 0, count: 1 }] }) === 'string', 'gear refused');
  const rw = checkReward({ crystals: 5, gold: 100, items: [{ kind: 'stone', stone: 'enhance', count: 2 }] });
  ok(typeof rw !== 'string' && rw.items.length === 1 && rw.gold === 100, 'a good reward kept');
  ok(typeof checkRedeemSettings(base) !== 'string', 'good settings');
  ok(typeof checkRedeemSettings({ ...base, perAccount: undefined }) === 'string', 'once-per must be chosen');
  ok(typeof checkRedeemSettings({ ...base, startAt: 2000, endAt: 1000 }) === 'string', 'end before start refused');
  ok(typeof checkRedeemSettings({ ...base, maxUses: 0 }) === 'string' && typeof checkRedeemSettings({ ...base, minLevel: 81 }) === 'string', 'bad limits refused');
  ok(!!checkRedeemCfg({ failsPerAccount: 0 }, true).error && checkRedeemCfg({ failsPerAccount: 0, on: false }, false).value?.on === false, 'settings check: strict / lenient');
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
let out = '';
const server: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), DB_FILE },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout!.on('data', (d) => (out += String(d)));
server.stderr!.on('data', (d) => (out += String(d)));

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
  let lastAct = 0;
  const answer = async (r: number): Promise<{ ok: boolean; msg: string }> => {
    for (let i = 0; i < 100; i++) {
      const m = msgs.find((x) => x.t === 'redeemRes' && x.req === r);
      if (m) return m;
      await sleep(30);
    }
    return { ok: false, msg: 'no answer' };
  };
  /** Sends at once (no waiting for the per-player 1 s), for the same-moment test. */
  const now = (code: string) => {
    const r = ++req;
    lastAct = Date.now();
    ws.send(JSON.stringify({ t: 'act', a: 'redeem', req: r, code }));
    return answer(r);
  };
  const use = async (code: string) => {
    // The server takes one try per second per player.
    const wait = lastAct + 1050 - Date.now();
    if (wait > 0) await sleep(wait);
    return now(code);
  };
  const last = (t: string) => [...msgs].reverse().find((m) => m.t === t);
  return {
    ws, ready, msgs, use, now,
    on: () => (last('redeemOn')?.on ?? msgs.find((m) => m.t === 'welcome')?.redeem) as boolean,
    crystals: () => (last('cashState')?.state ?? msgs.find((m) => m.t === 'welcome')?.cashState)?.crystals,
    close: async () => {
      ws.close();
      await sleep(300);
    },
  };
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
  const reg = async (user: string) => (await api('POST', '/register', { username: user, password: 'secret123' })).data.token as string;
  const role = (user: string, r: string) => {
    const cli = spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', user, r], { cwd: ROOT, env: { ...process.env, DB_FILE }, encoding: 'utf8' });
    ok(cli.status === 0, `${user} is ${r} (exit ${cli.status} ${cli.stderr})`);
  };
  const ownerTok = await reg('rdowner');
  role('rdowner', 'owner');
  const gmTok = await reg('rdgm');
  role('rdgm', 'gm');
  const tokA = await reg('rda');
  const tokB = await reg('rdb');
  const tokC = await reg('rdc');
  await sleep(20);
  const cutoff = Date.now();
  await sleep(20);
  const tokD = await reg('rdd');
  const mk = async (tok: string, name: string) => (await api('POST', '/characters', { name, classId: 'sword' }, tok)).data;
  await mk(tokA, 'Ario');
  await mk(tokA, 'Arta');
  await mk(tokB, 'Beto');
  await mk(tokC, 'Ceto');
  await mk(tokD, 'Deto');
  const chars = async (tok: string) => (await api('GET', '/characters', undefined, tok)).data as { id: number; name: string }[];
  const [a1, a2] = await chars(tokA);
  const [b1] = await chars(tokB);
  const [c1] = await chars(tokC);
  const [d1] = await chars(tokD);
  const g = await api('POST', '/guest', { name: 'Gusto', classId: 'mage' });

  const db = new DatabaseSync(DB_FILE);
  const acc = (u: string) => (db.prepare('SELECT id FROM accounts WHERE username = ?').get(u) as { id: number }).id;
  // Redeem codes give bound crystals (docs/systems/crystal-economy.md).
  const crystals = (u: string) => Number((db.prepare('SELECT crystals_bound AS n FROM accounts WHERE username = ?').get(u) as { n: number }).n);
  const mails = (u: string) => Number((db.prepare("SELECT COUNT(*) AS n FROM mail_box b JOIN mail_sends s ON s.id = b.send_id WHERE s.sender_name = 'โค้ดแจกของ' AND b.account_id = ?").get(acc(u)) as { n: number }).n);
  const uses = (code: string) => Number((db.prepare('SELECT COUNT(*) AS n FROM redeem_uses u JOIN redeem_codes c ON c.id = u.code_id WHERE c.code = ?').get(code) as { n: number }).n);

  // ---- admin rights
  const t0 = await api('GET', '/admin/redeem', undefined, ownerTok);
  ok(t0.status === 200 && t0.data.cfg.on === true && t0.data.canEdit && t0.data.codes.length === 0, `owner loads the tab, system on, no codes (${t0.status})`);
  ok((await api('GET', '/admin/redeem', undefined, tokA)).status === 403, 'a player cannot see it');
  const gm0 = await api('GET', '/admin/redeem', undefined, gmTok);
  ok(gm0.status === 200 && !gm0.data.canEdit, 'a GM may look, not edit');
  const code = (c: string, s: object) => api('POST', '/admin/redeem/create', { code: c, settings: { ...base, ...s } }, ownerTok);
  ok((await api('POST', '/admin/redeem/create', { code: 'GMCODE', settings: base }, gmTok)).status === 403, 'a GM cannot make a code');
  ok((await api('POST', '/admin/redeem/batch', { count: 2, settings: base }, gmTok)).status === 403, 'a GM cannot make a batch');
  ok((await api('POST', '/admin/redeem/settings', { cfg: { on: false } }, gmTok)).status === 403, 'a GM cannot flip the switch');

  const day = 24 * 60 * 60 * 1000;
  const made = [
    await code('welcome-1', { note: 'ทดสอบ', reward: { crystals: 100, gold: 500, items: [{ kind: 'stone', stone: 'enhance', count: 2 }] } }),
    await code('CHARCODE', { perAccount: false, reward: { crystals: 10, gold: 0, items: [] } }),
    await code('RACE1', { reward: { crystals: 7, gold: 50, items: [] } }),
    await code('EXPIRED1', { endAt: Date.now() - 1000 }),
    await code('FUTURE1', { startAt: Date.now() + day }),
    await code('FULL1', { maxUses: 1 }),
    await code('LEVEL50', { minLevel: 50 }),
    await code('LEVEL1', { minLevel: 1 }),
    await code('OLDACC', { createdBefore: cutoff }),
    await code('OFFCODE', { enabled: false }),
  ];
  ok(made.every((x) => x.status === 200), `owner makes 10 codes (${made.map((x) => x.status).join(',')})`);
  ok((await code('Welcome1', {})).status === 409, 'the same code again (other case): 409');
  ok((await code('AB', {})).status === 400, 'too short: 400');
  ok((await code('GEAR1', { reward: { crystals: 0, gold: 0, items: [{ kind: 'equip', baseId: 'x', rarity: 'common', plus: 0, count: 1 }] } })).status === 400, 'gear reward: 400');

  const A1 = joinWorld(tokA, a1.id);
  const A2 = joinWorld(tokA, a2.id);
  const B = joinWorld(tokB, b1.id);
  const C = joinWorld(tokC, c1.id);
  const D = joinWorld(tokD, d1.id);
  const G = joinWorld(g.data.token, g.data.character.id);
  await Promise.all([A1.ready, A2.ready, B.ready, C.ready, D.ready, G.ready]);
  await sleep(200);
  ok(A1.on() === true, 'welcome: codes on');

  // ---- wrong codes per account (C), checked before the code is looked up
  let misses = 0;
  let r = { ok: true, msg: '' };
  for (let i = 0; i < 5; i++) {
    r = await C.use(`NOPE${i}AAA`);
    misses++;
  }
  ok(!r.ok && r.msg.includes('ไม่พบ'), `a code that doesn't exist (${r.msg})`);
  r = await C.use('LEVEL1');
  ok(!r.ok && r.msg.includes('บ่อยเกินไป'), `6th try in a minute refused even with a good code (${r.msg})`);
  r = await C.use('ab');
  ok(!r.ok && r.msg.includes('บ่อยเกินไป'), 'still blocked');

  // ---- guest
  r = await G.use('LEVEL1');
  ok(!r.ok && r.msg.includes('Guest'), `guest refused (${r.msg})`);

  // ---- once per account, crystals now, gold + items by mail
  r = await A1.use('wel come-1');
  ok(r.ok && r.msg.includes('คริสตัลมิติ +100'), `A uses WELCOME1, typed loosely (${r.msg})`);
  await sleep(200);
  ok(crystals('rda') === 100 && A1.crystals() === 100 && A2.crystals() === 100, 'crystals in, both characters told');
  ok(mails('rda') === 1, 'gold + items mailed');
  const box = db.prepare("SELECT b.char_id, s.attach FROM mail_box b JOIN mail_sends s ON s.id = b.send_id WHERE s.sender_name = 'โค้ดแจกของ'").get() as { char_id: number | null; attach: string };
  ok(box.char_id === null && JSON.parse(box.attach).gold === 500 && JSON.parse(box.attach).items[0].count === 2, 'the mail is to the account, with 500 G and 2 stones');
  r = await A1.use('WELCOME1');
  ok(!r.ok && r.msg.includes('บัญชีนี้ใช้'), `used twice: refused (${r.msg})`);
  r = await A2.use('WELCOME1');
  ok(!r.ok && r.msg.includes('บัญชีนี้ใช้') && crystals('rda') === 100, 'the other character of the account: refused');

  // ---- once per character
  r = await A1.use('CHARCODE');
  ok(r.ok, `A1 uses CHARCODE (${r.msg})`);
  r = await A2.use('CHARCODE');
  ok(r.ok && crystals('rda') === 120, `A2 too (once per character): ${crystals('rda')}`);
  r = await A1.use('CHARCODE');
  ok(!r.ok && r.msg.includes('ตัวละครนี้ใช้'), `A1 twice: refused (${r.msg})`);

  // ---- two characters of one account at the same moment
  await sleep(1100);
  const [x, y] = await Promise.all([A1.now('RACE1'), A2.now('RACE1')]);
  ok([x, y].filter((q) => q.ok).length === 1, `same moment: exactly one ok (${x.msg} / ${y.msg})`);
  ok(crystals('rda') === 127 && uses('RACE1') === 1 && mails('rda') === 2, `given once: crystals ${crystals('rda')}, ${uses('RACE1')} use, mails ${mails('rda')}`);

  // ---- time, count, level, account age, switched off
  r = await B.use('EXPIRED1');
  ok(!r.ok && r.msg.includes('หมดอายุ'), `expired (${r.msg})`);
  r = await B.use('FUTURE1');
  ok(!r.ok && r.msg.includes('ใช้ได้ตั้งแต่'), `not yet (${r.msg})`);
  r = await B.use('FULL1');
  ok(r.ok, `B uses FULL1 (${r.msg})`);
  r = await D.use('FULL1');
  ok(!r.ok && r.msg.includes('ครบจำนวน'), `full (${r.msg})`);
  r = await B.use('LEVEL50');
  ok(!r.ok && r.msg.includes('Lv.50'), `level too low (${r.msg})`);
  r = await B.use('LEVEL1');
  ok(r.ok, `level 1 is enough for LEVEL1 (${r.msg})`);
  r = await B.use('OLDACC');
  ok(r.ok, `B, made before the cutoff (${r.msg})`);
  r = await D.use('OLDACC');
  ok(!r.ok && r.msg.includes('สร้างก่อน'), `D, made after: refused (${r.msg})`);
  r = await B.use('OFFCODE');
  ok(!r.ok && r.msg.includes('ถูกปิด'), `switched off code (${r.msg})`);

  // ---- random codes: one person each
  const bt = await api('POST', '/admin/redeem/batch', { count: 3, settings: { ...base, maxUses: 99, reward: { crystals: 3, gold: 0, items: [] } } }, ownerTok);
  ok(bt.status === 200 && bt.data.made.length === 3 && new Set(bt.data.made).size === 3, `owner makes 3 random codes (${bt.status})`);
  const [k1, k2] = bt.data.made as string[];
  ok(bt.data.codes.filter((c: any) => c.batch === bt.data.batch).every((c: any) => c.maxUses === 1), 'each one use only (even when asked for more)');
  r = await B.use(k1.toLowerCase());
  ok(r.ok, `B uses a random code (${r.msg})`);
  r = await D.use(k1);
  ok(!r.ok && r.msg.includes('ครบจำนวน'), `someone else, same code: refused (${r.msg})`);
  r = await D.use(k2);
  ok(r.ok, `D uses another one (${r.msg})`);
  ok((await api('POST', '/admin/redeem/edit', { batch: bt.data.batch, settings: { ...base, maxUses: 50, reward: { crystals: 3, gold: 0, items: [] } } }, ownerTok)).status === 200, 'owner edits the batch');
  ok((db.prepare('SELECT MAX(max_uses) AS m FROM redeem_codes WHERE batch = ?').get(bt.data.batch) as { m: number }).m === 1, 'batch edit keeps one use per code');
  const ub = await api('GET', `/admin/redeem/uses?batch=${bt.data.batch}`, undefined, gmTok);
  ok(ub.status === 200 && ub.data.length === 2, 'a GM sees who used the batch');

  // ---- edit, who used it, delete
  const list = (await api('GET', '/admin/redeem', undefined, ownerTok)).data.codes as any[];
  const w = list.find((c) => c.code === 'WELCOME1');
  ok((await api('POST', '/admin/redeem/edit', { id: w.id, settings: { ...w, enabled: false } }, gmTok)).status === 403, 'a GM cannot edit');
  ok((await api('POST', '/admin/redeem/edit', { id: w.id, settings: { ...w, enabled: false } }, ownerTok)).status === 200, 'owner switches WELCOME1 off');
  r = await B.use('WELCOME1');
  ok(!r.ok && r.msg.includes('ถูกปิด'), `switched off: refused (${r.msg})`);
  const wu = await api('GET', `/admin/redeem/uses?id=${w.id}`, undefined, ownerTok);
  ok(wu.data.length === 1 && wu.data[0].username === 'rda' && wu.data[0].charName === 'Ario', 'who used WELCOME1');
  const full = list.find((c) => c.code === 'FULL1');
  ok((await api('POST', '/admin/redeem/delete', { id: full.id }, gmTok)).status === 403, 'a GM cannot delete');
  ok((await api('POST', '/admin/redeem/delete', { id: full.id }, ownerTok)).status === 200 && uses('FULL1') === 0, 'owner deletes FULL1 with its uses');
  r = await D.use('FULL1');
  ok(!r.ok && r.msg.includes('ไม่พบ'), 'a deleted code is gone');
  misses++;

  // ---- the system switch
  ok((await api('POST', '/admin/redeem/settings', { cfg: { on: false, failsPerAccount: 5, failsPerIp: 20 } }, ownerTok)).status === 200, 'owner switches codes off');
  await sleep(200);
  ok(B.on() === false && G.on() === false, 'everyone told at once');
  r = await B.use('LEVEL1');
  ok(!r.ok && r.msg.includes('ปิดอยู่'), `system off: refused (${r.msg})`);

  // ---- wrong codes per IP (every test socket comes from one address): B and D share it
  const lim = misses + 2;
  ok((await api('POST', '/admin/redeem/settings', { cfg: { on: true, failsPerAccount: 50, failsPerIp: lim } }, ownerTok)).status === 200, `IP limit set to ${lim}`);
  await sleep(200);
  ok(B.on() === true, 'switched back on, told');
  r = await B.use('ZZZZ1111');
  ok(!r.ok && r.msg.includes('ไม่พบ'), 'B miss 1');
  r = await B.use('ZZZZ2222');
  ok(!r.ok && r.msg.includes('ไม่พบ'), 'B miss 2');
  r = await D.use(bt.data.made[2]);
  ok(!r.ok && r.msg.includes('บ่อยเกินไป'), `D blocked by the address, before the code is looked up (${r.msg})`);
  ok((await api('POST', '/admin/redeem/settings', { cfg: { on: true, failsPerAccount: 50, failsPerIp: 1000 } }, ownerTok)).status === 200, 'limit raised');
  r = await D.use(bt.data.made[2]);
  ok(r.ok, `D may try again at once (${r.msg})`);

  const acts = new Set((db.prepare("SELECT action FROM admin_audit WHERE action LIKE 'redeem-%'").all() as { action: string }[]).map((q) => q.action));
  ok(['redeem-create', 'redeem-batch', 'redeem-edit', 'redeem-delete', 'redeem-switch'].every((q) => acts.has(q)), `audit (${[...acts].join(',')})`);
  ok(crystals('rdc') === 0 && crystals('rdb') === 10 + 10 + 10 + 3, `B got FULL1 + LEVEL1 + OLDACC + a random code: ${crystals('rdb')}`);
  for (const s of [A1, A2, B, C, D, G]) await s.close();
  db.close();
}

try {
  await run();
} catch (e) {
  ok(false, `test crashed: ${e instanceof Error ? e.message : e}`);
} finally {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((r) => server.once('exit', r));
  }
  rmSync(dir, { recursive: true, force: true });
}
if (/TypeError|ReferenceError/.test(out)) ok(false, `server error in the output:\n${out.slice(-2000)}`);
finish('redeem-server');
