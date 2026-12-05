// A player bot's body (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §3.3, §4.4, §6): a real `Player` built
// from the bot's roster row, so its look in the snapshot (name, class, level, max HP, gear kinds, passive aura) comes out
// of the same code as a real player's, field for field (plan §0.1). It is NEVER put in `sim.players`: monsters don't see
// it, channel placing doesn't count it, nothing saves it. It only exists while its CH has real players (server/bots.ts);
// it walks between the town's NPCs, the fountain and the gates and stands a while, like someone shopping or waiting.
// Server only: this file must never be imported by the game's browser code.
import { newCharacterData, Player } from '../src/shared/sim/Player';
import type { Sim } from '../src/shared/sim/Sim';
import type { CharacterData } from '../src/shared/sim/Player';
import { ITEM_BASES, makeItem } from '../src/shared/data/items';
import { CLASSES } from '../src/shared/data/classes';
import { unlockLevel } from '../src/shared/skillBook';
import { EQUIP_SLOTS, RARITIES, type EquipSlot, type Rarity, type SlotId } from '../src/shared/types';
import type { BotRow } from '../src/shared/bots';

type Rand = () => number;
type Vec2 = { x: number; z: number };
/** People this bot keeps away from (those who blocked it, docs/systems/bots.md): how far, and where they stand. Null = nobody. */
export type KeepAway = () => { r: number; from: Vec2[] } | null;

/** A seeded random source (mulberry32): the same bot at the same level always wears the same thing. */
export function seeded(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How often each rarity is worn (out of 100): mostly what drops a lot, a little purple, legendary rare. */
const WORN_RARITY: Record<Rarity, number> = { common: 30, uncommon: 36, rare: 24, epic: 9, legendary: 1 };

function wornRarity(r: Rand): Rarity {
  let x = r() * 100;
  for (const k of RARITIES) {
    x -= WORN_RARITY[k];
    if (x < 0) return k;
  }
  return 'common';
}

/**
 * What a bot wears (plan §4.4): for each slot, one of the newest two kinds a character of its class and level could have
 * (floor-2 set pieces left out: those drop only on their own maps), at a level a little under its own. A slot stays empty
 * now and then (real players miss pieces too); the weapon never does, the armour only at the very start.
 */
export function botGear(bot: Pick<BotRow, 'classId' | 'level' | 'look'>): Partial<Record<EquipSlot, NonNullable<CharacterData['equipment'][EquipSlot]>>> {
  const r = seeded(bot.look.seed * 31 + bot.level);
  const out: Partial<Record<EquipSlot, NonNullable<CharacterData['equipment'][EquipSlot]>>> = {};
  for (const slot of EQUIP_SLOTS) {
    const base: SlotId = slot === 'ring2' ? 'ring' : slot;
    const kinds = ITEM_BASES.filter((b) => b.slot === base && !b.set && (b.names.any || b.names[bot.classId]) && b.minLevel <= bot.level)
      .sort((a, b) => b.minLevel - a.minLevel)
      .slice(0, 2);
    if (!kinds.length) continue;
    const keep = slot === 'weapon' ? 1 : slot === 'armor' ? (bot.level >= 3 ? 0.95 : 0.4) : Math.min(0.9, 0.25 + bot.level * 0.03);
    if (r() >= keep) continue;
    const kind = kinds[Math.floor(r() * kinds.length)]!;
    const lv = Math.max(kind.minLevel, bot.level - Math.floor(r() * 4));
    const item = makeItem(kind.id, wornRarity(r), lv, bot.classId, r);
    if (item) out[slot] = item;
  }
  return out;
}

/** The character a bot plays as: its roster class and level, its gear, and (most of the time) a passive it has unlocked. */
export function botCharacterData(bot: Pick<BotRow, 'name' | 'classId' | 'level' | 'look'>): CharacterData {
  const data = newCharacterData(bot.name, bot.classId);
  data.level = bot.level;
  data.equipment = botGear(bot);
  const r = seeded(bot.look.seed * 7 + 3);
  const passives = CLASSES[bot.classId].skills.filter((s) => s.kind === 'passive' && unlockLevel(s) <= bot.level);
  if (passives.length && r() < 0.75) {
    const id = passives[Math.floor(r() * passives.length)]!.id;
    data.skills = { ranks: { [id]: 1 }, worn: { passive: id } };
  }
  return data;
}

/** Stand-still times in town (plan §3.3: 10–90 s) and how far from a spot a bot stands. */
const WAIT: [number, number] = [10, 90];
/** Thinking (picking where to go next) runs this often, not every tick (plan §6: 5 times a second). */
const THINK_EVERY = 0.2;
/** Never stand nearer a gate than this (walking onto one and not going through it would look odd). */
const GATE_CLEAR = 5;

/**
 * One bot's body in one Sim. `step` runs every game tick (cheap: walking a straight line); where to go next is picked
 * at most 5 times a second. It never fights, picks up, opens or talks to anything.
 */
export class Puppet {
  readonly body: Player;
  private goal: Vec2 | null = null;
  private waitLeft: number;
  private think = 0;
  /** Already cut this pause short because someone it keeps away from came near. */
  private leaving = false;

  constructor(readonly sim: Sim, readonly botId: number, data: CharacterData, at: Vec2, private readonly rand: Rand = Math.random, private readonly keep: KeepAway = () => null) {
    this.body = new Player(sim.newUnitId(), sim, data);
    this.body.zone = sim.zone.id;
    this.body.x = at.x;
    this.body.z = at.z;
    const a = rand() * Math.PI * 2;
    this.body.face(Math.cos(a), Math.sin(a));
    // A first pause shorter than usual, so a town full of bots is not frozen when someone arrives.
    this.waitLeft = rand() * WAIT[1] * 0.5;
  }

  step(dt: number): void {
    const b = this.body;
    if (this.goal) {
      const dx = this.goal.x - b.x;
      const dz = this.goal.z - b.z;
      const d = Math.hypot(dx, dz);
      const move = b.moveSpeed * dt;
      if (d <= move) {
        b.x = this.goal.x;
        b.z = this.goal.z;
        this.goal = null;
        b.moving = false;
        this.waitLeft = WAIT[0] + this.rand() * (WAIT[1] - WAIT[0]);
      } else {
        b.x += (dx / d) * move;
        b.z += (dz / d) * move;
        b.face(dx, dz);
        b.moving = true;
      }
      return;
    }
    this.waitLeft -= dt;
    this.think -= dt;
    if (this.think > 0) return;
    this.think = THINK_EVERY;
    const away = this.keep();
    // Someone who blocked it came near while it stands: it moves on after a short, natural-looking moment.
    if (away && !this.leaving && this.waitLeft > 0 && away.from.some((p) => Math.hypot(p.x - b.x, p.z - b.z) < away.r)) {
      this.leaving = true;
      this.waitLeft = Math.min(this.waitLeft, 1 + this.rand() * 2);
    }
    if (this.waitLeft > 0) return;
    this.goal = townSpot(this.sim, b, this.rand, away);
    if (this.goal) this.leaving = false;
  }
}

/** The places in a town people go to: each NPC, the fountain / camp, and a step inside each gate. */
function townPlaces(sim: Sim): Vec2[] {
  const z = sim.zone;
  const out: Vec2[] = [];
  for (const n of Object.values(sim.terrain.npcPos)) if (n) out.push(n);
  out.push(z.start);
  for (const p of z.portals) {
    const dx = z.start.x - p.x;
    const dz = z.start.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    out.push({ x: p.x + (dx / d) * (GATE_CLEAR + 2), z: p.z + (dz / d) * (GATE_CLEAR + 2) });
  }
  return out;
}

const RADIUS = 0.4;

/** A straight walk from `a` to `b` touches nothing (checked every half unit). */
export function clearLine(sim: Sim, a: Vec2, b: Vec2): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / 0.5));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (sim.terrain.isBlocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, RADIUS)) return false;
  }
  return true;
}

const nearGate = (sim: Sim, p: Vec2): boolean => sim.zone.portals.some((g) => Math.hypot(g.x - p.x, g.z - p.z) < GATE_CLEAR);

/**
 * Somewhere to walk to next: a few steps from one of the town's places, reachable in a straight line, clear of the
 * gates and from anyone in `away`. Null when nothing fits this time (it stays where it is and tries again shortly).
 */
export function townSpot(sim: Sim, from: Vec2, rand: Rand = Math.random, away: { r: number; from: Vec2[] } | null = null): Vec2 | null {
  const places = townPlaces(sim);
  for (let i = 0; i < 12; i++) {
    const c = places[Math.floor(rand() * places.length)]!;
    const a = rand() * Math.PI * 2;
    const r = 2 + rand() * 3;
    const p = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
    if (Math.hypot(p.x - from.x, p.z - from.z) < 2) continue;
    if (sim.terrain.isBlocked(p.x, p.z, RADIUS) || nearGate(sim, p) || !clearLine(sim, from, p)) continue;
    if (away?.from.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < away.r)) continue;
    return p;
  }
  return null;
}

/** Somewhere in town to put a bot that was already there when a real player arrives (anywhere they could stand). */
export function anyTownSpot(sim: Sim, rand: Rand = Math.random): Vec2 {
  const places = townPlaces(sim);
  for (let i = 0; i < 20; i++) {
    const c = places[Math.floor(rand() * places.length)]!;
    const a = rand() * Math.PI * 2;
    const r = 2 + rand() * 4;
    const p = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
    if (!sim.terrain.isBlocked(p.x, p.z, RADIUS) && !nearGate(sim, p)) return p;
  }
  return sim.spawnPoint();
}
