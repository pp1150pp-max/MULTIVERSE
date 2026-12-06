import { Unit } from './Unit';
import type { Element } from '../elementTuning';
import type { Sim } from './Sim';
import type { Player } from './Player';
import type { MonsterDef, ShotDef } from '../data/monsters';
import { NO_BOOST, type MonsterBoost, type SpawnArea } from '../data/zones';
import { VolcanoHeartBrain } from './volcanoHeart';
import { BearBrain } from './forestBear';
import { WitchSpells } from './bogWitch';
import { CannonCrabBrain } from './cannonCrab';
import { chainStrike, chainWarn, mv, shellCounter, shellOnHit, stealGold, stealTick, type StolenGold } from './beachMoves';
import { chainballOnHit, chainballSpeed, comboCut, kegTick, spreadFire, spreadWarn, type KegRun } from './coveMoves';
import { PeglegCaptainBrain } from './peglegCaptain';
import { curseLand, ghostAct, type GhostMove } from './graveMoves';
import { GhostCaptainBrain, type GhostRush } from './ghostCaptain';
import { bubbleStun, bubbleTrapped, seaAct, tentacleTick, type SeaMove } from './maelstromMoves';
import { KrakenBrain } from './kraken';
import type { WaveRole } from '../waveGame';
import { currentBalance, monsterMults, NO_MONSTER_MULT, type MonsterMults } from '../balance';
import { bossCardKey } from '../moveTuning';
import { ownKey } from '../monsterParams';

/** A wave monster re-works out where it steers this often (s), gives steering up this long (s) once stuck, and walks along what it is stuck on this long (s) (Monster.waveWalk). */
const WAVE_STEER_EVERY = 0.2;
const WAVE_STUCK_SEC = 2.5;
/** Fallback when no run is on; the run uses WaveConfig.sideSec (and WaveConfig.sideStep switches the walk along off). */
const WAVE_SIDE_SEC = 1.5;
/** A ringing monster this close (radians) to its side, on the ring, closes in. */
const WAVE_RING_ON_SIDE = 0.4;
/** How far round (radians) a ringing monster aims ahead of where it is now. */
const WAVE_RING_STEP = Math.PI * 5 / 12;

/** Special moves that never doze (Monster.dozable): the parrot rides its captain, a keg runs, a tentacle never walks. */
const NO_DOZE_MOVES: ReadonlySet<string> = new Set(['parrot', 'barrel', 'keg', 'tentacle', 'shade', 'double']);
/** Boss max HP added for each player past the first who hits it: 1 player x1, 2 x1.5, 3 x2… */
export const BOSS_HP_PER_PLAYER = 0.5;
/** A vanishing boss's jump off the map and its fall back, in seconds, and how high it goes. */
const JUMP_HEIGHT = 16;
const LEAP_TIME = 0.45;
const LEAP_HEIGHT = 3;

type State = 'idle' | 'chase' | 'return' | 'charge' | 'leap';
type Windup = 'melee' | 'slam' | 'charge' | 'throw' | 'leap' | 'chain';

export class Monster extends Unit {
  readonly def: MonsterDef;
  readonly area: SpawnArea;
  /** Max HP for one player; bosses get more for each extra player who hits them (see addFighter). */
  private baseHp = 0;
  private hpMult = 1;
  atk = 0;
  defense = 0;
  /** Armor break (Gunslinger's Armor-Piercing Round): defense is lowered by this share until `armorBreakUntil` (sim time). */
  armorBreak = 0;
  armorBreakUntil = 0;
  /** Gunslinger's Deadeye mark: player `markBy` gets +`markCrit` crit chance on this monster until `markUntil` (sim time). */
  markBy = 0;
  markUntil = 0;
  markCrit = 0;
  /** Attack down (shared skill status): the monster's hits deal this share less until `weakUntil` (sim time). */
  weak = 0;
  weakUntil = 0;
  /** Burning / poisoned by a damage-over-time skill until this sim time (for passives that check statuses). */
  dotUntil = 0;
  /** Its element mark (sim/elements.ts): which and until when; when each reaction can happen again; no new mark before `markFreeAt`. */
  elem: Element | null = null;
  elemUntil = 0;
  reactReady = new Map<string, number>();
  markFreeAt = 0;
  /** Client only: the mark as the server last sent it (MonsterSnap.el, 0 = none). */
  elemShown = 0;
  /** Extra effects (sim/extraEffects.ts): when an extra stun from each skill last began, and running extra burns. */
  extraStunAt = new Map<string, number>();
  extraDots = new Map<string, { until: number; mult: number }>();

  /** Its debuffs as the server last sent them (client only, sim/debuffs.ts); the server works them out from the fields above. */
  debuffs = 0;
  /** The skill whose debuff it got last (server: set on the hit; client: as sent), for its magic circle. '' = none. */
  debuffSkill = '';

  /** True while it has any status from a player: stun, slow, armor break, attack down, burning/poison. */
  hasStatus(now: number): boolean {
    return this.stunT > 0 || this.slowT > 0 || now < this.armorBreakUntil || now < this.weakUntil || now < this.dotUntil;
  }
  expReward = 0;
  state: State = 'idle';
  /** Gravity Well: until this sim time the monster is held where the well put it (no walking, chasing or wind-ups). */
  pinnedUntil = 0;
  aggroT = 0;
  /** Boss: who it was on at the last check, and for how long (seconds); a change of target restarts the count. */
  private swTarget: Player | null = null;
  private swT = 0;
  windupT = 0;
  enraged = false;
  deadT = 0;
  /** Called in by a boss: gives no EXP, gold or items, and never respawns. Set with markSummoned. */
  summoned = false;
  /** The admin's multipliers in use for it (bosses: their own HP, ATK and walking speed; minions: their kind's), see retune. */
  mult: Readonly<MonsterMults> = NO_MONSTER_MULT;
  /** Bosses: seconds of fighting since they last landed a hit. They speed up the longer it gets. */
  rampT = 0;
  /** Height above the ground while jumping, for drawing. */
  lift = 0;
  /** A vanished boss is out of sim.monsters; Sim brings it back. Set here so Sim can drop it after the update loop. */
  gone = false;
  /** Who it is fighting. Picked from all players, so it works the same alone or online. */
  target: Player | null = null;
  /** Damage dealt by each player id — EXP is split by these shares. */
  readonly damageBy = new Map<number, number>();
  /** Sim time of the last hit a player in the fight landed (Sim.hitMonster). */
  hitAt = -Infinity;
  /** Until this Sim time it stands where it is after a hit with no reward (Sim.quietHit): no walking home, no healing. */
  holdUntil = 0;
  /**
   * A stand-in it fights for show (Sim.standIns, set by engage): it chases and swings at them like at anyone, but every move
   * only ever reaches them, as a hit on their HP bar alone (Sim.preyOf, Sim.hitPlayer). Null = an ordinary fight.
   */
  standIn: Player | null = null;
  /** With a stand-in: its own moves too (charge, leap, throw, chain, fade, song, dive, wave, curse ring, shell, chain-break). */
  standInMoves = false;
  /** A leap that left the ground at a stand-in: it lands on them alone, even if the fight changed while it was in the air. */
  private leapAt: Player | null = null;
  /** Spawn-spot radius × it was born with (Balance.spawnRadius): it wanders that much wider and its run-home leash grows with it. */
  spread = 1;
  private wanderT = Math.random() * 3;
  private wandering = false;
  private wx = 0;
  private wz = 0;
  private fleeT = 0;
  private atkCd = 0;
  private windKind: Windup = 'melee';
  private chargeCd = 2;
  private chargeT = 0;
  private chargeDx = 0;
  private chargeDz = 0;
  private chargeHit = false;
  /** Which numbers the charge under way takes: its own charge, or the pounce of a boss's helper. */
  private chargeKind: 'charge' | 'pounce' = 'charge';
  private slamCd = 5;
  private thrownCd = 2;
  private rampWait = 0;
  private shotAngle = 0;
  private leapCd = 0;
  private leapT = 0;
  private leapFromX = 0;
  private leapFromZ = 0;
  private leapToX = 0;
  private leapToZ = 0;
  private jumpOutT = 0;
  /** How long this jump-out and fall-back take (its own numbers when it started, summon.jump / summon.fall). */
  private jumpOutSec = 1;
  private fallSec = 1;
  /** Has used its once-per-fight vanish. */
  private vanished = false;
  private fallT = 0;
  /** Bosses with a scripted pattern. Made on first use, so only the server has one. */
  private brain: VolcanoHeartBrain | null = null;
  /** The Bog Witch's spells (def.spells). Made on first use, so only the server has them. */
  spells: WitchSpells | null = null;
  /** The Forest Bear's own moves (def.extraMoves). Made on first use, so only the server has them. */
  bear: BearBrain | null = null;
  /** The Giant Cannon Crab's moves (def.brain). Made on first use, so only the server has them. */
  crab: CannonCrabBrain | null = null;
  /** Takes this share less damage until guardUntil (sim time): hiding in a shell (sim/beachMoves.ts). */
  guard = 0;
  guardUntil = 0;
  /** Hermit crab: seconds left inside its shell, and until it can hide again. */
  hideT = 0;
  shellCd = 0;
  /** Shock eel: until its next chain shock. */
  private chainCd = 2;
  /** Thief gull: the gold it is carrying off. */
  stolen: StolenGold | null = null;
  /** Thief gull: flying off faster than it chases. */
  private fleeFast = false;
  /** The Peg-Leg Captain's moves and his parrot (def.brain). Made on first use, so only the server has them. */
  captain: PeglegCaptainBrain | null = null;
  /**
   * Ship prisoner: has thrown its ball and broken its chain; powder-keg prisoner: the runner on its last run (sim/coveMoves.ts).
   * The client walks it with another sheet move (views.ts: run, charge).
   */
  freed = false;
  /** Cutlass pirate: the cut of its combo coming next (0, 1, 2). */
  private comboStep = 0;
  /** Can't be hit at all: the parrot on its captain's shoulder, a powder-keg prisoner's last run. */
  noHit = false;
  /** A fallen powder-keg prisoner running to blow up (sim/coveMoves.ts): it does nothing else. */
  keg: KegRun | null = null;
  /** The captain's shout: this much faster (0.4 = +40%) for hasteT more seconds. */
  haste = 0;
  hasteT = 0;
  /** Max HP set outright instead of from the def (the parrot's, /admin captain.parrotHp × keys). */
  hpOverride: number | null = null;
  /** The parrot's or a rolling keg's HP ran out: its captain's brain takes it down (the parrot) or blows it up (the keg). */
  knockedDown = false;
  /** Who set off a rolling keg. */
  knockedBy: Player | null = null;
  /** The Ghost Captain's moves (def.brain). Made on first use, so only the server has them. */
  ghostCaptain: GhostCaptainBrain | null = null;
  /** A ghost sailor the Ghost Captain sent charging to blow up (sim/ghostCaptain.ts moves it): it does nothing else. */
  ghostRush: GhostRush | null = null;
  /** A ghost sailor's or siren's own move (sim/graveMoves.ts). */
  ghost: GhostMove | null = null;
  /** Faded out (a ghost sailor, the Ghost Captain's warp): drawn see-through and can't be hit (noHit too). Sent as `inv`. */
  fade = false;
  /**
   * Off the field for a while (the Ghost Captain while players pick among his look-alikes, sim/ghostCaptain.ts): left out of
   * every snapshot, can't be hit (noHit too), pushes nobody. Server only.
   */
  veiled = false;
  /** A shark knight's dive, a ghost pirate king's wave, a tentacle's slam (sim/maelstromMoves.ts). */
  sea: SeaMove | null = null;
  /** The Kraken's moves (def.brain). Made on first use, so only the server has them. */
  kraken: KrakenBrain | null = null;
  /** Where its drop lands round instead of its own spot (the kraken rises from water: its drop washes up on the room's floor). */
  lootFrom: { x: number; z: number } | null = null;
  /** A tentacle: seconds with nobody in reach (it heals back up after a while, sim/maelstromMoves.ts). */
  idleT = 0;

  /** The zone's monster boost: multiplies HP, attack and defense, and speed (moving and attacking). */
  private readonly zoneSpeed: number;
  /** HP, attack and defense before the admin's multipliers (level, zone boost, keys). */
  private readonly rawHp: number;
  private readonly rawAtk: number;
  private readonly rawDef: number;
  private readonly rawExp: number;
  /** The zone's boost: how much faster skill cooldowns run. */
  readonly skillSpeed: number;
  /** Range at which it attacks whoever comes near: its own, or the zone's when that is larger. */
  private aggroRange = 0;
  private readonly zoneAggro: number;
  /** The zone makes even passive monsters attack on sight. */
  private readonly forceAggro: boolean;

  constructor(id: number, def: MonsterDef, level: number, area: SpawnArea, x: number, z: number, boost: MonsterBoost = NO_BOOST) {
    super(id);
    this.def = def;
    this.area = area;
    this.level = level;
    const sc = 1 + 0.18 * (level - def.levels[0]);
    const tough = def.ignoreTough ? 1 : (boost.tough ?? 1) * (def.behavior === 'boss' ? 1 : boost.mobTough ?? 1);
    // Keys put into a boss room: HP and attack (not defense or speed) times the number of keys (owner).
    const keys = boost.keys ?? 1;
    this.rawHp = def.hp * sc * boost.stats * tough * keys;
    this.rawAtk = def.atk * sc * boost.stats * keys;
    this.rawDef = def.def * sc * boost.stats * tough;
    this.rawExp = def.exp * sc;
    this.zoneSpeed = boost.speed * (def.speedMult ?? 1);
    this.skillSpeed = (boost.skill ?? 1) * (def.speedMult ?? 1);
    this.zoneAggro = boost.aggro ?? 0;
    this.forceAggro = (boost.aggro ?? 0) > 0;
    this.retune();
    this.hp = this.maxHp;
    this.radius = def.radius;
    this.x = x;
    this.z = z;
    this.face(Math.random() - 0.5, Math.random() - 0.5);
  }

  get maxHp(): number { return Math.round(this.baseHp * this.hpMult); }

  /**
   * Takes the admin's monster multipliers in use (src/shared/balance.ts): on spawn, and for every monster
   * already out when they are saved. The share of HP left stays the same.
   */
  retune(): void {
    const m = this.isBoss ? this.bossMults() : monsterMults(this.def);
    const share = this.baseHp > 0 ? this.hp / this.maxHp : 1;
    this.mult = m;
    this.baseHp = this.hpOverride ?? Math.max(1, Math.round(this.rawHp * m.hp));
    this.atk = this.rawAtk * m.atk;
    this.defense = this.rawDef * m.def;
    this.expReward = Math.round(this.rawExp * m.exp);
    // Passive kinds (0) stay passive; the zone's forced aggro is not multiplied.
    this.aggroRange = Math.max(this.def.aggroRange * m.aggro, this.zoneAggro);
    if (this.alive && share > 0) this.hp = Math.max(1, Math.min(this.maxHp, share * this.maxHp));
  }

  /**
   * Bosses are not in the monster multipliers; each boss's own numbers scale its HP, ATK and walking speed (moveTuning.ts).
   * Speed covers every walk (chase, home, wander); dashes, leaps and warps have their own. A boss that never walks has none.
   */
  private bossMults(): Readonly<MonsterMults> {
    const card = bossCardKey(this.def);
    if (!card) return NO_MONSTER_MULT;
    return { ...NO_MONSTER_MULT, hp: mv(card + '.hpMult'), atk: mv(card + '.atkMult'), speed: mv(card + '.speedMult') ?? 1 };
  }

  /** One of this kind's own numbers (monsterParams.ts, /admin). Only ask for what its kind can do. */
  own(name: string): number { return mv(ownKey(this.def, name)); }

  /** Its shot or throw with the numbers in use. */
  shotOf(kind: 'shot' | 'thrown'): ShotDef {
    const s = this.def[kind]!;
    // The blunderbuss fan has no reach or damage of its own here: its move's numbers do that (coveMoves.ts).
    const fan = kind === 'shot' && this.def.move === 'spread';
    return {
      ...s, speed: this.own(`${kind}.speed`), radius: this.own(`${kind}.radius`),
      range: fan ? s.range : this.own(`${kind}.range`), mult: fan ? s.mult : this.own(`${kind}.mult`),
    };
  }

  /** Runs away from its target for `sec` seconds, faster than it chases (a thief gull with gold). */
  fleeFor(sec: number): void {
    this.fleeT = sec;
    this.aggroT = Math.max(this.aggroT, sec);
    this.fleeFast = true;
    this.windupT = 0;
  }

  /** Called in by a boss: no rewards, no respawn. The admin's multipliers for its kind still apply. */
  markSummoned(): void {
    this.summoned = true;
    this.retune();
    this.hp = this.maxHp;
  }

  /** How far it reaches with a melee hit or starts shooting from, multiplier included. */
  private get attackRange(): number { return this.def.attackRange * this.mult.range; }

  /**
   * Bosses: called when a player hits it for the first time this fight (`fighters` counts them,
   * that player included). Max HP becomes BOSS_HP_PER_PLAYER times as many players past the first,
   * and current HP grows with it, so the share of HP left stays the same.
   */
  addFighter(fighters: number): void {
    if (!this.isBoss) return;
    const mult = 1 + BOSS_HP_PER_PLAYER * Math.max(0, fighters - 1);
    if (mult <= this.hpMult) return;
    this.hp *= mult / this.hpMult;
    this.hpMult = mult;
  }

  /** Fight over: back to one player's HP, full, with no damage shares. */
  resetFight(): void {
    this.hpMult = 1;
    this.hp = this.maxHp;
    this.damageBy.clear();
  }

  /** The client mirror: takes the server's max HP so the HP bar matches. */
  syncMaxHp(maxHp: number): void {
    this.hpMult = maxHp / this.baseHp;
  }
  /** Walking speed before enrage, ramps and slows: the def's, times the zone's boost. */
  private get baseSpeed(): number { return this.def.speed * this.zoneSpeed * this.mult.speed * this.coveSpeed; }
  /** The cove's: a ship prisoner on its chain (or free), the captain's shout. */
  private get coveSpeed(): number {
    return (this.def.move === 'chainball' ? chainballSpeed(this) : 1) * (this.hasteT > 0 ? 1 + this.haste : 1);
  }
  get topY(): number { return this.def.height * 0.75; }
  /** Seconds it keeps chasing after the last hit (Balance: ordinary monsters' give-up time; bosses never give up by time). */
  private get aggroTime(): number {
    return this.isBoss ? 12 : currentBalance().mobGiveUpSec || 12;
  }
  /** Ordinary monsters chase until the target dies or leaves / the leash, unless the give-up time is on. */
  private get givesUp(): boolean {
    return this.isBoss || currentBalance().mobGiveUpSec > 0;
  }
  /**
   * Boss only (owner 2026-11-17): after N seconds on one target it picks, at random, another living player in the
   * room who has hurt it. Only when it is free (not in a wind-up, charge, leap or stun); nobody else = keeps the target.
   */
  private switchTarget(dt: number, sim: Sim): void {
    if (this.target !== this.swTarget) {
      this.swTarget = this.target;
      this.swT = 0;
    }
    const every = currentBalance().bossSwitchSec;
    if (!this.isBoss || every <= 0 || !this.target) return;
    this.swT += dt;
    if (this.swT < every || this.state !== 'chase' || this.windupT > 0 || this.stunT > 0 || this.bear?.busy) return;
    const others: Player[] = [];
    for (const id of this.damageBy.keys()) {
      const o = sim.players.find((x) => x.id === id);
      if (o && o.alive && !o.adminGod && o !== this.target) others.push(o);
    }
    if (!others.length) return;
    this.target = others[Math.floor(Math.random() * others.length)];
    this.swTarget = this.target;
    this.swT = 0;
  }

  /** A wave monster (minigame "รอดมอนเป็นระลอก"): always hunts the nearest living player, never walks home, never gives up. */
  hunter = false;
  /**
   * How a wave monster walks at its player (owner 2026-11-29, Sim.releaseWave): 'cut' runs to where they will be (WaveConfig.lead
   * seconds ahead of how they walk), 'ring' to its own side of a ring round them (`ringAngle`, WaveConfig.ringRadius) before
   * closing in, 'chase' straight at them. Only the walk changes; up close all of them go straight in and hit as usual.
   */
  waveRole: WaveRole = 'chase';
  ringAngle = 0;
  /** Where the steering aims, from the player (null = straight at them), re-worked out a few times a second (WAVE_STEER_EVERY). */
  private steerOff: { x: number; z: number } | null = null;
  private steerAt = -Infinity;
  /** Stuck on something while steering (no pathfinding): straight at the player until this sim time. */
  private steerQuitUntil = 0;
  /** Where it was when this second of walking at its player began (`last`: the tick it last walked so, a gap starts a new second). */
  private stuckCheck = { at: -Infinity, last: -Infinity, x: 0, z: 0 };
  /** Stuck going straight at the player (a wall of props between): walking along it, this way round (±1), until this sim time. */
  private sideUntil = 0;
  private sideSign = 0;

  get isBoss(): boolean { return this.def.behavior === 'boss'; }
  /** Drawn as a boss (plate, HP bar, music): bosses, and the Ghost Captain's look-alikes that stand in for him (sim/ghostCaptain.ts). */
  get shownAsBoss(): boolean { return this.isBoss || this.def.move === 'double'; }

  /** Seconds of updates skipped while dozing (Sim.updateMonsters), handed over on its next update. */
  dozeDt = 0;

  /**
   * May skip updates while no player is near (owner 2026-11-28, simPerfTuning.ts): an ordinary monster (no brain or spells),
   * alive, idle with no target, nothing under way (wind-up, fall, jump, stun, a hermit crab in its shell). Floor-2 special moves
   * (owner 2026-11-29) only act on a target or when hit, and idle these monsters just wander like any other, so they doze too;
   * not the ones that never walk like a monster (NO_DOZE_MOVES).
   */
  dozable(): boolean {
    return this.alive && this.state === 'idle' && !this.target && this.windupT <= 0 && this.stunT <= 0 && this.fallT <= 0 && this.jumpOutT <= 0 &&
      this.hideT <= 0 && !this.isBoss && !this.summoned && !this.hunter && !this.keg && !this.def.anchored &&
      !(this.def.move && NO_DOZE_MOVES.has(this.def.move)) && !this.def.brain && !this.def.pattern && !this.def.spells;
  }
  get isHostile(): boolean {
    return this.alive && (this.state === 'chase' || this.state === 'charge' || this.state === 'leap' || this.windupT > 0);
  }
  /** In the air after vanishing or on its way back: can't be hit. */
  get untargetable(): boolean { return this.jumpOutT > 0 || this.fallT > 0 || this.noHit; }
  private get slamRadius(): number { return this.own('slam.radius'); }

  /**
   * A boss in a boss room whose whole group is down waits where it is with its HP (owner 2026-11-17), so a
   * phoenix-feather revive within the wipe time meets the same fight. Balance switch `bossWipeKeepHp` (off = old behaviour).
   */
  holdsOnWipe(sim: Sim): boolean {
    return this.isBoss && !!sim.zone.roomOf && !sim.cleared && sim.players.length > 0 && sim.players.every((p) => !p.alive) &&
      currentBalance().bossWipeKeepHp;
  }

  /**
   * A boss in a boss room with someone up in it never loses them (owner 2026-12-01): no walking home for distance, giving
   * up or not seeing them (someone who got up far away). Balance switch `bossRoomHunt`.
   */
  huntsRoom(sim: Sim): boolean {
    return this.isBoss && !!sim.zone.roomOf && !sim.cleared && sim.players.some((p) => p.alive) && currentBalance().bossRoomHunt;
  }

  /**
   * A boss in a boss room with players in it (up or down) heals nothing back and keeps its fight (enrage, damage shares)
   * however the fight breaks off (owner 2026-12-01). An empty room: as before. Balance switch `bossRoomKeepHp`.
   */
  keepsRoomHp(sim: Sim): boolean {
    return this.isBoss && !!sim.zone.roomOf && sim.players.length > 0 && currentBalance().bossRoomKeepHp;
  }

  /** Walking home (leash or hurt after a fight): with the Balance switch on, hits no longer turn it around (owner 2026-11-17). */
  private get ignoresHits(): boolean {
    return this.state === 'return' && currentBalance().mobReturnIgnoreHits;
  }

  onHit(sim: Sim, attacker: Player): void {
    // A tentacle being hit (from out of its reach too: a gunslinger, a mage) is in a fight: it doesn't heal (sim/maelstromMoves.ts).
    this.idleT = 0;
    // A real hit ends a fight for show at once: it turns on whoever hit it, like any monster.
    if (this.standIn && !attacker.adminGod) this.leaveStandIn();
    // Still takes the damage (and heals on the way); only the aggro / pack wake-up is skipped.
    if (this.ignoresHits) return;
    this.aggroT = this.aggroTime;
    if (!this.target?.alive && !attacker.adminGod) this.target = attacker;
    if (this.state !== 'charge' && this.state !== 'leap') this.state = 'chase';
    if (this.def.behavior === 'skittish' && Math.random() < this.own('flee.chance')) this.fleeT = this.own('flee.sec');
    if (this.def.move === 'shell') shellOnHit(sim, this);
    if (this.def.move === 'chainball') chainballOnHit(sim, this, attacker);
    if (this.def.pack) {
      const range = this.own('pack.range');
      for (const m of sim.monsters) {
        if (m !== this && m.alive && !m.ignoresHits && (m.def.packId ?? m.def.id) === (this.def.packId ?? this.def.id) && Math.hypot(m.x - this.x, m.z - this.z) < range) {
          if (m.standIn && !attacker.adminGod) m.leaveStandIn();
          m.aggroT = m.aggroTime;
          m.state = 'chase';
          if (!m.target?.alive && !attacker.adminGod) m.target = attacker;
        }
      }
    }
  }

  /** Turn on `p` whoever it was after (the sword's charge). It keeps that target like any other. */
  taunt(p: Player): void {
    if (!this.alive || this.state === 'return' || this.untargetable || p.adminGod) return;
    if (this.standIn && this.standIn !== p) this.dropShow();
    this.target = p;
    this.swT = 0;
    this.aggroT = this.aggroTime;
    if (this.state !== 'charge' && this.state !== 'leap') this.state = 'chase';
  }

  /**
   * Fights `p`, a stand-in (Sim.standIns), for show: turns on them like a taunt (no pack wake-up) and keeps at them while they
   * keep hitting it. `moves` = its own moves too (and, hit, a hermit crab hides / a ship prisoner breaks its chain at them).
   * Never over a real fight, while walking home, or over another stand-in's fight.
   */
  engage(sim: Sim, p: Player, moves: boolean): boolean {
    if (!this.alive || this.state === 'return' || this.untargetable || !sim.standIns.has(p)) return false;
    if (this.standIn !== p && (this.target || this.standIn)) return false;
    const first = this.standIn !== p;
    this.standIn = p;
    this.standInMoves = moves;
    this.holdUntil = 0;
    this.target = p;
    this.aggroT = this.aggroTime;
    if (this.state !== 'charge' && this.state !== 'leap') this.state = 'chase';
    if (moves) {
      if (this.def.move === 'shell') shellOnHit(sim, this);
      if (this.def.move === 'chainball') chainballOnHit(sim, this, p);
    }
    return first;
  }

  /** Its fight for show is over (the stand-in let go, or a real fight takes over): whatever move is under way stops. */
  private dropShow(): void {
    this.standIn = null;
    this.standInMoves = false;
    this.windupT = 0;
    this.comboStep = 0;
    if (this.state === 'charge') this.state = 'chase';
    if (this.ghost?.kind) {
      this.ghost.kind = null;
      this.fade = this.noHit = false;
    }
    if (this.sea?.kind) {
      this.sea.kind = null;
      this.fade = this.noHit = false;
    }
  }

  /**
   * Lets go of its stand-in: the move under way stops and, with nobody else on it, it walks home healing (as after any fight).
   * A leap already in the air still lands, on them alone.
   */
  leaveStandIn(): void {
    if (!this.standIn) return;
    const was = this.standIn;
    this.dropShow();
    this.holdUntil = 0;
    if (this.target === was) {
      this.target = null;
      this.aggroT = 0;
    }
  }

  calm(): void {
    this.aggroT = 0;
    this.windupT = 0;
    this.target = null;
    this.lift = 0;
    if (this.state !== 'return') this.state = 'idle';
  }

  /**
   * Its target is gone (stepped into the safe area, left the map or channel, respawned in town): ordinary monsters
   * drop it at once and walk home, healing on the way, instead of standing where they are (owner 2026-11-20).
   * Bosses, and the Balance switch off, keep the old `calm()`.
   */
  dropTarget(): void {
    if (this.hunter) { this.target = null; this.state = 'idle'; return; }
    if (this.isBoss || !currentBalance().mobDropOnSafe) {
      this.calm();
      return;
    }
    const inAir = this.state === 'leap';
    this.aggroT = 0;
    this.windupT = 0;
    this.target = null;
    if (!inAir) {
      this.lift = 0;
      this.state = 'return';
    }
  }

  /** Nearest living player, for monsters that attack on sight (players in the safe area are not prey while the Balance switch is on). */
  private nearestPlayer(sim: Sim): { p: Player; d: number } | null {
    let best: { p: Player; d: number } | null = null;
    const skipSafe = !this.isBoss && currentBalance().mobDropOnSafe;
    for (const p of sim.players) {
      if (!p.alive || p.adminGod || (skipSafe && sim.inSafe(p))) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (!best || d < best.d) best = { p, d };
    }
    return best;
  }

  update(dt: number, sim: Sim): void {
    const winding = this.windupT > 0;
    this.step(dt, sim);
    // A wind-up began: browsers with an attack animation for this monster play it, its strike landing as the wind-up
    // ends (`duration` = the wind-up's seconds; SpriteActor.play). Owner 2026-11-17, papercraft monsters.
    if (!winding && this.windupT > 0 && this.alive) sim.anim(this.id, 'attack', { duration: this.windupT });
  }

  private step(dt: number, sim: Sim): void {
    if (!this.alive) {
      this.deadT += dt;
      this.moving = false;
      return;
    }
    // Admin mode: whatever picked an admin (a boss move's own pick, a pack call) lets go at once (src/shared/adminMode.ts).
    if (this.target?.adminGod) this.dropTarget();
    // Its target changed away from a stand-in some other way (dropped, walked home): the fight for show is over.
    if (this.standIn && this.target !== this.standIn) this.dropShow();
    this.moving = false;
    // A powder-keg prisoner's last run, and the captain's parrot and rolling kegs (his brain moves them): nothing else
    // (sim/coveMoves.ts, peglegCaptain.ts, captainMoves.ts).
    if (this.keg) {
      this.tickStatus(dt, sim.terrain);
      kegTick(dt, sim, this);
      return;
    }
    if (this.def.move === 'parrot' || this.def.move === 'barrel') return;
    // The Ghost Captain's shades, his look-alikes and a sailor or siren he sent charging (his brain moves them, sim/ghostCaptain.ts).
    if (this.def.move === 'shade' || this.def.move === 'double' || this.ghostRush) {
      this.tickStatus(dt, sim.terrain);
      return;
    }
    // Never moves (the kraken and its tentacles round a whirlpool): no knockback, no chase, no walking home.
    if (this.def.anchored) {
      this.kbx = this.kbz = 0;
      this.tickStatus(dt, sim.terrain);
      if (this.def.brain === 'kraken') {
        this.kraken ??= new KrakenBrain();
        this.kraken.update(dt, sim, this);
      } else if (this.def.move === 'tentacle') tentacleTick(dt, sim, this);
      return;
    }
    if (this.hasteT > 0) this.hasteT -= dt;
    if (this.def.pattern) {
      this.brain ??= new VolcanoHeartBrain();
      this.face(1, 1);
      this.brain.update(dt, sim, this);
      return;
    }
    if (this.def.spells) {
      this.spells ??= new WitchSpells(this.own('spell.first'));
      // Out of the fight: her pools and curses go and the next fight starts fresh.
      if (!this.holdsOnWipe(sim) && (this.state === 'return' || (this.state === 'idle' && !this.target))) this.spells.reset(sim, this);
      // Before any early return below, so a stunned witch's pools still hurt and curses still land.
      this.spells.update(sim, this);
    }
    if (this.def.extraMoves === 'bear') {
      this.bear ??= new BearBrain(this);
      if (!this.holdsOnWipe(sim) && (this.state === 'return' || (this.state === 'idle' && !this.target))) this.bear.reset(sim, this);
      // Before any early return below, so its thrown rocks still land while it is stunned.
      this.bear.tick(sim, this);
    }
    if (this.def.brain === 'cannon_crab') {
      this.crab ??= new CannonCrabBrain();
      if (!this.holdsOnWipe(sim) && (this.state === 'return' || (this.state === 'idle' && !this.target))) this.crab.reset(sim, this);
      // Before any early return below, so its cannonballs still land while it is stunned.
      this.crab.tick(sim, this);
    }
    if (this.def.brain === 'pegleg_captain') {
      this.captain ??= new PeglegCaptainBrain();
      if (!this.holdsOnWipe(sim) && (this.state === 'return' || (this.state === 'idle' && !this.target))) this.captain.reset(sim, this);
      // Before any early return below, so the gunboats' shells still land and the parrot still flies while he is stunned.
      this.captain.tick(dt, sim, this);
    }
    if (this.def.brain === 'ghost_captain') {
      this.ghostCaptain ??= new GhostCaptainBrain();
      if (!this.holdsOnWipe(sim) && (this.state === 'return' || (this.state === 'idle' && !this.target))) this.ghostCaptain.reset(sim, this);
      // Before any early return below, so his fog still lifts and a warp still ends while he is stunned.
      this.ghostCaptain.tick(dt, sim, this);
    }
    if (this.def.move === 'steal') stealTick(sim, this);
    if (this.jumpOutT > 0) {
      this.jumpOutT -= dt;
      const up = Math.max(0, 1 - this.jumpOutT / this.jumpOutSec - 0.3) / 0.7;
      this.lift = up * up * JUMP_HEIGHT;
      if (this.jumpOutT <= 0) sim.onBossGone(this);
      return;
    }
    if (this.fallT > 0) {
      this.fallT -= dt;
      const up = Math.max(0, this.fallT / this.fallSec);
      this.lift = up * up * JUMP_HEIGHT;
      if (this.fallT <= 0) {
        this.lift = 0;
        if (this.def.fx?.jump) sim.fx('effect', this.def.fx.jump, this.x, this.z, 0, this.radius * 2.2);
        this.windKind = 'slam';
        this.resolveWindup(sim, 0);
      }
      return;
    }
    if (this.state === 'leap') {
      this.leapT -= dt;
      const k = Math.min(1, 1 - this.leapT / LEAP_TIME);
      this.x = this.leapFromX + (this.leapToX - this.leapFromX) * k;
      this.z = this.leapFromZ + (this.leapToZ - this.leapFromZ) * k;
      this.lift = Math.sin(Math.PI * k) * LEAP_HEIGHT;
      this.moving = true;
      if (this.leapT <= 0) this.landLeap(sim);
      return;
    }
    this.tickStatus(dt, sim.terrain);
    // Bosses that keep missing get faster at everything until they land a hit (Sim.hitPlayer resets it).
    if (this.isBoss) {
      this.rampWait -= dt;
      this.rampT = this.ramping && this.rampWait <= 0 && this.isHostile && this.state !== 'return' ? this.rampT + dt : 0;
    }
    const ramp = this.skillRamp;
    this.atkCd -= dt * ramp;
    const skillTick = dt * ramp * this.skillSpeed;
    this.chargeCd -= skillTick;
    this.slamCd -= skillTick;
    this.thrownCd -= skillTick;
    if (this.spells) this.spells.cd -= skillTick;
    this.leapCd -= dt * this.skillSpeed;
    this.shellCd -= skillTick;
    this.chainCd -= skillTick;
    this.aggroT -= dt;
    this.fleeT -= dt;

    // Lose a dead target; aggressive monsters pick up whoever walks into range.
    if (this.target && !this.target.alive) {
      this.target = null;
      if (!this.isBoss && currentBalance().mobDropOnSafe && this.state === 'chase') {
        this.aggroT = 0;
        this.state = 'return';
      }
    }
    if (this.holdsOnWipe(sim)) {
      // Whole boss-room group down: stand still, keep HP / enrage / damage shares, drop any wind-up (owner 2026-11-17).
      this.windupT = 0;
      this.bear?.interrupt(sim, this);
      this.aggroT = 0;
      this.target = null;
      this.state = 'idle';
      this.wandering = false;
      return;
    }
    const hunts = this.huntsRoom(sim);
    if (hunts) {
      // Lost its target: the nearest one up, however far. Who it stays on is then switchTarget's rule as usual.
      if (!this.target) this.target = this.nearestPlayer(sim)?.p ?? null;
      this.aggroT = Math.max(this.aggroT, 4);
      if (this.state === 'return') this.state = 'idle';
    }
    this.switchTarget(dt, sim);
    if (this.hunter) {
      // Wave monsters: the nearest living player, always (owner 2026-11-21: they wandered instead of chasing).
      const n = this.nearestPlayer(sim);
      this.target = n ? n.p : null;
      this.aggroT = Math.max(this.aggroT, 4);
      if (this.state === 'return') this.state = 'idle';
    }
    const b = this.def.behavior;
    if ((b === 'aggressive' || b === 'boss' || b === 'charger' || this.forceAggro) && this.state !== 'return') {
      const n = this.nearestPlayer(sim);
      if (n && n.d < this.aggroRange) {
        // A real player walked into its sight: the fight for show gives way to them.
        if (this.standIn) this.leaveStandIn();
        this.aggroT = Math.max(this.aggroT, 4);
        if (!this.target) this.target = n.p;
      }
    }
    const p = this.target;
    const dx = p ? p.x - this.x : 0;
    const dz = p ? p.z - this.z : 0;
    const d = Math.hypot(dx, dz) || 0.001;
    let mx = 0;
    let mz = 0;
    let spd = this.baseSpeed;

    if (this.stunT > 0 || sim.time < this.pinnedUntil) {
      this.windupT = 0;
      this.bear?.interrupt(sim, this);
      if (this.state === 'charge') this.state = 'chase';
      return;
    }
    // A hermit crab in its shell stays put, then strikes back as it comes out (sim/beachMoves.ts).
    if (this.hideT > 0) {
      this.hideT -= dt;
      this.windupT = 0;
      if (this.hideT <= 0) shellCounter(sim, this);
      return;
    }
    // A fight for show with its own moves switched off: its plain hit only.
    const plain = !!this.standIn && !this.standInMoves;
    // The Forest Bear's own moves (sim/forestBear.ts); when it does none this tick it chases, hits and slams as usual.
    if (this.bear && this.state !== 'return' && this.bear.act(dt, sim, this)) return;
    // The Giant Cannon Crab's own moves (sim/cannonCrab.ts); when it does none this tick it chases and hits as usual.
    if (this.crab && this.state !== 'return' && this.crab.act(dt, sim, this)) return;
    // The Peg-Leg Captain's own moves (sim/peglegCaptain.ts).
    if (this.captain && this.state !== 'return' && this.captain.act(dt, sim, this)) return;
    // The Ghost Captain's (sim/ghostCaptain.ts), and a ghost sailor's fade or a siren's song (sim/graveMoves.ts).
    if (this.ghostCaptain && this.state !== 'return' && this.ghostCaptain.act(dt, sim, this)) return;
    if (!plain && (this.def.move === 'phase' || this.def.move === 'song') && ghostAct(dt, sim, this)) return;
    // A shark knight's dive, a ghost pirate king's wave (sim/maelstromMoves.ts).
    if (!plain && (this.def.move === 'dive' || this.def.move === 'wave') && seaAct(dt, sim, this)) return;

    if (this.windupT > 0) {
      this.windupT -= dt;
      if (this.windKind !== 'charge' && p) this.face(dx, dz);
      // Bosses keep walking in while winding up a normal hit, so stepping back no longer dodges it.
      // The slam stays put: its warning circle is drawn where the boss stands.
      let dNow = d;
      if (this.isBoss && this.windKind === 'melee' && p && d > this.attackRange * 0.6) {
        const s = this.chaseSpeed() * this.speedMult() * dt;
        this.x += (dx / d) * s;
        this.z += (dz / d) * s;
        sim.terrain.resolve(this);
        this.moving = true;
        dNow = Math.hypot(p.x - this.x, p.z - this.z);
      }
      if (this.windupT <= 0) this.resolveWindup(sim, dNow);
      return;
    }

    if (this.state === 'charge') {
      this.chargeT -= dt;
      mx = this.chargeDx;
      mz = this.chargeDz;
      spd *= this.own(`${this.chargeKind}.speed`);
      if (!this.chargeHit) {
        for (const pl of sim.preyOf(this)) {
          if (pl.alive && Math.hypot(pl.x - this.x, pl.z - this.z) < this.radius + pl.radius + 0.3) {
            this.chargeHit = true;
            sim.hitPlayer(this, pl, this.own(`${this.chargeKind}.mult`), { kb: this.own(`${this.chargeKind}.kb`), fromX: this.x, fromZ: this.z });
            break;
          }
        }
      }
      if (this.chargeT <= 0) {
        this.state = 'chase';
        this.atkCd = 0.8;
      }
    } else {
      const leash = Math.hypot(this.x - this.area.x, this.z - this.area.z);
      if (!this.hunter && !hunts && this.state !== 'return' && leash > (this.isBoss ? 18 : 22 + 2 * this.area.radius * (this.spread - 1))) {
        this.state = 'return';
        this.aggroT = 0;
        this.target = null;
      }
      if (this.state === 'return') {
        const hx = this.area.x - this.x;
        const hz = this.area.z - this.z;
        const hd = Math.hypot(hx, hz);
        const keeps = this.keepsRoomHp(sim);
        if (!keeps) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.25 * dt);
        if (hd < 1) {
          this.state = 'idle';
          if (!keeps) {
            this.enraged = false;
            this.vanished = false;
            this.resetFight();
          }
        } else {
          mx = hx / hd;
          mz = hz / hd;
          spd *= 1.4;
        }
      } else {
        const hostile = !!p && (this.aggroT > 0 || !this.givesUp);

        if (hostile && this.fleeT > 0) {
          mx = -dx / d;
          mz = -dz / d;
          spd *= this.fleeFast ? mv('steal.fleeSpeed') : this.own('flee.speed');
          this.state = 'chase';
        } else if (hostile) {
          this.fleeFast = false;
          this.state = 'chase';
          // A vanish comes first, so a hit past both marks still sends the minions before the rage.
          if (this.def.summon?.vanish && !this.vanished && this.hp < this.maxHp * this.own('summon.at')) {
            this.vanished = true;
            sim.onBossVanish(this);
            return;
          }
          if (this.isBoss && !this.enraged && this.hp < this.maxHp * this.own('rage.at')) {
            this.enraged = true;
            sim.onBossEnrage(this);
          }
          const reach = this.attackRange + p.radius;
          const frenzy = this.enraged ? this.def.frenzy : undefined;
          const leap = this.def.leap;
          const thrown = this.def.thrown;
          if (!plain && b === 'charger' && this.chargeCd <= 0 && d > this.own('charge.min') && d < this.own('charge.max')) {
            this.startCharge(sim, p.x, p.z, this.own('charge.warn'));
          } else if (!plain && leap && this.leapCd <= 0 && d >= this.own('leap.min') && d <= this.own('leap.max')) {
            this.startLeap(sim, p.x, p.z);
          } else if (this.spells && this.spells.cd <= 0 && this.spells.cast(sim, this, p)) {
            const lo = this.own('spell.gapMin');
            const hi = this.own('spell.gapMax');
            this.spells.cd = (lo + Math.random() * (hi - lo)) * (frenzy ? this.own('rage.skill') : 1) * (this.def.skillCd ?? 1);
          } else if (!plain && this.def.move === 'chain' && this.chainCd <= 0 && d <= mv('chain.range')) {
            this.windKind = 'chain';
            this.windupT = mv('chain.warn');
            this.chainCd = mv('chain.cd');
            chainWarn(sim, this, p, this.windupT);
          } else if (this.isBoss && !this.def.brain && this.slamCd <= 0 && d < this.own('slam.trigger')) {
            this.windKind = 'slam';
            this.windupT = this.own('slam.warn') * this.skillMult();
            this.slamCd = (frenzy ? this.own('slam.cd') * this.own('rage.skill') : this.own(this.enraged ? 'slam.cdRage' : 'slam.cd')) * this.fury;
            sim.fx('telegraph', this.x, this.z, this.slamRadius, this.windupT);
          } else if (!plain && thrown && this.thrownCd <= 0 && d > this.own('thrown.min') && d <= this.own('thrown.range')) {
            this.windKind = 'throw';
            this.windupT = this.own('thrown.warn') * this.skillMult();
            this.thrownCd = this.own('thrown.cd');
            const shot = this.shotOf('thrown');
            this.warnShot(sim, Math.random() < this.own('thrown.lead') ? this.leadSpot(sim, p, shot.speed) : p, shot);
          } else if (d <= reach) {
            if (this.atkCd <= 0) {
              this.windKind = 'melee';
              this.windupT = this.own('hit.warn') * this.skillMult();
              this.atkCd = (this.def.attackCooldown / (this.zoneSpeed * this.mult.atkSpeed)) * (frenzy ? this.own('rage.skill') : this.enraged ? this.own('rage.atkcd') : 1) * this.fury;
              if (this.def.shot) this.warnShot(sim, p, this.shotOf('shot'));
              this.comboStep = 0;
            }
          } else {
            const st = this.hunter ? this.waveWalk(sim, dx, dz, d) ?? (this.waveRole !== 'chase' && sim.time >= this.steerQuitUntil ? this.waveSteer(sim, p, d) : null) : null;
            mx = st ? st.x : dx / d;
            mz = st ? st.z : dz / d;
            spd = this.chaseSpeed();
          }
        } else if (sim.time < this.holdUntil) {
          // Hit with no reward a moment ago (Sim.quietHit): it stands there; once the hold runs out it walks home healing.
          this.state = 'idle';
          this.target = null;
          this.wandering = false;
        } else if (!this.hunter && (this.hp < this.maxHp || this.enraged) &&
          // Kept its HP and already home (keepsRoomHp): it stays hurt, so it idles there instead of walking home again.
          !(this.keepsRoomHp(sim) && leash <= this.area.radius * this.spread + 1)) {
          // The fight is over (everyone died, left or stopped hitting it) but it is still hurt:
          // walk home like a leashed monster, healing on the way, then reset fully (HP, enrage, damage shares).
          this.state = 'return';
          this.target = null;
          this.aggroT = 0;
        } else {
          this.state = 'idle';
          this.target = null;
          this.wanderT -= dt;
          if (this.wanderT <= 0) {
            this.wandering = Math.random() < 0.55;
            const a = Math.random() * Math.PI * 2;
            const rr = Math.sqrt(Math.random()) * this.area.radius * this.spread;
            this.wx = this.area.x + Math.cos(a) * rr;
            this.wz = this.area.z + Math.sin(a) * rr;
            this.wanderT = 2 + Math.random() * 3;
          }
          if (this.wandering) {
            const wdx = this.wx - this.x;
            const wdz = this.wz - this.z;
            const wd = Math.hypot(wdx, wdz);
            if (wd > 0.3) {
              mx = wdx / wd;
              mz = wdz / wd;
              spd *= 0.45;
            } else this.wandering = false;
          }
        }
      }
    }

    this.moving = mx !== 0 || mz !== 0;
    if (this.moving) {
      this.x += mx * spd * this.speedMult() * dt;
      this.z += mz * spd * this.speedMult() * dt;
      // A ghost sailor walks through the props (still not off the map).
      sim.terrain.resolve(this, this.def.move === 'phase');
      this.face(mx, mz);
    } else if (this.state === 'chase' && p) {
      this.face(dx, dz);
    }
  }

  /**
   * Any wave monster walking at its player that hardly moved for a second (no pathfinding: pressed against props): steering
   * (cut / ring) is given up for WAVE_STUCK_SEC and it goes straight at them; already going straight, it walks along the obstacle
   * (square to the way to the player) for WAVE_SIDE_SEC, the same way round each time, the other way if it got stuck doing that too.
   * The way to walk while it does, else null.
   */
  private waveWalk(sim: Sim, dx: number, dz: number, d: number): { x: number; z: number } | null {
    const sc = this.stuckCheck;
    const t = sim.time;
    if (t - sc.last > 0.2) {
      sc.at = t;
      sc.x = this.x;
      sc.z = this.z;
    }
    sc.last = t;
    if (t - sc.at >= 1) {
      const moved = Math.hypot(this.x - sc.x, this.z - sc.z);
      sc.at = t;
      sc.x = this.x;
      sc.z = this.z;
      if (moved < 0.5) {
        if (this.steerOff && t >= this.steerQuitUntil) {
          this.steerQuitUntil = t + WAVE_STUCK_SEC;
          this.steerOff = null;
        } else if (sim.waveRun?.cfg.sideStep !== false) {
          this.sideSign = t < this.sideUntil ? -this.sideSign : this.sideSign || (Math.random() < 0.5 ? 1 : -1);
          this.sideUntil = t + (sim.waveRun?.cfg.sideSec ?? WAVE_SIDE_SEC);
        }
      }
    }
    if (t >= this.sideUntil) return null;
    return { x: (-dz / d) * this.sideSign, z: (dx / d) * this.sideSign };
  }

  /**
   * A wave monster's walk when it cuts off or rings its player (waveRole): the way to go this tick (a unit vector), or null for
   * straight at them — once there (on the spot ahead, on its ring side), when the spot it aims for is in a wall / prop / off the
   * map. Within reach it hits as usual whatever it was doing (Monster.step).
   */
  private waveSteer(sim: Sim, p: Player, d: number): { x: number; z: number } | null {
    const w = sim.waveRun;
    if (!w) return null;
    const cfg = w.cfg;
    if (sim.time - this.steerAt >= WAVE_STEER_EVERY) {
      this.steerAt = sim.time;
      this.steerOff = null;
      if (this.waveRole === 'cut') {
        const v = sim.walkVel(p);
        // Where they will be `lead` seconds from now: it runs there (past them, from behind) and meets them head on.
        if (Math.hypot(v.vx, v.vz) > 0.5 && cfg.lead > 0) this.steerOff = { x: v.vx * cfg.lead, z: v.vz * cfg.lead };
      } else {
        // Spiral in round the player (round where they will be in `lead` s, if they walk) towards its own side, at most
        // WAVE_RING_STEP round per aim so not through them, onto the ring, then in.
        const v = sim.walkVel(p);
        const lx = v.vx * cfg.lead;
        const lz = v.vz * cfg.lead;
        const at = Math.atan2(this.z - p.z - lz, this.x - p.x - lx);
        const dc = Math.hypot(this.z - p.z - lz, this.x - p.x - lx);
        let off = this.ringAngle - at;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        // Well inside the ring already (pushed in, or the player walked up to it): in it goes.
        if (d >= cfg.ringRadius * 0.5 && (dc > cfg.ringRadius + 1 || Math.abs(off) > WAVE_RING_ON_SIDE)) {
          const aim = at + Math.max(-WAVE_RING_STEP, Math.min(WAVE_RING_STEP, off));
          const r = Math.max(cfg.ringRadius, dc * 0.75);
          this.steerOff = { x: lx + Math.cos(aim) * r, z: lz + Math.sin(aim) * r };
        }
      }
      if (this.steerOff && sim.terrain.isBlocked(p.x + this.steerOff.x, p.z + this.steerOff.z, this.radius)) this.steerOff = null;
    }
    if (!this.steerOff) return null;
    const tx = p.x + this.steerOff.x - this.x;
    const tz = p.z + this.steerOff.z - this.z;
    const td = Math.hypot(tx, tz);
    return td < 0.5 ? null : { x: tx / td, z: tz / td };
  }

  /** It landed a hit: back to normal speed. */
  resetRamp(): void {
    this.rampT = 0;
    if (this.def.enrageRamp) this.rampWait = this.own('ramp.wait');
  }

  /** The ramp as it applies to attacks: wind-ups stay readable however fast it runs. */
  private get skillRamp(): number {
    const r = this.ramp;
    // Above 1 only for a walking boss, which has the number.
    return r > 1 ? Math.min(this.own('ramp.skillMax'), r) : r;
  }

  private get ramping(): boolean {
    return this.isBoss && (!this.def.enrageRamp || this.enraged);
  }

  /** 1 normally; a walking boss climbs while it lands no hit, up to its own maximum (/admin). */
  get ramp(): number {
    // Only a walking boss ever gathers ramp time (the heart and the kraken have no such numbers).
    if (!this.ramping || this.rampT <= 0) return 1;
    return Math.min(this.own('ramp.max'), 1 + this.own('ramp.step') * this.rampT);
  }

  /** Cooldowns × this: the bear's once it has roared (sim/forestBear.ts). */
  private get fury(): number {
    return this.bear?.cdMult(this) ?? 1;
  }

  /** Wind-ups shrink while a frenzy boss is enraged, and as a boss's ramp climbs. */
  /** Its next normal hit no sooner than `sec` from now (after a move of its own). */
  resetAttack(sec: number): void {
    this.atkCd = Math.max(this.atkCd, sec);
  }

  skillMult(): number {
    return (this.enraged && this.def.frenzy ? this.own('rage.skill') : 1) / this.skillRamp;
  }

  /** Speed while running at its target (before slows). */
  private chaseSpeed(): number {
    // A boss whose rage is its speed-up (enrageRamp) runs no faster for the rage itself.
    const rage = !this.enraged || (this.def.enrageRamp && !this.def.frenzy) ? 1 : this.own('rage.speed');
    return this.baseSpeed * rage * this.ramp;
  }

  /** Wind up a straight-line charge at (tx, tz), with a warning line on the ground. 'pounce' = a boss's helper appearing. */
  startCharge(sim: Sim, tx: number, tz: number, windup: number, kind: 'charge' | 'pounce' = 'charge'): void {
    this.chargeKind = kind;
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz) || 0.001;
    this.chargeDx = dx / d;
    this.chargeDz = dz / d;
    this.windKind = 'charge';
    this.windupT = windup;
    if (kind === 'charge') this.chargeCd = this.own('charge.cd');
    sim.fx('lineTelegraph', this.x, this.z, Math.atan2(dz, dx), this.own(`${kind}.len`), this.radius * 2, windup);
    this.face(dx, dz);
  }

  /** Mark a spot on the ground, wait, then jump onto it. The mark stays until it lands. */
  startLeap(sim: Sim, tx: number, tz: number): void {
    this.leapToX = tx;
    this.leapToZ = tz;
    this.windKind = 'leap';
    this.windupT = this.own('leap.warn');
    this.leapCd = this.own('leap.cd');
    sim.fx('telegraph', tx, tz, this.own('leap.radius'), this.windupT + LEAP_TIME);
    this.face(tx - this.x, tz - this.z);
  }

  private landLeap(sim: Sim): void {
    const radius = this.own('leap.radius');
    this.lift = 0;
    this.state = 'chase';
    this.atkCd = 0.8;
    sim.terrain.resolve(this);
    sim.fx('ring', this.x, this.z, radius, '#cfe8f7', 0.35);
    sim.fx('burst', this.x, 0.3, this.z, '#dcecf7', 10, 4);
    sim.sfx('boss_slam', this.x, this.z);
    const at = this.leapAt;
    this.leapAt = null;
    for (const pl of at ? [at] : sim.players) {
      if (pl.alive && Math.hypot(pl.x - this.x, pl.z - this.z) <= radius + pl.radius) {
        sim.hitPlayer(this, pl, this.own('leap.mult'), { kb: this.own('leap.kb'), fromX: this.x, fromZ: this.z });
      }
    }
  }

  /** Below half HP with a `vanish` summon: crouch, then jump off the map. */
  jumpOut(sim: Sim): void {
    this.windupT = 0;
    this.jumpOutT = this.jumpOutSec = this.own('summon.jump');
    sim.fx('burst', this.x, 0.3, this.z, '#dcecf7', 16, 5);
    if (this.def.fx?.jump) sim.fx('effect', this.def.fx.jump, this.x, this.z, 0, this.radius * 2.2);
    sim.shake(0.3, this);
  }

  /** Back from vanishing: falls where it left, slamming the ground on the marked spot. */
  fallBack(sim: Sim, target: Player | null): void {
    this.gone = false;
    this.fallT = this.fallSec = this.own('summon.fall');
    this.lift = JUMP_HEIGHT;
    this.target = target;
    this.aggroT = target ? this.aggroTime : 0;
    this.state = target ? 'chase' : 'idle';
    this.rampT = 0;
    this.slamCd = this.own('slam.cd');
    sim.fx('telegraph', this.x, this.z, this.slamRadius, this.fallSec);
  }

  /** Where `p` will be as a throw winding up now (windupT) reaches them, if they walk on as they do. Standing: where they are. */
  private leadSpot(sim: Sim, p: Player, speed: number): { x: number; z: number } {
    const v = sim.walkVel(p);
    let x = p.x;
    let z = p.z;
    // The flight depends on the spot and the spot on the flight: a few rounds settle it.
    for (let i = 0; i < 4; i++) {
      const t = this.windupT + Math.hypot(x - this.x, z - this.z) / speed;
      x = p.x + v.vx * t;
      z = p.z + v.vz * t;
    }
    return { x, z };
  }

  /** Locks the aim for the coming shot at `p` and marks its path on the ground, so it can be stepped out of. */
  private warnShot(sim: Sim, p: { x: number; z: number }, shot: ShotDef): void {
    this.shotAngle = Math.atan2(p.z - this.z, p.x - this.x);
    if (this.def.move === 'spread') {
      spreadWarn(sim, this, this.shotAngle, this.windupT);
      return;
    }
    sim.fx('lineTelegraph', this.x, this.z, this.shotAngle, shot.range * this.mult.range, shot.radius * 2, this.windupT);
  }

  private fire(sim: Sim, shot: ShotDef): void {
    // At a stand-in: its curse ring is for show (no slow on anyone); with its own moves off, no ring at all.
    const show = !!this.standIn;
    const ring = this.def.move === 'curse' && !(show && !this.standInMoves);
    sim.addEnemyShot(this, {
      x: this.x, z: this.z, angle: this.shotAngle,
      speed: shot.speed, range: shot.range * this.mult.range, radius: shot.radius, mult: shot.mult,
      color: shot.color, size: shot.size, art: shot.art,
      // A ghost monkey's skull leaves a curse ring where it lands (sim/graveMoves.ts).
      ...(ring ? { onEnd: (x: number, z: number) => curseLand(sim, x, z, show) } : {}),
      // A seahorse soldier's bubble holds whoever it hits (sim/maelstromMoves.ts).
      ...(this.def.move === 'bubble'
        ? { kb: 0, stun: (p: Player) => bubbleStun(sim, p), onHitPlayer: (p: Player, stun: number) => bubbleTrapped(sim, p, stun) }
        : {}),
    });
  }

  private resolveWindup(sim: Sim, d: number): void {
    const p = this.target;
    if (this.windKind === 'throw') {
      this.fire(sim, this.shotOf('thrown'));
    } else if (this.windKind === 'leap') {
      this.leapAt = this.standIn;
      this.state = 'leap';
      this.leapT = LEAP_TIME;
      this.leapFromX = this.x;
      this.leapFromZ = this.z;
    } else if (this.windKind === 'chain') {
      chainStrike(sim, this, p);
      this.atkCd = Math.max(this.atkCd, 0.8);
    } else if (this.windKind === 'melee' && this.def.move === 'spread') {
      spreadFire(sim, this, this.shotAngle);
    } else if (this.windKind === 'melee' && this.def.shot) {
      this.fire(sim, this.shotOf('shot'));
    } else if (this.windKind === 'melee' && this.def.move === 'combo') {
      // Three cuts in a row, the third a lunge (sim/coveMoves.ts); each next one winds up quickly.
      if (comboCut(sim, this, p, this.comboStep, this.attackRange) && p?.alive) {
        this.comboStep++;
        this.windKind = 'melee';
        this.windupT = mv('combo.gap') * this.skillMult();
        sim.anim(this.id, 'attack', { duration: this.windupT });
      } else this.comboStep = 0;
    } else if (this.windKind === 'melee') {
      const ang = Math.atan2(this.faceZ, this.faceX);
      // A boss's own claw / lantern / ice hit (bossFx.ts), sent from where it stands; others the plain slash.
      if (this.def.fx?.melee) sim.fx('effect', this.def.fx.melee, this.x, this.z, ang, this.attackRange);
      else sim.fx('slash', this.x, this.z, ang, Math.PI * 0.6, this.attackRange + 0.6, '#ff8a6a');
      if (p?.alive && d <= this.attackRange + p.radius + 0.5) {
        sim.hitPlayer(this, p, 1, {});
        if (this.def.move === 'steal' && p.alive) stealGold(sim, this, p);
      }
    } else if (this.windKind === 'slam') {
      const radius = this.slamRadius;
      sim.fx('ring', this.x, this.z, radius, '#ffb070', 0.45);
      sim.fx('burst', this.x, 0.3, this.z, '#c9a27a', 14, 6);
      if (this.def.fx?.slam) sim.fx('effect', this.def.fx.slam, this.x, this.z, 0, radius);
      sim.shake(0.45, this);
      // A boss with its own slam picture has its own slam sound (client bossSounds.ts).
      if (!this.def.fx?.slam) sim.sfx('boss_slam', this.x, this.z);
      for (const pl of sim.preyOf(this)) {
        if (pl.alive && Math.hypot(pl.x - this.x, pl.z - this.z) <= radius + pl.radius) {
          sim.hitPlayer(this, pl, this.own('slam.mult'), { stun: this.own('slam.stun'), kb: this.own('slam.kb'), fromX: this.x, fromZ: this.z });
        }
      }
    } else {
      this.state = 'charge';
      this.chargeT = this.own(`${this.chargeKind}.len`) / (this.baseSpeed * this.own(`${this.chargeKind}.speed`));
      this.chargeHit = false;
    }
  }
}
