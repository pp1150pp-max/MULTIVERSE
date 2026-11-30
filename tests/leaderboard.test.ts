// Leaderboards (owner 2026-11-29, docs/systems/leaderboard.md): the rules, the four boards, who is hidden, the kept
// copy, boss records out of a real boss room, and the weekly rewards by mail (a throwaway database and a fake clock),
// cleaning the boards (filters, the trash, test accounts), then a real game server for the requests over the socket and
// the /admin tool with its rights and audit. Nothing here touches server/data.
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
  cleanLbFilter, cleanLbOverrides, cleanLbQuery, lbBosses, lbConfig, lbDayStart, lbTime, lbWeek, lbWeekEnd, LB_DEFAULT, LB_MODES, LB_TRASH_DAYS,
  type LbOverrides, type LbQuery,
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
  const soloRows = () => lb.adminFind({ boss: 'yeti', mode: 'solo' }).rows;
  const row = soloRows().find((r) => r.members[0].name === 'Ann' && r.ms === 45_000)!;
  ok(soloRows().some((r) => r.hidden), 'the admin list marks the hidden');
  ok(lb.adminDelete([row], 'Tester').length === 1 && lb.adminDelete([row], 'Tester').length === 0, 'deleted once');
  ok(view(ann, all).rows.find((r) => r.names[0] === 'Ann')?.value === 60_000, 'the older best is back, at once');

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

  cleaning(join(dir, 'clean.db'));

  await server(join(dir, 'server.db'));
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may still hold the database file */ }
}
finish('leaderboard');

// ---------------------------------------------------------------- cleaning the boards (/admin)
function cleaning(file: string): void {
  // ---- the filter: anything unreadable is refused, never dropped
  ok(['x', [], { acount: 1 }, { boss: 'green_slime' }, { mode: 'duo' }, { account: 'abc' }, { char: 0 }, { from: '2026-02-30' }, { from: 'today' },
    { from: '2026-12-02', to: '2026-12-01' }, { q: 'x'.repeat(41) }].every((f) => typeof cleanLbFilter(f) === 'string'), 'bad filters refused');
  ok(JSON.stringify(cleanLbFilter({ boss: '', q: '  ', account: '7', from: '2026-12-01' })) === '{"account":7,"from":"2026-12-01"}', 'empty parts mean not set');
  ok(lbDayStart('2026-12-01') === at('2026-11-30T17:00:00Z'), 'a filter day is a Thai day');

  const db = new Db(file);
  // A Wednesday well after the characters are made, so a few days either way stay in one week.
  let now = lbWeekEnd(Date.now()) + 2 * 86_400_000;
  const lb = new Leaderboard(db, () => now);
  const make = (account: string, name: string, patch: Partial<CharacterData> = {}) => {
    const acc = db.findAccount(account)?.id ?? db.createAccount(account, 'x')!;
    const data = { ...newCharacterData(name, 'sword'), ...patch };
    const c = db.createCharacter(acc, data);
    db.saveCharacter(c.id, data);
    return { a: acc, c: c.id, n: name };
  };
  const real = make('realplayer', 'Real', { level: 20, gold: 10 });
  const pal = make('pal', 'Pal_100%', { level: 10, gold: 20 });
  const tester = make('tester', 'Dummy', { level: 70, gold: 999 });
  const gm = make('staff', 'Staff', { level: 80, gold: 5000 });
  db.setAdminRole(gm.a, 'gm');
  db.addAlbumCard(tester.a, CARD_DEFAULTS[0].id);
  db.addAlbumCard(real.a, CARD_DEFAULTS[0].id);

  const run = (ms: number, ...members: (typeof real)[]) => lb.record({ boss: 'yeti', keys: 1, ms, entrants: members.length, members });
  const week = { board: 'boss', boss: 'yeti', mode: 'solo', period: 'week' } as const;
  const names = (q: LbQuery) => lb.view(real.a, real.c, q)!.rows.map((r) => r.names.join('+')).join();
  const stored = () => lb.adminFind({}).total;

  // ---- staff runs are not stored (switch on in the code)
  run(1000, gm);
  run(2000, real, gm);
  ok(stored() === 0, 'an admin’s run is not stored, nor a party with an admin in it');
  ok(typeof lb.setOverrides({ skipStaffRuns: false }) === 'object', 'switch saved');
  run(1000, gm);
  ok(stored() === 1 && lb.adminFind({}).rows[0].hidden, 'switch off: stored, still hidden');
  lb.setOverrides({});
  lb.adminDelete(lb.adminFind({}).rows, 'Tester');

  // ---- a test account: off every board at once, and its new runs are not stored
  run(30_000, tester);
  run(50_000, real);
  run(40_000, real, tester);
  ok(names(week) === 'Dummy,Real' && names({ board: 'level' }) === 'Dummy,Real,Pal_100%', 'listed before the mark');
  ok(lb.setTest(tester.a, true, 'Tester') && !lb.setTest(tester.a, true, 'Tester'), 'marked once');
  ok(names(week) === 'Real' && names({ ...week, mode: 'party' }) === '', 'gone from the boss boards, the party row whole');
  ok(names({ board: 'level' }) === 'Real,Pal_100%' && names({ board: 'gold' }) === 'Pal_100%,Real' && names({ board: 'cards' }) === 'Real', 'and from level, gold and cards at once');
  ok(lb.adminPeople('level').every((p) => p.accountId !== tester.a) && lb.adminPeople('level')[0].username === 'realplayer', 'the admin’s view of a board');
  const before = stored();
  run(1000, tester);
  run(1000, pal, tester);
  ok(stored() === before, 'a test account’s new runs are not stored');
  ok(lb.adminTests().map((t) => `${t.username}:${t.by}`).join() === 'tester:Tester', 'the list of test accounts');
  ok(lb.setTest(tester.a, false, 'Tester') && names(week) === 'Dummy,Real', 'unmarked: the old records are back');

  // ---- finding records
  run(60_000, pal);
  ok(lb.adminFind({ q: 'dumm' }).total === 2 && lb.adminFind({ q: 'realplay' }).total === 2, 'by character or account name');
  ok(lb.adminFind({ q: '%' }).total === 1 && lb.adminFind({ q: '_100%' }).total === 1, '% and _ are only themselves');
  ok(lb.adminFind({ account: tester.a }).total === 2 && lb.adminFind({ char: pal.c }).total === 1, 'exactly one account or character');
  ok(lb.adminFind({ account: tester.a, mode: 'solo' }).total === 1 && lb.adminFind({ boss: 'forest_bear' }).total === 0, 'the parts narrow each other');
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  ok(lb.adminFind({ from: today, to: today }).total === 4, 'made today');
  ok(lb.adminFind({ to: '2020-01-01' }).total === 0 && lb.adminFind({ from: '2099-01-01' }).total === 0, 'other days');

  // ---- the ticked rows: a row a newer run has replaced is left alone
  const old = lb.adminFind({ char: pal.c }).rows[0];
  now += 1000;
  run(55_000, pal);
  ok(lb.adminDelete([old], 'Tester').length === 0 && lb.adminFind({ char: pal.c }).total === 1, 'stale tick: nothing');

  // ---- everything a filter matches, only while the count still holds
  ok(lb.adminDeleteMatching({ account: tester.a }, 1, 'Tester') === null && stored() === 4, 'count changed: nothing deleted');
  ok(lb.adminDeleteMatching({ account: tester.a }, 2, 'Tester')?.length === 2 && stored() === 2, 'one person’s records, solo and party');
  ok(names(week) === 'Real,Pal_100%' && names({ ...week, mode: 'party' }) === '', 'the boards follow at once');
  const bin = () => lb.adminTrash().rows;
  const mine = bin().filter((r) => r.members.some((m) => m.a === tester.a));
  ok(mine.length === 2 && mine.every((r) => r.deletedBy === 'Tester' && r.expiresAt === now + LB_TRASH_DAYS * 86_400_000), 'in the trash, with who and until when');

  // ---- putting back
  const back = mine.find((r) => r.mode === 'solo')!;
  ok(lb.adminRestore([back.id], 'Tester').restored.length === 1 && names(week) === 'Dummy,Real,Pal_100%', 'restored, on the board at once');
  ok(lb.adminRestore([back.id], 'Tester').restored.length === 0, 'once');
  // A faster run since: the deleted one stays in the trash. A slower one is replaced and goes to the trash.
  lb.adminDeleteMatching({ char: real.c, mode: 'solo' }, 1, 'Tester');
  run(45_000, real);
  const realBin = () => bin().filter((r) => r.mode === 'solo' && r.members[0].c === real.c);
  const slowOld = realBin().find((r) => r.ms === 50_000)!;
  ok(lb.adminRestore([slowOld.id], 'Tester').blocked.length === 1 && names(week).startsWith('Dummy,Real') && realBin().length === 1, 'a faster record stays');
  lb.adminDeleteMatching({ char: real.c, mode: 'solo' }, 1, 'Tester');
  run(70_000, real);
  ok(lb.adminRestore([slowOld.id], 'Tester').restored.length === 1, 'a slower one gives way');
  ok(lb.view(real.a, real.c, week)!.mine?.value === 50_000 && realBin().some((r) => r.ms === 70_000), 'and is in the trash itself');
  // Both deleted runs of one team’s week at once: the faster comes back.
  lb.adminDeleteMatching({ char: real.c, mode: 'solo' }, 1, 'Tester');
  const both = lb.adminRestore(realBin().map((r) => r.id), 'Tester');
  ok(both.restored.length === 1 && both.blocked.length === realBin().length && lb.view(real.a, real.c, week)!.mine?.value === 45_000, 'the best of them');

  // ---- seven days, then gone
  const last = Math.max(...bin().map((r) => r.expiresAt));
  now = last - 1;
  ok(lb.adminTrash().total > 0, 'the newest is still there just before');
  now = last;
  ok(lb.adminTrash().total === 0, 'gone after');

  // ---- a week whose records were all deleted still closes: putting them back later pays nothing
  db.lbMarkPaid(lbWeek(now - 7 * 86_400_000), now);
  lb.payWeeks();
  run(20_000, pal);
  lb.adminDeleteMatching({ from: '2026-01-01' }, stored(), 'Tester');
  ok(stored() === 0, 'the whole board reset');
  now = lbWeekEnd(now) + 60_000;
  ok(lb.payWeeks() === 0 && db.lbPendingWeeks(lbWeek(now)).length === 0, 'the empty week is dealt with');
  ok(lb.adminRestore(bin().map((r) => r.id), 'Tester').restored.length > 0 && lb.payWeeks() === 0, 'restored later: no reward');

  // ---- a test account is not rewarded
  run(10_000, pal);
  run(12_000, real);
  lb.setTest(pal.a, true, 'Tester');
  now = lbWeekEnd(now) + 60_000;
  lb.payWeeks();
  ok(db.mailInbox(pal.a, pal.c, now).length === 0 && db.mailInbox(real.a, real.c, now).length === 1, 'the next place moves up');
}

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
    ws.close();

    // ---- cleaning the boards: owner and GMs, never players; every change in the audit
    const side = new Db(file);
    for (const u of ['gm1', 'cheater']) {
      tok[u] = (await api('POST', '/register', { username: u, password: 'secret123' })).data.token;
      chars[u] = (await api('POST', '/characters', { name: `C_${u}`, classId: 'sword' }, tok[u])).data.id;
    }
    spawnSync(process.execPath, ['--import', 'tsx', 'server/admin-role.ts', 'gm1', 'gm'], { cwd: root, env });
    const accountOf = (u: string) => side.findAccount(u)!.id;
    const put = (u: string, ms: number) => side.lbBossPut({
      boss: 'yeti', mode: 'solo', week: lbWeek(Date.now()), team: String(chars[u]), ms,
      members: JSON.stringify([{ c: chars[u], a: accountOf(u), n: `C_${u}` }]), at: Date.now(),
    });
    put('cheater', 100);
    put('player1', 60_000);
    const list = async (query = '') => (await api('GET', `/admin/leaderboard/records${query}`, undefined, tok.gm1)).data;
    const routes: [string, string, unknown?][] = [
      ['GET', '/records'], ['POST', '/records/delete', { filter: {}, expect: 2 }], ['GET', '/trash'], ['POST', '/trash/restore', { ids: [1] }],
      ['GET', '/people?board=level'], ['GET', '/accounts?q=a'], ['GET', '/tests'], ['POST', '/tests', { accountId: accountOf('cheater'), on: true }],
    ];
    for (const [method, path, body] of routes) {
      const player = await api(method, `/admin/leaderboard${path}`, body, tok.player1);
      const nobody = await api(method, `/admin/leaderboard${path}`, body);
      ok(player.status === 403 && nobody.status >= 401 && nobody.status <= 403, `players and strangers cannot ${method} ${path} (${player.status}, ${nobody.status})`);
    }
    ok((await list()).total === 2, 'nothing was changed by them; a GM reads the records');
    ok((await api('GET', '/admin/leaderboard', undefined, tok.gm1)).status === 403
      && (await api('POST', '/admin/leaderboard', { overrides: {} }, tok.gm1)).status === 403, 'the settings stay the owner’s');
    ok((await list('?q=C_cheat')).total === 1, 'search over the API');
    ok((await api('GET', '/admin/leaderboard/records?from=2026-13-01', undefined, tok.gm1)).status === 400, 'a bad filter refused');
    const del = (body: unknown) => api('POST', '/admin/leaderboard/records/delete', body, tok.gm1);
    ok((await del({})).status === 400 && (await del({ refs: [] })).status === 400 && (await del({ refs: [{ id: 'x', at: 1 }] })).status === 400
      && (await del({ filter: { acount: 1 }, expect: 2 })).status === 400 && (await del({ filter: {} })).status === 400
      && (await del({ refs: [{ id: 1, at: 1 }], filter: {}, expect: 2 })).status === 400, 'bad deletes refused');
    ok((await del({ filter: {}, expect: 1 })).status === 409 && (await del({ refs: [{ id: 999, at: 1 }] })).status === 404 && (await list()).total === 2, 'a changed count or a missing row: nothing deleted');
    const [target] = (await list(`?account=${accountOf('cheater')}`)).rows;
    ok((await del({ refs: [{ id: target.id, at: target.at }] })).data.deleted === 1 && (await list()).total === 1, 'a ticked row deleted');
    const trash = (await api('GET', '/admin/leaderboard/trash', undefined, tok.gm1)).data;
    ok(trash.total === 1 && trash.rows[0].deletedBy === 'gm1', 'it is in the trash');
    ok((await api('POST', '/admin/leaderboard/trash/restore', { ids: [trash.rows[0].id] }, tok.gm1)).data.restored === 1 && (await list()).total === 2, 'and comes back');
    ok((await del({ filter: { boss: 'yeti' }, expect: 2 })).data.deleted === 2 && (await list()).total === 0, 'a board reset by filter');
    const flag = (u: string, on: boolean, who = tok.gm1) => api('POST', '/admin/leaderboard/tests', { accountId: accountOf(u), on }, who);
    ok((await flag('boss1', true)).status === 403, 'a GM cannot mark the owner');
    ok((await flag('cheater', true)).data.rows.length === 1 && side.lbIsTest(accountOf('cheater')), 'a GM marks a test account');
    ok((await api('GET', '/admin/leaderboard/accounts?q=cheat', undefined, tok.gm1)).data.rows[0].test === true, 'the search shows the mark');
    ok((await api('GET', '/admin/leaderboard/people?board=level', undefined, tok.gm1)).data.rows.every((r: any) => r.username !== 'cheater'), 'off the board at once');
    ok((await flag('cheater', false, tok.boss1)).data.rows.length === 0, 'and unmarked');
    ok((await api('POST', '/admin/leaderboard/tests', { accountId: 99999, on: true }, tok.boss1)).status === 404, 'no such account');
    const audit = side.auditLog(50).map((r) => `${r.action} ${r.admin}`);
    const count = (what: string) => audit.filter((x) => x === what).length;
    ok(count('leaderboard-delete gm1') === 2 && count('leaderboard-restore gm1') === 1 && count('leaderboard-test gm1') === 1
      && count('leaderboard-test boss1') === 1 && count('leaderboard boss1') === 1, `every change is in the audit (${audit.join(', ')})`);
    ok(side.auditLog(50).some((r) => r.action === 'leaderboard-delete' && r.details.includes('C_cheater') && r.details.includes('C_player1')), 'with what was removed');
  } finally {
    proc.kill();
    await sleep(300);
  }
}
