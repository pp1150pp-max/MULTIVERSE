// Power check (owner 2026-11-30): headless fights against a boss with gear at a few Power levels, to see how often a
// character at the recommended Power wins. Not a test; run by hand:
//   node --import tsx tools/power-fight.ts [class] [fights] [keys] [field] [level]
// The driver is simple on purpose (walks in, basic attack + Q/E/R when ready, HP potion under 40%, never dodges), so the
// results lean pessimistic next to a real player.
import { Sim } from '../src/shared/sim/Sim';
import { newCharacterData, type Player } from '../src/shared/sim/Player';
import { BOSS_ROOMS, DEFAULT_ARENA } from '../src/shared/data/zones';
import { ITEM_BASES, makeItem } from '../src/shared/data/items';
import { mulberry32 } from '../src/shared/rng';
import { characterPower, recommendedFor, withKeys } from '../src/shared/power';
import { LOADOUT_SLOTS } from '../src/shared/data/classes';
import { SLOTS, type ClassId, type EquipSlot, type Item, type Rarity } from '../src/shared/types';
import type { Intent } from '../src/shared/sim/types';
import { oldSkills } from '../tests/skills';

const cls = (process.argv[2] ?? 'sword') as ClassId;
const FIGHTS = Number(process.argv[3] ?? 20);
const FIELD = process.argv[5] ?? 'emerald_forest';
const KEYS = Number(process.argv[4] ?? 1);
const LEVEL = Number(process.argv[6] ?? 10);
const LIMIT = 300; // seconds before a fight counts as a timeout
const DT = 1 / 30;
/** Ranged classes walk away when the boss is closer than this. */
const KITE = 4.5;
const REACH: Record<ClassId, number> = { sword: 1.6, mage: 8, gunslinger: 8.5 };

/** One full set of the newest kinds at LEVEL, real drop rolls (makeItem = the drop roll) with `seed`. */
function gearSet(rarity: Rarity, plus: number, seed: number): Partial<Record<EquipSlot, Item>> {
  const r = mulberry32(seed);
  const out: Partial<Record<EquipSlot, Item>> = {};
  for (const slot of SLOTS) {
    const base = ITEM_BASES.filter((b) => b.slot === slot && b.minLevel <= LEVEL && (b.names.any || b.names[cls]))
      .sort((a, b) => b.minLevel - a.minLevel)[0];
    if (!base) continue;
    const mk = () => ({ ...makeItem(base.id, rarity, LEVEL, cls, r)!, plus });
    out[slot] = mk();
    if (slot === 'ring') out.ring2 = mk();
  }
  return out;
}

function fight(gear: Partial<Record<EquipSlot, Item>>): { win: boolean; sec: number; hpLeft: number; timeout?: boolean } {
  const sim = new Sim(BOSS_ROOMS[FIELD], { keys: KEYS, bossDelay: 0 });
  const data = { ...newCharacterData('Tester', cls), level: LEVEL, skills: oldSkills(cls, Math.min(10, Math.max(3, Math.floor(LEVEL / 5)))) };
  data.equipment = gear;
  const p: Player = sim.addPlayer(data);
  p.recompute();
  p.hp = p.stats.maxHp;
  p.mp = p.stats.maxMp;
  const boss = sim.monsters.find((m) => m.isBoss)!;
  p.x = boss.x + 6;
  p.z = boss.z;
  // Ranged classes kite (owner 2026-11-30): boss closer than KITE = walk away (sideways when the arena wall is behind),
  // shooting only once it is far enough again; the gunslinger's passive lets it shoot while walking.
  const ranged = cls !== 'sword';
  const centre = { x: boss.x, z: boss.z };
  const arena = (BOSS_ROOMS[FIELD].arenaRadius ?? DEFAULT_ARENA) - 1.5;
  const drive = (): Intent => {
    const dx = p.x - boss.x, dz = p.z - boss.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    const aim = { x: boss.x, z: boss.z };
    const potion = p.hp < p.stats.maxHp * 0.4 ? 'hp' : null;
    if (ranged && d < KITE) {
      let ax = dx / d, az = dz / d;
      // Wall behind: turn the escape 90° (towards the side nearer the centre).
      if (Math.hypot(p.x + ax * 3 - centre.x, p.z + az * 3 - centre.z) > arena) {
        const l = { x: -az, z: ax }, r = { x: az, z: -ax };
        const dl = Math.hypot(p.x + l.x * 3 - centre.x, p.z + l.z * 3 - centre.z);
        const dr = Math.hypot(p.x + r.x * 3 - centre.x, p.z + r.z * 3 - centre.z);
        ({ x: ax, z: az } = dl < dr ? l : r);
      }
      return { move: null, moveTo: { x: p.x + ax * 3, z: p.z + az * 3 }, aim, basic: cls === 'gunslinger', skills: [], dash: d < 2 && p.skillReady(p.skill('dash')!), potion };
    }
    const near = d <= REACH[cls] + boss.radius;
    const skills = near ? LOADOUT_SLOTS.filter((s) => { const sk = p.skill(s); return !!sk && p.skillReady(sk) && p.mp >= p.skillMp(sk); }) : [];
    return { move: null, moveTo: near ? null : aim, aim, basic: near, skills, dash: false, potion };
  };
  while (sim.time < LIMIT) {
    sim.step(DT, drive);
    if (!boss.alive) return { win: true, sec: sim.time, hpLeft: p.hp / p.stats.maxHp };
    if (!p.alive) return { win: false, sec: sim.time, hpLeft: boss.hp / boss.maxHp };
  }
  return { win: false, sec: LIMIT, hpLeft: boss.hp / boss.maxHp, timeout: true };
}

const need = withKeys(recommendedFor(`${FIELD}_room`)!.power, KEYS);
console.log(`${cls} Lv${LEVEL} vs ${FIELD} boss ×${KEYS} keys · recommended ${need} · ${FIGHTS} fights per row`);
const ROWS: [Rarity, number][] = [['common', 0], ['uncommon', 0], ['rare', 0], ['epic', 0], ['epic', 5], ['legendary', 3], ['legendary', 7]];
for (const [rarity, plus] of ROWS) {
  let wins = 0, pw = 0, winSec = 0, lossLeft = 0, slow = 0;
  for (let i = 0; i < FIGHTS; i++) {
    const gear = gearSet(rarity, plus, 1000 + i);
    pw += characterPower({ cls, level: LEVEL, equipment: gear }).total;
    const r = fight(gear);
    if (r.win) { wins++; winSec += r.sec; } else { lossLeft += r.hpLeft; if (r.timeout) slow++; }
  }
  pw /= FIGHTS;
  const losses = FIGHTS - wins;
  console.log(`${`${rarity} +${plus}`.padEnd(13)} Power ${Math.round(pw)} (${Math.round((pw / need) * 100)}%)  win ${wins}/${FIGHTS}` +
    (wins ? `  avg ${Math.round(winSec / wins)} s` : '') + (losses ? `  boss HP left when lost ${Math.round((lossLeft / losses) * 100)}%${slow ? ` (${slow} timed out)` : ''}` : ''));
}
