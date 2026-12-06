// Draws the boss ground attacks the server lists in its snapshots. Everything is worked out from the
// hazard's own numbers and the server's clock, so every player sees the same thing at the same time.
import * as THREE from 'three';
import { assetSources, fxSheets, fxTex, sheets } from './assets';
import type { ShellHazard } from '../shared/sim/cannonCrab';
import { ROCK_HEAVE, type BoulderHazard } from '../shared/sim/forestBear';
import type { CurseHazard } from '../shared/sim/graveMoves';
import { SWING_HEIGHT, type AimHazard, type BarrelHazard, type BroadsideHazard, type CutlassHazard, type SwingHazard } from '../shared/sim/captainMoves';
import type { FogHazard, GhostMarkHazard } from '../shared/sim/ghostCaptain';
import type { InkHazard, SuctionHazard, SweepHazard } from '../shared/sim/kraken';
import { imgUrl } from './img';
import { bossFxOn } from './bossFx';
import { cloneShared } from './texShare';
import type { GraspHazard, HexHazard, PoolHazard, VialHazard } from '../shared/sim/bogWitch';
import { beamAngleAt, ringRadiusAt, type BeamsHazard, type BlastHazard, type Hazard, type MeteorHazard, type RingHazard } from '../shared/sim/volcanoHeart';

const WARN = '#ff3a2a';
const SAFE = '#6affa0';
// Red is where it hurts, green is where it doesn't. FIRE is only the falling rock itself.
const FIRE = '#ffb03a';
const HURT = '#ff2a1a';
const Y = 0.08;

const flat = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);

function mat(color: string, opacity: number, map: THREE.Texture | null = null, additive = false): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color, opacity, map, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** A flat circle, radius 1, from the same pixel-art textures as the other warnings. */
const decal = (m: THREE.MeshBasicMaterial) => new THREE.Mesh(flat(new THREE.PlaneGeometry(2, 2)), m);

/** A piece of a ring on the ground. World angles run the other way round from the flattened geometry's. */
function arc(inner: number, outer: number, from: number, length: number): THREE.BufferGeometry {
  return flat(new THREE.RingGeometry(Math.max(0.01, inner), outer, 48, 1, -(from + length), length));
}

interface View {
  group: THREE.Group;
  /** `outer`: for a wave, how far out its gaps still matter. */
  update(t: number, outer?: number): void;
  /** The server's latest copy of the hazard, for those that move (the witch's vials and curses follow players). */
  sync?(h: Hazard): void;
}

/** Glides a group toward where the server last put its hazard, so snapshot steps don't show. */
function follower(group: THREE.Group): { sync(h: Hazard): void; step(): void } {
  let tx = group.position.x;
  let tz = group.position.z;
  return {
    sync(h) {
      tx = h.x;
      tz = h.z;
    },
    step() {
      group.position.x += (tx - group.position.x) * 0.35;
      group.position.z += (tz - group.position.z) * 0.35;
    },
  };
}

// ---- The Volcano Heart's painted effects (owner 2026-11-21, sheet boss_heart: rows falling rock, impact, fire wave,
// fire beam, blast; the impact and blast are played by the server's effect events). Off (fxLayer.bossFx) = the old look.
const HEART_COLS = 6;
const HEART_ROWS = 5;
const HEART_ROCK = 0;
const HEART_WAVE = 2;
const HEART_BEAM = 3;
/** Most flame pieces one wave draws (a wave near the arena's edge would want dozens). */
const WAVE_PIECES = 40;
/** Flame pieces about this far apart along a wave. */
const WAVE_STEP = 1.5;

/** Its own copy of the heart's sheet (so it can show its own frame), or null when the art is off or missing. */
function heartTex(): THREE.Texture | null {
  const base = fxSheets.boss_heart;
  if (!base || !bossFxOn()) return null;
  // The same GPU picture with its own frame (texShare.ts: a plain clone sends the whole sheet to the GPU again).
  const tex = cloneShared(base);
  tex.userData.ownFrame = true;
  return tex;
}

function heartFrame(tex: THREE.Texture, row: number, frame: number): void {
  tex.repeat.set(1 / HEART_COLS, 1 / HEART_ROWS);
  tex.offset.set((Math.floor(frame) % HEART_COLS) / HEART_COLS, 1 - (row + 1) / HEART_ROWS);
}

function meteorView(h: MeteorHazard): View {
  const group = new THREE.Group();
  const edge = decal(mat(WARN, 0.75, fxTex.edge));
  const fill = decal(mat(WARN, 0.3, fxTex.disc));
  const paper = heartTex();
  // A burning paper rock, or (art off) the old glow.
  const rock = paper
    ? new THREE.Sprite(new THREE.SpriteMaterial({ map: paper, transparent: true, alphaTest: 0.3, depthWrite: false }))
    : new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTex.glow, color: FIRE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  rock.scale.setScalar(paper ? 2.6 : 1.6);
  group.add(edge, fill, rock);
  group.position.set(h.x, Y, h.z);
  edge.scale.setScalar(h.r);
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / (h.hit - h.start)));
      fill.scale.setScalar(h.r * Math.max(0.01, k));
      rock.position.set(0, (1 - k) * 12 + (paper ? 1.1 : 0.5), 0);
      // Its flames grow as it falls (frame 1 → 6).
      if (paper) heartFrame(paper, HEART_ROCK, k * (HEART_COLS - 0.01));
    },
  };
}

function ringView(h: RingHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  // Green wedges show the gaps, only over the ground this wave reaches next: from its own front out
  // to the front of the wave ahead. So at any spot, green means safe from the next wave to arrive.
  const safe = new THREE.Mesh(new THREE.BufferGeometry(), mat(SAFE, 0.2));
  const wave = new THREE.Mesh(new THREE.BufferGeometry(), mat(HURT, 0.85));
  group.add(safe, wave);
  const walls = (Math.PI * 2) / h.gaps.length - h.gapArc;
  // A wall of paper flames standing along the wave, two frames apart so it flickers.
  const paperA = heartTex();
  const paperB = paperA && heartTex();
  const flames: THREE.Sprite[] = [];
  if (paperA && paperB) {
    const ma = new THREE.SpriteMaterial({ map: paperA, transparent: true, alphaTest: 0.3, depthWrite: false });
    const mb = new THREE.SpriteMaterial({ map: paperB, transparent: true, alphaTest: 0.3, depthWrite: false });
    for (let i = 0; i < WAVE_PIECES; i++) {
      const s = new THREE.Sprite(i % 2 ? mb : ma);
      s.visible = false;
      flames.push(s);
      group.add(s);
    }
    // The band under them stays (it is what hurts), dimmer.
    (wave.material as THREE.MeshBasicMaterial).opacity = 0.45;
  }
  const inWall = (a: number): boolean => h.gaps.some((g) => {
    const d = ((a - (g + h.gapArc / 2)) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return d <= walls;
  });
  const rebuild = (mesh: THREE.Mesh, geos: THREE.BufferGeometry[]) => {
    mesh.geometry.dispose();
    mesh.geometry = merge(geos);
    for (const geo of geos) geo.dispose();
  };
  return {
    group,
    update(t, outer = h.maxR) {
      const rr = ringRadiusAt(h, t);
      const inner = Math.max(0.2, rr);
      safe.visible = outer > inner;
      if (safe.visible) rebuild(safe, h.gaps.map((g) => arc(inner, outer, g - h.gapArc / 2, h.gapArc)));
      wave.visible = t >= h.hit && rr > 0;
      // The band keeps its width as it grows, so its shape is rebuilt.
      if (wave.visible) rebuild(wave, h.gaps.map((g) => arc(rr - h.width / 2, rr + h.width / 2, g + h.gapArc / 2, walls)));
      if (!flames.length) return;
      const f = t * 12;
      heartFrame(paperA!, HEART_WAVE, f);
      heartFrame(paperB!, HEART_WAVE, f + 3);
      const n = wave.visible ? Math.min(WAVE_PIECES, Math.max(6, Math.round((Math.PI * 2 * rr) / WAVE_STEP))) : 0;
      const size = h.width * 1.9;
      flames.forEach((s, i) => {
        const a = (i / n) * Math.PI * 2;
        s.visible = i < n && inWall(a);
        if (!s.visible) return;
        s.position.set(Math.cos(a) * rr, size * 0.42, Math.sin(a) * rr);
        s.scale.set(size, size, 1);
      });
    },
  };
}

/** Joins indexed pieces into one geometry. */
function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (const g of geos) {
    const start = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    for (const i of g.getIndex()!.array) index.push(i + start);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(index);
  return out;
}

function beamsView(h: BeamsHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y + 0.01, h.z);
  const warn = mat(WARN, 0.35);
  const paper = heartTex();
  // With the paper beam on top, the red band under it (what hurts) is dimmer.
  const live = mat(HURT, paper ? 0.4 : 0.8);
  const meshes: THREE.Mesh[] = [];
  const fire: THREE.Mesh[] = [];
  const fireMat = paper && new THREE.MeshBasicMaterial({ map: paper, transparent: true, alphaTest: 0.2, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < h.n; i++) {
    const geo = new THREE.PlaneGeometry(h.len, h.width);
    geo.translate(h.len / 2, 0, 0);
    const mesh = new THREE.Mesh(flat(geo), warn);
    meshes.push(mesh);
    group.add(mesh);
    if (fireMat) {
      // The painted beam: the flame strip fills about the middle half of its cell, so the plane is wider than the band.
      const g2 = new THREE.PlaneGeometry(h.len, h.width * 2.2);
      g2.translate(h.len / 2, 0, 0);
      const m2 = new THREE.Mesh(flat(g2), fireMat);
      m2.position.y = 0.02;
      m2.visible = false;
      fire.push(m2);
      group.add(m2);
    }
  }
  return {
    group,
    update(t) {
      const on = t >= h.hit;
      meshes.forEach((mesh, i) => {
        mesh.material = on ? live : warn;
        mesh.rotation.y = -beamAngleAt(h, i, t);
        if (fire[i]) {
          fire[i].visible = on;
          fire[i].rotation.y = mesh.rotation.y;
        }
      });
      if (paper && on) heartFrame(paper, HEART_BEAM, t * 12);
      if (!on) warn.opacity = 0.2 + 0.3 * Math.min(1, (t - h.start) / (h.hit - h.start));
    },
  };
}

function blastView(h: BlastHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const edge = decal(mat(WARN, 0.8, fxTex.edge));
  edge.scale.setScalar(h.r);
  const fill = decal(mat(WARN, 0.34, fxTex.disc));
  group.add(edge, fill);
  const spots = h.safe.map((s) => {
    // Drawn over the red and over each other's edges, so a safe circle can't be missed.
    const m = mat(SAFE, 0.55, fxTex.disc);
    const spot = decal(m);
    spot.position.set(s.x - h.x, 0.02, s.z - h.z);
    spot.scale.setScalar(h.safeR);
    spot.renderOrder = 2;
    const rim = decal(mat(SAFE, 0.95, fxTex.edge));
    rim.position.set(s.x - h.x, 0.03, s.z - h.z);
    rim.scale.setScalar(h.safeR);
    rim.renderOrder = 3;
    group.add(spot, rim);
    return m;
  });
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / (h.hit - h.start)));
      fill.scale.setScalar(h.r * Math.max(0.01, k));
      for (const m of spots) m.opacity = 0.4 + 0.25 * Math.sin(t * 9);
    },
  };
}

// ---- The Bog Witch's spells (shared/sim/bogWitch.ts). Red still means "this will hurt"; the curse is violet.
const HEX_COLOR = '#9a7aff';

/** A standing picture (mud hand, sigil, vial) from the witch's effect sheet, its feet at the origin. */
function witchSprite(key: string, height: number, bottom = true): THREE.Sprite {
  const sheet = sheets[key];
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sheet.texture, transparent: true, depthWrite: false }));
  if (bottom) s.center.set(0.5, 0);
  s.scale.set(height * sheet.cellAspect, height, 1);
  return s;
}

/** A picture lying flat on the ground, radius r (the pool, the curse circle). */
function witchDecal(key: string, r: number, opacity: number): THREE.Mesh {
  const d = decal(mat('#ffffff', opacity, sheets[key].texture));
  d.scale.setScalar(r);
  return d;
}

/** Warning circle that fills up until it lands, like the meteor's. */
function landing(group: THREE.Group, r: number, color: string): (k: number) => void {
  const edge = decal(mat(color, 0.75, fxTex.edge));
  const fill = decal(mat(color, 0.3, fxTex.disc));
  edge.scale.setScalar(r);
  group.add(edge, fill);
  return (k) => fill.scale.setScalar(r * Math.max(0.01, Math.min(1, k)));
}

function vialView(h: VialHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const fill = landing(group, h.r, WARN);
  const vial = witchSprite('fx_witch_vial', 0.9, false);
  group.add(vial);
  const follow = follower(group);
  return {
    group,
    sync: follow.sync,
    update(t) {
      follow.step();
      const k = Math.min(1, Math.max(0, (t - h.start) / (h.hit - h.start)));
      fill(k);
      // Flies in an arc from where she stood to whoever it is after, spinning.
      const gx = group.position.x;
      const gz = group.position.z;
      vial.position.set((h.fromX - gx) * (1 - k), 1.2 + Math.sin(Math.PI * k) * 3, (h.fromZ - gz) * (1 - k));
      vial.material.rotation = t * 9;
    },
  };
}

function poolView(h: PoolHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const pool = witchDecal('fx_witch_pool', h.r, 0.9);
  const rim = decal(mat(HURT, 0.45, fxTex.edge));
  rim.scale.setScalar(h.r);
  group.add(pool, rim);
  const mats = [pool.material as THREE.MeshBasicMaterial, rim.material as THREE.MeshBasicMaterial];
  const full = mats.map((m) => m.opacity);
  return {
    group,
    update(t) {
      // Grows in fast, fades out over its last half second.
      const grow = Math.min(1, (t - h.start) / 0.25);
      pool.scale.setScalar(h.r * Math.max(0.05, grow));
      const fade = Math.min(1, Math.max(0, (h.end - t) / 0.5));
      mats.forEach((m, i) => (m.opacity = full[i] * fade));
    },
  };
}

function graspView(h: GraspHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const fill = landing(group, h.r, WARN);
  const hand = witchSprite('fx_witch_hand', 2.4);
  hand.visible = false;
  group.add(hand);
  return {
    group,
    update(t) {
      fill((t - h.start) / (h.hit - h.start));
      hand.visible = t >= h.hit;
      if (!hand.visible) return;
      // Bursts up, holds, then sinks back into the mud.
      const k = (t - h.hit) / (h.end - h.hit);
      const up = Math.min(1, k / 0.2) * Math.min(1, (1 - k) / 0.3);
      hand.position.y = -2.4 * (1 - Math.max(0, up));
      // Sways from the wrist while it holds on.
      hand.material.rotation = Math.sin(t * 7) * 0.14 * Math.max(0, up);
    },
  };
}

function hexView(h: HexHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const circle = witchDecal('fx_witch_circle', h.r, 0.95);
  const fill = landing(group, h.r, HEX_COLOR);
  const sigil = witchSprite('fx_witch_sigil', 1.1, false);
  // Flashes white over the circle once it stops: the moment to dash out.
  const flash = decal(mat('#ffffff', 0, fxTex.disc, true));
  flash.scale.setScalar(h.r);
  group.add(circle, sigil, flash);
  const follow = follower(group);
  let lock = h.lock;
  return {
    group,
    sync(x) {
      follow.sync(x);
      if (x.k === 'hex') lock = x.lock;
    },
    update(t) {
      // Follows its player until it locks, then stays put.
      if (t < lock) follow.step();
      fill((t - h.start) / (lock - h.start));
      circle.rotation.y = t * (t < lock ? 0.8 : 4);
      sigil.position.set(0, 3 + Math.sin(t * 5) * 0.15, 0);
      sigil.material.opacity = 0.6 + 0.4 * Math.sin(t * 12);
      (flash.material as THREE.MeshBasicMaterial).opacity = t >= lock ? 0.25 + 0.35 * (Math.sin(t * 40) > 0 ? 1 : 0) : 0;
    },
  };
}

// ---- The Giant Cannon Crab's cannonballs (shared/sim/cannonCrab.ts): a warning ring on the ground, a ball in an arc.

/** Its paper picture (fx_cannonball, fx_warn_ring) once cut, else null (the plain warning and a dark glow instead). */
const paperFx = (key: string): THREE.Texture | null => (assetSources[key] === 'file' ? sheets[key]?.texture ?? null : null);

/** A barrage ball (ShellHazard.up): the share of its flight spent going up out of the crab, and how high it goes. */
const SKY_UP = 0.35;
const SKY_TOP = 16;

function shellView(h: ShellHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const ringTex = paperFx('fx_warn_ring');
  const fill = landing(group, h.r, WARN);
  if (ringTex) {
    const ring = decal(mat('#ffffff', 0.9, ringTex));
    ring.scale.setScalar(h.r);
    ring.position.y = 0.01;
    group.add(ring);
  }
  const ballTex = paperFx('fx_cannonball');
  const ball = new THREE.Sprite(new THREE.SpriteMaterial(ballTex
    ? { map: ballTex, transparent: true, depthWrite: false }
    : { map: fxTex.glow, color: '#3a3430', transparent: true, depthWrite: false }));
  ball.scale.setScalar(ballTex ? 1.1 : 1.4);
  group.add(ball);
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / (h.hit - h.start)));
      fill(k);
      ball.visible = t < h.hit;
      if (h.up) {
        // A barrage ball: shot straight up out of the crab into the sky, then dropping straight down onto its circle.
        if (k < SKY_UP) {
          const u = k / SKY_UP;
          ball.position.set(h.fromX - h.x, 1.5 + (1 - (1 - u) * (1 - u)) * SKY_TOP, h.fromZ - h.z);
        } else {
          const u = (k - SKY_UP) / (1 - SKY_UP);
          ball.position.set(0, 0.4 + (1 - u * u) * SKY_TOP, 0);
        }
      } else {
        // Fired up from the crab (or a gunboat), falling onto the circle.
        ball.position.set((h.fromX - h.x) * (1 - k), 1 + Math.sin(Math.PI * k) * 7 * (1 - k * 0.6), (h.fromZ - h.z) * (1 - k));
      }
      ball.material.rotation = t * 6;
    },
  };
}

/** How high over its head the bear holds what it is about to throw, and how much higher the throw arcs. */
const HELD_UP = 3.4;
const LOB = 3.5;

/** The Forest Bear's rock or log (sim/forestBear.ts): held up while it heaves, then lobbed onto the red circle. */
function boulderView(h: BoulderHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const fill = landing(group, h.r, WARN);
  const thing = witchSprite(h.log ? 'stump' : 'rock_1', h.log ? 1.5 : 1.3, false);
  group.add(thing);
  return {
    group,
    update(t) {
      const total = Math.max(0.01, h.hit - h.start);
      fill(Math.min(1, Math.max(0, (t - h.start) / total)));
      const heave = Math.min(ROCK_HEAVE, total * 0.6);
      const u = Math.min(1, Math.max(0, (t - h.start - heave) / Math.max(0.01, total - heave)));
      // Up off the ground into its paws, then the flight down.
      const lift = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, heave)));
      const y = u > 0 ? HELD_UP + (0.5 - HELD_UP) * u + Math.sin(Math.PI * u) * LOB : 0.5 + (HELD_UP - 0.5) * lift;
      thing.position.set((h.fromX - h.x) * (1 - u), y, (h.fromZ - h.z) * (1 - u));
      thing.material.rotation = u * 9;
      thing.visible = t < h.hit;
    },
  };
}

/** The Ghost Ship Graveyard: a ghost monkey's curse ring (paper fx_curse_ring, or a teal disc), fading out at its end. */
function curseView(h: CurseHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const tex = paperFx('fx_curse_ring');
  const ring = decal(mat(tex ? '#ffffff' : '#5ad8c0', tex ? 0.9 : 0.35, tex ?? fxTex.disc));
  const rim = decal(mat('#5ad8c0', 0.5, fxTex.edge));
  rim.scale.setScalar(h.r);
  group.add(ring, rim);
  const mats = [ring.material as THREE.MeshBasicMaterial, rim.material as THREE.MeshBasicMaterial];
  const full = mats.map((m) => m.opacity);
  return {
    group,
    update(t) {
      const grow = Math.min(1, (t - h.start) / 0.25);
      ring.scale.setScalar(h.r * Math.max(0.05, grow));
      ring.rotation.y = t * 0.6;
      const fade = Math.min(1, Math.max(0, (h.end - t) / 0.5));
      mats.forEach((m, i) => (m.opacity = full[i] * fade));
    },
  };
}

/** Where the fog's clear circle is: this browser's own player (HazardViews.update sets it). */
const fogCentre = { x: 0, z: 0 };
/** How far out the fog reaches past the clear circle (past any arena). */
const FOG_OUTER = 90;

/** Drawn over the fog (it covers everything else), so a warning out in the fog is still seen. */
const OVER_FOG = 950;
/** The old fog's darkness and soft edge, for a fog cast before those were sent. */
const FOG_OLD = { dark: 0.88, edge: 1.6 };
/** Thin rings making the soft edge of the clear circle. */
const FOG_STEPS = 10;
const GHOST_GREEN = '#5affc0';

/** Draws a mesh over the whole scene, above the fog when `order` says so. */
function onTop<T extends THREE.Mesh | THREE.Sprite>(o: T, order: number): T {
  (o.material as THREE.Material).depthTest = false;
  o.renderOrder = order;
  return o;
}

/**
 * The Ghost Captain's fog: dark mist over everything but a circle around this browser's own player, drawn over the
 * whole scene (no depth test), closing in until `hit` and lifting over its last half second. How dark it is and how wide
 * its soft edge come with it (/admin); the soul drain's line round the captain is drawn over it.
 */
function fogView(h: FogHazard): View {
  const group = new THREE.Group();
  const dark = Math.min(1, Math.max(0, h.dark ?? FOG_OLD.dark));
  const edge = Math.max(0, h.edge ?? FOG_OLD.edge);
  const fog = new THREE.Group();
  fog.position.y = 0.2;
  group.add(fog);
  const mats: { m: THREE.MeshBasicMaterial; full: number }[] = [];
  const ring = (inner: number, outer: number, opacity: number) => {
    const o = onTop(new THREE.Mesh(arc(inner, outer, 0, Math.PI * 2), mat('#05090c', opacity)), 900);
    mats.push({ m: o.material as THREE.MeshBasicMaterial, full: opacity });
    fog.add(o);
  };
  // The soft edge: from clear to the full darkness, smoothly.
  const steps = edge > 0 ? FOG_STEPS : 0;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps;
    ring(h.r + (edge * i) / steps, h.r + (edge * (i + 1)) / steps, dark * u * u * (3 - 2 * u));
  }
  ring(h.r + edge, FOG_OUTER, dark);
  // The soul drain's line: stay inside it (round the captain) or lose HP.
  let drain: THREE.Mesh | null = null;
  if (h.dr) {
    drain = onTop(new THREE.Mesh(arc(h.dr - 0.15, h.dr + 0.15, 0, Math.PI * 2), mat(GHOST_GREEN, 0.7, null, true)), OVER_FOG);
    drain.position.y = 0.25;
    group.add(drain);
  }
  let bx = h.bx ?? h.x;
  let bz = h.bz ?? h.z;
  return {
    group,
    sync(x) {
      h = x as FogHazard;
    },
    update(t) {
      fog.position.x = fogCentre.x;
      fog.position.z = fogCentre.z;
      const k = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, h.hit - h.start))) * Math.min(1, Math.max(0, (h.end - t) / 0.5));
      for (const { m, full } of mats) m.opacity = full * k;
      if (drain) {
        bx += ((h.bx ?? h.x) - bx) * 0.35;
        bz += ((h.bz ?? h.z) - bz) * 0.35;
        drain.position.x = bx;
        drain.position.z = bz;
        (drain.material as THREE.MeshBasicMaterial).opacity = (0.45 + 0.3 * Math.sin(t * 5)) * k;
      }
    },
  };
}

/**
 * The Ghost Captain's other warnings (sim/ghostCaptain.ts), all drawn over his fog: a curse ring under a player (his sword), a
 * green fireball lobbed onto its ring (his cannon), the ring round a charging sailor, a shade's or sailor's blast ring, and the
 * rings round his look-alikes in his hide-and-seek fog (a look-alike's turns into a blast ring once stepped in).
 */
function gmarkView(h0: GhostMarkHazard): View {
  let h = h0;
  const group = new THREE.Group();
  group.position.set(h.x, Y + 0.02, h.z);
  const rim = onTop(decal(mat(GHOST_GREEN, 0.85, fxTex.edge)), OVER_FOG);
  const fill = onTop(decal(mat(GHOST_GREEN, 0.32, fxTex.disc)), OVER_FOG);
  group.add(rim, fill);
  const curseTex = paperFx('fx_curse_ring');
  const curse = onTop(decal(mat(curseTex ? '#ffffff' : GHOST_GREEN, curseTex ? 0.85 : 0.25, curseTex ?? fxTex.disc)), OVER_FOG + 1);
  group.add(curse);
  const ball = onTop(new THREE.Sprite(new THREE.SpriteMaterial({ map: fxTex.glow, color: GHOST_GREEN, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), OVER_FOG + 2);
  ball.scale.setScalar(1.8);
  group.add(ball);
  const rimMat = rim.material as THREE.MeshBasicMaterial;
  const fillMat = fill.material as THREE.MeshBasicMaterial;
  const curseMat = curse.material as THREE.MeshBasicMaterial;
  const curseFull = curseMat.opacity;
  const follow = follower(group);
  return {
    group,
    sync(x) {
      h = x as GhostMarkHazard;
      follow.sync(h);
    },
    update(t) {
      follow.step();
      const blast = h.kind === 'blast';
      const color = blast ? WARN : GHOST_GREEN;
      rimMat.color.set(color);
      fillMat.color.set(color);
      rim.scale.setScalar(h.r);
      const k = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, h.hit - h.start)));
      const landed = t >= h.hit;
      const fade = landed ? Math.max(0, 1 - (t - h.hit) / Math.max(0.01, h.end - h.hit)) : 1;
      if (h.kind === 'rush') {
        // A charging sailor: its blast ring pulses round it as it comes; nothing fills yet.
        fill.visible = false;
        rimMat.opacity = 0.55 + 0.35 * Math.sin(t * 9);
      } else if (h.kind === 'pick') {
        // A ring round one of his look-alikes in his hide-and-seek fog: all alike, a slow glow until someone steps in.
        fill.visible = true;
        fill.scale.setScalar(h.r);
        fillMat.opacity = 0.16 + 0.08 * Math.sin(t * 2.5);
        rimMat.opacity = 0.7 + 0.2 * Math.sin(t * 2.5);
      } else {
        fill.visible = true;
        fill.scale.setScalar(h.r * (landed ? 1 : Math.max(0.01, k)));
        fillMat.opacity = (landed ? 0.6 : 0.32) * fade;
        rimMat.opacity = (blast && !landed && Math.sin(t * 30) > 0 ? 1 : 0.85) * fade;
      }
      curse.visible = h.kind === 'sword';
      if (curse.visible) {
        curse.scale.setScalar(h.r * Math.min(1, (t - h.start) / 0.25 + 0.05));
        curse.rotation.y = t * 1.2;
        curseMat.opacity = curseFull * fade;
      }
      ball.visible = h.kind === 'ball' && !landed && h.fromX !== undefined;
      if (ball.visible) {
        // Lobbed in high from the dead ship's side, landing on its ring as it fills.
        const gx = group.position.x;
        const gz = group.position.z;
        ball.position.set(((h.fromX ?? gx) - gx) * (1 - k), 0.6 + Math.sin(Math.PI * k) * 9 * (1 - k * 0.5), ((h.fromZ ?? gz) - gz) * (1 - k));
        ball.material.rotation = t * 5;
      }
    },
  };
}

/** This browser's own player id (HazardViews.update sets it): the kraken's ink covers only its victim's screen. */
let myId = -1;

/**
 * The kraken's ink on this browser's own screen (sim/kraken.ts): ink blots over the page (not the world), splashing in at once and
 * running off over its last second. Someone else's ink draws nothing here.
 */
function inkView(h: InkHazard): View {
  const group = new THREE.Group();
  if (h.pid !== myId || typeof document === 'undefined') return { group, update() {} };
  const el = document.createElement('div');
  el.className = 'kraken-ink';
  el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;overflow:hidden;';
  const src = imgUrl('assets/sprites/paper/fx/fx_ink_splat.png');
  // A few big blots over the middle of the screen, with gaps between them to peek through.
  const BLOTS: [number, number, number, number][] = [[50, 48, 62, 0], [22, 30, 46, 40], [78, 34, 44, 160], [30, 74, 50, 260], [74, 72, 48, 90], [52, 18, 36, 200]];
  for (const [x, y, w, rot] of BLOTS) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.draggable = false;
    img.style.cssText = `position:absolute;left:${x}%;top:${y}%;width:${w}vmin;transform:translate(-50%,-50%) rotate(${rot}deg);opacity:0.92;`;
    el.appendChild(img);
  }
  document.body.appendChild(el);
  // Removed with the group (disposeGroup runs on every view that goes).
  group.userData.dom = el;
  return {
    group,
    update(t) {
      el.style.opacity = String(Math.min(1, Math.max(0, h.end - t)));
    },
  };
}

/**
 * The kraken's water pulling (sim/kraken.ts): rings running out across the floor to its shore while the whirlpool drags everyone
 * out (`out`), or closing in on the arm that holds a grabbed player (`pid`); faint while it warns, strong while it pulls.
 */
function suctionView(h: SuctionHazard): View {
  const R = h.pid !== undefined ? 2.5 : h.r;
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const mats: THREE.MeshBasicMaterial[] = [];
  const rings: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const m = mat('#8ae0f0', 0.5);
    mats.push(m);
    const ring = new THREE.Mesh(arc(0.92, 1, 0, Math.PI * 2), m);
    rings.push(ring);
    group.add(ring);
  }
  return {
    group,
    update(t) {
      const on = t >= h.hit;
      const fade = Math.min(1, Math.max(0, (h.end - t) / 0.4)) * Math.min(1, Math.max(0, (t - h.start) / 0.3));
      rings.forEach((ring, i) => {
        // Each ring runs in to the middle (or out to the shore), over and over.
        const run = (((t - h.start) * (on ? 0.6 : 0.25)) + i / rings.length) % 1;
        const k = h.out ? run : 1 - run;
        ring.scale.setScalar(Math.max(0.5, R * k));
        mats[i].opacity = (on ? 0.55 : 0.22) * fade * Math.min(1, k * 2);
      });
    },
  };
}

/** A fan that is about to be struck (the kraken's giant arm from its corner, the bear's claws): it fills red until it hits, then flashes. */
function sweepView(h: SweepHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const base = mat(WARN, 0.18);
  const fill = mat(HURT, 0.35);
  const from = h.angle - h.arc / 2;
  group.add(new THREE.Mesh(arc(0.01, h.r, from, h.arc), base));
  const grow = new THREE.Mesh(arc(0.01, 1, from, h.arc), fill);
  group.add(grow);
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, h.hit - h.start)));
      grow.scale.setScalar(Math.max(0.01, h.r * k));
      const after = t >= h.hit ? Math.max(0, 1 - (t - h.hit) / Math.max(0.01, h.end - h.hit)) : 1;
      base.opacity = 0.18 * after;
      fill.opacity = (t >= h.hit ? 0.7 : 0.35) * after;
    },
  };
}

// ---- The Peg-Leg Captain's deck moves (shared/sim/captainMoves.ts).

/** The gunboats' broadside: the shelled half fills red (the other half marked safe), the balls fly in and it flashes. */
function broadsideView(h: BroadsideHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const half = Math.PI / 2;
  const base = mat(WARN, 0.2);
  const fill = mat(HURT, 0.3);
  const safe = mat(SAFE, 0.12);
  const edge = mat('#ffd0a0', 0.85);
  group.add(new THREE.Mesh(arc(0.01, h.r, h.a - half, Math.PI), base));
  const grow = new THREE.Mesh(arc(0.01, 1, h.a - half, Math.PI), fill);
  group.add(grow, new THREE.Mesh(arc(0.01, h.r, h.a + half, Math.PI), safe));
  // The line between the two halves.
  const line = new THREE.Mesh(flat(new THREE.PlaneGeometry(0.3, h.r * 2)), edge);
  line.rotation.y = -h.a;
  line.position.y = 0.01;
  group.add(line);
  const ballTex = paperFx('fx_cannonball');
  const ballMat = new THREE.SpriteMaterial(ballTex
    ? { map: ballTex, transparent: true, depthWrite: false }
    : { map: fxTex.glow, color: '#3a3430', transparent: true, depthWrite: false });
  const balls = h.balls.map(() => {
    const s = new THREE.Sprite(ballMat);
    s.scale.setScalar(ballTex ? 1 : 1.3);
    group.add(s);
    return s;
  });
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, h.hit - h.start)));
      grow.scale.setScalar(Math.max(0.01, h.r * k));
      const after = t >= h.hit ? Math.max(0, 1 - (t - h.hit) / Math.max(0.01, h.end - h.hit)) : 1;
      base.opacity = (0.16 + 0.1 * Math.abs(Math.sin(t * 7))) * after;
      fill.opacity = (t >= h.hit ? 0.65 : 0.3) * after;
      safe.opacity = 0.12 * after;
      edge.opacity = 0.85 * after;
      // The balls leave the boats late in the warning and come down together as it ends.
      const u = (k - 0.4) / 0.6;
      balls.forEach((s, i) => {
        const b = h.balls[i];
        s.visible = u > 0 && t < h.hit;
        s.position.set((b.fromX - h.x) + (b.x - b.fromX) * u, 1 + Math.sin(Math.PI * Math.max(0, u)) * 6, (b.fromZ - h.z) + (b.z - b.fromZ) * u);
      });
    },
  };
}

/** The blast circle under a rolling keg (the keg itself is a monster). */
function barrelView(h: BarrelHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const edge = decal(mat(WARN, 0.8, fxTex.edge));
  const fill = decal(mat(WARN, 0.16, fxTex.disc));
  edge.scale.setScalar(h.r);
  fill.scale.setScalar(h.r);
  group.add(edge, fill);
  const follow = follower(group);
  return {
    group,
    sync: follow.sync,
    update(t) {
      follow.step();
      (fill.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.14 * Math.abs(Math.sin(t * 9));
    },
  };
}

/** His swing: the landing circle filling up, and the rope from high over the deck to where he is on it. */
function swingView(h: SwingHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const fill = landing(group, h.r, WARN);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 6), new THREE.MeshBasicMaterial({ color: '#8a6a42' }));
  group.add(rope);
  // Hung over the middle of the way across.
  const top = new THREE.Vector3((h.fromX - h.x) / 2, 13, (h.fromZ - h.z) / 2);
  const hand = new THREE.Vector3();
  const along = new THREE.Vector3();
  const upright = new THREE.Vector3(0, 1, 0);
  return {
    group,
    update(t) {
      fill((t - h.start) / Math.max(0.01, h.hit - h.start));
      const k = Math.min(1, Math.max(0, (t - h.jump) / Math.max(0.01, h.hit - h.jump)));
      hand.set((h.fromX - h.x) * (1 - k), 3 + Math.sin(Math.PI * k) * SWING_HEIGHT, (h.fromZ - h.z) * (1 - k));
      along.subVectors(top, hand);
      rope.scale.set(1, along.length(), 1);
      rope.position.copy(hand).addScaledVector(along, 0.5);
      rope.quaternion.setFromUnitVectors(upright, along.normalize());
    },
  };
}

/** His cut all round himself: the circle fills red, then flashes as the blade goes round. */
function cutlassView(h: CutlassHazard): View {
  const group = new THREE.Group();
  group.position.set(h.x, Y, h.z);
  const edge = decal(mat(WARN, 0.8, fxTex.edge));
  edge.scale.setScalar(h.r);
  const fill = decal(mat(HURT, 0.3, fxTex.disc));
  group.add(edge, fill);
  return {
    group,
    update(t) {
      const k = Math.min(1, Math.max(0, (t - h.start) / Math.max(0.01, h.hit - h.start)));
      fill.scale.setScalar(h.r * Math.max(0.01, k));
      const after = t >= h.hit ? Math.max(0, 1 - (t - h.hit) / Math.max(0.01, h.end - h.hit)) : 1;
      (fill.material as THREE.MeshBasicMaterial).opacity = (t >= h.hit ? 0.7 : 0.3) * after;
      (edge.material as THREE.MeshBasicMaterial).opacity = 0.8 * after;
    },
  };
}

/**
 * His pistol's aim: a red line that follows its target (on the ground and at chest height), blinking white just before the
 * shot (the moment to dash), then the bullet's bright streak.
 */
function aimView(first: AimHazard): View {
  const group = new THREE.Group();
  let h = first;
  const groundMat = mat(WARN, 0.4);
  const laserMat = mat(WARN, 0.9);
  const ground = new THREE.Mesh(flat(new THREE.PlaneGeometry(1, h.w)), groundMat);
  const laser = new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 0.06), laserMat);
  const mark = decal(mat(WARN, 0.85, fxTex.edge));
  mark.scale.setScalar(0.8);
  group.add(ground, laser, mark);
  let tx = h.tx;
  let tz = h.tz;
  return {
    group,
    sync(x) {
      h = x as AimHazard;
    },
    update(t) {
      // Glides after the target between snapshots; the shot's own line jumps straight to where it went.
      const glide = h.fired ? 1 : 0.4;
      tx += (h.tx - tx) * glide;
      tz += (h.tz - tz) * glide;
      const dx = tx - h.x;
      const dz = tz - h.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      for (const [m, y] of [[ground, Y], [laser, 1.4]] as const) {
        m.position.set(h.x + dx / 2, y, h.z + dz / 2);
        m.scale.x = len;
        m.rotation.y = -Math.atan2(dz, dx);
      }
      mark.position.set(tx, Y + 0.01, tz);
      mark.visible = !h.fired;
      const blink = !h.fired && t >= h.flash && Math.sin(t * 45) > 0;
      const color = h.fired ? '#ffe9a0' : blink ? '#ffffff' : WARN;
      groundMat.color.set(color);
      laserMat.color.set(color);
      const after = h.fired ? Math.max(0, 1 - (t - h.hit) / Math.max(0.01, h.end - h.hit)) : 1;
      groundMat.opacity = (h.fired ? 0.9 : t >= h.flash ? 0.65 : 0.35) * after;
      laserMat.opacity = after;
      laser.scale.y = laser.scale.z = h.fired ? 3 : 1;
    },
  };
}

const MAKE: { [K in Hazard['k']]: (h: Extract<Hazard, { k: K }>) => View } = {
  shell: shellView, curse: curseView, fog: fogView, gmark: gmarkView, ink: inkView, suction: suctionView, sweep: sweepView,
  meteor: meteorView, ring: ringView, beams: beamsView, blast: blastView, boulder: boulderView,
  vial: vialView, pool: poolView, grasp: graspView, hex: hexView,
  broadside: broadsideView, barrel: barrelView, swing: swingView, cutlass: cutlassView, aim: aimView,
};

function disposeGroup(g: THREE.Object3D): void {
  (g.userData.dom as HTMLElement | undefined)?.remove();
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    } else if (o instanceof THREE.Sprite) o.material.dispose();
    // The Volcano Heart's own sheet copies (heartTex).
    const map = (o as THREE.Mesh | THREE.Sprite).material && ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).map;
    if (map?.userData.ownFrame && !map.userData.disposed) {
      map.userData.disposed = true;
      map.dispose();
    }
  });
}

export class HazardViews {
  private readonly views = new Map<number, View>();

  constructor(private readonly scene: THREE.Scene) {}

  /** `me`: this browser's own player (the Ghost Captain's fog clears around them). */
  update(list: readonly Hazard[], time: number, me?: { x: number; z: number; id?: number }): void {
    if (me) {
      fogCentre.x = me.x;
      fogCentre.z = me.z;
      myId = me.id ?? -1;
    }
    const seen = new Set<number>();
    // Oldest wave first: each one's gaps stop where the wave ahead of it has got to.
    const outer = new Map<number, number>();
    let ahead: RingHazard | null = null;
    for (const h of list) {
      if (h.k !== 'ring') continue;
      if (ahead) outer.set(h.id, ringRadiusAt(ahead, time));
      ahead = h;
    }
    for (const h of list) {
      seen.add(h.id);
      let v = this.views.get(h.id);
      if (!v) {
        v = (MAKE[h.k] as (x: Hazard) => View)(h);
        this.views.set(h.id, v);
        this.scene.add(v.group);
      }
      v.sync?.(h);
      v.update(time, outer.get(h.id));
    }
    for (const [id, v] of this.views) {
      if (seen.has(id)) continue;
      this.scene.remove(v.group);
      disposeGroup(v.group);
      this.views.delete(id);
    }
  }
}
