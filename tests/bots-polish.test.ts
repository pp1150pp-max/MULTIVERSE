// Player bots, PR 7 (docs/systems/bots.md "PR 7"): plain Channels and Sims, no server.
// - "ลดบอทเมื่อคนจริงถึง N": from N real players the targets fall in a line to none at 2×N, and bots leave one per step.
// - Switching off: bots leave one by one at random over drainMin minutes (0 = all at once); clear() never waits.
// - Daily levels: bots that played go up levelDay levels at Thai midnight, slower from levelSlow, never past the top
//   real level, once per day across restarts.
// - Cash-shop cosmetics: only from the pool (pieces real players bought), by cashPct / skinPct, a skin only of its class.
// - Q/E/R skills: cast like a real player's, every hit a quiet hit on a monster the bot may hunt (no loot, no EXP).
import { finish, ok } from './check';
import { Channels } from '../server/channels';
import { BOT_LEVEL_DAY_SETTING, BotDirector, botNewDay, thaiDay, thaiDayStart, type BotLevelDb } from '../server/bots';
import { BOT_SKILLS, botCharacterData, botCosmetics, Puppet, seeded } from '../server/botPuppet';
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData } from '../src/shared/sim/Player';
import { HUB_ID, ZONES } from '../src/shared/data/zones';
import { botMaps, busyShare, BOTS_SETTING, cleanBotConfig, dailyLevel, readBotConfig, type BotConfig, type BotRow } from '../src/shared/bots';
import { CLASS_IDS, CLASSES } from '../src/shared/data/classes';
import { unlockLevel } from '../src/shared/skillBook';
import type { SimEvent } from '../src/shared/sim/types';

const DT = 1 / 30;
let clock = Date.UTC(2026, 11, 5, 13); // 20:00 Thai time
const now = () => clock;
const zones = Object.values(ZONES);

// ---- the new settings
{
  const d = readBotConfig(null);
  ok(d.drainMin === 10 && d.levelDay[0] === 0 && d.levelDay[1] === 2 && d.levelSlow === 40 && d.skillSec[0] === 10 && d.skillSec[1] === 30, 'code values: drain 10 min, levels 0–2/day (slower from 40), skill every 10–30 s');
  ok(typeof cleanBotConfig({ ...d, drainMin: 61 }) === 'string', 'drain over 60 min refused');
  ok(typeof cleanBotConfig({ ...d, levelDay: [3, 1] }) === 'string', 'level range back to front refused');
  ok(typeof cleanBotConfig({ ...d, skillSec: [0, 301] }) === 'string', 'skill time over 300 s refused');
  ok(typeof cleanBotConfig({ ...d, levelSlow: 0 }) === 'string', 'slow level 0 refused');
  const stored = readBotConfig(JSON.stringify({ drainMin: 3, levelDay: [1, 4], skillSec: [0, 0], levelSlow: 99 }));
  ok(stored.drainMin === 3 && stored.levelDay[1] === 4 && stored.skillSec[1] === 0 && stored.levelSlow === 40, 'stored values read back; a bad one falls back to the code');
}

// ---- busyShare
ok(busyShare(500, 0) === 1, 'N = 0: never cut');
ok(busyShare(9, 10) === 1 && busyShare(10, 10) === 1, 'under / at N: all');
ok(Math.abs(busyShare(15, 10) - 0.5) < 1e-9 && busyShare(20, 10) === 0 && busyShare(50, 10) === 0, '1.5×N → half, 2×N and up → none');

const roster: BotRow[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1, name: `Polish${i + 1}`, classId: CLASS_IDS[i % 3]!, level: 8 + (i % 5), habit: 'town', look: { seed: 500 + i },
  status: 'active', retiredAt: null, lastPlayed: null, createdAt: 0,
}));
// The floor-1 town only (these Lv 8–12 bots never go up to floor 2).
const onlyHub = Object.fromEntries(botMaps().map((m) => [m.id, m.id === HUB_ID ? 10 : 0]));
let cfg: BotConfig = { ...readBotConfig(null), on: true, hours: Array(24).fill(100), maps: { ...onlyHub } };
let real = 0;
const days: { day: number; played: number[] }[] = [];
const director = () => new BotDirector(new Channels(zones, now), {
  config: () => cfg, roster: () => roster, realOnline: () => real, newDay: (day, played) => days.push({ day, played }),
}, now, seeded(7));

// ---- fewer bots when real players are many: targets cut, one leaves per step
{
  const d = director();
  for (let i = 0; i < 40; i++) d.step();
  ok(d.count === 10, `town target 10 with nobody real (got ${d.count})`);
  cfg = { ...cfg, reduceAt: 10 };
  real = 15;
  const before = d.count;
  d.step();
  ok(before - d.count === 1, 'the first step after the cut: one leaves');
  ok(d.live().target === 5 && d.live().busy === 0.5, `15 real with N = 10: target halves (${d.live().target}, busy ${d.live().busy})`);
  let worst = 0;
  for (let i = 0; i < 20; i++) {
    const before = d.count;
    d.step();
    worst = Math.max(worst, before - d.count);
  }
  ok(d.count === 5 && worst === 1, `bots leave one per step down to 5 (got ${d.count}, most in one step ${worst})`);
  real = 25;
  for (let i = 0; i < 20; i++) d.step();
  ok(d.count === 0, '2×N real players and up: no bots');
  real = 0;
  for (let i = 0; i < 40; i++) d.step();
  ok(d.count === 10, 'real players gone: bots come back');
  cfg = { ...cfg, reduceAt: 0 };
}

// ---- switching off: one by one over drainMin minutes
{
  const d = director();
  for (let i = 0; i < 40; i++) d.step();
  ok(d.count === 10, 'ten online before the switch goes off');
  cfg = { ...cfg, on: false, drainMin: 10 };
  d.step();
  const end = d.live().drainEnd;
  ok(d.count >= 8 && end !== null && Math.abs(end - (clock + 10 * 60_000)) < 1000, `switch off: most still here at once (${d.count}), the last leaves in 10 min`);
  let worst = 0;
  const seen: number[] = [];
  for (let s = 0; s < 120; s++) {
    clock += 5_000;
    const before = d.count;
    d.step();
    worst = Math.max(worst, before - d.count);
    seen.push(d.count);
  }
  ok(seen[59]! > 0 && seen[59]! < 10, `after 5 min some left, not all (${seen[59]} still here)`);
  ok(d.count === 0 && d.live().drainEnd === null, 'after 10 min nobody is left');
  ok(worst <= 3, `never a crowd at once (most in one 5 s step: ${worst})`);
  // On again mid-drain: whoever is still here stays.
  cfg = { ...cfg, on: true };
  for (let i = 0; i < 40; i++) d.step();
  cfg = { ...cfg, on: false };
  d.step();
  clock += 60_000;
  d.step();
  const mid = d.count;
  cfg = { ...cfg, on: true };
  d.step();
  clock += 20 * 60_000;
  d.step();
  ok(mid > 0 && d.count >= mid, `switched back on mid-drain: nobody else is sent away (${mid} → ${d.count})`);
  // "ปิดบอททั้งหมดทันที" never waits.
  cfg = { ...cfg, on: false };
  d.step();
  d.clear();
  ok(d.count === 0, 'clear(): all gone at once even while draining');
  cfg = { ...cfg, on: true, drainMin: 10 };
}

// ---- daily levels
{
  const c = { levelDay: [0, 2] as [number, number], levelSlow: 40 };
  const r = seeded(3);
  let over = 0;
  for (let i = 0; i < 500; i++) {
    const lv = 5 + Math.floor(r() * 70);
    const next = dailyLevel(lv, c, 60, r);
    if (next < lv || next - lv > 2 || (next > 60 && next !== lv)) over++;
  }
  ok(over === 0, 'a day: 0–2 levels up, never down, never past the top real level');
  ok(dailyLevel(70, c, 60, r) === 70, 'a bot already above the cap stays where it is');
  ok(dailyLevel(10, { levelDay: [0, 0], levelSlow: 40 }, 80, r) === 10, 'levelDay 0–0: no change');
  let low = 0;
  let high = 0;
  for (let i = 0; i < 400; i++) {
    low += dailyLevel(10, { levelDay: [2, 2], levelSlow: 40 }, 80, r) - 10;
    high += dailyLevel(50, { levelDay: [2, 2], levelSlow: 40 }, 80, r) - 50;
  }
  ok(low === 800 && high > 250 && high < 550, `from levelSlow up each level comes half the time (low ${low / 400}/day, high ${high / 400}/day)`);

  // botNewDay against a little fake database.
  const settings = new Map<string, string>();
  const rows: BotRow[] = roster.slice(0, 6).map((b) => ({ ...b, level: 10, lastPlayed: null }));
  let realLevels = [30];
  const db: BotLevelDb = {
    getSetting: (k) => settings.get(k) ?? null,
    setSetting: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v)),
    botsPlayedSince: (since) => rows.filter((b) => b.status === 'active' && (b.lastPlayed ?? -1) >= since).map((b) => ({ id: b.id, level: b.level })),
    botRoster: () => rows,
    setBotLevels: (list) => list.forEach((x) => (rows.find((b) => b.id === x.id)!.level = x.level)),
    recentRealPlayers: () => ({ levels: realLevels }),
  };
  settings.set(BOTS_SETTING, JSON.stringify({ levelDay: [2, 2] }));
  const day = thaiDay(clock);
  ok(botNewDay(db, day, [1, 2]) === 0 && settings.get(BOT_LEVEL_DAY_SETTING) === String(day), 'the first run ever only notes the day');
  rows[2]!.lastPlayed = thaiDayStart(day) + 3_600_000;
  ok(botNewDay(db, day, [1]) === 0, 'the same day again: nothing');
  ok(botNewDay(db, day + 1, [1]) === 2 && rows[0]!.level === 12 && rows[2]!.level === 12 && rows[1]!.level === 10, 'next day: online-that-day (1) and came-online-that-day (3) go up 2, others stay');
  ok(botNewDay(db, day + 1, [1]) === 0 && rows[0]!.level === 12, 'a restart on the same day never raises twice');
  rows[0]!.level = 29;
  ok(botNewDay(db, day + 2, [1]) === 1 && rows[0]!.level === 30, 'never past the top real level (30)');
  realLevels = [];
  ok(botNewDay(db, day + 3, [2]) === 0 && rows[1]!.level === 10, 'no real players lately: no change');

  // The director tells the world when a Thai day turns over, with who played.
  days.length = 0;
  clock = Date.UTC(2026, 11, 6, 16, 50); // 23:50 Thai time
  const d = director();
  for (let i = 0; i < 10; i++) d.step();
  const online = d.live().bots.map((b) => b.id);
  clock = Date.UTC(2026, 11, 6, 17, 1); // 00:01 next Thai day
  d.step();
  ok(days.length === 2 && days[0]!.played.length === 0 && days[1]!.day === thaiDay(clock) && online.every((id) => days[1]!.played.includes(id)), 'midnight: the world hears the new day and every bot that played');
  clock = Date.UTC(2026, 11, 5, 13);
}

// ---- cash-shop cosmetics: only from the pool, by %, deterministic
{
  const bot = { classId: 'sword' as const, look: { seed: 77 } };
  ok(Object.keys(botCosmetics(bot, { cos: [], cashPct: 100, skinPct: 100 })).length === 0, 'nothing bought by real players: wears nothing (plan §4.4)');
  const w = botCosmetics(bot, { cos: ['wings_angel'], cashPct: 100, skinPct: 100 });
  ok(w.wings === 'wings_angel', '100% with one bought piece: wears it');
  ok(Object.keys(botCosmetics(bot, { cos: ['wings_angel'], cashPct: 0, skinPct: 0 })).length === 0, '0%: wears nothing');
  ok(botCosmetics({ ...bot, classId: 'mage' }, { cos: ['skin_pirate_captain'], cashPct: 0, skinPct: 100 }).skin === undefined, 'a skin only on its own class');
  ok(botCosmetics(bot, { cos: ['skin_pirate_captain'], cashPct: 0, skinPct: 100 }).skin === 'skin_pirate_captain', 'a bought skin of its class at 100%');
  let n = 0;
  for (let s = 1; s <= 1000; s++) if (botCosmetics({ classId: 'mage', look: { seed: s } }, { cos: ['wings_angel', 'pet_cat'], cashPct: 10, skinPct: 10 }).wings) n++;
  const any = Array.from({ length: 1000 }, (_, s) => Object.keys(botCosmetics({ classId: 'mage', look: { seed: s + 1 } }, { cos: ['wings_angel', 'pet_cat'], cashPct: 10, skinPct: 10 })).length > 0).filter(Boolean).length;
  ok(any > 60 && any < 140 && n > 0, `10%: about one bot in ten wears one (${any} of 1000)`);
  const data = botCharacterData({ name: 'Wear', classId: 'sword', level: 20, look: { seed: 77 } }, { cos: ['wings_angel'], cashPct: 100, skinPct: 0 });
  ok(data.cosmetics?.wings === 'wings_angel', 'the character data carries it (the snapshot sends it like a real player’s)');
  ok(JSON.stringify(botCosmetics(bot, { cos: ['wings_angel', 'pet_cat', 'aura_star'], cashPct: 100, skinPct: 0 })) === JSON.stringify(botCosmetics(bot, { cos: ['wings_angel', 'pet_cat', 'aura_star'], cashPct: 100, skinPct: 0 })), 'same bot, same piece every time');
}

// ---- Q/E/R skills: cast for real looks, hits only quiet ones on monsters it may hunt
{
  ok([...BOT_SKILLS].every((id) => CLASS_IDS.some((c) => CLASSES[c].skills.some((s) => s.id === id && (s.kind === 'normal' || s.kind === 'ult')))), 'every listed skill is a real Q/E/R skill');
  const forest = ZONES.emerald_forest!;
  for (const cls of CLASS_IDS) {
    const sim = new Sim(forest);
    for (let i = 0; i < 30; i++) sim.step(DT);
    sim.drainEvents();
    const level = 40;
    ok(CLASSES[cls].skills.some((s) => BOT_SKILLS.has(s.id) && unlockLevel(s) <= level), `${cls}: has a skill it can use at Lv ${level}`);
    const watcher = sim.addPlayer(newCharacterData('Watcher', cls));
    watcher.x = 9999;
    watcher.z = 9999;
    const pup = new Puppet(sim, 1, botCharacterData({ name: `Caster${cls}`, classId: cls, level, look: { seed: 3 } }), sim.spawnPoint(), seeded(5), () => null,
      () => ({ releaseR: 12, respawnMult: 0.3, skillSec: [0.5, 1] }));
    pup.mode = 'farm';
    const loots = sim.loots.length;
    const events: SimEvent[] = [];
    for (let i = 0; i < Math.round(60 / DT); i++) {
      pup.step(DT);
      sim.step(DT);
      events.push(...sim.drainEvents());
    }
    const casts = events.filter((e) => e.t === 'anim' && e.id === pup.body.id && String(e.name).startsWith('skill_')).length;
    ok(casts >= 10, `${cls}: casts skills while farming (${casts} in 60 s)`);
    ok(sim.loots.length === loots && watcher.exp === 0 && pup.body.exp === 0, `${cls}: no loot, no EXP`);
    ok(!events.some((e) => e.t === 'quest' || e.t === 'cardMail' || e.t === 'announce'), `${cls}: no quest / card / announce event`);
    ok(sim.monsters.every((m) => m.damageBy.size === 0), `${cls}: no damage share on any monster`);
    // A monster with a real player near takes nothing from its skills; once removed, nothing at all.
    const m = sim.monsters.find((x) => x.alive && !x.isBoss && !x.summoned)!;
    watcher.x = m.x + 1;
    watcher.z = m.z;
    const hp = m.hp;
    sim.hitMonster(pup.body, m, 5);
    ok(m.hp === hp, `${cls}: a skill hit on a monster with a real player near does nothing`);
    watcher.x = 9999;
    pup.remove();
    sim.hitMonster(pup.body, m, 5);
    ok(m.hp === hp && m.damageBy.size === 0, `${cls}: after its body left, a late hit does nothing`);
  }
}

finish('bots-polish');
