// The Forest Bear's own moves (owner 2026-12-01: floor 1's first boss looked like it had no skills). It still walks,
// hits, slams and rages with its wolves as any boss; on top of that, one move at a time:
//  - rush:  marks a straight lane, then runs along it, hurting and knocking back whoever is in it (a crash into the
//           arena's edge or a prop can daze it: /admin, off in the code);
//  - swipe: three claw fans in the direction it first faced, the last the strongest; its sides and back are safe;
//  - rock:  heaves a rock or a log onto a marked spot, the player farthest from it first;
//  - roar:  low on HP it rears up and roars: players near it slow down, and from then on it attacks more often. Again
//           every so often while it stays low.
// Its numbers are its own (monsterParams.ts, /admin), damage times its ATK, so keys make it hit harder too. The
// warnings always take their full time, however fast the boss has got (owner 2026-12-01). A stun cancels the move
// under way, as it does its slam; a rock already in the air still lands.
import type { HazardBase } from './volcanoHeart';
import type { SweepHazard } from './kraken';
import type { Monster } from './Monster';
import type { Player } from './Player';
import type { Sim } from './Sim';

/** A rock (or a log) flying from (fromX, fromZ) onto the circle at (x, z), landing at `hit`. */
export interface BoulderHazard extends HazardBase { k: 'boulder'; r: number; fromX: number; fromZ: number; log?: 1 }

/** How long it heaves before the rock leaves its paws (the rest of the warning is the flight; the client draws it so). */
export const ROCK_HEAVE = 0.5;
/** Extra rocks of one throw (more rocks than players) land this far round their player. */
const ROCK_SPREAD: [number, number] = [1.8, 3.2];
/** How long a landed rock and a struck fan stay drawn. */
const SHOW_AFTER = 0.3;
/** No basic hit straight on the end of a move. */
const ATTACK_PAUSE = 0.5;
/** A roar cut short by a stun is tried again this soon. */
const ROAR_RETRY = 3;
/** The rush is walked in steps no longer than this (so it can't skip past anyone or anything). */
const STEP = 0.25;
/** A rush shorter than this (nose against something) isn't worth starting. */
const RUSH_SHORTEST = 1.5;
const ROAR_COLOR = '#ffa22a';

type Move =
  | { k: 'rush'; warn: number; dx: number; dz: number; left: number; crash: boolean; hit: Set<Player> }
  | { k: 'swipe'; t: number; step: number; angle: number; fan: SweepHazard }
  | { k: 'rock'; t: number; rocks: BoulderHazard[] }
  | { k: 'roar'; t: number };

const distTo = (m: Monster, p: Player): number => Math.hypot(p.x - m.x, p.z - m.z);

export class BearBrain {
  private cd = { rush: 0, swipe: 0, rock: 0, roar: 0 };
  /** Counts down between two moves of its own. */
  private gap = 0;
  private move: Move | null = null;
  private rocks: { h: BoulderHazard; landed: boolean }[] = [];
  private fans: SweepHazard[] = [];
  /** It has roared this fight: everything comes round sooner. */
  private roared = false;

  constructor(m: Monster) {
    this.restart(m);
  }

  /** A move of its own is under way (it keeps its target meanwhile). */
  get busy(): boolean {
    return !!this.move;
  }

  /** Running its lane: players in the way don't stop it (Sim.separateFromPlayers). */
  get rushing(): boolean {
    return this.move?.k === 'rush' && this.move.warn <= 0;
  }

  /** Multiplies the cooldowns of everything it does (its basic hit and slam too, Monster): below 1 once it has roared. */
  cdMult(m: Monster): number {
    return this.roared ? m.own('roar.cdMult') : 1;
  }

  private restart(m: Monster): void {
    this.cd = { rush: m.own('rush.first'), swipe: m.own('swipe.first'), rock: m.own('rock.first'), roar: 0 };
    this.gap = 0;
    this.move = null;
    this.roared = false;
  }

  private publish(sim: Sim): void {
    sim.hazards = [...this.rocks.map((r) => r.h), ...this.fans];
  }

  /**
   * Fight over (home, reset or dead): nothing left on the ground or in the air, next fight from the start. In a boss room
   * that keeps the bear's HP (Monster.keepsRoomHp) it stays as fierce as its roar made it, like its rage.
   */
  reset(sim: Sim, m: Monster): void {
    if (this.rocks.length || this.fans.length) {
      this.rocks = [];
      this.fans = [];
      this.publish(sim);
    }
    const fierce = this.roared && m.alive && m.keepsRoomHp(sim);
    this.restart(m);
    this.roared = fierce;
  }

  /** Stunned (or the whole group is down): the move under way is off, with its warning. */
  interrupt(sim: Sim, m: Monster): void {
    const mv = this.move;
    if (!mv) return;
    this.move = null;
    // Back on all fours: the pose of the move doesn't play on.
    sim.anim(m.id, 'recover', { duration: 0.15 });
    if (mv.k === 'swipe') {
      this.fans = this.fans.filter((f) => f !== mv.fan);
      this.publish(sim);
    } else if (mv.k === 'rock') {
      // Still in its paws: it never gets thrown.
      this.rocks = this.rocks.filter((r) => !mv.rocks.includes(r.h));
      this.publish(sim);
    } else if (mv.k === 'roar') {
      this.cd.roar = ROAR_RETRY;
    }
  }

  /** Every tick, before anything can stop the bear (stuns): the rocks in the air still land. */
  tick(sim: Sim, m: Monster): void {
    for (const r of this.rocks) {
      if (r.landed || sim.time < r.h.hit) continue;
      r.landed = true;
      this.land(sim, m, r.h);
      // A hit thrown back at it can kill it (reset has cleared everything): put nothing back.
      if (!m.alive) return;
    }
    const rocks = this.rocks.filter((r) => !r.landed || sim.time < r.h.hit + SHOW_AFTER);
    const fans = this.fans.filter((f) => sim.time < f.end);
    if (rocks.length === this.rocks.length && fans.length === this.fans.length) return;
    this.rocks = rocks;
    this.fans = fans;
    this.publish(sim);
  }

  /**
   * Its own moves, once Monster has done the stun and wipe checks. True = it is busy with one this tick (the usual
   * chase, hit and slam are skipped); false = Monster goes on as for any boss.
   */
  act(dt: number, sim: Sim, m: Monster): boolean {
    const t = dt * m.skillSpeed;
    this.cd.rush -= t;
    this.cd.swipe -= t;
    this.cd.rock -= t;
    this.cd.roar -= t;
    if (this.move) {
      this.run(dt, sim, m);
      return true;
    }
    this.gap -= dt;
    const p = m.target;
    if (!p || m.state !== 'chase' || m.windupT > 0) return false;
    // The usual rage (and its wolves) comes first: let Monster do it before a move of its own.
    if (!m.enraged && m.hp < m.maxHp * m.own('rage.at')) return false;
    if (m.own('roar.on') >= 1 && this.cd.roar <= 0 && m.hp < m.maxHp * m.own('roar.at')) {
      this.startRoar(sim, m);
      return true;
    }
    if (this.gap > 0) return false;
    const d = distTo(m, p);
    if (m.own('swipe.on') >= 1 && this.cd.swipe <= 0 && d <= m.own('swipe.range')) {
      this.startSwipe(sim, m, p);
      return true;
    }
    /** Players up, the farthest from it first. */
    const far = () => sim.players.filter((q) => q.alive).sort((a, b) => distTo(m, b) - distTo(m, a));
    if (m.own('rush.on') >= 1 && this.cd.rush <= 0) {
      const min = m.own('rush.min');
      // At its target when that one is far enough off, else at whoever is farthest.
      const at = d >= min ? p : far().find((q) => distTo(m, q) >= min);
      if (at && this.startRush(sim, m, at)) return true;
    }
    if (m.own('rock.on') >= 1 && this.cd.rock <= 0) {
      const at = far().filter((q) => distTo(m, q) <= m.own('rock.range'));
      if (at.length) {
        this.startRock(sim, m, at);
        return true;
      }
    }
    return false;
  }

  private end(m: Monster): void {
    this.move = null;
    this.gap = m.own('moves.gap');
    m.resetAttack(ATTACK_PAUSE);
  }

  private run(dt: number, sim: Sim, m: Monster): void {
    const mv = this.move!;
    if (mv.k === 'rush') {
      this.runRush(dt, sim, m, mv);
      return;
    }
    mv.t -= dt;
    if (mv.t > 0) return;
    if (mv.k === 'swipe') this.strike(sim, m, mv);
    else if (mv.k === 'rock') {
      sim.sfx('bear_throw', m.x, m.z);
      this.end(m);
    } else this.roar(sim, m);
  }

  // ---------------------------------------------------------- rush

  /** Marks the lane up to where it will really stop, and gets ready to run it. False = no room to run that way. */
  private startRush(sim: Sim, m: Monster, p: Player): boolean {
    const d = distTo(m, p) || 1;
    const dx = (p.x - m.x) / d;
    const dz = (p.z - m.z) / d;
    const len = m.own('rush.len');
    let go = 0;
    let crash = false;
    while (go < len) {
      const next = Math.min(len, go + STEP);
      // A hair smaller than itself, so resting against something doesn't count as running into it.
      if (sim.terrain.isBlocked(m.x + dx * next, m.z + dz * next, m.radius - 0.05)) {
        crash = true;
        break;
      }
      go = next;
    }
    if (go < RUSH_SHORTEST) return false;
    const warn = m.own('rush.warn');
    this.cd.rush = m.own('rush.cd') * this.cdMult(m);
    this.move = { k: 'rush', warn, dx, dz, left: go, crash, hit: new Set() };
    m.face(dx, dz);
    const run = go / m.own('rush.speed');
    // The lane stays marked while it runs; it reaches as far as its body will.
    sim.fx('lineTelegraph', m.x, m.z, Math.atan2(dz, dx), go + m.radius, m.own('rush.width'), warn + run);
    sim.anim(m.id, 'crouch', { duration: warn, fallback: 'attack' });
    sim.sfx('bear_rush', m.x, m.z);
    return true;
  }

  private runRush(dt: number, sim: Sim, m: Monster, mv: Extract<Move, { k: 'rush' }>): void {
    m.face(mv.dx, mv.dz);
    if (mv.warn > 0) {
      mv.warn -= dt;
      if (mv.warn <= 0) sim.anim(m.id, 'rush', { duration: mv.left / m.own('rush.speed'), fallback: 'attack' });
      return;
    }
    let go = Math.min(mv.left, m.own('rush.speed') * m.speedMult() * dt);
    mv.left -= go;
    m.moving = true;
    const half = m.own('rush.width') / 2;
    while (go > 1e-6) {
      const s = Math.min(STEP, go);
      go -= s;
      m.x += mv.dx * s;
      m.z += mv.dz * s;
      sim.terrain.resolve(m);
      for (const p of sim.players) {
        if (!p.alive || mv.hit.has(p) || Math.hypot(p.x - m.x, p.z - m.z) > half + p.radius) continue;
        mv.hit.add(p);
        // Knocked on ahead of it and aside, off its path.
        sim.hitPlayer(m, p, m.own('rush.mult'), { kb: m.own('rush.kb'), fromX: m.x - mv.dx * 2, fromZ: m.z - mv.dz * 2 });
        if (!m.alive) return;
      }
    }
    if (mv.left > 1e-6) return;
    this.end(m);
    if (!mv.crash) return;
    const nx = m.x + mv.dx * m.radius;
    const nz = m.z + mv.dz * m.radius;
    sim.fx('burst', nx, 0.6, nz, '#c9a27a', 16, 6);
    sim.shake(0.35, m);
    sim.sfx('bear_crash', m.x, m.z);
    const daze = m.own('rush.daze');
    if (daze <= 0) return;
    m.stunT = Math.max(m.stunT, daze);
    sim.text(m.x, m.topY + 0.4, m.z, 'มึน!', 'info', 1);
  }

  // ---------------------------------------------------------- swipe

  private startSwipe(sim: Sim, m: Monster, p: Player): void {
    this.cd.swipe = m.own('swipe.cd') * this.cdMult(m);
    // Its direction is set here for all three: stepping round to its side or back is safe.
    const angle = Math.atan2(p.z - m.z, p.x - m.x);
    const t = m.own('swipe.warn');
    this.move = { k: 'swipe', t, step: 0, angle, fan: this.fan(sim, m, angle, t) };
  }

  /** The next claw's warning: the fan on the ground, and the paw going up. */
  private fan(sim: Sim, m: Monster, angle: number, warn: number): SweepHazard {
    const h: SweepHazard = {
      id: sim.nextHazardId(), k: 'sweep', x: m.x, z: m.z, angle, arc: (m.own('swipe.arc') * Math.PI) / 180, r: m.own('swipe.range'),
      start: sim.time, hit: sim.time + warn, end: sim.time + warn + SHOW_AFTER,
    };
    this.fans.push(h);
    this.publish(sim);
    m.face(Math.cos(angle), Math.sin(angle));
    sim.anim(m.id, 'attack', { duration: warn });
    return h;
  }

  private strike(sim: Sim, m: Monster, mv: Extract<Move, { k: 'swipe' }>): void {
    const { fan, step, angle } = mv;
    const last = step >= 2;
    sim.fx('effect', 'boss_bear_claw', m.x, m.z, angle, fan.r);
    for (const p of sim.players) {
      if (!p.alive || Math.hypot(p.x - fan.x, p.z - fan.z) > fan.r + p.radius) continue;
      const off = Math.atan2(p.z - fan.z, p.x - fan.x) - angle;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > fan.arc / 2) continue;
      sim.hitPlayer(m, p, m.own(`swipe.mult${step + 1}`), last ? { kb: m.own('swipe.kb'), fromX: fan.x, fromZ: fan.z } : {});
      // Killed by a hit thrown back at it: the next claw's fan must not go up.
      if (!m.alive) return;
    }
    if (last) {
      sim.shake(0.35, m);
      this.end(m);
      return;
    }
    mv.step++;
    mv.t = m.own('swipe.gap');
    mv.fan = this.fan(sim, m, angle, mv.t);
  }

  // ---------------------------------------------------------- rock

  /** `at`: who to throw at, the farthest first. */
  private startRock(sim: Sim, m: Monster, at: Player[]): void {
    this.cd.rock = m.own('rock.cd') * this.cdMult(m);
    const warn = m.own('rock.warn');
    const r = m.own('rock.radius');
    const rocks: BoulderHazard[] = [];
    for (let i = 0; i < Math.round(m.own('rock.count')); i++) {
      const p = at[i % at.length];
      let x = p.x;
      let z = p.z;
      if (i >= at.length) {
        const a = Math.random() * Math.PI * 2;
        const d = ROCK_SPREAD[0] + Math.random() * (ROCK_SPREAD[1] - ROCK_SPREAD[0]);
        x += Math.cos(a) * d;
        z += Math.sin(a) * d;
      }
      const h: BoulderHazard = { id: sim.nextHazardId(), k: 'boulder', x, z, r, start: sim.time, hit: sim.time + warn, fromX: m.x, fromZ: m.z };
      if (Math.random() < 0.5) h.log = 1;
      rocks.push(h);
      this.rocks.push({ h, landed: false });
    }
    const t = Math.min(ROCK_HEAVE, warn);
    this.move = { k: 'rock', t, rocks };
    this.publish(sim);
    m.face(at[0].x - m.x, at[0].z - m.z);
    sim.anim(m.id, 'attack', { duration: t });
  }

  private land(sim: Sim, m: Monster, h: BoulderHazard): void {
    sim.fx('effect', 'boss_bear_slam', h.x, h.z, 0, h.r);
    sim.fx('ring', h.x, h.z, h.r, '#ffb070', 0.35);
    sim.fx('burst', h.x, 0.3, h.z, h.log ? '#8a5a32' : '#8a8478', 12, 5);
    sim.shake(0.2, h);
    for (const p of sim.players) {
      if (!p.alive || Math.hypot(p.x - h.x, p.z - h.z) > h.r + p.radius) continue;
      sim.hitPlayer(m, p, m.own('rock.mult'), { kb: m.own('rock.kb'), fromX: h.x, fromZ: h.z });
    }
  }

  // ---------------------------------------------------------- roar

  private startRoar(sim: Sim, m: Monster): void {
    const t = m.own('roar.warn');
    this.cd.roar = m.own('roar.every');
    this.move = { k: 'roar', t };
    sim.fx('telegraph', m.x, m.z, m.own('roar.radius'), t, ROAR_COLOR);
    sim.anim(m.id, 'roar', { duration: t, fallback: 'attack' });
    sim.sfx('bear_rise', m.x, m.z);
  }

  private roar(sim: Sim, m: Monster): void {
    const r = m.own('roar.radius');
    sim.fx('effect', 'boss_bear_roar', m.x, m.z, 0, r * 0.6);
    sim.fx('ring', m.x, m.z, r, ROAR_COLOR, 0.5);
    sim.shake(0.45, m);
    const slow = m.own('roar.slow');
    const sec = m.own('roar.slowFor');
    for (const p of sim.players) {
      // A dash through it (or the guard after a revive) shrugs it off, as it would a hit.
      if (slow <= 0 || sec <= 0 || !p.alive || p.invulnT > 0 || p.guardT > 0 || distTo(m, p) > r + p.radius) continue;
      p.slowAmt = Math.max(p.slowT > 0 ? p.slowAmt : 0, slow);
      p.slowT = Math.max(p.slowT, sec);
      sim.text(p.x, p.topY + 0.4, p.z, 'ช้าลง!', 'info', 0.9, p.id);
    }
    if (!this.roared) {
      this.roared = true;
      const text = 'หมีลุกยืนคำราม!';
      const sub = 'อย่าอยู่ใกล้ตอนคำราม หมีดุขึ้นกว่าเดิม';
      sim.log(`${text} ${sub}`, '#ff6a5a');
      sim.banner(text, sub, m.x, m.z);
    }
    this.end(m);
  }
}
