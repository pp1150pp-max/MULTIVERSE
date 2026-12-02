// The damage meter (owner 2026-12-02, docs/systems/dmg-meter.md) on a real Sim, no server: each hit lands in its own row
// (skill, basic attack, damage-over-time tick, element reaction, reflected), only real HP taken counts, a MISS doesn't,
// crits are counted, no meter = nothing counted; fights and fight time; the tick flag on damage numbers; the /admin card.
import { ok, finish } from './check';
import { Sim } from '../src/shared/sim/Sim';
import { ZONES } from '../src/shared/data/zones';
import { CLASSES } from '../src/shared/data/classes';
import { applyBalance, checkBalance, currentBalance } from '../src/shared/balance';
import { DmgMeter, meterKey } from '../src/shared/sim/dmgMeter';
import { castSkill, dot } from '../src/shared/sim/skills';
import { addDot } from '../src/shared/sim/extraEffects';
import { codeDmgMeter, meterAllowed } from '../src/shared/dmgMeterTuning';
import { codeMenuLayout, mergeMenuLayout } from '../src/shared/menuLayout';
import type { SimEvent } from '../src/shared/sim/types';

const fresh = () => {
  const sim = new Sim(ZONES.emerald_forest);
  const p = sim.addPlayer({ name: 'T', classId: 'mage', level: 10, exp: 0, gold: 0, equipment: {}, bag: [] });
  const m = sim.monsters.find((x) => !x.isBoss)!;
  m.hp = 1e9;
  p.x = m.x + 2;
  p.z = m.z;
  p.dmgMeter = new DmgMeter();
  return { sim, p, m, meter: p.dmgMeter };
};
const rows = (meter: DmgMeter) => new Map(meter.snap().a.rows.map((r) => [r[0], r]));
const run = (sim: Sim, secs: number) => {
  for (let t = 0; t < secs; t += 0.05) sim.step(0.05);
};

try {
  applyBalance({});

  // ---- rows by source
  {
    const { sim, p, m, meter } = fresh();
    sim.hitMonster(p, m, 1, { src: 'bolt' });
    sim.hitMonster(p, m, 1, { src: 'bolt' });
    sim.hitMonster(p, m, 1, { src: 'fireball', noElem: true });
    const r = rows(meter);
    ok(r.get('bolt')?.[2] === 2 && r.get('fireball')?.[2] === 1, 'a basic attack and a skill each get their own row with their hit counts');
    const total = [...r.values()].reduce((t, x) => t + x[1], 0);
    ok(total === 1e9 - m.hp, `the meter adds up to the HP the monster lost (${total})`);
  }
  {
    const { sim, p, m, meter } = fresh();
    const sk = CLASSES.mage.skills.find((s) => s.id === 'fireball')!;
    dot(sim, p, m, 0.5, 3, sk, '#f80');
    run(sim, 3.5);
    const r = rows(meter);
    ok(r.get('dot:fireball')?.[2] === 3 && !r.has('fireball'), `a skill's own burn ticks go in "dot:fireball", not the skill's row (${JSON.stringify([...r.keys()])})`);
  }
  {
    const { sim, p, m, meter } = fresh();
    addDot(sim, p, m, 'el_poison', 0.2, 2);
    const evs: SimEvent[] = [];
    for (let t = 0; t < 2.6; t += 0.05) {
      sim.step(0.05);
      evs.push(...sim.drainEvents());
    }
    ok((rows(meter).get('dot:el_poison')?.[2] ?? 0) >= 2, 'an element mark\'s poison ticks go in "dot:el_poison"');
    const nums = evs.filter((e) => e.t === 'text' && (e as { on?: number }).on === m.id) as { dot?: string }[];
    ok(nums.length >= 2 && nums.every((e) => e.dot === 'p'), 'their damage numbers are flagged as poison ticks (green)');
  }
  {
    const { sim, p, m, meter } = fresh();
    sim.hitMonster(p, m, 1, { src: 'fireball', noElem: true });
    const evs = sim.drainEvents().filter((e) => e.t === 'text' && (e as { on?: number }).on === m.id) as { dot?: string }[];
    ok(evs.length === 1 && evs[0].dot === undefined, 'a plain hit\'s number carries no tick flag');
    sim.hitMonster(p, m, 1, { src: 'frostnova' });
    sim.hitMonster(p, m, 1, { src: 'mg_chainlightning' });
    ok(rows(meter).has('rx:water+lightning'), 'an element reaction\'s own hit goes in "rx:water+lightning"');
    sim.hitMonster(p, m, 0.5, { reflected: true, maxMult: 0.5 });
    ok(rows(meter).has('reflect'), 'damage bounced back goes in "reflect"');
  }
  // The mage's damage-over-time line (owner: "not strong"): its ground / ring / crystal ticks are ticks too.
  for (const id of ['mg_flameground', 'mg_decayring', 'mg_crystalspikes', 'mg_firerain', 'mg_decayfield']) {
    const { sim, p, m, meter } = fresh();
    for (const o of sim.monsters) if (o !== m) o.x = o.z = 999;
    m.stunT = 999;
    p.mp = 1e6;
    sim.drainEvents();
    castSkill(sim, p, CLASSES.mage.skills.find((s) => s.id === id)!, { x: m.x, z: m.z }, 5);
    const flags: (string | undefined)[] = [];
    for (let t = 0; t < 6; t += 0.05) {
      sim.step(0.05);
      for (const e of sim.drainEvents()) if (e.t === 'text' && (e as { on?: number }).on === m.id && /^\d+!?$/.test((e as { text: string }).text)) flags.push((e as { dot?: string }).dot);
    }
    const r = rows(meter);
    ok((r.get(`dot:${id}`)?.[2] ?? 0) >= 2 && flags.filter(Boolean).length >= 2, `${id}: its ticks go in "dot:${id}" and their numbers are flagged (${[...r.keys()].join(', ')})`);
  }
  ok(meterKey({ src: 'a', dot: 'b' }, 'c') === 'dot:b' && meterKey({}, 'c') === 'c' && meterKey({}, null) === 'other', 'meterKey: tags first, then the hit, then the skill running, else "other"');

  // ---- what does not count
  {
    const { sim, p, m, meter } = fresh();
    m.level = p.level + 20;
    sim.hitMonster(p, m, 1, { src: 'bolt' });
    ok(meter.snap().a.rows.length === 0, 'a MISS (monster too high) is not counted');
    m.level = p.level;
    p.dmgMeter = null;
    sim.hitMonster(p, m, 1, { src: 'bolt' });
    ok(meter.snap().a.rows.length === 0, 'no meter on the player = nothing counted');
  }
  {
    const { sim, p, m, meter } = fresh();
    m.hp = 10;
    p.stats.atk = 1e6;
    sim.hitMonster(p, m, 1, { src: 'bolt' });
    ok(meter.snap().a.rows[0]?.[1] === 10, 'overkill doesn\'t count: only the HP it had left');
  }
  {
    const { sim, p, m, meter } = fresh();
    for (let i = 0; i < 20; i++) sim.hitMonster(p, m, 1, { src: 'bolt', forceCrit: true });
    const r = rows(meter).get('bolt')!;
    ok(r[2] === 20 && r[3] === 20, 'crits are counted');
  }

  // ---- fights and fight time (wall clock)
  {
    const mt = new DmgMeter();
    mt.record('a', 100, false, 5, 0);
    mt.record('a', 100, false, 5, 2000);
    mt.record('b', 50, true, 5, 3000);
    let s = mt.snap();
    ok(s.a.sec === 3 && s.f.sec === 3 && s.f.rows.length === 2, 'hits 1 s and 2 s apart: 3 s of fight time');
    const rev = mt.rev;
    mt.record('a', 10, false, 5, 20000);
    s = mt.snap();
    ok(s.a.sec === 3 && s.f.sec === 0 && s.f.rows.length === 1 && s.f.rows[0][1] === 10 && s.a.rows[0][1] === 210, 'a hit after the gap starts a new fight; the gap is not fight time; "since reset" keeps everything');
    ok(mt.rev > rev, 'every hit moves rev (the server sends only on a change)');
    mt.reset();
    ok(mt.snap().a.rows.length === 0 && mt.snap().f.rows.length === 0, 'reset clears both');
  }

  // ---- who may, and the /admin card
  ok(codeDmgMeter().on && !codeDmgMeter().all && codeDmgMeter().fightGap === 5, 'code: on, staff only (owner 2026-12-02), fight ends after 5 s');
  ok(meterAllowed(codeDmgMeter(), true) && !meterAllowed(codeDmgMeter(), false), 'staff with the tool may, others may not');
  ok(meterAllowed({ ...codeDmgMeter(), all: true }, false) && !meterAllowed({ ...codeDmgMeter(), on: false, all: true }, true), '"all" opens it to everyone; off = nobody');
  const c = checkBalance({ dmgMeter: { all: true, fightGap: 8 }, fxLayer: { tickHold: 2 } }, true);
  ok('tuning' in c && c.tuning?.dmgMeter?.all === true && c.tuning.dmgMeter.fightGap === 8 && c.tuning.fxLayer?.tickHold === 2, 'the /admin values pass the check');
  ok('error' in checkBalance({ dmgMeter: { fightGap: 999 } }, true) && 'error' in checkBalance({ fxLayer: { tickHold: 0 } }, true), 'out of range is refused');
  ok(currentBalance().fxLayer.tickMerge && currentBalance().fxLayer.tickHold === 1.5, 'tick numbers: merged, held 1.5 s (owner 2026-12-02)');
  ok(codeMenuLayout().menu.includes('dmeter') && mergeMenuLayout({ menu: ['bag', 'settings'], top: ['menu'] }).menu.includes('dmeter'), 'the menu button is in the code layout and added to a saved one');
} catch (e) {
  ok(false, `threw: ${(e as Error).stack}`);
}
finish('dmg-meter');
