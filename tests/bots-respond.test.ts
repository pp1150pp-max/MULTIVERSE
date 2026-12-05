// Player bots, PR 4 (docs/systems/bots.md "เมื่อผู้เล่นทำอะไรกับบอท"): what happens when real players act on bots, without
// a server. Friend requests to a bot (online or not) wait and go by the plan's rule, in the same words as to a person;
// blocks on bots are saved and survive a restart; a bot's row carries an account id no account has; a retired name is
// not found; the pending / block caps count bots too. Party invites to a bot "in a party" are refused like a member of
// another party, at the same step; others run out. The director rolls "in a party" per session, reports every bot that
// leaves, and a bot body keeps away from whoever blocked it.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db } from '../server/db';
import { BOT_REQUEST_MS, Friends, type FriendActor } from '../server/friends';
import { Parties, type PartyChar } from '../server/party';
import { Channels } from '../server/channels';
import { BotDirector } from '../server/bots';
import { Puppet, seeded, townSpot } from '../server/botPuppet';
import { botNamesIn } from '../server/reports';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData } from '../src/shared/sim/Player';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { FRIEND_PENDING_MAX, type FriendChar } from '../src/shared/friends';
import { INVITE_TTL } from '../src/shared/party';
import { readBotConfig, type BotConfig, type BotDraft, type BotRow } from '../src/shared/bots';
import { CLASS_IDS } from '../src/shared/data/classes';
import { finish, ok } from './check';

const dir = mkdtempSync(join(tmpdir(), 'multiverse-bots-respond-'));
// The database stamps rows with Date.now(), so the fake clock runs from it (plus the jumps the test makes).
let clock = 0;
const now = () => Date.now() + clock;

try {
  // ====================================================== friends
  const db = new Db(join(dir, 'test.db'));
  const lines = new Map<number, string[]>();
  const changed: number[] = [];
  const botOnline = new Map<number, FriendChar>();
  const host = {
    playing: () => null,
    tell: (acc: number, text: string) => lines.set(acc, [...(lines.get(acc) ?? []), text]),
    changed: (acc: number) => changed.push(acc),
    botPlaying: (id: number) => botOnline.get(id) ?? null,
    botLastZone: () => 'nexus_city',
  };
  const fr = new Friends(db, host, now);
  const last = (acc: number) => (lines.get(acc) ?? []).at(-1) ?? '';
  let n = 0;
  const member = (name: string): FriendActor => {
    const id = db.createAccount(`user${n++}`, 'x')!;
    db.createCharacter(id, newCharacterData(name, 'sword'));
    return { accountId: id, guest: false };
  };
  const a = member('Alpha');
  // A Guest that was deleted leaves a gap in the account ids (what a bot's row borrows).
  const g = db.createGuest('g-1', newCharacterData('Guesty', 'mage'));
  const b = member('Bravo');
  db.deleteGuest(g.accountId);
  const draft = (name: string): BotDraft => ({ name, classId: 'mage', level: 12, habit: 'town', look: { seed: 3 } });
  const beam = db.addBot(draft('NongBeam')) as number;
  const krob = db.addBot(draft('MooKrob')) as number;
  const gone = db.addBot(draft('Retiro')) as number;
  db.botPlayed(gone);
  ok(db.removeBot(gone) === 'retired', 'a bot that played is retired, its name kept');

  // ---- a request to an offline bot: found, accepted, same words as to a person
  ok(fr.request(a, 'Bravo') === null && fr.request(a, 'nongbeam') === null, 'a request to an offline person and to an offline bot (any case) both go out');
  const said = lines.get(a.accountId) ?? [];
  ok(said.includes('ส่งคำขอเป็นเพื่อนถึง Bravo แล้ว') && said.includes('ส่งคำขอเป็นเพื่อนถึง NongBeam แล้ว'), 'the same line for both');
  ok(fr.request(a, 'NongBeam') === 'ส่งคำขอถึง NongBeam ไว้แล้ว รอคำตอบอยู่' && fr.request(a, 'Bravo') === 'ส่งคำขอถึง Bravo ไว้แล้ว รอคำตอบอยู่', 'asking twice: the same refusal');
  ok(fr.request(a, 'Retiro') === 'ไม่พบตัวละครชื่อนี้', 'a retired bot name is not found (like a deleted character)');
  ok(!db.hasFriendRequest(a.accountId, beam), 'nothing about the bot goes into friend_requests');
  const out = fr.view(a.accountId).outgoing;
  const rowB = out.find((e) => e.char?.name === 'Bravo')!;
  const rowBot = out.find((e) => e.char?.name === 'NongBeam')!;
  ok(out.length === 2 && out[0] === rowB && out[1] === rowBot, 'outgoing in the order sent, the bot among the others');
  ok(JSON.stringify(Object.keys(rowBot)) === JSON.stringify(Object.keys(rowB)) && JSON.stringify(Object.keys(rowBot.char!)) === JSON.stringify(Object.keys(rowB.char!)), 'the bot row has exactly the fields of a person’s');
  ok(rowBot.acc === g.accountId, `the bot row’s account id is the deleted Guest’s gap (${rowBot.acc})`);
  ok(rowBot.acc > 0 && rowBot.acc < b.accountId && !db.accountName(rowBot.acc), 'a positive id below the newest account, owned by no account');
  ok(db.botAlias(beam) === rowBot.acc, 'the same id every time');
  ok(db.botAlias(krob) !== rowBot.acc, 'another bot gets another id');
  ok(!rowBot.online && rowBot.char?.zone === 'nexus_city' && rowBot.char.lv === 12, 'offline: shown like an offline person (level, last map)');

  // ---- it waits while the bot is online, and goes once the bot has come and left
  botOnline.set(beam, { name: 'NongBeam', cls: 'mage', lv: 12, zone: 'nexus_city', ch: 3 });
  fr.botTick();
  const on = fr.view(a.accountId).outgoing.find((e) => e.char?.name === 'NongBeam')!;
  ok(on.online && on.char?.ch === 3, 'the bot came online: the row shows it online, with its CH');
  botOnline.delete(beam);
  changed.length = 0;
  fr.botTick();
  ok(!fr.view(a.accountId).outgoing.some((e) => e.char?.name === 'NongBeam') && changed.includes(a.accountId), 'the bot left: the request is gone and the window updates');
  ok(fr.view(a.accountId).outgoing.length === 1, 'the request to the person stays');

  // ---- a request to a bot that never comes goes after 24 h; cancelling by the row's id
  ok(fr.request(a, 'MooKrob') === null, 'a request to another offline bot');
  clock += BOT_REQUEST_MS - 1000;
  fr.botTick();
  ok(fr.view(a.accountId).outgoing.some((e) => e.char?.name === 'MooKrob'), 'still waiting just under 24 h');
  clock += 2000;
  fr.botTick();
  ok(!fr.view(a.accountId).outgoing.some((e) => e.char?.name === 'MooKrob'), 'gone after 24 h');
  clock += 20_000;
  ok(fr.request(a, 'MooKrob') === null, 'asked again');
  const krobAcc = fr.view(a.accountId).outgoing.find((e) => e.char?.name === 'MooKrob')!.acc;
  ok(fr.cancel(a, krobAcc) === null && !fr.view(a.accountId).outgoing.some((e) => e.char?.name === 'MooKrob'), 'cancel with the row’s id takes it back');

  // ---- the pending cap counts requests to bots
  clock += 20_000;
  ok(fr.request(a, 'NongBeam') === null, 'one request to a bot waiting');
  for (let i = 0; i < FRIEND_PENDING_MAX - 2; i++) {
    member(`Filler${i}`);
    fr.request(a, `Filler${i}`);
  }
  member('OneMore');
  ok(fr.request(a, 'OneMore')?.includes(`${FRIEND_PENDING_MAX} คำขอ`), `the ${FRIEND_PENDING_MAX}-pending cap counts the bot request`);

  // ---- blocks on a bot: saved, same words, ends the request, survive a restart
  const c = member('Charlie');
  clock += 20_000;
  ok(fr.request(c, 'NongBeam') === null, 'Charlie asks the bot');
  ok(fr.block(c, 'Bravo') === null && fr.block(c, 'NongBeam') === null, 'Charlie blocks a person and the bot');
  ok(last(c.accountId) === 'บล็อก NongBeam แล้ว — เขาจะส่งคำขอเพื่อน กระซิบ ชวนปาร์ตี้ หรือขอเทรดหาคุณไม่ได้', 'the same line as for a person');
  ok(!fr.view(c.accountId).outgoing.length, 'the block ended the waiting request');
  ok(fr.block(c, 'NongBeam') === 'บล็อก NongBeam ไว้อยู่แล้ว', 'blocking twice: the same refusal as for a person');
  ok(fr.request(c, 'NongBeam') === 'คุณบล็อก NongBeam ไว้ — ปลดบล็อกก่อนถึงจะเพิ่มเพื่อนได้', 'a request to a bot you blocked: the same refusal');
  ok(fr.block(c, 'Retiro') === 'ไม่พบตัวละครชื่อนี้', 'a retired name cannot be blocked (not found)');
  const blocked = fr.view(c.accountId).blocked;
  ok(blocked.length === 2 && blocked[1]!.name === 'NongBeam' && blocked[1]!.acc === db.botAlias(beam), 'the block list shows it, in order, with its row id');
  ok(fr.botBlockers(beam)?.has(c.accountId) === true, 'the bot knows who blocked it');
  const fr2 = new Friends(db, host, now);
  ok(fr2.botBlockers(beam)?.has(c.accountId) === true && fr2.view(c.accountId).blocked.some((e) => e.name === 'NongBeam'), 'after a restart: still blocked');
  ok(fr2.unblock(c, db.botAlias(beam)) === null && last(c.accountId) === 'ปลดบล็อก NongBeam แล้ว', 'unblock by the row id, the same line as for a person');
  ok(!fr2.botBlockers(beam) && !fr2.view(c.accountId).blocked.some((e) => e.name === 'NongBeam'), 'unblocked');
  ok(fr2.unblock(c, db.botAlias(beam)) === null, 'unblocking again does nothing');

  // ---- a real account taking a bot's id gets it; the bot gets another
  const fresh = new Db(join(dir, 'fresh.db'));
  const lone = fresh.addBot(draft('Solo')) as number;
  const first = fresh.botAlias(lone);
  ok(first === 1, `a brand-new database (no gap): the next id up (${first})`);
  const realAcc = fresh.createAccount('newcomer', 'x')!;
  ok(realAcc === first && fresh.botByAlias(first) === undefined, 'a real account took that id: it is the account’s now');
  ok(fresh.botAlias(lone) !== first && fresh.botByAlias(fresh.botAlias(lone)) === lone, 'the bot moved to another id');

  // ---- reports: which bot names a text mentions
  ok(JSON.stringify(botNamesIn('nongbeam ด่าผมในแชท', ['NongBeam', 'MooKrob'])) === '["NongBeam"]', 'a report naming a bot (any case) is tagged');
  ok(botNamesIn('แลคมาก', ['NongBeam']).length === 0, 'one that names none is not');

  // ====================================================== party invites
  const told: [number, string][] = [];
  const popups: number[] = [];
  const parties = new Parties({
    notice: () => {}, moved: () => {}, invited: (to) => popups.push(to), inviteGone: () => {}, tell: (id, text) => told.push([id, text]),
  }, now);
  const pc = (charId: number, name: string, extra: Partial<PartyChar> = {}): PartyChar => ({ charId, accountId: charId, name, cls: 'sword', level: 10, guest: false, ...extra });
  const lead = pc(1, 'Leader');
  const busyBot = pc(-7, 'PloyZa', { otherParty: true });
  const freeBot = pc(-8, 'Tonkla_99');
  ok(parties.invite(lead, busyBot, false) === 'PloyZa อยู่ในปาร์ตี้อื่นอยู่แล้ว — ต้องออกจากปาร์ตี้เดิมก่อน', 'no party yet: a bot "in a party" gets the other-party line at once');
  ok(!parties.of(1), 'and no party was made for nothing (as with a real member of another party)');
  ok(parties.invite(lead, freeBot, false) === null && popups.at(-1) === -8, 'a free bot: the invite goes out (no window anywhere to pop up)');
  ok(told.some(([id, t]) => id === 1 && t === 'ส่งคำชวนปาร์ตี้ถึง Tonkla_99 แล้ว'), 'the leader is told it went out');
  ok(parties.invite(lead, busyBot, false) === 'PloyZa อยู่ในปาร์ตี้อื่นอยู่แล้ว — ต้องออกจากปาร์ตี้เดิมก่อน', 'leading a party: the same line for the busy bot');
  const realOther = pc(3, 'Realy');
  parties.create(realOther);
  ok(parties.invite(lead, realOther, false) === 'Realy อยู่ในปาร์ตี้อื่นอยู่แล้ว — ต้องออกจากปาร์ตี้เดิมก่อน', 'a real member of another party gets the very same line');
  ok(parties.invite(lead, freeBot, false)?.startsWith('ชวน Tonkla_99 ซ้ำได้อีกใน') === true, 'inviting the bot again at once: the usual wait line');
  clock += INVITE_TTL * 1000 + 1;
  parties.tick();
  ok(told.some(([id, t]) => id === 1 && t === 'Tonkla_99 ไม่ได้ตอบรับคำชวนปาร์ตี้ (หมดเวลา)'), 'the bot never answers: the invite runs out with the usual line');

  // ====================================================== the director
  const roster: BotRow[] = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1, name: `Tester${i + 1}`, classId: CLASS_IDS[i % 3]!, level: 10, habit: 'town', look: { seed: 100 + i },
    status: 'active', retiredAt: null, lastPlayed: null, createdAt: 0,
  }));
  let cfg: BotConfig = { ...readBotConfig(null), on: true, hours: Array(24).fill(100), partyPct: 100 };
  const left: [number, string][] = [];
  const zones = Object.values(ZONES);
  const make = () => new BotDirector(new Channels(zones, now), {
    config: () => cfg, roster: () => roster, realOnline: () => 0, left: (id, name) => left.push([id, name]),
  }, now, seeded(7));
  const d1 = make();
  for (let i = 0; i < 30; i++) d1.step();
  ok(d1.count > 0 && d1.all().every((x) => x.inParty), 'partyPct 100: every bot plays in a party');
  const one = d1.all()[0]!;
  ok(d1.byName(one.name.toUpperCase())?.id === one.id, 'found by name, any case');
  ok(d1.get(one.id)?.zone === HUB_ID && d1.zoneOf(one.id) === HUB_ID, 'where it is');
  const before = d1.count;
  d1.clear();
  ok(left.length === before && left.some(([id, name]) => id === one.id && name === one.name), 'every bot that leaves is reported, with its name');
  ok(!d1.byName(one.name) && d1.zoneOf(one.id) === HUB_ID, 'gone, but its last map is remembered');
  cfg = { ...cfg, partyPct: 0 };
  const d2 = make();
  for (let i = 0; i < 30; i++) d2.step();
  ok(d2.count > 0 && d2.all().every((x) => !x.inParty), 'partyPct 0: none does');
  left.length = 0;
  cfg = { ...cfg, on: false, drainMin: 0 };
  const had = d2.count;
  d2.step();
  ok(left.length === had && d2.count === 0, 'the switch going off reports each bot leaving too');

  // ====================================================== keeping away from someone who blocked it
  const sim = new Sim(ZONES[HUB_ID]!);
  const r = seeded(11);
  const near = { x: sim.zone.start.x, z: sim.zone.start.z };
  let far = true;
  for (let i = 0; i < 200; i++) {
    const p = townSpot(sim, { x: near.x + 20, z: near.z + 20 }, r, { r: 6, from: [near] });
    if (p && Math.hypot(p.x - near.x, p.z - near.z) < 6) far = false;
  }
  ok(far, 'a spot to walk to is never within 6 of someone it keeps away from');
  const blocker = { x: 0, z: 0 };
  const pup = new Puppet(sim, 1, newCharacterData('Walker', 'sword'), sim.spawnPoint(), seeded(5), () => ({ r: 6, from: [blocker] }));
  for (let i = 0; i < 30 * 5; i++) pup.step(1 / 30);
  blocker.x = pup.body.x + 1;
  blocker.z = pup.body.z;
  let moved = false;
  for (let i = 0; i < 30 * 8 && !moved; i++) {
    pup.step(1 / 30);
    if (pup.body.moving) moved = true;
  }
  ok(moved, 'someone who blocked it comes up: it walks off within a few seconds');
  for (let i = 0; i < 30 * 20 && pup.body.moving; i++) pup.step(1 / 30);
  ok(Math.hypot(pup.body.x - blocker.x, pup.body.z - blocker.z) >= 6, 'and stops at least 6 away');
} finally {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch { /* Windows may hold the file */ }
}
finish('bots-respond');
