// The Giant Cannon Crab, Shipwreck Beach's boss (plan 5.1, owner 2026-11-20; moves reworked 2026-11-30). It walks and
// hits like other bosses (no ground slam), and on top of that:
//  - cannon:   marks circles around its target, then cannonballs drop on them;
//  - claw:     two moves with their own cooldowns, both shut on one player in front of it:
//              hold  = keeps them in the claw (can't walk) and lets go where they are, firing its cannon meanwhile;
//              fling = throws them far at once, dazed once they stop sliding;
//  - sidestep: dashes quickly to one side when its target is close, or (a chance) when a player near it uses a skill;
//  - low HP:   hides in its shell (much less damage taken) while waves of cannonballs rain over the whole arena,
//              again every so often while it stays low.
// Its numbers are in src/shared/moveTuning.ts (/admin). Damage is times its ATK, so keys make it hit harder too.
// The cannonballs go out in `Sim.hazards` like the Volcano Heart's attacks (drawn by src/client/hazards.ts).
import { arenaRadius } from '../data/zones';
import type { HazardBase } from './volcanoHeart';
import type { Monster } from './Monster';
import type { Player } from './Player';
import type { Sim } from './Sim';
import { guard, mv } from './beachMoves';

/**
 * A cannonball flying from (fromX, fromZ) onto the circle at (x, z), landing at `hit`. `up` = a barrage ball: drawn
 * shot straight up into the sky from the crab first, then dropping onto its circle (the plain cannon's arc otherwise).
 */
export interface ShellHazard extends HazardBase { k: 'shell'; r: number; fromX: number; fromZ: number; up?: 1 }
export type CrabHazard = ShellHazard;

/** Seconds before its first cannon, claws and sidestep of a fight. */
const FIRST = { cannon: 3, hold: 5, fling: 5, side: 4 };
/** How long a sidestep takes. */
const SIDE_TIME = 0.35;
/** Sidesteps on its own (no skill needed) when its target is this close. */
const SIDE_NEAR = 4;
/** Fires its cannon at targets up to this far. */
const CANNON_RANGE = 16;
/** Cannonballs beside the target land up to this far from them. */
const CANNON_SPREAD = 2.6;
/** How long a landed ball stays drawn (its burst). */
const SHOW_AFTER = 0.4;
/** A flung player is let go after this long even if somehow still sliding (never stuck stunned). */
const FLING_MAX = 3;

interface Active { h: CrabHazard; landed: boolean }
type Claw = 'hold' | 'fling';

export class CannonCrabBrain {
  private cannonCd = FIRST.cannon;
  private holdCd = FIRST.hold;
  private flingCd = FIRST.fling;
  private sideCd = FIRST.side;
  /** Counts down to the next barrage while its HP is low; 0 = the next one starts as soon as it is free. */
  private barrageCd = 0;
  private lowSeen = false;
  private nextId = 1;
  private active: Active[] = [];
  /** Sim time the barrage's hide ends (0 = not hiding); a time, so a stun can't make it last longer. */
  private hideUntil = 0;
  /** Barrage waves still to fire, and the sim time of the next one (run by tick, so a stun doesn't stop them). */
  private wavesLeft = 0;
  private nextWave = 0;
  private cannonT = 0;
  private cannonAt: Player | null = null;
  /** The claw's wind-up, and which of the two moves it is. */
  private clawT = 0;
  private claw: Claw = 'hold';
  private clawX = 0;
  private clawZ = 0;
  private held: Player | null = null;
  /** Sim time the hold lets go (a time, ended by tick, so a stun can't make it last longer). */
  private holdUntil = 0;
  /** Thrown by the fling: stunned while sliding, dazed once stopped. `flungAt` = sim time of the throw. */
  private flung: Player | null = null;
  private flungAt = 0;
  private dashT = 0;
  private dashVx = 0;
  private dashVz = 0;
  /** Sim time a dodge's "can't be hit" (/admin switch) ends; 0 = none. */
  private dodgeUntil = 0;

  /** Something on the ground or a move going on: the crab is busy. */
  get busy(): boolean {
    return this.hideUntil > 0 || this.cannonT > 0 || this.clawT > 0 || !!this.held || this.dashT > 0;
  }

  private publish(sim: Sim): void {
    sim.hazards = this.active.map((a) => a.h);
  }

  /** Fight over (home, reset or dead): no balls left in the air, no one held, next fight from the start. */
  reset(sim: Sim, m?: Monster): void {
    if (this.active.length) {
      this.active = [];
      this.publish(sim);
    }
    this.release();
    this.flung = null;
    if (m && this.dodgeUntil) m.noHit = false;
    this.dodgeUntil = 0;
    this.hideUntil = this.cannonT = this.clawT = this.dashT = 0;
    this.wavesLeft = 0;
    this.cannonCd = FIRST.cannon;
    this.holdCd = FIRST.hold;
    this.flingCd = FIRST.fling;
    this.sideCd = FIRST.side;
    this.barrageCd = 0;
    this.lowSeen = false;
  }

  /** Lets go of whoever it holds (no fling). */
  private release(): void {
    if (this.held) this.held.snareT = 0;
    this.held = null;
    this.holdUntil = 0;
  }

  /** Every tick, before anything can stop the crab (stuns): the balls in the air still land, waves still fire. */
  tick(sim: Sim, m: Monster): void {
    if (this.dodgeUntil && sim.time >= this.dodgeUntil) {
      this.dodgeUntil = 0;
      m.noHit = false;
    }
    this.tickFlung(sim);
    if (this.held && sim.time >= this.holdUntil) this.release();
    if (this.hideUntil && sim.time >= this.hideUntil) this.hideUntil = 0;
    let changed = false;
    while (this.wavesLeft > 0 && sim.time >= this.nextWave) {
      this.wave(sim, m);
      changed = true;
    }
    for (const a of this.active) {
      if (a.landed || sim.time < a.h.hit) continue;
      a.landed = true;
      const h = a.h;
      sim.fx('ring', h.x, h.z, h.r, '#ffb070', 0.35);
      sim.fx('burst', h.x, 0.3, h.z, '#7a6a5a', 10, 5);
      sim.sfx('boss_slam', h.x, h.z);
      for (const p of sim.players) {
        if (p.alive && Math.hypot(p.x - h.x, p.z - h.z) <= h.r + p.radius) {
          // The one in its claw stays in it (no knockback out of the hold).
          sim.hitPlayer(m, p, mv('crab.cannonMult'), p === this.held ? {} : { kb: 4, fromX: h.x, fromZ: h.z });
        }
      }
    }
    const keep = this.active.filter((a) => !a.landed || sim.time < a.h.hit + SHOW_AFTER);
    if (keep.length !== this.active.length) changed = true;
    this.active = keep;
    if (changed) this.publish(sim);
  }

  /**
   * The flung player: stunned through the slide; once it stops (the moment the Sim stops sliding them,
   * |kbx| + |kbz| ≤ 0.05 as in Unit.tickStatus) the daze from /admin starts from there.
   */
  private tickFlung(sim: Sim): void {
    const f = this.flung;
    if (!f) return;
    if (!f.alive || !sim.players.includes(f)) {
      this.flung = null;
      return;
    }
    if (Math.abs(f.kbx) + Math.abs(f.kbz) > 0.05 && sim.time - this.flungAt < FLING_MAX) {
      // Kept short and topped up each tick, so a crab that stops ticking (dead, gone) never leaves them stuck.
      f.stunT = Math.max(f.stunT, 0.15);
      return;
    }
    this.flung = null;
    const daze = mv('crab.flingDaze');
    if (daze <= 0) return;
    f.stunT = Math.max(f.stunT, daze);
    sim.text(f.x, f.topY + 0.4, f.z, 'มึน!', 'info', 0.8, f.id);
  }

  private shell(sim: Sim, m: Monster, x: number, z: number, hitIn: number, up?: boolean): void {
    const r = mv('crab.cannonRadius');
    const h: ShellHazard = { id: this.nextId++, k: 'shell', x, z, r, start: sim.time, hit: sim.time + hitIn, fromX: m.x, fromZ: m.z };
    if (up) h.up = 1;
    this.active.push({ h, landed: false });
  }

  /** A spot inside the arena (rooms: around the boss's place; on a map: around where it stands). */
  private inArena(sim: Sim, m: Monster, x: number, z: number): { x: number; z: number } {
    const cx = m.area.x;
    const cz = m.area.z;
    const max = arenaRadius(sim.zone) - 0.5;
    const d = Math.hypot(x - cx, z - cz);
    return d <= max ? { x, z } : { x: cx + ((x - cx) / d) * max, z: cz + ((z - cz) / d) * max };
  }

  /**
   * A player near it used a skill (Q/E/R, not the basic attack or dash; Sim.onPlayerSkill, after the skill itself went
   * off, so an instant hit has already landed): a chance to sidestep out of whatever is still flying or marked.
   * Only when it is free (no wind-up, hold, cannon, hide or stun) and the shared sidestep cooldown is ready.
   */
  onSkill(sim: Sim, m: Monster, p: Player): void {
    if (!m.alive || m.state !== 'chase' || m.stunT > 0 || m.windupT > 0 || this.busy || this.sideCd > 0) return;
    if (Math.hypot(p.x - m.x, p.z - m.z) > mv('crab.dodgeRange') + m.radius) return;
    if (Math.random() >= mv('crab.dodgeChance')) return;
    this.sidestep(sim, m, p);
    if (mv('crab.dodgeInvuln') >= 1) {
      m.noHit = true;
      this.dodgeUntil = sim.time + SIDE_TIME;
    }
  }

  /** A quick dash to one side of `p` (across the line between them). */
  private sidestep(sim: Sim, m: Monster, p: Player): void {
    this.sideCd = mv('crab.sideCd');
    const side = Math.random() < 0.5 ? -1 : 1;
    const d = Math.hypot(p.x - m.x, p.z - m.z) || 1;
    const speed = mv('crab.sideDist') / SIDE_TIME;
    this.dashVx = (-(p.z - m.z) / d) * side * speed;
    this.dashVz = ((p.x - m.x) / d) * side * speed;
    this.dashT = SIDE_TIME;
    sim.fx('burst', m.x, 0.3, m.z, '#d8c8a0', 8, 3);
  }

  /**
   * Its own moves, once Monster has done the stun and wipe checks. True = it acted this tick (the usual chase and
   * melee are skipped); false = Monster goes on as for any boss.
   */
  act(dt: number, sim: Sim, m: Monster): boolean {
    const t = dt * m.skillSpeed;
    this.cannonCd -= t;
    this.holdCd -= t;
    this.flingCd -= t;
    this.sideCd -= t;
    this.barrageCd -= t;
    const p = m.target;

    // Hiding in the shell while the barrage falls.
    if (this.hideUntil > 0) {
      m.windupT = 0;
      return true;
    }
    // Holding someone in its claw, then letting go where they are; its cannon still fires meanwhile.
    if (this.held) {
      const h = this.held;
      if (!h.alive) {
        this.release();
        return true;
      }
      h.snareT = Math.max(h.snareT, 0.1);
      // "On cooldown" mode: the cannon as usual, at its target (at the held one when it has none in reach).
      if (mv('crab.holdCannon') < 1 && this.cannonCd <= 0) {
        const at = p?.alive && Math.hypot(p.x - m.x, p.z - m.z) <= CANNON_RANGE ? p : h;
        this.cannonCd = mv('crab.cannonCd');
        this.fireCannon(sim, m, at);
      }
      return true;
    }
    if (this.clawT > 0) {
      this.clawT -= dt;
      if (this.clawT <= 0) this.grab(sim, m);
      return true;
    }
    if (this.cannonT > 0) {
      this.cannonT -= dt;
      if (this.cannonT <= 0) {
        const at = this.cannonAt?.alive ? this.cannonAt : m.target;
        this.cannonAt = null;
        this.fireCannon(sim, m, at);
      }
      return true;
    }
    if (this.dashT > 0) {
      this.dashT -= dt;
      m.x += this.dashVx * dt;
      m.z += this.dashVz * dt;
      sim.terrain.resolve(m);
      m.moving = true;
      return true;
    }
    if (!p || m.state !== 'chase' || m.windupT > 0) return false;

    // Low HP: into the shell, cannonballs all over the arena.
    if (m.hp < m.maxHp * mv('crab.lowHp') && this.barrageCd <= 0) {
      this.barrage(sim, m);
      return true;
    }
    const d = Math.hypot(p.x - m.x, p.z - m.z);
    const reach = mv('crab.clawRange');
    const holdOk = this.holdCd <= 0;
    const flingOk = this.flingCd <= 0;
    if ((holdOk || flingOk) && d <= reach + m.radius + p.radius) {
      // Both ready together: either, 50/50.
      this.claw = holdOk && flingOk ? (Math.random() < 0.5 ? 'hold' : 'fling') : holdOk ? 'hold' : 'fling';
      if (this.claw === 'hold') this.holdCd = mv('crab.holdCd');
      else this.flingCd = mv('crab.flingCd');
      const windup = mv(this.claw === 'hold' ? 'crab.holdWindup' : 'crab.flingWindup');
      this.clawT = windup;
      m.face(p.x - m.x, p.z - m.z);
      const dd = d || 1;
      // The circle in front of it, toward the target, where the claw closes.
      this.clawX = m.x + ((p.x - m.x) / dd) * Math.min(d, reach * 0.6 + m.radius);
      this.clawZ = m.z + ((p.z - m.z) / dd) * Math.min(d, reach * 0.6 + m.radius);
      sim.fx('telegraph', this.clawX, this.clawZ, reach * 0.6, windup);
      sim.anim(m.id, 'claw', { duration: windup, fallback: 'attack' });
      return true;
    }
    if (this.sideCd <= 0 && d < SIDE_NEAR) {
      this.sidestep(sim, m, p);
      return true;
    }
    if (this.cannonCd <= 0 && d <= CANNON_RANGE) {
      this.cannonCd = mv('crab.cannonCd');
      // The cannon's wind-up (tilting the shell up) before the balls are fired.
      const windup = mv('crab.cannonWindup');
      this.cannonT = windup;
      this.cannonAt = p;
      m.face(p.x - m.x, p.z - m.z);
      sim.anim(m.id, 'cannon', { duration: windup, fallback: 'attack' });
      return true;
    }
    return false;
  }

  /** The claw closes: whoever stands in the circle (its target first) is hurt, then held or flung. */
  private grab(sim: Sim, m: Monster): void {
    const r = mv('crab.clawRange') * 0.6;
    const inside = (q: Player) => q.alive && !sim.shielded(q) && Math.hypot(q.x - this.clawX, q.z - this.clawZ) <= r + q.radius;
    const t = m.target && inside(m.target) ? m.target : sim.players.find(inside);
    sim.fx('slash', m.x, m.z, Math.atan2(this.clawZ - m.z, this.clawX - m.x), Math.PI * 0.5, r * 2 + m.radius, '#ff8a6a');
    if (!t) return;
    sim.hitPlayer(m, t, mv('crab.clawMult'), {});
    if (!t.alive) return;
    if (this.claw === 'fling') {
      // Knockback slides power/10 units (Unit.tickStatus decays it ×e^-10 per second).
      t.knockback(m.x, m.z, mv('crab.clawFling') * 10);
      t.stunT = Math.max(t.stunT, 0.15);
      this.flung = t;
      this.flungAt = sim.time;
      sim.anim(m.id, 'claw_fling', { duration: 0.4, fallback: 'attack' });
      sim.shake(0.3, { to: t.id });
      return;
    }
    const hold = mv('crab.holdSec');
    if (hold <= 0) return;
    this.held = t;
    this.holdUntil = sim.time + hold;
    t.snareT = Math.max(t.snareT, hold + 0.1);
    sim.anim(m.id, 'claw_hold', { duration: hold });
    sim.text(t.x, t.topY + 0.4, t.z, 'โดนหนีบ!', 'info', 0.8, t.id);
    // "At once" mode: the cannon straight at the one in its claw (no wind-up, the claw is busy), cooldown restarted.
    if (mv('crab.holdCannon') >= 1) {
      this.cannonCd = mv('crab.cannonCd');
      this.fireCannon(sim, m, t);
    }
  }

  /** One ball on `p`, the rest close around them. */
  private fireCannon(sim: Sim, m: Monster, p: Player | null): void {
    if (!p?.alive) return;
    const warn = mv('crab.cannonWarn');
    const n = Math.round(mv('crab.cannonShells'));
    sim.sfx('boss_slam', m.x, m.z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = i === 0 ? 0 : CANNON_SPREAD * (0.5 + Math.random() * 0.5);
      const s = this.inArena(sim, m, p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
      this.shell(sim, m, s.x, s.z, warn + i * 0.12);
    }
    this.publish(sim);
  }

  /** How long the barrage's hide lasts: until the last wave's balls are down. */
  static hideSecs(): number {
    const waves = Math.max(1, Math.round(mv('crab.barrageWaves')));
    return (waves - 1) * mv('crab.barrageGap') + mv('crab.barrageFall');
  }

  /** Into the shell until the last wave lands; the waves of balls fall all over the arena meanwhile. */
  private barrage(sim: Sim, m: Monster): void {
    const sec = CannonCrabBrain.hideSecs();
    this.hideUntil = sim.time + sec;
    this.barrageCd = mv('crab.barrageEvery');
    m.windupT = 0;
    guard(sim, m, mv('crab.shellCut'), sec);
    sim.anim(m.id, 'shell', { duration: sec, fallback: 'attack' });
    if (!this.lowSeen) {
      this.lowSeen = true;
      const text = 'ปูยักษ์หดเข้ากระดอง!';
      sim.log(`${text} ปืนใหญ่ระดมยิงทั่วลาน`, '#ff6a5a');
      sim.banner(text, 'ปืนใหญ่ระดมยิงทั่วลาน หาที่หลบ!', m.x, m.z);
    }
    this.wavesLeft = Math.max(1, Math.round(mv('crab.barrageWaves')));
    this.nextWave = sim.time;
    this.wave(sim, m);
    this.publish(sim);
  }

  /** One wave: balls all over the arena, and one under each player in it (where they stand now). */
  private wave(sim: Sim, m: Monster): void {
    this.wavesLeft--;
    this.nextWave += mv('crab.barrageGap');
    const fall = mv('crab.barrageFall');
    const n = Math.round(mv('crab.barrageShells'));
    const ring = arenaRadius(sim.zone);
    sim.sfx('boss_slam', m.x, m.z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (ring - 1);
      this.shell(sim, m, m.area.x + Math.cos(a) * r, m.area.z + Math.sin(a) * r, fall, true);
    }
    for (const p of sim.players) {
      if (!p.alive || Math.hypot(p.x - m.area.x, p.z - m.area.z) > ring + 2) continue;
      this.shell(sim, m, p.x, p.z, fall, true);
    }
  }
}
