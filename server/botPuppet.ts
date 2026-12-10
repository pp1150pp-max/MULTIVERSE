// A player bot's body (docs/systems/bots.md, plan docs/plans/BOT_PLAYERS_PLAN.md §3.3, §4.4, §6): a real `Player` built
// from the bot's roster row, so its look in the snapshot (name, class, level, max HP, gear kinds, passive aura) comes out
// of the same code as a real player's, field for field (plan §0.1). It is NEVER put in `sim.players`: monsters don't see
// it, channel placing doesn't count it, nothing saves it. It only exists while its CH has real players (server/bots.ts);
// in town it walks between the NPCs, the fountain and the gates and stands a while, like someone shopping or waiting;
// on a farm map it hunts monsters nobody real is near (plan §4.5), rests now and then, and walks to a gate to leave.
// Server only: this file must never be imported by the game's browser code.
import { newCharacterData, Player } from '../src/shared/sim/Player';
import type { Sim } from '../src/shared/sim/Sim';
import type { Monster } from '../src/shared/sim/Monster';
import { castSkill, quarksCue } from '../src/shared/sim/skills';
import { rankedDmg, skillReach } from '../src/shared/skillBook';
import { outLevelled } from '../src/shared/formulas';
import { inBossArena, type ZoneDef } from '../src/shared/data/zones';
import { findPath } from '../src/client/pathfind';
import * as RANGE from '../src/shared/data/skillRanges';
import type { CharacterData } from '../src/shared/sim/Player';
import { ITEM_BASES, makeItem } from '../src/shared/data/items';
import { CLASSES, type SkillDef } from '../src/shared/data/classes';
import { unlockLevel } from '../src/shared/skillBook';
import { EQUIP_SLOTS, RARITIES, type EquipSlot, type Rarity, type SlotId } from '../src/shared/types';
import type { BotRow } from '../src/shared/bots';
import { cosById, type CosWorn } from '../src/shared/data/cosmetics';
import { randomLook } from '../src/shared/data/charLook';

type Rand = () => number;
type Vec2 = { x: number; z: number };
/** People this bot keeps away from (those who blocked it, docs/systems/bots.md): how far, and where they stand. Null = nobody. */
export type KeepAway = () => { r: number; from: Vec2[] } | null;
/** The /admin values a farming bot reads (plan §4.5): how near a real player makes it let go, and its kills' respawn ×. */
export interface FarmRules {
  releaseR: number; respawnMult: number; skillSec?: readonly [number, number];
  /** Monsters it hits fight it back for show (Monster.engage); `fightMoves` = with their own moves too (owner 2026-12-06). */
  fightBack?: boolean; fightMoves?: boolean;
}
export const DEFAULT_FARM_RULES: FarmRules = { releaseR: 12, respawnMult: 0.3 };
/**
 * Cosmetics a bot may wear (plan §4.4, owner 2026-12-06): only cash-shop pieces some real player has bought (nothing
 * limited, timed or hidden), and the % of bots that wear one (cashPct) or a skin of their class (skinPct).
 */
export interface BotLookPool { cos: readonly string[]; cashPct: number; skinPct: number }

/**
 * Q/E/R skills a farming bot may use (owner 2026-12-06): cast like a real player's, but every hit goes through
 * Sim.hitHooks (a quiet hit, only on monsters it may hunt). Only skills that just hit monsters: no buffs on others, no
 * pulls or taunts, no dashes, nothing whose later hits need the caster in sim.players.
 */
export const BOT_SKILLS: ReadonlySet<string> = new Set([
  'sw_heavyslash', 'sw_swordwave', 'earthquake', 'sw_shockwave', 'sw_judgement',
  'fireball', 'frostnova', 'meteor', 'mg_flamewave', 'mg_manaburst', 'mg_arcanelance', 'mg_firerain',
  'pierce', 'rapidfire',
]);
/** What the body is doing: walking about town, hunting on a farm map, or standing still resting. */
export type PuppetMode = 'town' | 'farm' | 'rest';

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
export function botCharacterData(bot: Pick<BotRow, 'name' | 'classId' | 'level' | 'look'>, pool?: BotLookPool): CharacterData {
  // A modular look like a real player's, the same every time for this name (docs/systems/modular-char.md).
  const data = newCharacterData(bot.name, bot.classId, randomLook(seeded(bot.look.seed * 13 + 5)));
  data.level = bot.level;
  data.equipment = botGear(bot);
  const r = seeded(bot.look.seed * 7 + 3);
  const passives = CLASSES[bot.classId].skills.filter((s) => s.kind === 'passive' && unlockLevel(s) <= bot.level);
  if (passives.length && r() < 0.75) {
    const id = passives[Math.floor(r() * passives.length)]!.id;
    data.skills = { ranks: { [id]: 1 }, worn: { passive: id } };
  }
  if (pool) data.cosmetics = botCosmetics(bot, pool);
  return data;
}

/**
 * The one cash-shop piece a bot wears, if any (plan §4.4): rolled from its seed, so the same bot wears the same piece
 * every session while that piece stays allowed. A skin of its class by skinPct, else another piece by cashPct.
 */
export function botCosmetics(bot: Pick<BotRow, 'classId' | 'look'>, pool: BotLookPool): CosWorn {
  const r = seeded(bot.look.seed * 13 + 5);
  const defs = pool.cos.map((id) => cosById(id)).filter((c) => c !== undefined);
  const skins = defs.filter((c) => c.slot === 'skin' && c.cls === bot.classId);
  const other = defs.filter((c) => c.slot !== 'skin' && c.slot !== 'orb');
  const a = r() * 100;
  const b = r() * 100;
  const k = r();
  if (skins.length && a < pool.skinPct) return { skin: skins[Math.floor(k * skins.length)]!.id };
  if (other.length && b < pool.cashPct) {
    const c = other[Math.floor(k * other.length)]!;
    return { [c.slot]: c.id };
  }
  return {};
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
  private modeNow: PuppetMode = 'town';
  /** Farm: the monster it is on (never one a real player is near or fighting, see huntable). */
  target: Monster | null = null;
  /** Its own basic-attack timer (seconds), and the time to its next Q/E/R skill. */
  private atkT = 0;
  private skillT = Infinity;
  /** Gone from its Sim: hits of its skills still in the air or on a timer do nothing. */
  private gone = false;
  /** Seconds until its HP bar takes the next knock while fighting, and how low it goes this stint (plan §9.1, owner 2026-12-05). */
  private knockT = 3;
  private hpFloor = 0.8;
  /** Walking to a gate: the route left (null = not travelling); `arrived` turns true at its end. */
  private route: Vec2[] | null = null;
  arrived = false;
  /** Monsters it gave up on (no straight way there), until this Sim time. */
  private readonly skip = new Map<Monster, number>();
  /** Monsters fighting it back for show (its own and any its skills hit, fightBack): let go once it may no longer hit them. */
  private readonly foes = new Set<Monster>();

  constructor(
    readonly sim: Sim, readonly botId: number, data: CharacterData, at: Vec2, private readonly rand: Rand = Math.random,
    private readonly keep: KeepAway = () => null, private readonly rules: () => FarmRules = () => DEFAULT_FARM_RULES,
  ) {
    this.body = new Player(sim.newUnitId(), sim, data);
    this.body.zone = sim.zone.id;
    this.body.x = at.x;
    this.body.z = at.z;
    const a = rand() * Math.PI * 2;
    this.body.face(Math.cos(a), Math.sin(a));
    // Its skills' hits (now, from timers, from shots in the air) only ever land as quiet hits on monsters it may hunt.
    sim.hitHooks.set(this.body, (m, mult) => {
      if (this.gone || !huntable(sim, this.body, m, this.rules().releaseR)) return;
      sim.quietHit(this.body, m, mult, this.rules().respawnMult);
      if (!m.alive && this.target === m) this.release();
      else this.provoke(m);
    });
    // Monsters fighting it back (fightBack): their hits only move its HP bar, never below this stint's floor; it never dies.
    sim.standIns.set(this.body, (_m, dmg) => {
      const b = this.body;
      b.hp = Math.min(b.hp, Math.max(Math.round(b.maxHp * this.hpFloor), Math.round(b.hp - dmg)));
    });
    this.skillT = this.nextSkill();
    // A first pause shorter than usual, so a town full of bots is not frozen when someone arrives.
    this.waitLeft = rand() * WAIT[1] * 0.5;
  }

  get mode(): PuppetMode {
    return this.modeNow;
  }

  /** Town / farm / rest (server/bots.ts follows the bot's state). Leaving farming lets go of its monster. */
  set mode(m: PuppetMode) {
    if (m === this.modeNow) return;
    if (m !== 'farm') {
      this.release();
      this.calmFoes();
    }
    if (m === 'farm') this.hpFloor = 0.6 + this.rand() * 0.35;
    if (m === 'rest') {
      this.goal = null;
      this.body.moving = false;
    }
    this.modeNow = m;
    this.waitLeft = 0;
  }

  /** Walks to `to` (a gate) on a path around things; `arrived` turns true there (at once when there is no way). */
  travel(to: Vec2): void {
    this.release();
    this.calmFoes();
    const path = findPath(this.sim.terrain, this.body, to);
    this.route = path ?? [];
    this.goal = null;
    this.arrived = !path;
  }

  get travelling(): boolean {
    return this.route !== null;
  }

  /** Its body leaves this Sim for good (map change, CH change, logout). */
  remove(): void {
    this.gone = true;
    this.release();
    this.calmFoes();
  }

  /** After a hit of its own landed on `m` (switch fightBack): `m` turns on it and fights it back, for show (Monster.engage). */
  private provoke(m: Monster): void {
    const r = this.rules();
    if (!r.fightBack || this.gone || !m.alive || this.modeNow !== 'farm') return;
    m.engage(this.sim, this.body, !!r.fightMoves);
    if (m.standIn === this.body) this.foes.add(m);
  }

  /** Every monster fighting it back lets go (walks home healing, as after any fight). */
  private calmFoes(): void {
    for (const m of this.foes) if (m.standIn === this.body) m.leaveStandIn();
    this.foes.clear();
  }

  /** 5 times a second: a monster fighting it back that it may no longer hit (a real player near, …) lets go at once. */
  private checkFoes(R: number): void {
    for (const m of this.foes) {
      if (m.standIn !== this.body) {
        this.foes.delete(m);
        continue;
      }
      if (m.alive && huntable(this.sim, this.body, m, R)) continue;
      m.leaveStandIn();
      this.foes.delete(m);
    }
  }

  /** Seconds to its next skill (BotConfig.skillSec; 0–0 = never). */
  private nextSkill(): number {
    const [lo, hi] = this.rules().skillSec ?? [0, 0];
    return hi <= 0 ? Infinity : lo + this.rand() * (hi - lo);
  }

  /** Lets go of its monster: with nobody hitting it, it walks home healing (full within ~4 s). */
  release(): void {
    const m = this.target;
    this.target = null;
    if (!m) return;
    claimed(this.sim).delete(m);
    m.holdUntil = 0;
    if (m.standIn === this.body) {
      m.leaveStandIn();
      this.foes.delete(m);
    }
  }

  step(dt: number): void {
    const b = this.body;
    if (this.route) {
      this.walkRoute(dt);
      return;
    }
    if (this.modeNow === 'farm') {
      this.farm(dt);
      return;
    }
    // Resting or in town: the HP bar fills back up (plan §9.1).
    if (b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.04 * dt);
    if (this.modeNow === 'rest') return;
    if (this.goal) {
      if (this.walk(dt)) this.waitLeft = WAIT[0] + this.rand() * (WAIT[1] - WAIT[0]);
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

  /** One tick of walking toward `this.goal`; true when there (or when there is no goal). */
  private walk(dt: number): boolean {
    const b = this.body;
    if (!this.goal) return true;
    const dx = this.goal.x - b.x;
    const dz = this.goal.z - b.z;
    const d = Math.hypot(dx, dz);
    const move = b.moveSpeed * dt;
    if (d <= move) {
      b.x = this.goal.x;
      b.z = this.goal.z;
      this.goal = null;
      b.moving = false;
      return true;
    }
    b.x += (dx / d) * move;
    b.z += (dz / d) * move;
    b.face(dx, dz);
    b.moving = true;
    return false;
  }

  private walkRoute(dt: number): void {
    if (!this.goal) this.goal = this.route!.shift() ?? null;
    if (!this.goal) {
      this.route = null;
      this.arrived = true;
      this.body.moving = false;
      return;
    }
    this.walk(dt);
  }

  // ------------------------------------------------------------ farming (plan §4.5)

  private farm(dt: number): void {
    const b = this.body;
    this.atkT -= dt;
    this.skillT -= dt;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = THINK_EVERY;
      this.decide();
    }
    const m = this.target;
    if (m) {
      const reach = this.reach();
      const d = Math.hypot(m.x - b.x, m.z - b.z) - m.radius;
      if (d > reach) {
        // Run at it, stopping a little inside its reach.
        const k = (d - reach * 0.8) / (d + m.radius || 1);
        this.goal = { x: b.x + (m.x - b.x) * k, z: b.z + (m.z - b.z) * k };
        this.walk(dt);
      } else {
        this.goal = null;
        b.moving = false;
        b.face(m.x - b.x, m.z - b.z);
        if (this.atkT <= 0 && this.skillT <= 0) this.cast(m);
        else if (this.atkT <= 0) this.swing(m);
      }
      // The HP bar people see dips now and then while it fights, never below this stint's floor (display only, no damage).
      // With fightBack the monsters' own hits do that instead (Sim.standIns).
      this.knockT -= dt;
      if (this.knockT <= 0 && !this.rules().fightBack) {
        this.knockT = 2.5 + this.rand() * 3.5;
        b.hp = Math.max(Math.round(b.maxHp * this.hpFloor), Math.round(b.hp - b.maxHp * (0.02 + this.rand() * 0.06)));
      }
      return;
    }
    if (this.goal) {
      this.walk(dt);
      return;
    }
    if (b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.01 * dt);
  }

  /** How close it stands to hit: a sword just inside its slash, a gun or a staff from a fair way off. */
  private reach(): number {
    const sk = this.body.cls.skills.find((s) => s.kind === 'basic');
    const r = sk ? skillReach(sk) : undefined;
    const far = r && r.kind !== 'self' ? r.range : 0;
    if (this.body.cls.id === 'sword') return (far || RANGE.SLASH_RANGE) * 0.8;
    return Math.min(8, (far || RANGE.BOLT_RANGE) * 0.65);
  }

  /** At most 5 times a second: keep its monster while the rules allow, else let go and find another, else stroll. */
  private decide(): void {
    const sim = this.sim;
    const b = this.body;
    const r = this.rules();
    const m = this.target;
    if (m && !huntable(sim, b, m, r.releaseR)) this.release();
    this.checkFoes(r.releaseR);
    if (this.target) return;
    const next = this.pick(r.releaseR);
    if (next) {
      this.target = next;
      claimed(sim).add(next);
      this.goal = null;
      this.atkT = Math.max(this.atkT, 0.2 + this.rand() * 0.4);
      return;
    }
    // Nothing to hunt near it: stand a little, then stroll toward where monsters are.
    this.waitLeft -= THINK_EVERY;
    if (this.goal || this.waitLeft > 0) return;
    this.waitLeft = 2 + this.rand() * 5;
    this.goal = farmSpot(sim, b, this.rand);
  }

  /** The nearest monster it may hunt (huntable, not another bot's), reachable in a straight line. */
  private pick(R: number): Monster | null {
    const sim = this.sim;
    const b = this.body;
    const taken = claimed(sim);
    let best: Monster | null = null;
    let bd = HUNT_SEARCH;
    for (const m of sim.monsters) {
      if (taken.has(m)) continue;
      const d = Math.hypot(m.x - b.x, m.z - b.z);
      if (d >= bd || (this.skip.get(m) ?? 0) > sim.time) continue;
      if (!huntable(sim, b, m, R)) continue;
      if (!clearLine(sim, b, m)) {
        this.skip.set(m, sim.time + 10);
        continue;
      }
      best = m;
      bd = d;
    }
    return best;
  }

  /**
   * One of its class's Q/E/R skills it has the level for (BOT_SKILLS), cast at its monster like a real player's: the
   * class's skill animation and the skill's own effects. Every hit goes through Sim.hitHooks (quiet, huntable only).
   */
  private cast(m: Monster): void {
    this.skillT = this.nextSkill();
    const b = this.body;
    const list = b.cls.skills.filter((s): s is SkillDef => BOT_SKILLS.has(s.id) && unlockLevel(s) <= b.level);
    if (!list.length) return this.swing(m);
    const sk = list[Math.floor(this.rand() * list.length)]!;
    b.face(m.x - b.x, m.z - b.z);
    if (!castSkill(this.sim, b, sk, { x: m.x, z: m.z })) return this.swing(m);
    this.sim.anim(b.id, `skill_${sk.anim ?? (sk.kind === 'ult' ? 'r' : 'q')}`, { duration: b.attackAnimDuration(), fallback: 'attack', skill: sk.id });
    this.atkT = 1 / Math.max(0.2, b.attackRate);
  }

  /**
   * Its basic attack as anyone around sees it (the swing, the slash / bolt / bullet, the class's particle cue), but the
   * damage goes through Sim.quietHit and only on its own monster: a bolt or bullet flies with no damage of its own
   * (mult 0) and the hit lands when it would arrive, if the monster is still one it may hit.
   */
  private swing(m: Monster): void {
    const sim = this.sim;
    const b = this.body;
    const sk = b.cls.skills.find((s) => s.kind === 'basic');
    if (!sk) return;
    this.atkT = 1 / Math.max(0.2, b.attackRate);
    const ang = Math.atan2(m.z - b.z, m.x - b.x);
    const d = Math.hypot(m.x - b.x, m.z - b.z);
    let delay = 0;
    sim.asCaster(b, () => {
      quarksCue(sim, b, sk.id, ang);
      if (b.cls.id === 'sword') {
        const range = RANGE.SLASH_RANGE;
        sim.fx('effect', 'slash', b.x + Math.cos(ang) * range * 0.55, b.z + Math.sin(ang) * range * 0.55, ang, range * 0.8);
      } else if (b.cls.id === 'mage') {
        sim.addProjectile(b, { x: b.x, z: b.z, angle: ang, speed: 16, range: d + 0.5, radius: 0.35, mult: 0, color: '#9fd8ff', size: 0.7, hit: { src: sk.id } });
        delay = Math.max(0, d - m.radius) / 16;
      } else {
        sim.addProjectile(b, { x: b.x, z: b.z, angle: ang, speed: 26, range: d + 0.5, radius: 0.3, mult: 0, color: '#ffe08a', size: 0.45, hit: { src: sk.id } });
        sim.fx('effect', 'muzzle', b.x + Math.cos(ang) * 0.9, b.z + Math.sin(ang) * 0.9, ang, 0.55);
        delay = Math.max(0, d - m.radius) / 26;
      }
    }, sk.id);
    sim.anim(b.id, 'attack', { duration: b.attackAnimDuration() });
    const land = (): void => {
      if (this.target !== m || !huntable(sim, b, m, this.rules().releaseR)) return;
      sim.quietHit(b, m, rankedDmg(sk, 1), this.rules().respawnMult);
      if (!m.alive) this.release();
      else this.provoke(m);
    };
    if (delay <= 0) land();
    else sim.schedule(delay, land);
  }
}

/** How far a farming bot looks for its next monster. */
const HUNT_SEARCH = 28;
/** Kinds a bot never hunts: ones that do something when they die or carry gold off (keg, parrot, barrel, split, gull) and tentacles. */
const SKIP_MOVES: ReadonlySet<string> = new Set(['keg', 'parrot', 'barrel', 'split', 'steal', 'tentacle', 'shade', 'double']);
/** A monster a real player hit this recently is theirs (plan §4.5: 10 s). */
const REAL_HIT_HOLD = 10;

/** The monsters each Sim's bots are on (two bots never share one). */
const CLAIMS = new WeakMap<Sim, Set<Monster>>();
function claimed(sim: Sim): Set<Monster> {
  let s = CLAIMS.get(sim);
  if (!s) CLAIMS.set(sim, (s = new Set()));
  for (const m of s) if (!m.alive) s.delete(m);
  return s;
}

/**
 * Whether a bot may hit this monster now (plan §4.5): an ordinary one (no boss, no boss arena, no special-move kind, nothing
 * summoned) that no real player is within `R` of, is chasing, has hit in the last 10 s or has a share of, and one the bot
 * would not miss for its level. Checked 5 times a second and before each hit lands: failing it, the bot lets go at once.
 */
export function huntable(sim: Sim, body: Player, m: Monster, R: number): boolean {
  if (!m.alive || m.untargetable || m.isBoss || m.summoned || m.hunter || m.def.pattern || m.def.anchored) return false;
  if (m.def.move && SKIP_MOVES.has(m.def.move)) return false;
  // Its own fight for show (Monster.standIn) is fine; anyone else's target, or walking home, is not.
  if ((m.target && m.target !== body) || m.state === 'return' || m.damageBy.size > 0 || sim.time - m.hitAt < REAL_HIT_HOLD) return false;
  if (outLevelled(body.level, m.level) || inBossArena(sim.zone, m.x, m.z) || sim.inSafe(m) || sim.inSafe(body)) return false;
  for (const p of sim.players) if (Math.hypot(p.x - m.x, p.z - m.z) < R) return false;
  return true;
}

/** Somewhere a few steps toward the monsters, reachable in a straight line (a farming bot with nothing to hit strolls). */
export function farmSpot(sim: Sim, from: Vec2, rand: Rand = Math.random): Vec2 | null {
  const alive = sim.monsters.filter((m) => m.alive && !m.isBoss);
  for (let i = 0; i < 12; i++) {
    const c = alive.length ? alive[Math.floor(rand() * alive.length)]! : from;
    const dx = c.x - from.x;
    const dz = c.z - from.z;
    const d = Math.hypot(dx, dz);
    const a = rand() * Math.PI * 2;
    // Part of the way toward it (never right next to it), or a short stroll when it is close.
    const k = d > 14 ? Math.min(1, (6 + rand() * 8) / d) : 0;
    const p = { x: from.x + dx * k + Math.cos(a) * 3, z: from.z + dz * k + Math.sin(a) * 3 };
    if (Math.hypot(p.x - from.x, p.z - from.z) < 1.5) continue;
    if (sim.terrain.isBlocked(p.x, p.z, RADIUS) || sim.inSafe(p) || !clearLine(sim, from, p)) continue;
    return p;
  }
  return null;
}

/** Somewhere on a farm map to put a bot that was already there when a real player arrives: near some monsters. */
export function anyFarmSpot(sim: Sim, rand: Rand = Math.random): Vec2 {
  const alive = sim.monsters.filter((m) => m.alive && !m.isBoss);
  for (let i = 0; i < 20 && alive.length; i++) {
    const c = alive[Math.floor(rand() * alive.length)]!;
    const a = rand() * Math.PI * 2;
    const r = 3 + rand() * 4;
    const p = { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r };
    if (!sim.terrain.isBlocked(p.x, p.z, RADIUS) && !sim.inSafe(p) && !inBossArena(sim.zone, p.x, p.z)) return p;
  }
  return sim.spawnPoint();
}

/** Where someone coming from `fromZone` steps out in `zone`: a few steps from the portal back, toward the middle (as Sim.addPlayer). */
export function arrivalSpot(zone: ZoneDef, fromZone: string): Vec2 | null {
  const back = zone.portals.find((pt) => pt.to === fromZone);
  if (!back) return null;
  const d = Math.hypot(back.x - zone.start.x, back.z - zone.start.z) || 1;
  return { x: back.x + ((zone.start.x - back.x) / d) * 3.5, z: back.z + ((zone.start.z - back.z) / d) * 3.5 };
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
