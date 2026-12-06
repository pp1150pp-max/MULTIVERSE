// Where each monster is shown on /admin's "ปรับ มอน-บอส" pages (owner 2026-12-01): its map, whether it is a boss or a
// boss's helper, and which of the move numbers (moveTuning.ts) are on its own panel.
import { MONSTERS, type MonsterDef } from './data/monsters';
import { FARM_IDS, ZONES } from './data/zones';
import { bossCardKey, MOVE_GROUPS, MOVE_PARAMS } from './moveTuning';

/** Helpers that only a boss or a move brings in, so no map's spawn list says where they live. */
const HELPER_HOME: Record<string, string> = {
  yeti_minion: 'frost_reach', parrot: 'smugglers_cove', powder_barrel: 'smugglers_cove', barnacle_small: 'ghost_ship_graveyard', ghost_shade: 'ghost_ship_graveyard', ghost_double: 'ghost_ship_graveyard', kraken_arm: 'kraken_maelstrom',
};

export type MobKind = 'mob' | 'boss' | 'minion';
export const MOB_KIND_NAME: Record<MobKind, string> = { mob: 'มอนธรรมดา', boss: 'บอส', minion: 'ลูกน้องบอส' };
export const mobKind = (def: MonsterDef): MobKind => (def.behavior === 'boss' ? 'boss' : def.summonOnly ? 'minion' : 'mob');

/** The farm map a monster belongs to (its spawn areas', its boss room's, or the one its boss is on). */
export const homeMapId = (def: MonsterDef): string | undefined =>
  FARM_IDS.find((id) => ZONES[id].lair?.boss === def.id || ZONES[id].spawns.some((s) => s.monster === def.id)) ?? HELPER_HOME[def.id];

const KIND_ORDER: MobKind[] = ['mob', 'boss', 'minion'];
/** A farm map's monsters: ordinary ones by level, then its boss, then helpers. */
export const mapMonsters = (zoneId: string): MonsterDef[] => Object.values(MONSTERS)
  .filter((d) => homeMapId(d) === zoneId)
  .sort((a, b) => KIND_ORDER.indexOf(mobKind(a)) - KIND_ORDER.indexOf(mobKind(b)) || a.levels[0] - b.levels[0]);

/** A boss's HP / ATK multiplier keys, null for the others. */
export function powerKeys(def: MonsterDef): [string, string] | null {
  const card = bossCardKey(def);
  return card ? [`${card}.hpMult`, `${card}.atkMult`] : null;
}

/** A boss's walking speed key, null for the others and for a boss that never walks. */
export function speedKey(def: MonsterDef): string | null {
  const key = `${bossCardKey(def)}.speedMult`;
  return key in MOVE_PARAMS ? key : null;
}

/** The numbers in a boss's own card, above its moves: HP, ATK, walking speed. */
export const bossKeys = (def: MonsterDef): string[] => [...(powerKeys(def) ?? []), speedKey(def)].filter((k) => k !== null);

/** One folding block of a monster's panel: move number keys, `labels` with the block's name cut off. */
export interface MoveSection { title: string; keys: string[]; labels: string[] }

/** The move numbers shown on this monster's panel (a boss's bossKeys aside), in blocks. */
export function moveSections(def: MonsterDef): MoveSection[] {
  const own = new Set(bossKeys(def));
  const keysOf = (groupId: string): string[] => MOVE_GROUPS.filter((g) => g.id === groupId).flatMap((g) => g.params.map((q) => q.key));
  const card = bossCardKey(def);
  // The parrot, the rolling kegs and the kraken's arms are tuned by their boss's numbers (the same keys as on the boss's panel).
  const shared = def.id === 'parrot' ? keysOf('captain').filter((k) => k.startsWith('captain.parrot'))
    : def.id === 'powder_barrel' ? keysOf('captain').filter((k) => k.startsWith('captain.barrel'))
    : def.id === 'ghost_shade' ? keysOf('ghost').filter((k) => k.startsWith('ghost.shade'))
    : def.id === 'ghost_double' ? keysOf('ghost').filter((k) => /^ghost\.(hideOn|decoy|pick)/.test(k))
    : def.id === 'kraken_arm' ? keysOf('kraken').filter((k) => k.startsWith('kraken.arm'))
    : card ? keysOf(card)
    : def.move ? keysOf(def.move) : [];
  const keys = [...new Set([...shared, ...keysOf(def.id)])].filter((k) => !own.has(k));
  const out = new Map<string, MoveSection>();
  for (const key of keys) {
    const label = MOVE_PARAMS[key].label;
    const cut = label.indexOf(': ');
    const group = MOVE_GROUPS.find((g) => g.params.some((q) => q.key === key))!;
    // "ปืนใหญ่: คูลดาวน์" → block "ปืนใหญ่"; a label without one goes under the group's own name.
    const title = cut >= 0 ? label.slice(0, cut) : group.title.replace(/^[^:]+:\s*/, '').replace(/\s*\(บอส\)$/, '');
    // "หนวดรัด (เฟส 2)" and "หนวดรัด" are one block, named by whichever comes first.
    const id = title.replace(/\s*\([^)]*\)$/, '');
    const s = out.get(id) ?? { title, keys: [], labels: [] };
    s.keys.push(key);
    s.labels.push(cut >= 0 ? label.slice(cut + 2) : label);
    out.set(id, s);
  }
  return [...out.values()];
}
