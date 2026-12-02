// The Volcano Heart: a boss that never moves and fights only with ground attacks, each warned of
// first. The server decides everything; `Sim.hazards` goes out in snapshots as plain data, so every
// player (late arrivals too) draws the same attack at the same moment.
import { BASE_MOVE_SPEED } from '../formulas';
import { BEAMS, BLAST, GROW, HEART_HP_SHARE, HEART_PHASES, METEOR, PHASE_AT, RING, type HeartPhase } from '../data/bossMoves';
import { ROOM_EDGE } from '../mapSchema';
import { arenaRadius, clearingRadius } from '../data/zones';
import type { Monster } from './Monster';
import type { Player } from './Player';
import type { Sim } from './Sim';
import type { WitchHazard } from './bogWitch';
import type { CrabHazard } from './cannonCrab';
import type { CurseHazard } from './graveMoves';
import type { GhostHazard } from './ghostCaptain';
import type { BoulderHazard } from './forestBear';
import type { InkHazard, SuctionHazard, SweepHazard } from './kraken';
import type { CaptainHazard } from './captainMoves';
import { currentBalance } from '../balance';

export interface HazardBase {
  id: number;
  /** Where it is centred. */
  x: number;
  z: number;
  /** When the warning appears, and when it starts to hurt. */
  start: number;
  hit: number;
}
export interface MeteorHazard extends HazardBase { k: 'meteor'; r: number }
/** A wave rolling out from the boss, with gaps to stand in. */
export interface RingHazard extends HazardBase { k: 'ring'; speed: number; width: number; maxR: number; gaps: number[]; gapArc: number }
/** Beams turning around the boss from `hit` until `end`. */
export interface BeamsHazard extends HazardBase { k: 'beams'; a0: number; spin: number; n: number; len: number; width: number; end: number }
/** Burns the whole clearing except a few small circles. */
export interface BlastHazard extends HazardBase { k: 'blast'; r: number; safe: { x: number; z: number }[]; safeR: number }
/** Every boss ground attack: the Volcano Heart's, the Bog Witch's (bogWitch.ts) and the Giant Cannon Crab's (cannonCrab.ts). */
export type Hazard = MeteorHazard | RingHazard | BeamsHazard | BlastHazard | WitchHazard | CrabHazard | CurseHazard | GhostHazard | InkHazard | SuctionHazard | SweepHazard | CaptainHazard | BoulderHazard;

/** The code values; the numbers in use are its own (/admin, monsterParams.ts). */
export { BEAMS, BLAST, GROW, HEART_HP_SHARE, HEART_PHASES, METEOR, PHASE_AT, RING, type HeartPhase };
const deg = (d: number) => (d * Math.PI) / 180;
/** One phase's timing as set. */
const phaseOf = (m: Monster, i: number): HeartPhase => {
  const n = (name: keyof HeartPhase) => m.own(`p${i + 1}.${name}`);
  return {
    meteorWarn: n('meteorWarn'), ringWarn: n('ringWarn'), ringEvery: n('ringEvery'), beamWarn: n('beamWarn'),
    beamSpin: deg(n('beamSpin')), blastWarn: n('blastWarn'), rest: n('rest'),
  };
};

type AttackKind = 'meteor' | 'ring' | 'beams' | 'blast';
/**
 * What it does, in order, round and round. The blast always plays alone and rings never meet beams,
 * so there is always somewhere to stand.
 */
export const HEART_SETS: AttackKind[][][] = [
  [['meteor'], ['ring'], ['beams'], ['blast']],
  [['meteor', 'ring'], ['beams'], ['meteor', 'beams'], ['blast']],
  [['meteor', 'ring'], ['beams'], ['meteor', 'beams'], ['blast']],
];

const MAX_METEOR_TARGETS = 6;

export const ringRadiusAt = (h: RingHazard, t: number): number => Math.max(0, h.speed * (t - h.hit));
export const beamAngleAt = (h: BeamsHazard, i: number, t: number): number =>
  h.a0 + (i * Math.PI * 2) / h.n + h.spin * Math.max(0, Math.min(t, h.end) - h.hit);

/** Is this direction (radians) inside one of the wave's gaps? */
export function inRingGap(h: RingHazard, angle: number): boolean {
  return h.gaps.some((g) => Math.abs(Math.atan2(Math.sin(angle - g), Math.cos(angle - g))) <= h.gapArc / 2);
}

export interface BlastPlayer { x: number; z: number; speed: number }
export interface BlastPickArgs {
  /** Boss centre and the arena's radius. */
  cx: number;
  cz: number;
  arenaR: number;
  spots: number;
  safeR: number;
  minDist: number;
  /** Living players in the arena. */
  players: BlastPlayer[];
  warn: number;
  /** Share of speed × warn assumed to be walked. */
  reach: number;
  /** Is a spot centre unusable (wall, collider, lava)? */
  bad: (x: number, z: number) => boolean;
  rand: () => number;
}
const BOSS_CLEAR = 4;

/**
 * Safe spots for the big blast (owner 2026-11-22): scattered over the arena, each at least `minDist` from every
 * living player, and every living player has one they can reach in time. Too hard to satisfy → the minimum
 * distance shrinks step by step (never kills the whole team). Null when even that finds nothing.
 */
export function pickBlastSpots(a: BlastPickArgs): { x: number; z: number }[] | null {
  const { cx, cz, safeR, players, rand } = a;
  const maxR = a.arenaR - 1;
  const reachOf = (p: BlastPlayer) => p.speed * a.warn * a.reach + safeR;
  const covers = (s: { x: number; z: number }, p: BlastPlayer) => Math.hypot(s.x - p.x, s.z - p.z) <= reachOf(p);
  const usable = (x: number, z: number, m: number, others: { x: number; z: number }[], gap: number): boolean => {
    const d = Math.hypot(x - cx, z - cz);
    if (d > maxR || d < BOSS_CLEAR || a.bad(x, z)) return false;
    if (players.some((p) => Math.hypot(x - p.x, z - p.z) < m)) return false;
    return !others.some((o) => Math.hypot(x - o.x, z - o.z) < gap);
  };
  for (const factor of [1, 0.75, 0.5, 0.25, 0]) {
    const m = a.minDist * factor;
    for (let round = 0; round < 40; round++) {
      const gap = round < 20 ? safeR * 2 + 2 : safeR * 2;
      const out: { x: number; z: number }[] = [];
      for (let i = 0; i < a.spots; i++) {
        const open = players.filter((p) => !out.some((s) => covers(s, p)));
        const targeted = open.length > 0 && a.spots - i <= open.length;
        let put: { x: number; z: number } | null = null;
        for (let k = 0; k < 30 && !put; k++) {
          let x: number;
          let z: number;
          if (targeted) {
            // Inside this player's reach, outside the minimum distance.
            const p = open[Math.floor(rand() * open.length)];
            const ang = rand() * Math.PI * 2;
            const dist = m + rand() * Math.max(0, reachOf(p) - m);
            x = p.x + Math.cos(ang) * dist;
            z = p.z + Math.sin(ang) * dist;
          } else {
            const ang = rand() * Math.PI * 2;
            const dist = Math.sqrt(rand()) * maxR;
            x = cx + Math.cos(ang) * dist;
            z = cz + Math.sin(ang) * dist;
          }
          if (usable(x, z, m, out, gap)) put = { x, z };
        }
        if (put) out.push(put);
      }
      if (out.length && players.every((p) => out.some((s) => covers(s, p)))) return out;
    }
  }
  return null;
}

interface Active {
  h: Hazard;
  hitIds: Set<number>;
  nextHit: Map<number, number>;
}

export class VolcanoHeartBrain {
  private active: Active[] = [];
  private timers: { at: number; fn: () => void }[] = [];
  private phase = 0;
  private setIndex = 0;
  private nextSet = -1;
  private idleT = 0;
  private fighting = false;
  /** When it was first hit this fight (-1 = not yet). */
  private hurtSince = -1;

  private inArena(sim: Sim, m: Monster, p: Player): boolean {
    // A room's floor reaches ROOM_EDGE past the arena: whoever stands there is in the fight too (Monster.huntsRoom).
    return p.alive && Math.hypot(p.x - m.x, p.z - m.z) <= arenaRadius(sim.zone) + (m.huntsRoom(sim) ? ROOM_EDGE : 0);
  }

  update(dt: number, sim: Sim, m: Monster): void {
    const t = sim.time;
    const players = sim.players.filter((p) => this.inArena(sim, m, p));
    this.resolve(sim, m, t);

    if (!players.length) {
      // Boss-room group all down: keep the fight as it is for a revive (Balance bossWipeKeepHp).
      if (m.holdsOnWipe(sim)) {
        this.idleT = 0;
        m.state = 'idle';
        return;
      }
      this.idleT += dt;
      // Hit at all counts as a fight, so its HP (raised per player) always comes back down.
      const engaged = this.fighting || m.damageBy.size > 0;
      if (engaged && this.idleT >= m.own('all.reset')) this.reset(sim, m);
      else if (engaged) m.state = 'idle';
      return;
    }
    this.idleT = 0;
    m.state = 'chase';
    if (this.hurtSince < 0 && m.damageBy.size > 0) this.hurtSince = t;
    if (!this.fighting) {
      this.fighting = true;
      this.nextSet = t + m.own('all.first');
    }

    const phase = m.hp <= m.maxHp * m.own('phase.3') ? 2 : m.hp <= m.maxHp * m.own('phase.2') ? 1 : 0;
    if (phase > this.phase) {
      this.phase = phase;
      m.enraged = true;
      sim.onHeartPhase(m, phase);
    }

    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (t >= this.timers[i].at) {
        const { fn } = this.timers[i];
        this.timers.splice(i, 1);
        fn();
      }
    }
    if (this.nextSet >= 0 && t >= this.nextSet) this.startSet(sim, m, t);
  }

  private reset(sim: Sim, m: Monster): void {
    this.active = [];
    this.timers = [];
    sim.hazards = [];
    this.nextSet = -1;
    this.fighting = false;
    this.idleT = 0;
    m.state = 'idle';
    // In a boss room with players still in it, only its attacks stop: HP, phase and growth stay (Monster.keepsRoomHp).
    if (m.keepsRoomHp(sim)) return;
    this.phase = 0;
    this.setIndex = 0;
    this.hurtSince = -1;
    m.enraged = false;
    m.resetFight();
  }

  private add(sim: Sim, h: Hazard): void {
    this.active.push({ h, hitIds: new Set(), nextHit: new Map() });
    sim.hazards = this.active.map((a) => a.h);
  }

  /** 1 at first; 1 + grow.step for each growth step reached (size and damage grow alike). */
  growth(m: Monster, t: number): number {
    if (this.hurtSince < 0) return 1;
    const since = t - this.hurtSince;
    const after = m.own('grow.after');
    return since < after ? 1 : 1 + m.own('grow.step') * (1 + Math.floor((since - after) / m.own('grow.every')));
  }

  private startSet(sim: Sim, m: Monster, t: number): void {
    const sets = HEART_SETS[this.phase];
    const kinds = sets[this.setIndex % sets.length];
    this.setIndex++;
    const ph = phaseOf(m, this.phase);
    let longest = 0;
    for (const k of kinds) {
      const len = k === 'meteor' ? this.startMeteors(sim, m, t, ph)
        : k === 'ring' ? this.startRings(sim, m, t, ph)
        : k === 'beams' ? this.startBeams(sim, m, t, ph)
        : this.startBlast(sim, m, t, ph);
      longest = Math.max(longest, len);
    }
    this.nextSet = t + longest + ph.rest / m.skillSpeed;
  }

  private startMeteors(sim: Sim, m: Monster, t: number, ph: HeartPhase): number {
    const count = m.own('meteor.count');
    const every = m.own('meteor.every');
    for (let i = 0; i < count; i++) {
      this.timers.push({
        at: t + i * every,
        fn: () => {
          const targets = sim.players.filter((p) => this.inArena(sim, m, p)).slice(0, MAX_METEOR_TARGETS);
          // It heaves each volley up (its attack frames, owner 2026-11-21).
          if (targets.length) {
            sim.anim(m.id, 'attack', { duration: 0.25 });
            sim.sfx('heart_meteor', m.x, m.z);
          }
          for (const p of targets) {
            this.add(sim, { id: sim.nextHazardId(), k: 'meteor', x: p.x, z: p.z, start: sim.time, hit: sim.time + ph.meteorWarn, r: m.own('meteor.radius') * this.growth(m, sim.time) });
          }
        },
      });
    }
    return (count - 1) * every + ph.meteorWarn;
  }

  private startRings(sim: Sim, m: Monster, t: number, ph: HeartPhase): number {
    const maxR = arenaRadius(sim.zone);
    const base = Math.random() * Math.PI * 2;
    const nGaps = m.own('ring.gaps');
    const step = (Math.PI * 2) / Math.max(1, nGaps);
    const count = m.own('ring.count');
    const speed = m.own('ring.speed');
    for (let i = 0; i < count; i++) {
      this.timers.push({
        at: t + i * ph.ringEvery,
        fn: () => {
          // Each wave's gaps sit halfway between the last one's, so standing still never works twice.
          const gaps = Array.from({ length: nGaps }, (_, g) => base + g * step + (i * step) / 2);
          sim.anim(m.id, 'attack', { duration: ph.ringWarn });
          sim.sfx('heart_ring', m.x, m.z);
          this.add(sim, {
            id: sim.nextHazardId(), k: 'ring', x: m.x, z: m.z, start: sim.time, hit: sim.time + ph.ringWarn,
            speed, width: m.own('ring.width') * this.growth(m, sim.time), maxR, gaps, gapArc: deg(m.own('ring.gapArc')),
          });
        },
      });
    }
    return (count - 1) * ph.ringEvery + ph.ringWarn + maxR / speed;
  }

  private startBeams(sim: Sim, m: Monster, t: number, ph: HeartPhase): number {
    const hit = t + ph.beamWarn;
    const sec = m.own('beam.sec');
    sim.anim(m.id, 'attack', { duration: ph.beamWarn });
    sim.sfx('heart_beam', m.x, m.z);
    this.add(sim, {
      id: sim.nextHazardId(), k: 'beams', x: m.x, z: m.z, start: t, hit, end: hit + sec,
      a0: Math.random() * Math.PI * 2, spin: ph.beamSpin * (Math.random() < 0.5 ? -1 : 1),
      n: m.own('beam.count'), len: arenaRadius(sim.zone), width: m.own('beam.width') * this.growth(m, t),
    });
    return ph.beamWarn + sec;
  }

  private startBlast(sim: Sim, m: Monster, t: number, ph: HeartPhase): number {
    sim.anim(m.id, 'attack', { duration: ph.blastWarn });
    sim.sfx('heart_charge', m.x, m.z);
    const b = currentBalance();
    const ring = () => {
      const a0 = Math.random() * Math.PI * 2;
      const n = m.own('blast.spots');
      const at = m.own('blast.spotAt');
      return Array.from({ length: n }, (_, i) => {
        const a = a0 + (i * Math.PI * 2) / n;
        return { x: m.x + Math.cos(a) * at, z: m.z + Math.sin(a) * at };
      });
    };
    const safeR = m.own('blast.safeR');
    const scattered = !b.heartBlastRandom ? null : pickBlastSpots({
      cx: m.x, cz: m.z, arenaR: arenaRadius(sim.zone), spots: Math.max(1, Math.round(b.heartBlastSpots)), safeR,
      minDist: b.heartBlastMinDist,
      players: sim.players.filter((p) => this.inArena(sim, m, p)).map((p) => ({ x: p.x, z: p.z, speed: p.moveSpeed })),
      warn: ph.blastWarn, reach: b.heartBlastReach,
      bad: (x, z) => sim.terrain.isBlocked(x, z, 1) || sim.terrain.onLava(x, z),
      rand: Math.random,
    });
    const safe = scattered ?? ring();
    this.add(sim, { id: sim.nextHazardId(), k: 'blast', x: m.x, z: m.z, start: t, hit: t + ph.blastWarn, r: clearingRadius(sim.zone), safe, safeR });
    return ph.blastWarn;
  }

  /** One attack's hit: its own ×ATK, grown, plus the share of max HP every attack takes. */
  private hurt(sim: Sim, m: Monster, p: Player, mult: string): void {
    sim.hitPlayer(m, p, m.own(mult) * this.growth(m, sim.time), { maxHpShare: m.own('all.hpShare') });
  }

  /** Lands whatever is due and drops what has finished. */
  private resolve(sim: Sim, m: Monster, t: number): void {
    if (!this.active.length) return;
    const before = this.active.length;
    this.active = this.active.filter((a) => {
      if (t < a.h.hit) return true;
      switch (a.h.k) {
        case 'meteor': return this.landMeteor(sim, m, a.h);
        case 'ring': return this.rollRing(sim, m, a, a.h, t);
        case 'beams': return this.turnBeams(sim, m, a, a.h, t);
        case 'blast': return this.landBlast(sim, m, a.h);
        default: return false;
      }
    });
    if (this.active.length !== before) sim.hazards = this.active.map((a) => a.h);
  }

  private landMeteor(sim: Sim, m: Monster, h: MeteorHazard): boolean {
    sim.fx('ring', h.x, h.z, h.r, '#ffb070', 0.4);
    sim.fx('burst', h.x, 0.3, h.z, '#ff8a3a', 10, 4);
    sim.fx('effect', 'boss_heart_impact', h.x, h.z, 0, h.r * 1.1);
    for (const p of sim.players) {
      if (this.inArena(sim, m, p) && Math.hypot(p.x - h.x, p.z - h.z) <= h.r + p.radius) this.hurt(sim, m, p, 'meteor.mult');
    }
    return false;
  }

  private rollRing(sim: Sim, m: Monster, a: Active, h: RingHazard, t: number): boolean {
    const rr = ringRadiusAt(h, t);
    for (const p of sim.players) {
      if (!this.inArena(sim, m, p) || a.hitIds.has(p.id)) continue;
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      if (Math.abs(Math.hypot(dx, dz) - rr) > h.width / 2 + p.radius) continue;
      if (inRingGap(h, Math.atan2(dz, dx))) continue;
      a.hitIds.add(p.id);
      this.hurt(sim, m, p, 'ring.mult');
    }
    return rr < h.maxR;
  }

  private turnBeams(sim: Sim, m: Monster, a: Active, h: BeamsHazard, t: number): boolean {
    for (const p of sim.players) {
      if (!this.inArena(sim, m, p) || (a.nextHit.get(p.id) ?? 0) > t) continue;
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      for (let i = 0; i < h.n; i++) {
        const ang = beamAngleAt(h, i, t);
        const along = dx * Math.cos(ang) + dz * Math.sin(ang);
        const across = Math.abs(-dx * Math.sin(ang) + dz * Math.cos(ang));
        if (along < 0 || along > h.len || across > h.width / 2 + p.radius) continue;
        a.nextHit.set(p.id, t + m.own('beam.every'));
        this.hurt(sim, m, p, 'beam.mult');
        break;
      }
    }
    return t < h.end;
  }

  private landBlast(sim: Sim, m: Monster, h: BlastHazard): boolean {
    sim.fx('ring', h.x, h.z, h.r, '#ff7a3a', 0.6);
    sim.fx('disc', h.x, h.z, h.r, '#ff5a2a', 0.5);
    sim.fx('burst', h.x, 0.5, h.z, '#ffb070', 30, 9);
    sim.fx('effect', 'boss_heart_blast', h.x, h.z, 0, Math.min(7, h.r * 0.55));
    sim.shake(0.6, h);
    for (const p of sim.players) {
      if (!this.inArena(sim, m, p) || Math.hypot(p.x - h.x, p.z - h.z) > h.r) continue;
      if (h.safe.some((s) => Math.hypot(p.x - s.x, p.z - s.z) <= h.safeR)) continue;
      this.hurt(sim, m, p, 'blast.mult');
    }
    return false;
  }
}

/** The slowest a player can walk: what every warning time has to leave room for. */
export const DODGE_SPEED = BASE_MOVE_SPEED;
