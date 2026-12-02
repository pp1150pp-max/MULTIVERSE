// "ความถี่ดาเมจต่อเนื่อง %" (dotRate, owner 2026-12-02): damage-over-time ticks come more often in the same time, total
// damage up with them, capped by dotRateCap on /admin; and damage-over-time circles slow the monsters inside them
// (each skill's `zoneSlow`, the skills tab's zoneSlowLinger). Old items read back unchanged. Sim only, no server.
import { readFileSync } from 'node:fs';
import { ok, finish } from './check';
import { applyBalance, checkBalance, codeBalance } from '../src/shared/balance';
import { CLASSES, isLearnable, type SkillDef } from '../src/shared/data/classes';
import { makeItem, rollItem, rowRanges, tierRanges, upgradeItem } from '../src/shared/data/items';
import { MONSTERS } from '../src/shared/data/monsters';
import { ZONE_1 } from '../src/shared/data/zones';
import { mulberry32 } from '../src/shared/rng';
import { Sim } from '../src/shared/sim/Sim';
import { Monster } from '../src/shared/sim/Monster';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { castSkill, spreadTicks } from '../src/shared/sim/skills';
import { addDot } from '../src/shared/sim/extraEffects';
import { ITEM_ONLY_STATS, STAT_KEYS, STAT_LABEL, type ClassId, type Item } from '../src/shared/types';

applyBalance({});
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const skill = (cls: ClassId, id: string): SkillDef => CLASSES[cls].skills.filter(isLearnable).find((s) => s.id === id)!;

/**
 * A sim with one tough normal monster pinned at (2, 0), and a player at 0 whose ring carries `rate` % dotRate. `hits`
 * are the hits on it from `src`: a skill id (hits carrying that skill), 'added' (added burns: extra effects / element
 * marks) or 'plain' (hits with no options but the meter's `dot` tag, e.g. Incendiary's burn). The element marks' own burns are left out otherwise.
 */
function arena(cls: ClassId, rate: number, src = ''): { sim: Sim; p: Player; m: Monster; hits: { t: number; mult: number }[] } {
  const sim = new Sim(ZONE_1);
  const p = sim.addPlayer({ ...newCharacterData('T', cls), level: 40 });
  p.x = 0;
  p.z = 0;
  if (rate) {
    const ring = makeItem('ring_copper', 'legendary', 40, cls)!;
    ring.stats = { dotRate: rate };
    ring.lines = undefined;
    p.equipment.ring = ring;
  }
  p.recompute();
  const m = new Monster(9001, MONSTERS.forest_wolf, 10, ZONE_1.spawns[0], 2, 0);
  m.hp = 1e9;
  m.pinnedUntil = 1e9;
  sim.monsters = [m];
  const hits: { t: number; mult: number }[] = [];
  const real = sim.hitMonster.bind(sim);
  sim.hitMonster = ((q: Player, t: Monster, mult: number, opts?: { skill?: SkillDef; noExtra?: boolean; dot?: string }) => {
    const from = opts?.skill?.id ?? (opts?.noExtra ? 'added' : opts && !(Object.keys(opts).length === 1 && opts.dot) ? 'other' : 'plain');
    if (t === m && from === src) hits.push({ t: sim.time, mult });
    return real(q, t, mult, opts as never);
  }) as typeof sim.hitMonster;
  return { sim, p, m, hits };
}
const run = (sim: Sim, secs: number): void => {
  for (let i = 0; i < Math.round(secs / 0.05); i++) sim.step(0.05);
};
const total = (h: { mult: number }[]): number => h.reduce((a, x) => a + x.mult, 0);

// ---------------------------------------------------------- the stat itself
{
  ok(STAT_KEYS.includes('dotRate') && ITEM_ONLY_STATS.includes('dotRate'), 'dotRate is an item-only stat');
  ok(STAT_LABEL.dotRate === 'ความถี่ดาเมจต่อเนื่อง %', 'Thai name');
  ok(codeBalance().dotRateCap === 100, 'cap 100% in code');
  // T1 table (on in code): legendary Lv31–40 tops out at 6 (twice the other mods).
  const [x] = rowRanges('ring_copper', 'legendary', 40, ['dotRate'])!;
  ok(near(x.max, 6, 0.05), `legendary Lv40 T1 top ${x.max} (expected 6)`);
  // Old formula (T1 table off): twice the other mods, legendary Lv40 T1 up to 6.0.
  applyBalance({ statT1: { on: false } });
  const [o] = rowRanges('ring_copper', 'legendary', 40, ['dotRate'])!;
  const t = tierRanges('dotRate', 40, o.lo, o.hi);
  ok(t[0].max === 6, `old formula: legendary Lv40 T1 up to 6.0 (${t[0].min}–${t[0].max})`);
  applyBalance({});
  const drops = Array.from({ length: 3000 }, (_, i) => rollItem(mulberry32(900 + i), 30, 'mage', 0, undefined, 'legendary'));
  ok(drops.some((it) => it.lines?.some((l) => l.stat === 'dotRate')), 'drops can roll it as an extra line');
}

// ---------------------------------------------------------- the spread
{
  const z = spreadTicks(0, 4, 1);
  ok(z.n === 4 && z.gap === 1 && z.mult === 1, '0%: the old 4 ticks, 1 s apart, full damage');
  const h = spreadTicks(0.5, 4, 1);
  ok(h.n === 6 && near(h.gap, 4 / 6) && near(h.mult, 1), '+50%: 6 ticks in the same 4 s, each a full tick');
  const s = spreadTicks(0.03, 4, 1);
  ok(s.n === 4 && near(s.mult, 1.03), '+3%: not one more tick yet, each tick +3% (every % counts)');
  const t = spreadTicks(0.5, 6, 0.5);
  ok(t.n === 9 && near(t.gap * t.n, 3) && near(t.n * t.mult, 9), 'ticks every 0.5 s: same time, × 1.5 in all');
}

// ---------------------------------------------------------- Flame Ground: +50% = 50% more ticks in the same time
{
  const fg = skill('mage', 'mg_flameground');
  const a = arena('mage', 0, 'mg_flameground');
  castSkill(a.sim, a.p, fg, { x: 2, z: 0 }, 1);
  run(a.sim, 6);
  const b = arena('mage', 50, 'mg_flameground');
  castSkill(b.sim, b.p, fg, { x: 2, z: 0 }, 1);
  run(b.sim, 6);
  ok(a.hits.length === 4, `no stat: 4 ticks (${a.hits.length})`);
  ok(b.hits.length === 6, `+50%: 6 ticks (${b.hits.length})`);
  // Same time: every tick lands while the 4 s circle is still there (ticks every 4/6 s instead of every 1 s).
  const span = (h: { t: number }[]) => h[h.length - 1].t - h[0].t;
  ok(span(b.hits) < 4 && near(b.hits[1].t - b.hits[0].t, 4 / 6, 0.051), `in the same 4 s circle, 4/6 s apart (last tick ${span(b.hits).toFixed(2)} s after the first)`);
  ok(near(total(b.hits) / total(a.hits), 1.5), `total damage × 1.5 (${(total(b.hits) / total(a.hits)).toFixed(3)})`);
  // 0%: the old times exactly (0, 1, 2, 3 s after the cast).
  const t0 = a.hits[0].t;
  ok(a.hits.every((x, i) => near(x.t - t0, i, 0.051)), 'no stat: ticks 1 s apart as before');

  // The cap: 250% on the ring counts as the cap (100% in code) = twice the ticks.
  const c = arena('mage', 250, 'mg_flameground');
  castSkill(c.sim, c.p, fg, { x: 2, z: 0 }, 1);
  run(c.sim, 6);
  ok(c.hits.length === 8 && near(total(c.hits) / total(a.hits), 2), `250% stops at the 100% cap: 8 ticks, × 2 (${c.hits.length})`);
  applyBalance({ dotRateCap: 50 });
  const d = arena('mage', 250, 'mg_flameground');
  castSkill(d.sim, d.p, fg, { x: 2, z: 0 }, 1);
  run(d.sim, 6);
  ok(d.hits.length === 6, `cap set to 50% on /admin: 6 ticks (${d.hits.length})`);
  applyBalance({});
}

// ---------------------------------------------------------- other damage over time
{
  // Poison Mist's poison (dot()): 6 s of ticks.
  const a = arena('mage', 0, 'mg_poisonmist');
  castSkill(a.sim, a.p, skill('mage', 'mg_poisonmist'), { x: 2, z: 0 }, 1);
  run(a.sim, 8);
  const b = arena('mage', 50, 'mg_poisonmist');
  castSkill(b.sim, b.p, skill('mage', 'mg_poisonmist'), { x: 2, z: 0 }, 1);
  run(b.sim, 8);
  ok(b.hits.length === 9 && a.hits.length === 6 && near(total(b.hits) / total(a.hits), 1.5), `Poison Mist: ${a.hits.length} → ${b.hits.length} ticks, × 1.5`);
  // Crystal Spikes: paid more often, × 1.5 in all, stacks as before.
  const c = arena('mage', 0, 'mg_crystalspikes');
  castSkill(c.sim, c.p, skill('mage', 'mg_crystalspikes'), { x: 2, z: 0 }, 1);
  run(c.sim, 9);
  const e = arena('mage', 50, 'mg_crystalspikes');
  castSkill(e.sim, e.p, skill('mage', 'mg_crystalspikes'), { x: 2, z: 0 }, 1);
  run(e.sim, 9);
  ok(e.hits.length > c.hits.length && near(total(e.hits) / total(c.hits), 1.5, 0.015), `Crystal Spikes (±1%: timers land on 0.05 s steps): ${c.hits.length} → ${e.hits.length} hits, × ${(total(e.hits) / total(c.hits)).toFixed(3)}`);
  // An added burn (extra effect / element reaction): 3 s.
  const f = arena('mage', 0, 'added');
  addDot(f.sim, f.p, f.m, 'x', 0.2, 3);
  run(f.sim, 5);
  const g = arena('mage', 50, 'added');
  addDot(g.sim, g.p, g.m, 'x', 0.2, 3);
  run(g.sim, 5);
  ok(f.hits.length === 3 && near(total(f.hits), 0.6), `added burn, no stat: 3 ticks as before (${f.hits.length})`);
  ok(g.hits.length === 5 && near(total(g.hits), 0.9), `added burn +50%: 5 ticks, × 1.5 (${g.hits.length}, ${total(g.hits).toFixed(2)})`);
  // A refresh mid-burn still counts by the whole time (no stat: like before).
  const r = arena('mage', 0, 'added');
  addDot(r.sim, r.p, r.m, 'x', 0.2, 3);
  run(r.sim, 1.5);
  addDot(r.sim, r.p, r.m, 'x', 0.2, 3);
  run(r.sim, 5);
  ok(r.hits.length === 5, `refreshed at 1.5 s for 3 s: ticks until 4.5 s, as before (${r.hits.length})`);
  // Gunslinger Incendiary Rounds' burn.
  const gi = skill('gunslinger', 'gs_incendiary');
  const h = arena('gunslinger', 0, 'plain');
  castSkill(h.sim, h.p, gi, { x: 2, z: 0 }, 1);
  run(h.sim, 6);
  const k = arena('gunslinger', 100, 'plain');
  castSkill(k.sim, k.p, gi, { x: 2, z: 0 }, 1);
  run(k.sim, 6);
  const burns = (x: typeof h) => x.hits;
  ok(burns(k).length === burns(h).length * 2 && near(total(burns(k)) / total(burns(h)), 2), `Incendiary burn: ${burns(h).length} → ${burns(k).length} ticks, × 2`);
  // One-shot skills do not change.
  const q = arena('mage', 100, 'mg_flamewave');
  castSkill(q.sim, q.p, skill('mage', 'mg_flamewave'), { x: 2, z: 0 }, 1);
  run(q.sim, 2);
  ok(q.hits.length === 1 && q.hits[0].mult === CLASSES.mage.skills.find((s) => s.id === 'mg_flamewave')!.dmg, 'Flame Wave (one hit) unchanged');
}

// ---------------------------------------------------------- circles slow the monsters inside
{
  const fg = skill('mage', 'mg_flameground');
  ok(fg.params?.zoneSlow?.v === 30, 'Flame Ground slows 30% in code');
  for (const id of ['mg_flameground', 'mg_poisonmist', 'mg_decayring', 'mg_thunderstorm', 'mg_crystalspikes', 'mg_firerain', 'mg_decayfield']) {
    ok(skill('mage', id).params?.zoneSlow?.v === 30, `${id}: zoneSlow 30`);
  }
  ok(codeBalance().skills.zoneSlowLinger === 0.5, 'linger 0.5 s in code');
  const a = arena('mage', 0, 'mg_flameground');
  castSkill(a.sim, a.p, fg, { x: 2, z: 0 }, 1);
  run(a.sim, 0.5);
  ok(near(a.m.speedMult(), 0.7), `inside: speed × 0.7 (${a.m.speedMult()})`);
  // Walk it out of the circle.
  a.m.x = 20;
  run(a.sim, 0.4);
  ok(near(a.m.speedMult(), 0.7), 'just out: still slowed (linger)');
  run(a.sim, 0.6);
  ok(a.m.speedMult() === 1, `1 s out: back to full speed (${a.m.speedMult()})`);
  // A stronger slow is kept.
  const b = arena('mage', 0);
  b.m.slowAmt = 0.5;
  b.m.slowT = 3;
  castSkill(b.sim, b.p, fg, { x: 2, z: 0 }, 1);
  run(b.sim, 0.5);
  ok(near(b.m.speedMult(), 0.5), 'a stronger 50% slow is not replaced');
  // Bosses too.
  const c = arena('mage', 0);
  const boss = new Monster(9002, MONSTERS.forest_bear, 10, ZONE_1.spawns[0], 2, 0);
  boss.hp = 1e9;
  boss.pinnedUntil = 1e9;
  c.sim.monsters.push(boss);
  castSkill(c.sim, c.p, fg, { x: 2, z: 0 }, 1);
  run(c.sim, 0.5);
  ok(boss.isBoss && near(boss.speedMult(), 0.7), 'a boss in the circle is slowed like a skill slow');
  // /admin: 0% = no slow; the linger is checked.
  const t = checkBalance({ skills: { skills: { mg_flameground: { params: { zoneSlow: 0 } } } } }, true);
  ok(!t.error, `zoneSlow 0 accepted (${t.error ?? ''})`);
  applyBalance(t.tuning ?? {});
  const d = arena('mage', 0, 'mg_flameground');
  castSkill(d.sim, d.p, fg, { x: 2, z: 0 }, 1);
  run(d.sim, 0.5);
  ok(d.m.speedMult() === 1, 'zoneSlow 0: not slowed');
  applyBalance({});
  ok(checkBalance({ skills: { zoneSlowLinger: 6 } }, true).error !== undefined && !checkBalance({ skills: { zoneSlowLinger: 1 } }, true).error, 'linger 0–5 s');
  ok(JSON.stringify(checkBalance({ dotRateCap: 100 }, true).tuning) === '{}' && checkBalance({ dotRateCap: 301 }, true).error !== undefined, 'cap: code value not saved, 0–300');
}

// ---------------------------------------------------------- old items and settings saved before it
{
  const old: Item = {
    uid: 'u1', baseId: 'ring_copper', name: 'แหวน', slot: 'ring', rarity: 'legendary', level: 40, value: 100,
    stats: {}, lines: undefined,
  } as unknown as Item;
  const made = rollItem(mulberry32(11), 40, 'mage', 0, undefined, 'legendary');
  made.lines = made.lines!.filter((l) => l.stat !== 'dotRate');
  const json = JSON.stringify(upgradeItem(JSON.parse(JSON.stringify(made)) as Item));
  ok(JSON.stringify(upgradeItem(JSON.parse(json) as Item)) === json, 'a saved item without the stat reads back the same');
  ok(!JSON.parse(json).stats.dotRate, 'and gets none of it');
  ok(old.stats.dotRate === undefined, 'old items have no dotRate (= 0)');
  // Items made and stamped by the code before this change (main, 2026-12-02): with the code's numbers, and with an
  // item multiplier + T1 cells changed. Read back by today's code under the same settings: byte for byte the same.
  const saved = JSON.parse(readFileSync(new URL('./fixtures/items-before-dotrate.json', import.meta.url), 'utf-8')) as Record<'code' | 'tuned', Item[]>;
  for (const [name, tune] of [['code', {}], ['tuned', { itemStatMult: { atk: 1.5, cdr: 2 }, statT1: { cells: { 'extra.atk.3': 40, 'extra.cdr.3': 3.5 } } }]] as const) {
    applyBalance(tune as never);
    const same = saved[name].every((it) => JSON.stringify(upgradeItem(structuredClone(it))) === JSON.stringify(it));
    ok(same, `items saved before it (${name} settings) come back exactly the same`);
  }
  applyBalance({});
  ok(!checkBalance({ cdrCap: 60, affixWeight: { atk: 2 } }, true).error, 'settings saved before it still load');
}

finish('dot-rate');
