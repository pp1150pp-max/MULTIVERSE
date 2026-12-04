// The Peg-Leg Captain's deck moves (owner 2026-12-02), run by his brain (sim/peglegCaptain.ts):
//  - broadside: he orders every gunboat to fire at once on the half of the arena his target stands in;
//  - barrels:   he kicks powder kegs that roll in straight lines and blow up on a player, a wall or after a while. A player
//               who hits one blows it up at once. Whoever is in the blast is hurt, him included (a share of his max HP);
//  - swing:     he swings on a rope onto the player farthest away, then cuts all round him;
//  - duel:      he aims his pistol at one player, the line following them until the one shot. Only a dash's moment of
//               invulnerability avoids it.
// Each has its own switch and numbers in src/shared/moveTuning.ts (/admin). Damage is times his ATK, so keys count.
// Everything runs on sim time from `tick`, so a stun doesn't freeze a warning already on the ground (or him in the air).
// Their pictures go out in `Sim.hazards` (drawn by src/client/hazards.ts).
import { arenaRadius } from '../data/zones';
import { GUNBOAT_ANGLES, gunboatDist } from './terrain';
import { mv } from './beachMoves';
import type { HazardBase } from './volcanoHeart';
import type { Monster } from './Monster';
import type { Player } from './Player';
import type { Sim } from './Sim';
import type { ShoutId } from '../bossShout';

export interface BroadsideBall { x: number; z: number; fromX: number; fromZ: number }
/** The half of the circle (x, z, r) toward angle `a` is shelled at `hit`; `balls` = where each ball comes from and lands. */
export interface BroadsideHazard extends HazardBase { k: 'broadside'; r: number; a: number; end: number; balls: BroadsideBall[] }
/** The blast circle under a rolling keg, following it; `hit` = when it blows up by itself. */
export interface BarrelHazard extends HazardBase { k: 'barrel'; r: number }
/** His swing: the landing circle, from where he leaves, taking off at `jump` and landing at `hit`. */
export interface SwingHazard extends HazardBase { k: 'swing'; r: number; fromX: number; fromZ: number; jump: number }
/** His cut all round himself after landing. */
export interface CutlassHazard extends HazardBase { k: 'cutlass'; r: number; end: number }
/** His pistol's line from (x, z) to (tx, tz), blinking from `flash`, fired at `hit` (`fired` once it has). */
export interface AimHazard extends HazardBase { k: 'aim'; tx: number; tz: number; w: number; flash: number; end: number; fired?: 1 }
export type CaptainHazard = BroadsideHazard | BarrelHazard | SwingHazard | CutlassHazard | AimHazard;

/** How high his swing carries him at the middle of it. */
export const SWING_HEIGHT = 5;
/** Cannonballs drawn (and bursting) over the shelled half: for show, the whole half is hurt. */
const BROADSIDE_BALLS = 16;
/** How long a move's picture stays after it lands. */
const AFTER = { broadside: 0.5, cutlass: 0.35, aim: 0.25 };
/** How far round a player or a blast may be from the arena's middle and still count (the walkable edge is ring + 1). */
const EDGE = 2;

type Move = 'broadside' | 'barrel' | 'swing' | 'duel';
const first = (): Record<Move, number> => ({
  broadside: mv('captain.broadsideFirst'), barrel: mv('captain.barrelFirst'), swing: mv('captain.swingFirst'), duel: mv('captain.duelFirst'),
});

interface Keg { b: Monster; h: BarrelHazard; vx: number; vz: number }

export class CaptainDeckMoves {
  private cd = first();
  private broadside: BroadsideHazard | null = null;
  private kick: { at: number; angles: number[] } | null = null;
  private kegs: Keg[] = [];
  private swing: SwingHazard | null = null;
  private cut: CutlassHazard | null = null;
  private duel: { h: AimHazard; p: Player; beeped: boolean } | null = null;
  /** Pictures that stay a moment after their move landed. */
  private after: { h: CaptainHazard; end: number }[] = [];
  private nextId = 100000;
  private toldBroadside = false;

  /** `yell` = his words over his head; `publish` = send the pictures again. */
  constructor(private readonly yell: (sim: Sim, m: Monster, move: ShoutId) => void, private readonly publish: (sim: Sim) => void) {}

  /** He is doing one of them (a rolling keg is on its own). */
  get busy(): boolean {
    return !!(this.broadside || this.kick || this.swing || this.cut || this.duel);
  }

  /** Kegs rolling now. */
  get rolling(): number {
    return this.kegs.length;
  }

  get hazards(): CaptainHazard[] {
    const out: CaptainHazard[] = this.after.map((a) => a.h);
    if (this.broadside) out.push(this.broadside);
    for (const k of this.kegs) out.push(k.h);
    if (this.swing) out.push(this.swing);
    if (this.cut) out.push(this.cut);
    if (this.duel) out.push(this.duel.h);
    return out;
  }

  /** Cooldowns run while he is free to act (not stunned), like his other moves'. */
  cool(t: number): void {
    this.cd.broadside -= t;
    this.cd.barrel -= t;
    this.cd.swing -= t;
    this.cd.duel -= t;
  }

  private ready(move: Move): boolean {
    return this.cd[move] <= 0 && mv(`captain.${move}On`) >= 1;
  }

  get broadsideReady(): boolean {
    return this.ready('broadside');
  }

  /** Fight over: nothing left going, no kegs, back on the ground, next fight from the start. */
  reset(sim: Sim, m: Monster): void {
    const had = this.hazards.length > 0;
    this.clear(m);
    this.cd = first();
    this.toldBroadside = false;
    if (had) this.publish(sim);
  }

  /** Drops whatever is going (also when he dies). */
  clear(m: Monster): void {
    for (const k of this.kegs) this.take(k.b);
    this.kegs = [];
    if (this.swing) m.lift = 0;
    this.broadside = this.kick = this.swing = this.cut = this.duel = null;
    this.after = [];
  }

  /** Players alive in his arena. */
  private inArena(sim: Sim, m: Monster): Player[] {
    const edge = arenaRadius(sim.zone) + EDGE;
    return sim.players.filter((p) => p.alive && !sim.shielded(p) && Math.hypot(p.x - m.area.x, p.z - m.area.z) <= edge);
  }

  // ------------------------------------------------------------ starting one

  /** The rope swing, the duel and (when `kegs`) the barrels that are off cooldown, each with how long it has waited. */
  choices(sim: Sim, m: Monster, target: Player, kegs: boolean): { cd: number; go: () => boolean }[] {
    const out: { cd: number; go: () => boolean }[] = [];
    if (this.ready('swing')) out.push({ cd: this.cd.swing, go: () => this.trySwing(sim, m) });
    if (this.ready('duel')) out.push({ cd: this.cd.duel, go: () => this.tryDuel(sim, m) });
    if (kegs && this.ready('barrel')) out.push({ cd: this.cd.barrel, go: () => this.tryBarrels(sim, m, target) });
    return out;
  }

  tryBroadside(sim: Sim, m: Monster, target: Player): boolean {
    if (!this.ready('broadside')) return false;
    this.cd.broadside = mv('captain.broadsideCd');
    const cx = m.area.x;
    const cz = m.area.z;
    const ring = arenaRadius(sim.zone);
    // A line through the middle turned any way; the shelled side is the one his target stands on.
    let a = Math.random() * Math.PI * 2;
    if (Math.cos(a) * (target.x - cx) + Math.sin(a) * (target.z - cz) < 0) a += Math.PI;
    const warn = mv('captain.broadsideWarn');
    const dist = gunboatDist(ring);
    const boats = GUNBOAT_ANGLES.map((g) => ({ x: cx + Math.cos(g) * dist, z: cz + Math.sin(g) * dist }));
    const balls: BroadsideBall[] = [];
    for (let i = 0; i < BROADSIDE_BALLS; i++) {
      const dir = a + (Math.random() - 0.5) * Math.PI * 0.94;
      const r = Math.sqrt((i + 0.5) / BROADSIDE_BALLS) * ring;
      const from = boats[i % boats.length];
      balls.push({ x: cx + Math.cos(dir) * r, z: cz + Math.sin(dir) * r, fromX: from.x, fromZ: from.z });
    }
    this.broadside = { id: this.nextId++, k: 'broadside', x: cx, z: cz, r: ring + 1, a, start: sim.time, hit: sim.time + warn, end: sim.time + warn + AFTER.broadside, balls };
    m.face(target.x - m.x, target.z - m.z);
    sim.anim(m.id, 'broadside', { duration: warn, fallback: 'attack' });
    sim.sfx('captain_order', m.x, m.z);
    this.yell(sim, m, 'captain.broadside');
    if (!this.toldBroadside) {
      this.toldBroadside = true;
      sim.banner('สั่งยิงเต็มกำลัง!', 'เรือปืนยิงครึ่งลาน หนีไปอีกฝั่ง!', m.x, m.z);
    }
    this.publish(sim);
    return true;
  }

  private tryBarrels(sim: Sim, m: Monster, target: Player): boolean {
    this.cd.barrel = mv('captain.barrelCd');
    const n = Math.max(1, Math.round(mv('captain.barrelCount')));
    const spread = (mv('captain.barrelAngle') * Math.PI) / 180;
    const base = Math.atan2(target.z - m.z, target.x - m.x);
    const angles = Array.from({ length: n }, (_, i) => base + (i - (n - 1) / 2) * spread);
    const windup = mv('captain.barrelWindup');
    this.kick = { at: sim.time + windup, angles };
    const reach = mv('captain.barrelSpeed') * mv('captain.barrelLife');
    for (const a of angles) {
      // The path's warning stops at the arena's edge, where a keg blows up.
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const rx = m.x - m.area.x;
      const rz = m.z - m.area.z;
      const along = rx * ux + rz * uz;
      const edge = arenaRadius(sim.zone) + 1;
      const toEdge = -along + Math.sqrt(Math.max(0, along * along - (rx * rx + rz * rz - edge * edge)));
      sim.fx('lineTelegraph', m.x, m.z, a, Math.min(reach, toEdge), 1.4, windup);
    }
    m.face(target.x - m.x, target.z - m.z);
    sim.anim(m.id, 'kick', { duration: windup, fallback: 'attack' });
    this.yell(sim, m, 'captain.barrel');
    return true;
  }

  /** Onto the player farthest from him, when someone is far enough. */
  private trySwing(sim: Sim, m: Monster): boolean {
    let far: Player | null = null;
    let best = mv('captain.swingMin');
    for (const p of this.inArena(sim, m)) {
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      if (d >= best) {
        best = d;
        far = p;
      }
    }
    if (!far) return false;
    this.cd.swing = mv('captain.swingCd');
    const grab = mv('captain.swingGrab');
    const fly = mv('captain.swingFly');
    this.swing = {
      id: this.nextId++, k: 'swing', x: far.x, z: far.z, r: mv('captain.swingRadius'), fromX: m.x, fromZ: m.z,
      start: sim.time, jump: sim.time + grab, hit: sim.time + grab + fly,
    };
    m.face(far.x - m.x, far.z - m.z);
    sim.anim(m.id, 'swing', { duration: grab + fly, fallback: 'attack' });
    sim.sfx('captain_swing', m.x, m.z);
    this.yell(sim, m, 'captain.swing');
    this.publish(sim);
    return true;
  }

  /** At any one player within his pistol's reach. */
  private tryDuel(sim: Sim, m: Monster): boolean {
    const range = mv('captain.duelRange');
    const near = this.inArena(sim, m).filter((p) => Math.hypot(p.x - m.x, p.z - m.z) <= range);
    if (!near.length) return false;
    const p = near[Math.floor(Math.random() * near.length)];
    this.cd.duel = mv('captain.duelCd');
    const aim = mv('captain.duelAim');
    const flash = mv('captain.duelFlash');
    this.duel = {
      p, beeped: false,
      h: {
        id: this.nextId++, k: 'aim', x: m.x, z: m.z, tx: p.x, tz: p.z, w: mv('captain.duelWidth'),
        start: sim.time, flash: sim.time + aim, hit: sim.time + aim + flash, end: sim.time + aim + flash + AFTER.aim,
      },
    };
    m.face(p.x - m.x, p.z - m.z);
    sim.anim(m.id, 'duel', { duration: aim + flash, fallback: 'attack' });
    sim.sfx('captain_cock', m.x, m.z);
    sim.text(p.x, p.topY + 0.8, p.z, 'กัปตันเล็งคุณ!', 'crit', 1.2, p.id);
    sim.log('กัปตันเล็งปืนมาที่คุณ! แดชตอนเส้นกะพริบเพื่อหลบ', '#ff8a6a', p.id);
    this.yell(sim, m, 'captain.duel');
    this.publish(sim);
    return true;
  }

  // ------------------------------------------------------------ running them

  /** Every tick. */
  tick(dt: number, sim: Sim, m: Monster): void {
    let changed = false;
    const keep = this.after.filter((a) => sim.time < a.end);
    if (keep.length !== this.after.length) {
      this.after = keep;
      changed = true;
    }
    changed = this.tickBroadside(sim, m) || changed;
    changed = this.tickKegs(dt, sim, m) || changed;
    changed = this.tickSwing(sim, m) || changed;
    changed = this.tickDuel(sim, m) || changed;
    if (changed) this.publish(sim);
  }

  private tickBroadside(sim: Sim, m: Monster): boolean {
    const h = this.broadside;
    if (!h || sim.time < h.hit) return false;
    this.broadside = null;
    this.after.push({ h, end: h.end });
    for (const b of h.balls) sim.fx('sprite', 'fx_explosion', b.x, b.z, 1.5, 0.45);
    sim.sfx('captain_broadside', h.x, h.z);
    for (const p of this.inArena(sim, m)) {
      if ((p.x - h.x) * Math.cos(h.a) + (p.z - h.z) * Math.sin(h.a) <= 0) continue;
      sim.shake(0.4, { to: p.id });
      sim.hitPlayer(m, p, mv('captain.broadsideMult'), {});
    }
    return true;
  }

  private tickKegs(dt: number, sim: Sim, m: Monster): boolean {
    let changed = false;
    if (this.kick && sim.time >= this.kick.at) {
      for (const a of this.kick.angles) this.spawnKeg(sim, m, a);
      this.kick = null;
      sim.sfx('captain_kick', m.x, m.z);
      changed = true;
    }
    for (const k of [...this.kegs]) {
      const b = k.b;
      if (!b.knockedDown) {
        const x = b.x + k.vx * dt;
        const z = b.z + k.vz * dt;
        // Into a wall, a prop or the arena's edge: it blows up where it is.
        const wall = sim.terrain.isBlocked(x, z, b.radius);
        if (!wall) {
          b.x = k.h.x = x;
          b.z = k.h.z = z;
          b.moving = true;
        }
        const touches = this.inArena(sim, m).some((p) => Math.hypot(p.x - b.x, p.z - b.z) <= b.radius + p.radius);
        if (!wall && !touches && sim.time < k.h.hit) continue;
      }
      this.explode(sim, m, k);
      changed = true;
    }
    return changed;
  }

  private spawnKeg(sim: Sim, m: Monster, a: number): void {
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const out = m.radius + 0.5;
    const b = sim.spawnSummon('powder_barrel', m.x + ux * out, m.z + uz * out, m.level);
    if (!b) return;
    b.hpOverride = mv('captain.barrelHp');
    b.retune();
    b.hp = b.maxHp;
    b.face(ux, uz);
    const speed = mv('captain.barrelSpeed');
    this.kegs.push({
      b, vx: ux * speed, vz: uz * speed,
      h: { id: this.nextId++, k: 'barrel', x: b.x, z: b.z, r: mv('captain.barrelRadius'), start: sim.time, hit: sim.time + mv('captain.barrelLife') },
    });
  }

  /** Off the field. */
  private take(b: Monster): void {
    b.alive = false;
    b.hp = 0;
    b.deadT = 1;
    b.gone = true;
  }

  /** Everyone in the blast is hurt; him too when it reaches him (never to death), counted for whoever set it off. */
  private explode(sim: Sim, m: Monster, k: Keg): void {
    this.kegs.splice(this.kegs.indexOf(k), 1);
    const { x, z, r } = k.h;
    const by = k.b.knockedBy;
    this.take(k.b);
    sim.fx('ring', x, z, r, '#ffb070', 0.35);
    sim.fx('sprite', 'fx_explosion', x, z, r * 0.8, 0.45);
    sim.sfx('captain_barrel', x, z);
    for (const p of this.inArena(sim, m)) {
      if (Math.hypot(p.x - x, p.z - z) <= r + p.radius) sim.hitPlayer(m, p, mv('captain.barrelMult'), { kb: 5, fromX: x, fromZ: z });
    }
    if (m.alive && !m.untargetable && Math.hypot(m.x - x, m.z - z) <= r + m.radius) sim.hurtBoss(m, m.maxHp * mv('captain.barrelShare'), by);
  }

  private tickSwing(sim: Sim, m: Monster): boolean {
    const s = this.swing;
    if (s) {
      if (sim.time < s.jump) return false;
      const k = Math.min(1, (sim.time - s.jump) / Math.max(0.01, s.hit - s.jump));
      m.x = s.fromX + (s.x - s.fromX) * k;
      m.z = s.fromZ + (s.z - s.fromZ) * k;
      m.lift = Math.sin(Math.PI * k) * SWING_HEIGHT;
      m.moving = true;
      if (k < 1) return false;
      this.swing = null;
      m.lift = 0;
      sim.terrain.resolve(m);
      sim.fx('ring', m.x, m.z, s.r, '#ffb070', 0.35);
      sim.fx('burst', m.x, 0.3, m.z, '#8a6a4a', 14, 5);
      sim.sfx('captain_land', m.x, m.z);
      sim.shake(0.3, m);
      for (const p of this.inArena(sim, m)) {
        if (Math.hypot(p.x - s.x, p.z - s.z) <= s.r + p.radius) sim.hitPlayer(m, p, mv('captain.swingMult'), {});
      }
      const warn = mv('captain.sweepWarn');
      this.cut = { id: this.nextId++, k: 'cutlass', x: m.x, z: m.z, r: mv('captain.sweepRadius'), start: sim.time, hit: sim.time + warn, end: sim.time + warn + AFTER.cutlass };
      sim.anim(m.id, 'sweep', { duration: warn, fallback: 'attack' });
      return true;
    }
    const c = this.cut;
    if (!c || sim.time < c.hit) return false;
    this.cut = null;
    this.after.push({ h: c, end: c.end });
    sim.fx('slash', c.x, c.z, 0, Math.PI * 2, c.r, '#ffd27a');
    sim.sfx('captain_sweep', c.x, c.z);
    for (const p of this.inArena(sim, m)) {
      if (Math.hypot(p.x - c.x, p.z - c.z) <= c.r + p.radius) sim.hitPlayer(m, p, mv('captain.sweepMult'), { kb: mv('captain.sweepKb'), fromX: c.x, fromZ: c.z });
    }
    // No plain hit the instant the cut is done.
    m.resetAttack(0.8);
    return true;
  }

  private tickDuel(sim: Sim, m: Monster): boolean {
    const d = this.duel;
    if (!d) return false;
    const { h, p } = d;
    if (!p.alive || !sim.players.includes(p)) {
      this.duel = null;
      return true;
    }
    const range = mv('captain.duelRange');
    const dist = Math.hypot(p.x - m.x, p.z - m.z) || 0.001;
    const ux = (p.x - m.x) / dist;
    const uz = (p.z - m.z) / dist;
    // The line follows its target right up to the shot (owner 2026-12-02).
    h.x = m.x;
    h.z = m.z;
    h.tx = m.x + ux * Math.min(dist, range);
    h.tz = m.z + uz * Math.min(dist, range);
    m.face(ux, uz);
    if (!d.beeped && sim.time >= h.flash) {
      d.beeped = true;
      sim.sfx('captain_aim', m.x, m.z);
    }
    if (sim.time < h.hit) return false;
    this.duel = null;
    // One shot: the first player along the line takes it (someone standing in front shields the one aimed at).
    let hit: Player | null = null;
    let along = Infinity;
    for (const q of this.inArena(sim, m)) {
      const rx = q.x - m.x;
      const rz = q.z - m.z;
      const t = rx * ux + rz * uz;
      if (t < 0 || t > range + q.radius || Math.abs(rx * uz - rz * ux) > h.w / 2 + q.radius) continue;
      if (t < along) {
        along = t;
        hit = q;
      }
    }
    const end = hit ? along : range;
    h.tx = m.x + ux * end;
    h.tz = m.z + uz * end;
    h.fired = 1;
    this.after.push({ h, end: h.end });
    sim.fx('burst', m.x + ux * m.radius, 1.6, m.z + uz * m.radius, '#ffd27a', 12, 4);
    sim.sfx('captain_shot', m.x, m.z);
    if (hit) sim.hitPlayer(m, hit, mv('captain.duelMult'), { kb: 3, fromX: m.x, fromZ: m.z });
    m.resetAttack(0.8);
    return true;
  }
}
