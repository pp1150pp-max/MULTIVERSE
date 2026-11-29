// Pets pick up loot (owner 2026-11-27, docs/systems/pet-loot.md): on a real Sim, no server.
// Hand play = own drops near the player · Auto = Auto's own rules inside the Auto circle · /admin switches and numbers.
// The pet walks to each drop (owner 2026-11-29): picks it up on getting there, skips one after N failed tries.
import { ok, finish } from './check';
import { ZONE_1 } from '../src/shared/data/zones';
import { Sim } from '../src/shared/sim/Sim';
import { Loot, LOOT_PRIORITY_TIME, type LootKind } from '../src/shared/sim/Loot';
import { AUTO_PX_PER_UNIT } from '../src/shared/sim/Player';
import { tickPetLoot } from '../src/shared/sim/petLoot';
import { newPetWalk } from '../src/shared/sim/petWalk';
import { applyBalance, balanceChanges, checkBalance, currentBalance, mergeBalance } from '../src/shared/balance';
import { checkPetLootTuning, codePetLoot, mergePetLoot, petLootChanges } from '../src/shared/petLootTuning';

const sim = new Sim(ZONE_1);
const p = sim.addPlayer({ name: 'A', classId: 'sword', level: 30, exp: 0, gold: 0, equipment: {}, bag: [] });
const q = sim.addPlayer({ name: 'B', classId: 'mage', level: 30, exp: 0, gold: 0, equipment: {}, bag: [] });
q.x = p.x + 200; // far away: never in reach of p's drops
q.z = p.z + 200;
let nextId = 900000;
const GOLD: LootKind = { type: 'gold', amount: 10 };
/** A landed drop `dx` units east of p; `owner` = whose priority (null = nobody's). */
const drop = (dx: number, owner: number | null, o: { kind?: LootKind; dz?: number; age?: number; until?: number; dropped?: boolean } = {}): Loot => {
  const l = new Loot(nextId++, p.x + dx, p.z + (o.dz ?? 0), p.x, p.z, o.kind ?? GOLD, {
    ...(owner !== null ? { owner, ownerUntil: o.until ?? sim.time + LOOT_PRIORITY_TIME } : {}),
    dropped: o.dropped,
  });
  l.t = o.age ?? 1;
  sim.loots.push(l);
  return l;
};
const clear = () => {
  sim.loots.length = 0;
  p.petLootCd = 0;
  p.pet = newPetWalk();
};
/** Runs the pets for `sec` seconds in 0.05 s steps (enough by default to walk to anything in reach and back). */
const tick = (sec = 8) => {
  for (let t = 0; t < sec - 1e-9; t += 0.05) {
    sim.time += 0.05;
    tickPetLoot(sim, 0.05);
  }
};

const setPet0 = (t: object) => applyBalance(checkBalance({ petLoot: t }, true).tuning ?? {});

// ---- code defaults
const c = codePetLoot();
ok(c.on && c.auto && c.hand, 'code: on, in Auto and by hand');
ok(c.handRadius === 6 && c.interval === 0.3 && c.speed === 7 && c.tries === 3 && c.skipSec === 30 && c.leash === 12,
  'code: 6 m by hand, 7 m/s, rests 0.3 s, skips after 3 tries for 30 s, back past 12 m');
ok(['pet_slime', 'pet_cat', 'pet_dragon', 'pet_bot', 'pet_wisp'].every((id) => c.pets[id] === true), 'code: every pet collects');

// ---- no pet worn: nothing
p.cosmetics = {};
clear();
const l0 = drop(3, p.id);
tick();
ok(!l0.dead, 'no pet worn: the drop stays');

// ---- hand play
p.cosmetics = { pet: 'pet_cat' };
p.autoOn = false;
clear();
const g0 = p.gold;
const own = drop(4, p.id);
sim.drainEvents();
tick(0.3);
ok(!own.dead && p.pet.state === 'go' && p.pet.goal?.[0] === own.x, 'walk: the pet sets off for the drop, its goal is the drop');
ok(p.pet.x > p.x + 1 && p.pet.x < own.x - 1, 'walk: after 0.3 s it is on the way (7 m/s), not there yet');
ok(p.gold === g0, 'walk: nothing picked up before the pet gets there');
tick(0.5);
ok(own.dead && p.gold === g0 + 10, 'hand: own drop 4 m away is fetched once the pet gets there (gold added)');
ok(Math.hypot(p.pet.x - own.x, p.pet.z - own.z) < 0.7, 'walk: the pet stands at the drop when it picks it up');
const ev = sim.drainEvents().find((e) => e.t === 'fx' && e.name === 'petLoot');
ok(!!ev && ev.t === 'fx' && ev.name === 'petLoot' && ev.args[2] === p.id && ev.args[3] === 'gold', 'hand: petLoot fx sent with the player and kind');
tick(3);
ok(p.pet.state === 'home' && p.pet.goal === null, 'walk: nothing left: the pet walks back home to the player');

clear();
const young = drop(3, p.id, { age: 0.1 });
tickPetLoot(sim, 0.05);
ok(!young.dead, 'hand: a drop still in its pop arc is not taken');

clear();
const far = drop(7, p.id);
tick();
ok(!far.dead, 'hand: own drop beyond 6 m is not taken');

clear();
const theirs = drop(3, q.id, { until: sim.time - 1 }); // another player's, priority over
tick();
ok(!theirs.dead, "hand: someone else's drop is not taken, even after its priority");

clear();
const nobody = drop(3, null);
tick();
ok(!nobody.dead, 'hand: a drop nobody owns is not taken (not from our kill)');

clear();
const thrown = drop(3, p.id, { dropped: true });
tick();
ok(!thrown.dead, 'hand: a drop thrown on the ground is not taken');

// loot filter: potions off
clear();
const savedFilter = p.lootFilter;
p.lootFilter = { ...p.lootFilter, pots: { hp: [], mp: [] } };
const pot = drop(3, p.id, { kind: { type: 'potion', pot: 'hp', size: 's', count: 1 } });
tick();
ok(!pot.dead, 'hand: a kind the loot filter skips is not taken');
p.lootFilter = savedFilter;
tick();
ok(pot.dead, 'hand: filter back on: the potion is fetched');

// chain: nearest first, rests `interval`, then on to the next one from where it stands
clear();
const a1 = drop(2, p.id);
const a2 = drop(3, p.id);
let n = 0;
while (!a1.dead && n++ < 100) tick(0.05);
ok(a1.dead && !a2.dead, 'chain: one drop per trip, nearest first');
tick(0.2);
ok(!a2.dead && p.pet.state === 'rest', 'chain: rests 0.3 s on the spot after a pickup');
tick(0.4);
ok(a2.dead, 'chain: then straight on to the next drop (1 m further)');

// full bag (items): skipped silently, the next kind still comes
clear();
const realFit = p.canFit.bind(p);
p.canFit = (k) => k.type !== 'stone' && realFit(k);
const stone = drop(2, p.id, { kind: { type: 'stone', stone: 'return_scroll', count: 1 } });
const coin = drop(3, p.id);
sim.drainEvents();
tick();
ok(!stone.dead && coin.dead, 'full bag: the drop that does not fit is skipped, the next one comes');
ok(!sim.drainEvents().some((e) => e.t === 'text' && e.text.includes('เต็ม')), 'full bag: no "bag full" text from the pet');
p.canFit = realFit;

// ---- failed tries: got there but the pickup failed 3 times = skip that drop, go for another one
setPet0({ skipSec: 2 });
clear();
const realPickup = sim.pickup.bind(sim);
const stuck = drop(2, p.id);
const other = drop(4, p.id, { dz: 1 });
sim.pickup = (pl, l) => (l === stuck ? false : realPickup(pl, l));
let fails = 0;
for (let i = 0; i < 400 && !other.dead; i++) {
  tick(0.05);
  fails = Math.max(fails, p.pet.fails.get(stuck.id)?.n ?? 0);
}
ok(!stuck.dead && other.dead, 'fails: after the failed tries the pet switches to another drop');
ok(fails === 2 && (p.pet.fails.get(stuck.id)?.until ?? 0) > sim.time, 'fails: 3 tries (counted 1, 2, then skipped)');
tick(1);
ok(!stuck.dead && p.pet.state !== 'go', 'fails: the skipped drop is left alone');
sim.pickup = realPickup;
tick(3);
ok(stuck.dead, 'fails: after the skip time (2 s here) the pet tries again and gets it');
setPet0({ tries: 1, skipSec: 0 });
clear();
const never = drop(2, p.id);
sim.pickup = (pl, l) => (l === never ? false : realPickup(pl, l));
tick(1);
ok(p.pet.fails.get(never.id)?.until === Infinity, 'fails: 1 try, skip 0 = skipped for good');
sim.pickup = realPickup;
tick(5);
ok(!never.dead, 'fails: skipped for good stays on the ground');
applyBalance({});

// ---- too far: the player moves away while the pet is out = straight home, no try lost
clear();
const away = drop(5, p.id);
tick(0.3);
ok(p.pet.state === 'go', 'leash: the pet is on its way');
const px = p.x;
p.x += 20;
sim.drainEvents();
tick(0.05);
ok(p.pet.state === 'home' && p.pet.x === p.x && !away.dead && !p.pet.fails.has(away.id), 'leash: player 20 m away: the pet is back beside it, no failed try');
ok(sim.drainEvents().some((e) => e.t === 'fx' && e.name === 'petHome'), 'leash: petHome fx sent (the browser jumps it back)');
p.x = px;
tick();
ok(away.dead, 'leash: player back: the drop is fetched');
// /admin leash below the hand radius: never a walk-out-and-back loop (the leash is at least handRadius + 1)
setPet0({ leash: 5 });
clear();
const edge = drop(5.5, p.id);
sim.drainEvents();
tick(5);
ok(edge.dead && !sim.drainEvents().some((e) => e.t === 'fx' && e.name === 'petHome'), 'leash 5 < hand radius 6: a drop 5.5 m away is still fetched, no teleport');
applyBalance({});
// looting switched off on the way: back home, no failed try
clear();
const midway = drop(5, p.id);
tick(0.3);
setPet0({ hand: false });
tick(2);
ok(!midway.dead && !p.pet.fails.has(midway.id) && p.pet.state !== 'go', 'switched off on the way: the pet comes back, no failed try');
applyBalance({});

// ---- Auto on: the whole Auto circle around its anchor, Auto's rules
p.autoOn = true;
p.autoSettings = { ...p.autoSettings, range: 30 * AUTO_PX_PER_UNIT, loot: true, othersLoot: true };
p.autoAnchor = { x: p.x + 10, z: p.z };
// (the Auto circle is 30 m here: the pet may walk anywhere inside it, 20 m from the player, without being pulled back)
clear();
const inCircle = drop(20, p.id); // 20 m from the player (past the 12 m leash), 10 m from the anchor
tick();
ok(inCircle.dead, 'Auto: a drop far from the player but inside the Auto circle is fetched');
ok(!sim.drainEvents().some((e) => e.t === 'fx' && e.name === 'petHome'), 'Auto: walking 20 m from the player inside the circle is not "too far"');

clear();
const outCircle = drop(45, p.id); // 35 m from the anchor
tick();
ok(!outCircle.dead, 'Auto: a drop outside the Auto circle is not taken');

clear();
const others = drop(5, q.id, { until: sim.time - 1 });
tick();
ok(others.dead, "Auto + others' loot on: someone else's drop after its 10 s priority is fetched");

// a drop behind a wall (25 m east of the start, in the Auto circle): the pet gets stuck 3 times, skips it, goes home
clear();
const walled = drop(25, p.id);
tick(10);
ok(!walled.dead && (p.pet.fails.get(walled.id)?.until ?? 0) > sim.time, 'stuck: a drop the pet cannot reach is skipped after 3 tries');
ok(p.pet.state === 'back' || p.pet.state === 'home', 'stuck: then the pet walks back to the player');

clear();
const locked = drop(5, q.id);
tick();
ok(!locked.dead, "Auto: someone else's drop inside its 10 s priority is not taken");

clear();
p.autoSettings = { ...p.autoSettings, othersLoot: false };
const others2 = drop(5, q.id, { until: sim.time - 1 });
const free = drop(6, null);
tick();
ok(!others2.dead && free.dead, "Auto + own loot only: someone else's drop stays, a drop nobody owns is fetched");
p.autoSettings = { ...p.autoSettings, othersLoot: true };

clear();
p.autoSettings = { ...p.autoSettings, loot: false };
const noLoot = drop(5, p.id);
tick();
ok(!noLoot.dead, 'Auto with looting switched off by the player: the pet takes nothing');
p.autoSettings = { ...p.autoSettings, loot: true };

// server switch "others' loot" off overrides the player's choice
applyBalance(checkBalance({ auto: { allow: { othersLoot: false } } }, true).tuning!);
clear();
const others3 = drop(5, q.id, { until: sim.time - 1 });
tick();
ok(!others3.dead, "Auto: /admin switched others' loot off: someone else's drop stays");
applyBalance({});

// ---- /admin switches
const setPet = (t: object) => applyBalance(checkBalance({ petLoot: t }, true).tuning ?? {});
setPet({ pets: { pet_cat: false } });
ok(currentBalance().petLoot.pets.pet_cat === false, 'pet_cat ticked off is applied');
clear();
const off1 = drop(5, p.id);
tick();
ok(!off1.dead, 'a pet ticked off in /admin takes nothing');
p.cosmetics = { pet: 'pet_dragon' };
tick();
ok(off1.dead, 'another pet that is still ticked on collects');

setPet({ on: false });
clear();
const off2 = drop(5, p.id);
tick();
ok(!off2.dead, 'server switch off: nothing is taken');

setPet({ auto: false });
clear();
const off3 = drop(5, p.id);
tick();
ok(!off3.dead, 'Auto pickup switched off: nothing in Auto');
p.autoOn = false;
p.autoAnchor = null;
tick();
ok(off3.dead, 'Auto pickup off: hand play still works');

setPet({ hand: false, handRadius: 10, interval: 2 });
clear();
const off4 = drop(5, p.id);
tick();
ok(!off4.dead, 'hand pickup switched off: nothing by hand');
setPet({ handRadius: 10, interval: 2 });
clear();
const r1 = drop(9, p.id);
const r2 = drop(9.5, p.id);
n = 0;
while (!r1.dead && n++ < 200) tick(0.05);
ok(r1.dead, 'hand radius 10: a drop 9 m away is fetched');
tick(1.5);
ok(!r2.dead, 'interval 2 s: still resting after 1.5 s');
tick(1);
ok(r2.dead, 'interval 2 s: the next one after the rest');
setPet({ speed: 2 });
clear();
const slow = drop(4, p.id);
tick(1.5);
ok(!slow.dead, 'speed 2 m/s: a drop 4 m away not reached after 1.5 s');
tick(1);
ok(slow.dead, 'speed 2 m/s: reached after 2.5 s');
applyBalance({});

// ---- inside a real Sim step (the pet runs before the drops' own update)
clear();
const live = drop(5, p.id);
for (let i = 0; i < 40 && !live.dead; i++) sim.step(0.05);
ok(live.dead && !sim.loots.includes(live), 'Sim.step: the pet fetches and the drop leaves the list');

// ---- saving: only what differs, strict checks, audit lines
ok(checkPetLootTuning({ on: true, handRadius: 6, interval: 0.5, pets: { pet_cat: true } }, true).hasOwnProperty('tuning')
  && (checkPetLootTuning({ on: true, handRadius: 6, pets: { pet_cat: true } }, true) as { tuning?: unknown }).tuning === undefined, 'code values are not saved');
const t1 = checkPetLootTuning({ on: false, handRadius: 8, pets: { pet_cat: false, pet_bot: true } }, true);
ok('tuning' in t1 && t1.tuning?.on === false && t1.tuning.handRadius === 8 && t1.tuning.pets?.pet_cat === false && !('pet_bot' in (t1.tuning.pets ?? {})), 'only changes are saved');
ok('error' in checkPetLootTuning({ handRadius: 50 }, true), 'radius out of range refused');
ok('error' in checkPetLootTuning({ interval: -1 }, true), 'interval out of range refused');
ok('error' in checkPetLootTuning({ tries: 2.5 }, true), 'tries must be whole');
ok('error' in checkPetLootTuning({ speed: 0.5 }, true) && 'error' in checkPetLootTuning({ leash: 50 }, true), 'speed / leash out of range refused');
const t2 = checkPetLootTuning({ speed: 9, tries: 5, skipSec: 0, leash: 20 }, true);
ok('tuning' in t2 && t2.tuning?.speed === 9 && t2.tuning.tries === 5 && t2.tuning.skipSec === 0 && t2.tuning.leash === 20, 'new numbers are saved');
ok('error' in checkPetLootTuning({ pets: { pet_nope: false } }, true), 'unknown pet refused (strict)');
ok('error' in checkPetLootTuning({ what: 1 }, true), 'unknown key refused (strict)');
const lax = checkPetLootTuning({ pets: { pet_nope: false, pet_cat: false } }, false);
ok('tuning' in lax && lax.tuning?.pets?.pet_cat === false && !('pet_nope' in (lax.tuning.pets ?? {})), 'lenient: unknown pet dropped');
const lines = petLootChanges(codePetLoot(), mergePetLoot({ on: false, interval: 1, pets: { pet_wisp: false } }));
ok(lines.length === 3 && lines.some((s) => s.includes('ภูติไฟ')), 'audit lines name each change');
const full = mergeBalance(checkBalance({ petLoot: { hand: false } }, true).tuning!);
ok(balanceChanges({}, checkBalance(full, true).tuning!).includes('ตอนเล่นเอง'), 'balance audit includes the pet card');

finish('pet-loot');
