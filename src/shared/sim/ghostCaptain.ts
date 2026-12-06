// The Ghost Captain of the Dead Ship, the Ghost Ship Graveyard's boss (plan 5.3, owner 2026-11-24). He walks and slashes like
// other bosses (no ground slam), and on top of that:
//  - fog:    ghost fog over the whole arena for a while; each player sees only a small circle around themselves (drawn by the
//            browser from a 'fog' hazard, so late joiners and reconnects see it too). How dark and how soft its edge: /admin;
//  - bell:   rings his ship's bell and ghost sailors rise around him, as often as it comes round, up to a number alive at once;
//  - warp:   fades out, comes back behind his target and slashes around him after a short warning.
// Five more (owner 2026-12-02):
//  - shades: once his fog has closed, shades of him split off and walk at the players. One hit and a shade is gone; one that
//            reaches a player stands, shows its ring and blows up;
//  - drain:  while the fog is up, whoever is farther from him than a set distance loses HP bit by bit (no hiding at the edge).
//            The line is drawn over the fog round him;
//  - sword:  he plants a ghost sword and a curse ring opens under every player; whoever is still in one when it closes is hurt
//            and can't drink a potion for a while;
//  - crew:   he orders ghost sailors his bell called to charge a player and blow up on them; one killed first doesn't;
//  - cannon: under a share of his HP he enrages, once: the dead ship's guns shell the arena in volleys of green fire (a ring
//            under every player and more across the arena, each a while ahead), and all his moves come round faster, the fog
//            most of all.
// Hide-and-seek (owner 2026-12-06, switch ghost.hideOn; off = the timed fog and shades above):
//  - his fog stays until someone finds him. He is taken off the field (Monster.veiled: not in any snapshot) and look-alikes
//    (`ghost_double`) stand round the arena, one of them on his real spot, every one exactly alike and none can be hit;
//    each has a ring on the ground. A look-alike's ring warns and blows up on whoever is in it, and that one is gone;
//    the right ring lifts the fog for everyone and he is back there, fighting. Meanwhile he stands (no hits, no warp), his
//    other moves still come but nothing of theirs starts from where he really is, and the drain takes everyone in the arena.
// His bell calls ghost sirens instead of sailors (switch ghost.sirenOn): their song pulls players to them (graveMoves.ts),
// and the crew order sends them charging.
// After a big move (warp, sword, crew, cannon) he waits a moment before the next, so their warnings never pile up; of the
// ready ones the one that has waited longest goes first. Every move has its own switch and numbers in
// src/shared/moveTuning.ts (/admin, card "กัปตันผีเรือคนตาย"). Damage is times his ATK, so keys make it hit harder too.
// Everything after a warning runs on sim time from `tick`, so a stun doesn't freeze what is already on the ground.
import { arenaRadius } from '../data/zones';
import type { HazardBase } from './volcanoHeart';
import type { Monster } from './Monster';
import type { Player } from './Player';
import type { Sim } from './Sim';
import { mv } from './beachMoves';
import { captainYell } from './peglegCaptain';

/**
 * Ghost fog over the arena from `hit` until `end`: each player sees `r` around themselves. Centred on the arena. `dark` (0–1)
 * and `edge` = how dark it is and how wide the soft edge of the clear circle (missing = the old look); `dr` = the soul drain's
 * distance round the captain at (`bx`, `bz`), 0 = no drain.
 */
export interface FogHazard extends HazardBase { k: 'fog'; r: number; end: number; dark?: number; edge?: number; dr?: number; bx?: number; bz?: number }
/**
 * His other warnings on the ground, drawn over the fog: `sword` = a curse ring under a player; `ball` = a ghost cannonball
 * falling from (`fromX`, `fromZ`); `rush` = the ring round a charging sailor (it follows them, no time on it yet); `blast` =
 * a shade, a sailor or a look-alike about to blow up; `pick` = the ring round one of his look-alikes in his hide-and-seek fog
 * (all alike, it stays until someone steps in). Each lands at `hit` and stays drawn until `end`.
 */
export interface GhostMarkHazard extends HazardBase { k: 'gmark'; kind: 'sword' | 'ball' | 'rush' | 'blast' | 'pick'; r: number; end: number; fromX?: number; fromZ?: number }
export type GhostHazard = FogHazard | GhostMarkHazard;

/** A ghost sailor charging at a player to blow up (Monster.ghostRush): his brain moves it, Monster does nothing else. */
export interface GhostRush { on: Player; left: number; fuse: number; mark: GhostMarkHazard }

/** Seconds before his first fog, bell and warp of a fight. */
const FIRST = { fog: 8, bell: 5, warp: 3 };
/** He comes back this far behind his target. */
const WARP_BEHIND = 1.8;
/** He only warps to targets at least this far (closer, he just hits). */
const WARP_MIN = 2.5;
/** He orders the crew over this long (they are already on their way). */
const CREW_ORDER = 0.6;
/** A shade or charging sailor stops this close (past both edges) to blow up. */
const REACH = 0.6;
/** How long a mark stays drawn after it lands. */
const AFTER = 0.4;
/** How far round a player may be from the arena's middle and still count (the walkable edge is ring + 1). */
const EDGE = 2;
/** Shades split off this far from him. */
const SHADE_OUT = 2.5;
/** The hide-and-seek fog has no end of its own: this far ahead stands for "until someone finds him". */
const HOLD = 1e6;

type Move = 'warp' | 'sword' | 'crew' | 'cannon';
interface Shade { s: Monster; on: Player | null; fuse: number; mark: GhostMarkHazard | null }
/** One of the look-alikes in his hide-and-seek fog: its ring, whether it is his real spot, its blast countdown once stepped in. */
interface Double { s: Monster; ring: GhostMarkHazard; real: boolean; fuse: number }

export class GhostCaptainBrain {
  private fogCd = FIRST.fog;
  private bellCd = FIRST.bell;
  private cd: Record<Move, number> = this.first();
  private fog: FogHazard | null = null;
  private bellT = 0;
  /** The warp: hidden until `hideT` runs out, then winding up the slash for `slashT`. */
  private hideT = 0;
  private slashT = 0;
  private warpOn: Player | null = null;
  /** The ghost sailors his bell called (alive or not). */
  private crew: Monster[] = [];
  /** Standing still for his sword's plant or his crew order. */
  private castT = 0;
  /** Warnings on the ground not landed yet, and landed ones still drawn. */
  private marks: GhostMarkHazard[] = [];
  /** Sword rings and cannonballs that have landed (drawn a moment longer). */
  private readonly landed = new Set<GhostMarkHazard>();
  /** Shades of this fog, and whether this fog has split them yet / when it next drains. */
  private shades: Shade[] = [];
  private splitDone = false;
  /** The hide-and-seek fog: his look-alikes (his real spot among them, in no particular order) and when their rings open. */
  private doubles: Double[] = [];
  private pickAt = 0;
  private drainAt = 0;
  /** Enraged under his cannon share (once a fight). */
  private raging = false;
  /** Sim time he may start his next big move. */
  private freeAt = 0;
  /** A big move he is in the middle of (its warnings still out): the gap starts when it is over. */
  private bigUntil = 0;

  private first(): Record<Move, number> {
    return { warp: FIRST.warp, sword: mv('ghost.swordFirst'), crew: mv('ghost.crewFirst'), cannon: 0 };
  }

  /** The fog, for tests. */
  get fogging(): boolean {
    return this.fog !== null;
  }

  /** Enraged (his cannon), for tests. */
  get enraged(): boolean {
    return this.raging;
  }

  /** Shades walking now, for tests. */
  get shadeCount(): number {
    return this.shades.length;
  }

  /** His look-alikes standing now (his real spot among them), for tests; `real` = the one he is hiding as. */
  get lookAlikes(): { s: Monster; real: boolean }[] {
    return this.doubles.map((d) => ({ s: d.s, real: d.real }));
  }

  private publish(sim: Sim): void {
    sim.hazards = [...(this.fog ? [this.fog] : []), ...this.marks];
  }

  /** Fight over (home, reset): fog lifted, back in sight, shades gone, nothing charging, next fight from the start. His crew stays until killed. */
  reset(sim: Sim, m: Monster): void {
    const had = !!this.fog || this.marks.length > 0;
    this.fog = null;
    this.marks = [];
    this.landed.clear();
    this.clearShades(sim);
    this.endSeek(sim, m);
    this.stopRushes();
    if (had) this.publish(sim);
    this.unhide(m);
    this.bellT = this.slashT = this.castT = 0;
    this.warpOn = null;
    this.raging = false;
    this.freeAt = this.bigUntil = 0;
    this.fogCd = FIRST.fog;
    this.bellCd = FIRST.bell;
    this.cd = this.first();
  }

  /** He is dead: the fog lifts and the crew he called and his shades fade away with him. */
  remove(sim: Sim, m?: Monster): void {
    this.fog = null;
    this.marks = [];
    this.landed.clear();
    this.publish(sim);
    this.clearShades(sim);
    this.endSeek(sim, m ?? null);
    for (const c of this.crew) {
      c.ghostRush = null;
      if (!c.alive) continue;
      c.alive = false;
      c.hp = 0;
      c.deadT = 0;
      sim.fx('sprite', 'fx_spirit_puff', c.x, c.z, 1.6, 0.5);
    }
    this.crew = [];
  }

  private clearShades(sim: Sim): void {
    for (const { s } of this.shades) {
      if (!s.alive) continue;
      sim.fx('sprite', 'fx_spirit_puff', s.x, s.z, 2.2, 0.5);
      this.take(s);
    }
    this.shades = [];
    this.splitDone = false;
  }

  private stopRushes(): void {
    for (const c of this.crew) c.ghostRush = null;
  }

  /** Off the field, no body. */
  private take(u: Monster): void {
    u.alive = false;
    u.hp = 0;
    u.deadT = 1;
    u.gone = true;
  }

  /** Players alive in his arena. */
  private inArena(sim: Sim, m: Monster): Player[] {
    const edge = arenaRadius(sim.zone) + EDGE;
    return sim.players.filter((p) => p.alive && !sim.shielded(p) && Math.hypot(p.x - m.area.x, p.z - m.area.z) <= edge);
  }

  /** Every tick, before anything can stop him (stuns): the fog still lifts, and what is on the ground still lands, on time. */
  tick(dt: number, sim: Sim, m: Monster): void {
    let changed = false;
    if (this.fog && sim.time >= this.fog.end) {
      this.fog = null;
      this.clearShades(sim);
      changed = true;
    }
    if (this.fog) {
      if (this.fog.dr) {
        this.fog.bx = m.x;
        this.fog.bz = m.z;
      }
      changed = (this.doubles.length ? this.tickSeek(dt, sim, m) : this.tickFog(dt, sim, m)) || changed;
    }
    changed = this.tickMarks(sim, m) || changed;
    changed = this.tickRushes(dt, sim, m) || changed;
    // Under his cannon share: the rage, once a fight.
    if (!this.raging && mv('ghost.cannonOn') >= 1 && m.target && m.hp < m.maxHp * mv('ghost.cannonAt')) {
      this.raging = true;
      this.cd.cannon = 0;
      sim.sfx('ghost_rage', m.x, m.z);
      sim.shake(0.4, m.veiled ? m.area : m);
      sim.banner('คำสาปปืนใหญ่เรือผี!', 'ปืนใหญ่ผียิงทั่วลาน ดูวงเขียวแล้วหลบ!', m.x, m.z);
      captainYell(sim, m, 'ghost.cannon');
    }
    if (changed) this.publish(sim);
  }

  /** Inside the fog: his shades split off and walk, and the soul drain takes whoever is too far from him. */
  private tickFog(dt: number, sim: Sim, m: Monster): boolean {
    const fog = this.fog!;
    let changed = false;
    if (!this.splitDone && sim.time >= fog.hit + mv('ghost.shadeDelay')) {
      this.splitDone = true;
      if (mv('ghost.shadeOn') >= 1) this.split(sim, m);
    }
    changed = this.tickShades(dt, sim, m) || changed;
    if (fog.dr && sim.time >= this.drainAt && sim.time >= fog.hit + mv('ghost.drainGrace')) {
      this.drainAt = sim.time + mv('ghost.drainEvery');
      for (const p of this.inArena(sim, m)) {
        if (Math.hypot(p.x - m.x, p.z - m.z) <= fog.dr) continue;
        sim.fx('burst', p.x, 1.2, p.z, '#7fe0d0', 6, 2);
        sim.text(p.x, p.topY + 0.6, p.z, 'วิญญาณถูกดูด!', 'info', 0.7, p.id);
        sim.sfx('ghost_drain', p.x, p.z, p.id);
        sim.hitPlayer(m, p, mv('ghost.drainMult'), {});
      }
    }
    return changed;
  }

  /**
   * Hide-and-seek: he leaves the field (Monster.veiled, parked in the arena's middle) and his look-alikes stand round the
   * arena, his real spot one of them at random. They are made in one go in order round the ring, so neither their ids nor
   * their rings' ids say which is him.
   */
  private startSeek(sim: Sim, m: Monster, from: number): void {
    const n = Math.max(1, Math.round(mv('ghost.decoys'))) + 1;
    const real = Math.floor(Math.random() * n);
    // Out at the arena's edge (owner 2026-12-06: they stood too close together), never past the middle.
    const out = Math.max(1, arenaRadius(sim.zone) - mv('ghost.pickEdge'));
    const r = mv('ghost.pickRadius');
    const a0 = Math.random() * Math.PI * 2;
    sim.fx('sprite', 'fx_spirit_puff', m.x, m.z, 2.6, 0.6);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const s = sim.spawnSummon('ghost_double', m.area.x + Math.cos(a) * out, m.area.z + Math.sin(a) * out, m.level);
      if (!s) continue;
      sim.terrain.resolve(s);
      s.noHit = true;
      s.face(m.area.x - s.x, m.area.z - s.z);
      this.copyLook(s, m);
      sim.fx('sprite', 'fx_spirit_puff', s.x, s.z, 2.6, 0.6);
      const ring = this.mark(sim, 'pick', s.x, s.z, r, 0);
      ring.end = sim.time + HOLD;
      this.doubles.push({ s, ring, real: i === real, fuse: -1 });
    }
    // None could be made (no room): no hiding this time.
    if (!this.doubles.some((d) => d.real)) {
      this.endSeek(sim, m);
      return;
    }
    this.pickAt = from + mv('ghost.pickDelay');
    // Off the field: in the middle of the arena, out of every snapshot, nothing of his own going on.
    this.unhide(m);
    this.slashT = 0;
    this.warpOn = null;
    m.windupT = 0;
    m.x = m.area.x;
    m.z = m.area.z;
    m.moving = false;
    m.veiled = true;
    m.noHit = true;
  }

  /** What a look-alike shows, kept the same as his every tick (HP, its bar's top, rage, how it stands). */
  private copyLook(s: Monster, m: Monster): void {
    if (s.maxHp !== m.maxHp) {
      s.hpOverride = m.maxHp;
      s.retune();
    }
    s.hp = m.hp;
    s.enraged = m.enraged;
    s.state = 'chase';
    s.moving = false;
  }

  /** The look-alikes go (found, fight over, he died): he is back, and every ring with them. */
  private endSeek(sim: Sim, m: Monster | null): void {
    for (const d of this.doubles) {
      this.drop(d.ring);
      if (d.s.alive) this.take(d.s);
    }
    this.doubles = [];
    if (m?.veiled) {
      m.veiled = false;
      m.noHit = false;
    }
  }

  /** Hide-and-seek in progress: look-alikes kept like him, rings stepped into, look-alikes blowing up, the drain. */
  private tickSeek(dt: number, sim: Sim, m: Monster): boolean {
    let changed = false;
    // His spot gone somehow (never by a hit): the fog lifts as if found.
    const real = this.doubles.find((d) => d.real);
    if (!real?.s.alive) {
      this.endSeek(sim, m);
      this.fog = null;
      return true;
    }
    const players = this.inArena(sim, m);
    for (const d of [...this.doubles]) {
      this.copyLook(d.s, m);
      if (d.fuse < 0) continue;
      d.fuse -= dt;
      if (d.fuse > 0) continue;
      this.blast(sim, m, d.s.x, d.s.z, d.ring.r, mv('ghost.decoyMult'));
      this.drop(d.ring);
      this.take(d.s);
      this.doubles.splice(this.doubles.indexOf(d), 1);
      changed = true;
    }
    if (sim.time >= this.pickAt) {
      for (const d of this.doubles) {
        if (d.fuse >= 0 || !players.some((p) => Math.hypot(p.x - d.s.x, p.z - d.s.z) <= d.ring.r)) continue;
        if (d.real) {
          this.found(sim, m, d);
          return true;
        }
        // A look-alike: its ring turns to a blast warning, then it blows up on whoever is in it and is gone.
        d.fuse = mv('ghost.decoyWarn');
        d.ring.kind = 'blast';
        d.ring.start = sim.time;
        d.ring.hit = sim.time + d.fuse;
        d.ring.end = d.ring.hit + AFTER;
        sim.text(d.s.x, d.s.topY + 0.4, d.s.z, 'ตัวปลอม!', 'crit', 0.9);
        sim.fx('sprite', 'fx_spirit_puff', d.s.x, d.s.z, 2.4, 0.5);
        sim.sfx('ghost_fuse', d.s.x, d.s.z);
        changed = true;
      }
    }
    // The soul drain: everyone in the arena, bit by bit, until he is found.
    const fog = this.fog!;
    if (mv('ghost.drainOn') >= 1 && sim.time >= this.drainAt && sim.time >= fog.hit + mv('ghost.drainGrace')) {
      this.drainAt = sim.time + mv('ghost.drainEvery');
      for (const p of players) {
        sim.fx('burst', p.x, 1.2, p.z, '#7fe0d0', 6, 2);
        sim.text(p.x, p.topY + 0.6, p.z, 'วิญญาณถูกดูด!', 'info', 0.7, p.id);
        sim.sfx('ghost_drain', p.x, p.z, p.id);
        sim.hitPlayer(m, p, mv('ghost.drainAllMult'), {});
      }
    }
    return changed;
  }

  /** Someone stepped into his real ring: the fog lifts for everyone, the rest are gone and he fights on from there. */
  private found(sim: Sim, m: Monster, d: Double): void {
    const at = d.s;
    const x = at.x;
    const z = at.z;
    const fx = at.faceX;
    const fz = at.faceZ;
    this.endSeek(sim, m);
    m.x = x;
    m.z = z;
    m.face(fx, fz);
    m.resetRamp();
    this.fog = null;
    // His fog and warp start counting again from here, so neither comes straight back.
    this.fogCd = mv('ghost.fogCd');
    this.cd.warp = Math.max(this.cd.warp, mv('ghost.warpCd'));
    sim.fx('sprite', 'fx_spirit_puff', x, z, 3, 0.6);
    sim.fx('ring', x, z, d.ring.r, '#7fe0d0', 0.4);
    sim.sfx('ghost_split', x, z);
    sim.text(x, m.topY + 0.6, z, 'เจอตัวจริง!', 'crit', 1.1);
    sim.log('เจอกัปตันตัวจริงแล้ว! หมอกผีจางหาย', '#8ae8e0');
  }

  /** His shades split off round him, each walking at a player (round the players in turn). */
  private split(sim: Sim, m: Monster): void {
    const players = this.inArena(sim, m);
    if (!players.length) return;
    const n = Math.max(1, Math.round(mv('ghost.shadeCount')));
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      const s = sim.spawnSummon('ghost_shade', m.x + Math.cos(a) * SHADE_OUT, m.z + Math.sin(a) * SHADE_OUT, m.level);
      if (!s) continue;
      sim.terrain.resolve(s);
      s.hpOverride = mv('ghost.shadeHp');
      s.retune();
      s.hp = s.maxHp;
      s.face(m.faceX, m.faceZ);
      sim.fx('sprite', 'fx_spirit_puff', s.x, s.z, 2.6, 0.6);
      this.shades.push({ s, on: players[i % players.length], fuse: -1, mark: null });
    }
    sim.sfx('ghost_split', m.x, m.z);
    sim.text(m.x, m.topY + 0.6, m.z, 'เงากัปตันแยกร่าง!', 'crit', 1.1);
    captainYell(sim, m, 'ghost.shade', 1.2);
  }

  private tickShades(dt: number, sim: Sim, m: Monster): boolean {
    let changed = false;
    for (const sh of [...this.shades]) {
      const s = sh.s;
      // Hit once: gone, no blast.
      if (!s.alive) {
        this.shades.splice(this.shades.indexOf(sh), 1);
        if (sh.mark) this.drop(sh.mark);
        sim.fx('sprite', 'fx_spirit_puff', s.x, s.z, 2.2, 0.5);
        changed = true;
        continue;
      }
      if (sh.fuse >= 0) {
        sh.fuse -= dt;
        s.moving = false;
        if (sh.fuse <= 0) {
          this.blast(sim, m, s.x, s.z, mv('ghost.shadeRadius'), mv('ghost.shadeMult'));
          this.drop(sh.mark!);
          this.take(s);
          this.shades.splice(this.shades.indexOf(sh), 1);
          changed = true;
        }
        continue;
      }
      if (!sh.on?.alive || sim.shielded(sh.on)) sh.on = this.nearest(sim, m, s);
      const p = sh.on;
      if (!p) continue;
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d <= s.radius + p.radius + REACH) {
        sh.fuse = mv('ghost.shadeWarn');
        sh.mark = this.mark(sim, 'blast', s.x, s.z, mv('ghost.shadeRadius'), sh.fuse);
        sim.sfx('ghost_fuse', s.x, s.z);
        changed = true;
        continue;
      }
      const step = Math.min(d, mv('ghost.shadeSpeed') * dt);
      s.x += (dx / d) * step;
      s.z += (dz / d) * step;
      sim.terrain.resolve(s);
      s.face(dx, dz);
      s.moving = true;
    }
    return changed;
  }

  private nearest(sim: Sim, m: Monster, u: { x: number; z: number }): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of this.inArena(sim, m)) {
      const d = Math.hypot(p.x - u.x, p.z - u.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** A warning on the ground, landing in `warn` seconds. */
  private mark(sim: Sim, kind: GhostMarkHazard['kind'], x: number, z: number, r: number, warn: number, from?: { x: number; z: number }): GhostMarkHazard {
    const h: GhostMarkHazard = { id: sim.nextHazardId(), k: 'gmark', kind, x, z, r, start: sim.time, hit: sim.time + warn, end: sim.time + warn + AFTER };
    if (from) {
      h.fromX = from.x;
      h.fromZ = from.z;
    }
    this.marks.push(h);
    return h;
  }

  /** A mark that will never land (its shade or sailor is gone). */
  private drop(h: GhostMarkHazard): void {
    this.marks = this.marks.filter((x) => x !== h);
  }

  /** A shade's or a sailor's blast: everyone in the ring. */
  private blast(sim: Sim, m: Monster, x: number, z: number, r: number, mult: number): void {
    sim.fx('ring', x, z, r, '#7fe0d0', 0.35);
    sim.fx('sprite', 'fx_spirit_puff', x, z, r * 1.4, 0.5);
    sim.fx('burst', x, 0.6, z, '#5affc0', 14, 5);
    sim.sfx('ghost_pop', x, z);
    sim.shake(0.25, { x, z });
    for (const p of this.inArena(sim, m)) {
      if (Math.hypot(p.x - x, p.z - z) <= r + p.radius) sim.hitPlayer(m, p, mult, { kb: 4, fromX: x, fromZ: z });
    }
  }

  /** The sword's rings and the cannon's balls landing; landed marks drop off once drawn long enough. */
  private tickMarks(sim: Sim, m: Monster): boolean {
    let changed = false;
    for (const h of this.marks) {
      if ((h.kind !== 'sword' && h.kind !== 'ball') || sim.time < h.hit || this.landed.has(h)) continue;
      this.landed.add(h);
      changed = true;
      if (h.kind === 'sword') this.swordLands(sim, m, h);
      else this.ballLands(sim, m, h);
    }
    const keep = this.marks.filter((h) => !this.landed.has(h) || sim.time < h.end);
    for (const h of this.landed) if (!keep.includes(h)) this.landed.delete(h);
    if (keep.length !== this.marks.length) {
      this.marks = keep;
      changed = true;
    }
    return changed;
  }

  private swordLands(sim: Sim, m: Monster, h: GhostMarkHazard): void {
    sim.fx('ring', h.x, h.z, h.r, '#5affc0', 0.35);
    sim.fx('burst', h.x, 0.4, h.z, '#5affc0', 10, 4);
    sim.sfx('ghost_curse', h.x, h.z);
    const sec = mv('ghost.swordNoPot');
    for (const p of this.inArena(sim, m)) {
      if (Math.hypot(p.x - h.x, p.z - h.z) > h.r + p.radius) continue;
      // A dodge (dash, guard) takes neither the hit nor the curse.
      const lands = p.invulnT <= 0 && p.guardT <= 0;
      sim.hitPlayer(m, p, mv('ghost.swordMult'), {});
      if (!lands || !p.alive || sec <= 0) continue;
      p.noPotUntil = Math.max(p.noPotUntil, sim.time + sec);
      p.interruptPotions();
      sim.text(p.x, p.topY + 0.8, p.z, 'ห้ามใช้ยา!', 'crit', 1, p.id);
      sim.log(`คำสาปดาบผี! ใช้ยาไม่ได้ ${sec} วิ`, '#7fe0d0', p.id);
    }
  }

  private ballLands(sim: Sim, m: Monster, h: GhostMarkHazard): void {
    sim.fx('ring', h.x, h.z, h.r, '#5affc0', 0.3);
    sim.fx('burst', h.x, 0.5, h.z, '#5affc0', 12, 5);
    sim.sfx('ghost_boom', h.x, h.z);
    for (const p of this.inArena(sim, m)) {
      if (Math.hypot(p.x - h.x, p.z - h.z) <= h.r + p.radius) sim.hitPlayer(m, p, mv('ghost.cannonMult'), { kb: 3, fromX: h.x, fromZ: h.z });
    }
  }

  /** Sailors charging at their player: run, stop and show the ring, blow up. One killed on the way blows nothing. */
  private tickRushes(dt: number, sim: Sim, m: Monster): boolean {
    let changed = false;
    for (const c of this.crew) {
      const r = c.ghostRush;
      if (!r) continue;
      if (!c.alive) {
        c.ghostRush = null;
        this.drop(r.mark);
        changed = true;
        continue;
      }
      if (r.fuse >= 0) {
        r.fuse -= dt;
        c.moving = false;
        if (r.fuse <= 0) {
          this.blast(sim, m, c.x, c.z, mv('ghost.crewRadius'), mv('ghost.crewMult'));
          c.ghostRush = null;
          this.drop(r.mark);
          this.take(c);
          changed = true;
        }
        continue;
      }
      r.left -= dt;
      if (!r.on.alive || sim.shielded(r.on)) r.on = this.nearest(sim, m, c) ?? r.on;
      const p = r.on;
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d <= c.radius + p.radius + REACH || r.left <= 0 || !p.alive) {
        r.fuse = mv('ghost.crewWarn');
        r.mark.kind = 'blast';
        r.mark.start = sim.time;
        r.mark.hit = sim.time + r.fuse;
        r.mark.end = r.mark.hit + AFTER;
        sim.sfx('ghost_fuse', c.x, c.z);
        changed = true;
        continue;
      }
      if (c.stunT > 0) continue;
      const step = Math.min(d, c.def.speed * mv('ghost.crewSpeed') * c.speedMult() * dt);
      c.x += (dx / d) * step;
      c.z += (dz / d) * step;
      sim.terrain.resolve(c);
      c.face(dx, dz);
      c.moving = true;
      r.mark.x = c.x;
      r.mark.z = c.z;
    }
    return changed;
  }

  private unhide(m: Monster): void {
    if (this.hideT > 0 || m.fade) {
      this.hideT = 0;
      m.fade = false;
      m.noHit = false;
    }
  }

  /** In the middle of a move: he does nothing else. */
  private get busy(): boolean {
    return this.hideT > 0 || this.slashT > 0 || this.bellT > 0 || this.castT > 0;
  }

  /**
   * His own moves, once Monster has done the stun and wipe checks. True = he acted this tick (the usual chase and melee are
   * skipped); false = Monster goes on as for any boss.
   */
  act(dt: number, sim: Sim, m: Monster): boolean {
    // Enraged, everything comes round faster, the fog most of all.
    const rage = this.raging ? mv('ghost.rageCd') : 1;
    const t = (dt * m.skillSpeed) / rage;
    this.fogCd -= this.raging ? t / mv('ghost.rageFog') : t;
    this.bellCd -= t;
    for (const k of Object.keys(this.cd) as Move[]) this.cd[k] -= t;

    if (this.hideT > 0) {
      this.hideT -= dt;
      if (this.hideT <= 0) this.reappear(sim, m);
      return true;
    }
    if (this.slashT > 0) {
      this.slashT -= dt;
      if (this.slashT <= 0) this.slash(sim, m);
      return true;
    }
    if (this.bellT > 0) {
      this.bellT -= dt;
      if (this.bellT <= 0) this.ringBell(sim, m);
      return true;
    }
    if (this.castT > 0) {
      this.castT -= dt;
      return true;
    }
    const p = m.target;
    // Hidden among his look-alikes: he stands (no hits, no warp, no walking), his other moves still come.
    const hiding = m.veiled;
    if (hiding) {
      m.resetRamp();
      m.moving = false;
      m.windupT = 0;
    }
    if (!p || m.state !== 'chase' || m.windupT > 0) return hiding;

    if (this.fogCd <= 0 && !this.fog && mv('ghost.fogOn') >= 1) {
      this.fogCd = mv('ghost.fogCd');
      this.castFog(sim, m);
      return m.veiled;
    }
    if (this.bellCd <= 0 && mv('ghost.bellOn') >= 1 && this.crewAlive() < Math.round(mv('ghost.bellMax')) && Math.round(mv('ghost.bellCount')) > 0) {
      this.bellCd = mv('ghost.bellCd');
      // The bell's wind-up.
      this.bellT = mv('ghost.bellWindup');
      // Hidden, his bell rings from nowhere in particular (no waves on him, no swing).
      if (!hiding) {
        sim.fx('sprite', 'fx_bell_waves', m.x, m.z, 3, this.bellT + 0.3, m.id);
        sim.anim(m.id, 'bell', { duration: this.bellT, fallback: 'attack' });
      }
      return true;
    }
    // A big move's warnings still out: the gap starts once they have landed.
    if (sim.time < this.bigUntil) return hiding;
    if (this.bigUntil > 0) {
      this.freeAt = this.bigUntil + mv('ghost.moveGap');
      this.bigUntil = 0;
    }
    if (sim.time < this.freeAt) return hiding;
    const next: { cd: number; go: () => boolean }[] = [];
    const ready = (k: Move, on: string) => this.cd[k] <= 0 && mv(on) >= 1;
    if (!hiding && ready('warp', 'ghost.warpOn')) next.push({ cd: this.cd.warp, go: () => this.tryWarp(sim, m, p) });
    if (ready('sword', 'ghost.swordOn')) next.push({ cd: this.cd.sword, go: () => this.trySword(sim, m) });
    if (ready('crew', 'ghost.crewOn')) next.push({ cd: this.cd.crew, go: () => this.tryCrew(sim, m) });
    if (this.raging && ready('cannon', 'ghost.cannonOn')) next.push({ cd: this.cd.cannon, go: () => this.tryCannon(sim, m) });
    // The one that has waited longest first; one that can't be used now lets the next have it.
    return next.sort((x, y) => x.cd - y.cd).some((c) => c.go()) || hiding;
  }

  /** His own swing for a move; none while he is hidden among his look-alikes (nothing at all goes out on him then). */
  private anim(sim: Sim, m: Monster, name: string, duration: number): void {
    if (!m.veiled) sim.anim(m.id, name, { duration, fallback: 'attack' });
  }

  /** A big move is out until `until` (its last warning lands); the gap is counted from then. */
  private big(until: number): void {
    this.bigUntil = Math.max(this.bigUntil, until);
  }

  private castFog(sim: Sim, m: Monster): void {
    const r = arenaRadius(sim.zone);
    const hide = mv('ghost.hideOn') >= 1;
    const drainOn = mv('ghost.drainOn') >= 1;
    // Hide-and-seek: the drain takes the whole arena, so there is no line round him (it would show where he is).
    const drain = drainOn && !hide ? mv('ghost.drainDist') : 0;
    // The fog closes in over this long (its warning).
    const fogIn = mv('ghost.fogIn');
    this.fog = {
      id: sim.nextHazardId(), k: 'fog', x: m.area.x, z: m.area.z, r: mv('ghost.fogSight'), start: sim.time, hit: sim.time + fogIn,
      end: sim.time + fogIn + (hide ? HOLD : mv('ghost.fogSec')), dark: mv('ghost.fogDark') / 100, edge: mv('ghost.fogEdge'),
      ...(drain ? { dr: drain, bx: m.x, bz: m.z } : {}),
    };
    this.splitDone = false;
    this.drainAt = 0;
    sim.fx('sprite', 'fx_mist', m.x, m.z, Math.max(4, r * 0.6), 1.2);
    sim.sfx('ghost_fog', m.x, m.z);
    sim.text(m.x, m.topY + 0.6, m.z, 'หมอกผีปกคลุม!', 'crit', 1.1);
    if (hide) this.startSeek(sim, m, this.fog.hit);
    // No look-alikes could be made: the timed fog after all.
    if (hide && !this.doubles.length) this.fog.end = this.fog.hit + mv('ghost.fogSec');
    this.publish(sim);
    if (this.doubles.length) {
      sim.log(drainOn ? 'หมอกผีปกคลุมลาน! กัปตันซ่อนตัวปนกับตัวปลอม เดินเข้าวงของตัวจริง (ผิดตัวระเบิด) ระหว่างหมอกทุกคนโดนดูดวิญญาณ'
        : 'หมอกผีปกคลุมลาน! กัปตันซ่อนตัวปนกับตัวปลอม เดินเข้าวงของตัวจริง (ผิดตัวระเบิด)', '#8ae8e0');
    } else sim.log(drain ? 'หมอกผีปกคลุมลาน มองเห็นแค่รอบตัว อยู่ในวงเขียวรอบกัปตัน ห่างเกินจะโดนดูดวิญญาณ' : 'หมอกผีปกคลุมลาน มองเห็นแค่รอบตัว', '#8ae8e0');
  }

  private tryWarp(sim: Sim, m: Monster, p: Player): boolean {
    if (Math.hypot(p.x - m.x, p.z - m.z) < WARP_MIN) return false;
    this.cd.warp = mv('ghost.warpCd');
    this.warpOn = p;
    this.hideT = mv('ghost.warpHide');
    m.fade = true;
    m.noHit = true;
    sim.fx('sprite', 'fx_spirit_puff', m.x, m.z, 2.6, 0.6);
    sim.anim(m.id, 'vanish', { duration: this.hideT, fallback: 'attack' });
    this.big(sim.time + this.hideT + mv('ghost.warpWindup') * m.skillMult());
    return true;
  }

  /** The ghost sword: a curse ring under every player in the arena, closing after its warning. */
  private trySword(sim: Sim, m: Monster): boolean {
    const players = this.inArena(sim, m);
    if (!players.length) return false;
    this.cd.sword = mv('ghost.swordCd');
    const warn = mv('ghost.swordWarn');
    // He plants the sword over this long before the rings open; the rings warn for both.
    const plant = mv('ghost.swordPlant');
    const r = mv('ghost.swordRadius');
    for (const p of players) this.mark(sim, 'sword', p.x, p.z, r, plant + warn);
    this.castT = plant;
    this.anim(sim, m, 'sword', plant + warn);
    if (!m.veiled) sim.fx('sprite', 'fx_spirit_puff', m.x, m.z, 2.2, 0.5);
    sim.sfx('ghost_sword', m.x, m.z);
    captainYell(sim, m, 'ghost.sword');
    sim.log('ดาบผีปักลงพื้น! ออกจากวงเขียวใต้เท้าก่อนปิด ไม่งั้นใช้ยาไม่ได้', '#7fe0d0');
    this.big(sim.time + plant + warn);
    this.publish(sim);
    return true;
  }

  /** Orders sailors his bell called to charge a player each and blow up on them. */
  private tryCrew(sim: Sim, m: Monster): boolean {
    this.crewAlive();
    // A siren in the middle of her song finishes it first.
    const free = this.crew.filter((c) => !c.ghostRush && c.ghost?.kind !== 'sing');
    const players = this.inArena(sim, m);
    if (!free.length || !players.length) return false;
    this.cd.crew = mv('ghost.crewCd');
    const n = Math.min(free.length, Math.max(1, Math.round(mv('ghost.crewCount'))));
    // The nearest to him go.
    free.sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z));
    for (let i = 0; i < n; i++) {
      const c = free[i];
      const on = players[Math.floor(Math.random() * players.length)];
      // Out of its own fade, in sight and open to hits.
      c.ghost = null;
      c.fade = false;
      c.noHit = false;
      c.windupT = 0;
      c.ghostRush = { on, left: mv('ghost.crewRun'), fuse: -1, mark: this.mark(sim, 'rush', c.x, c.z, mv('ghost.crewRadius'), 99) };
      sim.text(c.x, c.topY + 0.4, c.z, 'พุ่งระเบิด!', 'crit', 0.9);
      sim.fx('burst', c.x, 1, c.z, '#5affc0', 8, 3);
    }
    this.castT = CREW_ORDER;
    this.anim(sim, m, 'order', CREW_ORDER);
    sim.sfx('ghost_order', m.x, m.z);
    captainYell(sim, m, 'ghost.crew');
    this.big(sim.time + CREW_ORDER);
    this.publish(sim);
    return true;
  }

  /** The dead ship's guns: a ring under every player and more across the arena, green fire falling on them. */
  private tryCannon(sim: Sim, m: Monster): boolean {
    const players = this.inArena(sim, m);
    if (!players.length) return false;
    this.cd.cannon = mv('ghost.cannonCd');
    const warn = mv('ghost.cannonWarn');
    const r = mv('ghost.cannonRadius');
    const cx = m.area.x;
    const cz = m.area.z;
    const ring = arenaRadius(sim.zone);
    // Each from somewhere past the arena's edge (the dead ship's side), lobbed in.
    const from = (): { x: number; z: number } => {
      const a = Math.random() * Math.PI * 2;
      return { x: cx + Math.cos(a) * (ring + 6), z: cz + Math.sin(a) * (ring + 6) };
    };
    for (const p of players) this.mark(sim, 'ball', p.x, p.z, r, warn, from());
    const n = Math.round(mv('ghost.cannonBalls'));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * ring;
      this.mark(sim, 'ball', cx + Math.cos(a) * d, cz + Math.sin(a) * d, r, warn + (i % 3) * 0.15, from());
    }
    this.castT = 0.5;
    this.anim(sim, m, 'cannon', 0.5);
    sim.sfx('ghost_cannon', m.x, m.z);
    captainYell(sim, m, 'ghost.cannon');
    this.big(sim.time + warn + 0.3);
    this.publish(sim);
    return true;
  }

  private crewAlive(): number {
    this.crew = this.crew.filter((c) => c.alive);
    return this.crew.length;
  }

  /**
   * The bell: ghost sirens (or, switched off, ghost sailors) rise around him, never more alive at once than the card says.
   * Hidden among his look-alikes, they rise anywhere in the arena, never round him.
   */
  private ringBell(sim: Sim, m: Monster): void {
    sim.sfx('boss_slam', m.x, m.z);
    sim.text(m.x, m.topY + 0.6, m.z, 'ระฆังเรือผีดังกังวาน!', 'crit', 1.1);
    const room = Math.max(0, Math.round(mv('ghost.bellMax')) - this.crewAlive());
    const n = Math.min(room, Math.round(mv('ghost.bellCount')));
    const kind = mv('ghost.sirenOn') >= 1 ? 'ghost_siren' : 'ghost_sailor';
    const ring = arenaRadius(sim.zone) * 0.8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = m.veiled ? Math.sqrt(Math.random()) * ring : 3;
      const o = m.veiled ? m.area : m;
      const s = sim.spawnSummon(kind, o.x + Math.cos(a) * d, o.z + Math.sin(a) * d);
      if (!s) continue;
      sim.terrain.resolve(s);
      sim.fx('sprite', 'fx_spirit_puff', s.x, s.z, 1.6, 0.5);
      if (m.target?.alive) s.taunt(m.target);
      this.crew.push(s);
    }
  }

  /** Back behind his target (where they face away from), with the slash's warning circle. */
  private reappear(sim: Sim, m: Monster): void {
    const p = this.warpOn?.alive && !sim.shielded(this.warpOn) ? this.warpOn : m.target;
    if (p) {
      const fl = Math.hypot(p.faceX, p.faceZ) || 1;
      m.x = p.x - (p.faceX / fl) * WARP_BEHIND;
      m.z = p.z - (p.faceZ / fl) * WARP_BEHIND;
      sim.terrain.resolve(m);
      m.face(p.x - m.x, p.z - m.z);
    }
    this.unhide(m);
    sim.fx('sprite', 'fx_spirit_puff', m.x, m.z, 2.6, 0.6);
    this.slashT = mv('ghost.warpWindup') * m.skillMult();
    sim.fx('telegraph', m.x, m.z, mv('ghost.warpRadius'), this.slashT);
    sim.anim(m.id, 'slash', { duration: this.slashT, fallback: 'attack' });
  }

  /** The slash after a warp: everyone around him. */
  private slash(sim: Sim, m: Monster): void {
    const r = mv('ghost.warpRadius');
    sim.fx('ring', m.x, m.z, r, '#7fe0d0', 0.35);
    sim.fx('slash', m.x, m.z, Math.atan2(m.faceZ, m.faceX), Math.PI * 2, r + 0.4, '#7fe0d0');
    for (const p of sim.players) {
      if (p.alive && !sim.shielded(p) && Math.hypot(p.x - m.x, p.z - m.z) <= r + p.radius) {
        sim.hitPlayer(m, p, mv('ghost.warpMult'), { kb: 4, fromX: m.x, fromZ: m.z });
      }
    }
    this.warpOn = null;
  }
}
