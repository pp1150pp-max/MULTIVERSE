// Leaderboards (owner 2026-11-29, docs/systems/leaderboard.md): the rules, the four boards, who is hidden, the kept
// copy, boss records out of a real boss room, and the weekly rewards by mail (a throwaway database and a fake clock),
// then a real game server for the requests over the socket and the /admin tool. Nothing here touches server/data.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Db } from '../server/db';
import { Leaderboard } from '../server/leaderboard';
import { Mail } from '../server/mail';
import { BossRooms, type RoomActor } from '../server/bossRooms';
import {
  cleanLbOverrides, cleanLbQuery, lbBosses, lbConfig, lbTime, lbWeek, lbWeekEnd, LB_DEFAULT, LB_MODES, type LbOverrides, type LbQuery,
} from '../src/shared/leaderboard';
import { newCharacterData, type CharacterData, type Player } from '../src/shared/sim/Player';
import { Sim } from '../src/shared/sim/Sim';
import { ZONES } from '../src/shared/data/zones';
import { SUMMONER_RANGE } from '../src/shared/sim/terrain';
import { CARD_DEFAULTS } from '../src/shared/data/cards';
import { ITEM_BASES } from '../src/shared/data/items';
import { ADMIN_ITEMS_MAX } from '../src/shared/admin';
import { finish, ok } from './check';

const at = (iso: string) => Date.parse(iso);

// ---------------------------------------------------------------- the rules
ok(lbBosses().length === 8, 'a board for each of the eight bosses');
// 2026-11-29 is a Sunday; the week turns at Monday 00:00 Thai time (Sunday 17:00 UTC).
ok(lbWeek(at('2026-11-29T16:59:59Z')) === '2026-11-23', 'Sunday 23:59 Thai time is still that week');
ok(lbWeek(at('2026-11-29T17:00:00Z')) === '2026-11-30', 'Monday 00:00 Thai time starts the next');
ok(lbWeekEnd(at('2026-11-25T03:00:00Z')) === at('2026-11-29T17:00:00Z'), 'the week ends at that moment');
ok(lbTime(42_350) === '42.35 วินาที' && lbTime(185_200) === '3:05.20' && lbTime(59_999) === '1:00.00', 'times read well');
ok(Object.keys(cleanLbOverrides({ ...LB_DEFAULT }) as LbOverrides).length === 0, 'the code values are not stored');
ok(typeof cleanLbOverrides({ top: 9 }) === 'string' && typeof cleanLbOverrides({ top: 101 }) === 'string', 'places 10–100');
ok(typeof cleanLbOverrides({ minutes: 0 }) === 'string' && typeof cleanLbOverrides({ rewards: { solo: 'x' } }) === 'string', 'bad values refused');
{
  const o = cleanLbOverrides({ top: 50, boards: { gold: false, level: true } });
  ok(typeof o === 'object' && o.top === 50 && o.boards?.gold === false && !('level' in o.boards), 'only the differences');
  ok(lbConfig(o as LbOverrides).boards.level && !lbConfig(o as LbOverrides).boards.gold, 'and they apply');
}
ok(LB_MODES.every((m) => LB_DEFAULT.rewards[m].map((r) => `${r.to}:${r.gold}`).join() === '1:50000,2:30000,3:15000,10:5000'), 'the owner’s weekly gold, solo and party');
{
  // The owner's own tables: places, gold and stack items; solo and party apart.
  const tier = (to: number, gold = 0, items: unknown[] = []) => ({ to, gold, items });
  const bad = (list: unknown[]) => typeof cleanLbOverrides({ rewards: { solo: list } }) === 'string';
  ok(bad([tier(3), tier(3)]) && bad([tier(5), tier(2)]) && bad([tier(101)]) && bad([tier(0)]), 'places must go up, up to 100');
  ok(bad([tier(1, 0, [{ kind: 'equip', baseId: ITEM_BASES[0].id, rarity: 'common', count: 1 }])]), 'no gear as a reward');
  ok(bad([tier(1, 0, [{ kind: 'stone', stone: 'enhance', count: ADMIN_ITEMS_MAX + 1 }])]) && bad([tier(1, -5)]) && bad([tier(1, 0, [{ kind: 'stone', stone: 'nope', count: 1 }])]), 'mail limits apply');
  ok(bad(Array.from({ length: 21 }, (_, i) => tier(i + 1))), 'at most 20 rows');
  const o = cleanLbOverrides({ rewards: { solo: LB_DEFAULT.rewards.solo, party: [tier(2, 100, [{ kind: 'potion', potion: 'hp', size: 'l', count: 3, bound: true }])] } }) as LbOverrides;
  ok(!o.rewards?.solo && o.rewards?.party?.[0].to === 2 && !('bound' in o.rewards.party[0].items[0]), 'only the changed table is stored, items cleaned');
  ok(lbConfig(o).rewards.solo.length === 4 && lbConfig(o).rewards.party.length === 1, 'and it applies');
  ok((cleanLbOverrides({ rewards: { solo: [] } }) as LbOverrides).rewards?.solo?.length === 0, 'a mode may give nothing');
}
ok(cleanLbQuery({ board: 'boss', boss: 'yeti', mode: 'solo', period: 'week' }) !== null, 'a boss query');
ok(cleanLbQuery({ board: 'boss', boss: 'green_slime', mode: 'solo', period: 'week' }) === null && cleanLbQuery({ board: 'x' }) === null, 'bad queries refused');

const dir = mkdtempSync(join(tmpdir(), 'multiverse-lb-test-'));
try {
  const db = new Db(join(dir, 'test.db'));
  // Real time for the start: characters are stamped with Date.now(), and records must not be older than them.
  let now = Date.now() + 1000;
  const lb = new Leaderboard(db, () => now);
  const mail = new Mail(db, () => now);

  const make = (account: string, name: string, patch: Partial<CharacterData> = {}) => {
    const acc = db.findAccount(account)?.id ?? db.createAccount(account, 'x')!;
    const data = { ...newCharacterData(name, 'sword'), ...patch };
    const c = db.createCharacter(acc, data);
    db.saveCharacter(c.id, data);
    return { a: acc, c: c.id, n: name };
  };
  const ann = make('ann', 'Ann', { level: 30, exp: 10, gold: 100 });
  const annAlt = make('ann', 'AnnAlt', { level: 5, gold: 900 });
  const bob = make('bob', 'Bob', { level: 30, exp: 500, gold: 700 });
  const cat = make('cat', 'Cat', { level: 12, gold: 50 });
  const gm = make('gm', 'Gm', { level: 80, gold: 1_000_000 });
  db.setAdminRole(gm.a, 'owner');
  const bad = make('bad', 'Bad', { level: 70, gold: 999_999 });
  db.setBan(bad.a, now + 100 * 86_400_000, 'cheat');
  const guest = db.createGuest('guest-key-1', { ...newCharacterData('Guesty', 'sword'), level: 60, gold: 5000 });
  db.saveStash(cat.a, { ...db.loadStash(cat.a), gold: 5000 });

  const view = (who: { a: number; c: number }, q: LbQuery) => lb.view(who.a, who.c, q)!;
  const names = (who: { a: number; c: number }, q: LbQuery) => view(who, q).rows.map((r) => r.names.join('+')).join();

  // ---- level: one per account, EXP breaks the tie, hidden accounts left out
  ok(names(ann, { board: 'level' }) === 'Bob,Ann,Cat', `level order, one row per account (${names(ann, { board: 'level' })})`);
  const mine = view(annAlt, { board: 'level' }).mine;
  ok(mine?.rank === 2 && mine.names[0] === 'Ann' && mine.value === 30, 'your rank is your account’s best character');
  ok(view(gm, { board: 'level' }).mine === null, 'an admin is not ranked');

  // ---- gold: all characters + stash
  const rich = view(cat, { board: 'gold' });
  ok(rich.rows.map((r) => `${r.names[0]}:${r.value}`).join() === 'Cat:5050,Ann:1000,Bob:700', 'gold adds every character and the stash');

  // ---- cards: count, then who got there first
  const [c1, c2] = CARD_DEFAULTS.map((d) => d.id);
  for (const [acc, card] of [[bob.a, c1], [ann.a, c1], [ann.a, c2], [gm.a, c1]] as const) db.addAlbumCard(acc, card);
  now += 31 * 60_000;
  ok(names(ann, { board: 'cards' }) === 'Ann,Bob', 'most cards first; accounts without any are not listed');

  // ---- the kept copy: refreshed only after the refresh time
  db.saveCharacter(cat.c, { ...db.loadCharacter(cat.a, cat.c)!, level: 40 });
  ok(names(ann, { board: 'level' }) === 'Bob,Ann,Cat', 'kept for the refresh time');
  now += 31 * 60_000;
  ok(names(ann, { board: 'level' }) === 'Cat,Bob,Ann', 'then computed again');

  // ---- settings
  ok(typeof lb.setOverrides({ hideAdmins: false, top: 10 }) === 'object', 'saved');
  ok(names(ann, { board: 'level' }).startsWith('Gm,'), 'showing admins takes effect at once');
  lb.setOverrides({ boards: { gold: false } });
  ok(lb.view(ann.a, ann.c, { board: 'gold' }) === null && lb.view(ann.a, ann.c, { board: 'level' }) !== null, 'a board switched off');
  lb.setOverrides({ on: false });
  ok(lb.view(ann.a, ann.c, { board: 'level' }) === null && !lb.publicConfig().on, 'the whole system off');
  lb.setOverrides({});

  // ---- boss records
  const solo = (who: typeof ann, ms: number, keys = 1) => lb.record({ boss: 'yeti', keys, ms, entrants: 1, members: [who] });
  const week = { board: 'boss', boss: 'yeti', mode: 'solo', period: 'week' } as const;
  const all = { ...week, period: 'all' } as const;
  ok(view(ann, week).rows.length === 0, 'empty to start');
  solo(ann, 60_000);
  ok(view(ann, week).rows.length === 1, 'a new record shows at once');
  solo(ann, 70_000);
  solo(ann, 40_000, 2);
  ok(view(ann, week).rows[0].value === 60_000, 'only a faster ×1-key run replaces it');
  solo(bob, 50_000);
  solo(gm, 1000);
  lb.record({ boss: 'yeti', keys: 1, ms: 2000, entrants: 1, members: [{ c: guest.character.id, a: guest.accountId, n: 'Guesty' }] });
  ok(names(ann, week) === 'Bob,Ann', 'fastest first; admins and guests hidden');
  ok(view(annAlt, week).mine === null && view(ann, week).mine?.rank === 2, 'a solo record is the character’s');
  lb.record({ boss: 'yeti', keys: 1, ms: 30_000, entrants: 2, members: [cat, ann] });
  lb.record({ boss: 'yeti', keys: 1, ms: 20_000, entrants: 2, members: [cat, gm] });
  ok(names(ann, { ...week, mode: 'party' }) === 'Ann+Cat', 'a party is one row; a team with a hidden account is not listed');
  ok(view(cat, { ...week, mode: 'party' }).mine?.rank === 1, 'every member sees it as theirs');
  ok(view(ann, week).rewards?.[0].gold === 50_000 && view(ann, week).weekEnds === lbWeekEnd(now), 'the week view says the prize and the end');

  // ---- the week turns: last week stays in all time, and pays once
  const lastWeek = lbWeek(now);
  ok(lb.payWeeks() === 0, 'nothing to pay while the week runs');
  now = lbWeekEnd(now) + 60_000;
  ok(view(ann, week).rows.length === 0 && names(ann, all) === 'Bob,Ann', 'a new week starts empty; all time keeps them');
  const goldMail = (who: typeof ann) => {
    const box = db.mailInbox(who.a, who.c, now);
    return box.map((m) => (JSON.parse(m.attach) as { gold: number }).gold).sort((x, y) => y - x).join();
  };
  const sent = lb.payWeeks();
  ok(sent === 4, `two solo places and a party of two (${sent})`);
  ok(goldMail(bob) === '50000' && goldMail(ann) === '50000,30000' && goldMail(cat) === '50000', 'gold by place, the whole party');
  ok(goldMail(gm) === '' && mail.unread({ accountId: bob.a, charId: bob.c }) === 1, 'no reward for the hidden');
  ok(lb.payWeeks() === 0 && db.lbPendingWeeks(lbWeek(now)).length === 0, 'a week pays once');
  ok(lastWeek !== lbWeek(now), 'different weeks');

  // ---- rewards off: that week pays nothing, also later
  solo(ann, 45_000);
  now = lbWeekEnd(now) + 60_000;
  lb.setOverrides({ weekly: false });
  ok(lb.payWeeks() === 0, 'rewards off: nothing');
  lb.setOverrides({});
  ok(lb.payWeeks() === 0, 'switching on again does not pay the old week');
  ok(view(ann, all).rows.find((r) => r.names[0] === 'Ann')?.value === 45_000, 'all time shows a team’s best week only');
  ok(view(ann, all).rows.length === 2, 'one row per team');

  // ---- admin delete
  const row = lb.adminRows('yeti', 'solo').find((r) => r.names[0] === 'Ann' && r.ms === 45_000)!;
  ok(lb.adminRows('yeti', 'solo').some((r) => r.hidden), 'the admin list marks the hidden');
  ok(lb.adminDelete(row.id) !== null && lb.adminDelete(row.id) === null, 'deleted once');
  ok(view(ann, all).rows.find((r) => r.names[0] === 'Ann')?.value === 60_000, 'the older best is back');

  // ---- a deleted character's records leave the board, even if its id is used again
  db.deleteCharacter(bob.a, bob.c);
  now += 31 * 60_000;
  ok(names(ann, all) === 'Ann', 'gone with the character');

  // ---- at the level cap the leftover EXP does not count: first there stays above
  const late = make('late', 'Late', { level: 79 });
  const early = make('early', 'Early', { level: 80, exp: 0 });
  for (const t0 = Date.now(); Date.now() - t0 < 5;) { /* a later millisecond */ }
  db.saveCharacter(late.c, { ...db.loadCharacter(late.a, late.c)!, level: 80, exp: 999 });
  now += 31 * 60_000;
  ok(names(ann, { board: 'level' }).startsWith('Early,Late,'), `first to the cap is above (${names(ann, { board: 'level' })})`);

  // ---- the owner's rewards: items, how far down the places go, solo and party apart
  {
    const stone = { kind: 'stone', stone: 'enhance', count: 2 };
    lb.setOverrides({ rewards: { solo: [{ to: 1, gold: 0, items: [stone] }], party: [{ to: 3, gold: 7, items: [] }] } });
    ok(view(ann, week).rewards?.[0].items.length === 1 && view(ann, { ...week, mode: 'party' }).rewards?.[0].gold === 7, 'each mode shows its own table');
    solo(ann, 41_000);
    solo(cat, 42_000);
    lb.record({ boss: 'yeti', keys: 1, ms: 33_000, entrants: 2, members: [cat, ann] });
    const before = { ann: db.mailInbox(ann.a, ann.c, now).length, cat: db.mailInbox(cat.a, cat.c, now).length };
    now = lbWeekEnd(now) + 60_000;
    ok(lb.payWeeks() === 3, 'first solo place only, and the two of the party');
    const fresh = db.mailInbox(ann.a, ann.c, now);
    ok(fresh.length === before.ann + 2 && db.mailInbox(cat.a, cat.c, now).length === before.cat + 1, 'second solo place gets nothing');
    const won = fresh.map((m) => JSON.parse(m.attach) as { gold: number; items: { stone?: string; count: number }[] });
    const withItem = won.find((a) => a.items.length);
    ok(withItem?.gold === 0 && withItem.items[0].stone === 'enhance' && withItem.items[0].count === 2 && won.some((a) => a.gold === 7), 'items by mail, and the party’s gold');
    lb.setOverrides({});
  }

  // ---- out of a real boss room: timed from the boss appearing to its death
  const runs: { boss: string; ms: number; entrants: number }[] = [];
  const actors = new Map<number, RoomActor>();
  const field = new Sim(ZONES.frost_reach);
  const hero = field.addPlayer({ ...newCharacterData('Hero', 'sword'), level: 40 });
  hero.x = field.zone.lair!.x + SUMMONER_RANGE;
  hero.z = field.zone.lair!.z;
  hero.addStones('key_yeti', 1);
  actors.set(1, { charId: 1, name: 'Hero', player: hero, sim: field });
  let room: Sim | undefined;
  let inside: Player | undefined;
  let clock = 0;
  const rooms = new BossRooms({
    actor: (id) => actors.get(id),
    party: () => undefined,
    tell: () => {}, invite: () => {}, inviteGone: () => {}, lobby: () => {},
    enter: (_ids, sim) => {
      room = sim;
      inside = sim.addPlayer(hero.toData());
      actors.set(1, { charId: 1, name: 'Hero', player: inside, sim });
    },
    toLair: () => {}, refund: () => {}, save: () => {},
    cleared: (r) => runs.push(r),
  }, () => clock);
  ok(rooms.open(1, 1) === null && !!room, 'into the yeti’s room');
  rooms.loaded(1);
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 30); i++) {
      room!.step(1 / 30);
      clock += 1000 / 30;
      rooms.tick();
    }
  };
  step(20);
  const boss = room!.monsters.find((m) => m.isBoss)!;
  ok(!!boss && room!.bossArrivedAt !== null && room!.bossArrivedAt > 5, `the boss appeared after the countdown (${room!.bossArrivedAt?.toFixed(2)} s)`);
  const appeared = room!.bossArrivedAt!;
  inside!.alive = true;
  inside!.hp = inside!.stats.maxHp = 1e12;
  inside!.x = boss.x + 3;
  inside!.z = boss.z;
  inside!.stats.atk = 1e12;
  const killedAt = room!.time;
  room!.hitMonster(inside!, boss, 1);
  step(1);
  ok(runs.length === 1 && runs[0].boss === 'yeti' && runs[0].entrants === 1, 'one run reported');
  ok(Math.abs(runs[0].ms - (killedAt - appeared) * 1000) < 2, `time from appearing to death (${runs[0]?.ms} ms)`);
  step(2);
  ok(runs.length === 1, 'reported once');

  await server(join(dir, 'server.db'));
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database file */ }
}
finish('leaderboard');

// ---------------------------------------------------------------- against a real server
async function server(file: string): Promise<void> {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const port = await new Promise<number>((res) => {
    const s = createServer();
    s.listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });
  const base = `http://localhost:${port}`;
  const env = { ...process.env, PORT: String(port), DB_FILE: file };
  const proc = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    for (let i = 0; ; i++) {
      try {
        await fetch(`${base}/api/me`);
        break;
      } catch {
        if (i > 200) throw new Error('test server did not start');
        await sleep(100);
      }
    }
    const api = async (method: string, path: string, body?: unknown, token?: string) => {
      const r = await fetch(`${base}/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
    };
    const tok: Record<string, string> = {};
    const chars: Record<string, number> = {};
    for (const u of ['boss1', 'player1']) {
      tok[u] = (await api('POST', '/register', { username: u, password: 'secret123' })).data.token;
      chars[u] = (await api('POST', '/characters', { name: `C_${u}`, classId: 'sword' }, tok[u])).data.id;
    }
    spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'boss1', 'owner'], { cwd: root, env });

    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const msgs: any[] = [];
    await new Promise<void>((res, rej) => {
      const timer = setTimeout(() => rej(new Error('join timed out')), 10_000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token: tok.player1, characterId: chars.player1 }));
      ws.onmessage = (e) => {
        const m = JSON.parse(String(e.data));
        msgs.push(m);
        if (m.t === 'snap') {
          clearTimeout(timer);
          res();
        }
      };
    });
    // Sent a moment after joining (MARKET_JOIN_NOTE_MS).
    await sleep(3600);
    ok(msgs.find((m) => m.t === 'lbConf')?.v.on === true, 'a player learns on joining that the boards are open');
    const ask = (q: LbQuery) => ws.send(JSON.stringify({ t: 'act', a: 'leaderboard', q }));
    ask({ board: 'level' });
    ask({ board: 'cards' });
    ask({ board: 'gold' });
    await sleep(900);
    const got = msgs.filter((m) => m.t === 'leaderboard').map((m) => m.q.board);
    ok(got.join() === 'level,gold', `requests arriving together: the newest is still answered, a little later (${got.join()})`);
    ok(msgs.find((m) => m.t === 'leaderboard')?.v.rows[0]?.names[0] === 'C_player1', 'the level board over the socket, without the admin');

    ok((await api('GET', '/admin/leaderboard', undefined, tok.player1)).status === 403, 'a player cannot read the admin tool');
    ok((await api('POST', '/admin/leaderboard', { overrides: { on: false } }, tok.player1)).status === 403, 'nor save');
    ok((await api('GET', '/admin/leaderboard', undefined, tok.boss1)).data.config.top === 10, 'the owner reads it');
    ok((await api('POST', '/admin/leaderboard', { overrides: { top: 5 } }, tok.boss1)).status === 400, 'bad values refused');
    ok((await api('POST', '/admin/leaderboard', { overrides: { on: false } }, tok.boss1)).status === 200, 'switched off');
    await sleep(400);
    ok(msgs.filter((m) => m.t === 'lbConf').at(-1)?.v.on === false, 'a player online hears it at once');
    ok((await api('GET', '/admin/leaderboard/records?boss=yeti&mode=solo', undefined, tok.boss1)).data.rows.length === 0, 'the records list');
    ok((await api('POST', '/admin/leaderboard/records/999/delete', {}, tok.boss1)).status === 404, 'deleting nothing');
    ws.close();
  } finally {
    proc.kill();
    await sleep(300);
  }
}
