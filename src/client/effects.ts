import * as THREE from 'three';
import { circlesOn, MagicCircle, zoneAsCircle, zoneCircle } from './magicCircles';
import { assetSources, ensureFxSheet, fxSheets, fxTex, sheets, type FxSheet } from './assets';
import { SKIN_BASIC_SKILLS, SKIN_COLORS, SKIN_EFFECT, SKIN_SHOT, SKIN_THEME, type SkinTheme } from './skinFx';
import { cloneShared } from './texShare';
import type { FxApi, SkillEffect } from '../shared/sim/types';
import { loopProps, playProps } from './zoneProps';
import { playSkillExtras } from './skillExtras';
import { playLayer, ShotLayer, type FxLayerHooks, type FxLayerHost } from './fxLayer';
import type { QuarksFx } from './quarksFx';
import { currentBalance } from '../shared/balance';
import { gfxOthers, gfxParticles, gfxQuality } from './gfxPrefs';
import { playReaction } from './reactionFx';
import type { ReactionId } from '../shared/elementTuning';
import { LEVELUP_STYLE, levelUpLookOf, playLevelUp } from './levelUpFx';
import { DASH_DIST, DASH_STYLE, DASH_TIME, dashLookOf, playDash, playSlash, playWarp, SLASH_PLAIN } from './dashFx';
import { cosTune } from './cosTune';
import { bossFxOn, bossFxSpot, isBossEffect, isBossMelee, playBossExtras } from './bossFx';
import { SUM_NEAR, SUM_RIGHT } from '../shared/isoProjection';

/** The three.quarks trial's switch (fxLayer.quarks, under the extra layer's own switch), and not "off" in the player's graphics window. */
const quarksOn = (): boolean => currentBalance().fxLayer.enabled && currentBalance().fxLayer.quarks && gfxQuality() > 0;

const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Glow colour standing in for a floor-2 move picture that isn't cut yet (Effects.sprite). */
const SPRITE_GLOW: Record<string, string> = { fx_shell_guard: '#ffe9a0', fx_shock: '#ffe14a', fx_spike_burst: '#e8ecf0' };

const FRAMES = 6;
const SHEET_ROWS: Record<FxSheet, number> = {
  sword: 4, mage: 5, gun: 4, gun_ult: 3, enhance: 3,
  // Sword
  sw_blade: 4, sw_gale: 4, sw_bulwark: 4,

  // Mage
  mg_a: 6, mg_b: 6, mg_c: 6, mg_d: 3, mg_e: 4, mg_f: 4, mg_g: 5,
  // Gunslinger
  gs_skill: 6, gs_gear: 6, gs_passive: 3,
  // Bosses
  boss_bear: 3, boss_witch: 3, boss_yeti: 4, boss_heart: 5,
  // Area skills' standing layer (zoneProps.ts)
  ap_sw_a: 4, ap_sw_b: 4, ap_sw_c: 4, ap_mg_a: 4, ap_mg_b: 4, ap_mg_c: 4, ap_mg_d: 4, ap_mg_e: 4, ap_gs_a: 4,
  // Skin-themed basic attacks (skinFx.ts): one row each
  skin_pirate_slash: 1, skin_pirate_thrust: 1, skin_pirate_burst: 1, skin_dragon_fireball: 1, skin_dragon_explosion: 1,
  skin_dragon_burst: 1, skin_cyber_muzzle: 1, skin_cyber_bolt: 1, skin_cyber_impact: 1,
};

interface EffectDef {
  sheet: FxSheet;
  row: number;
  life: number;
  /** Lies flat on the ground, or faces the camera at this height. */
  height: number | 'ground';
  /** Facing the camera without turning to the effect's angle (things that rise, like the enhance burst). */
  upright?: boolean;
  /** Standing on the ground whatever its size (art drawn at the bottom of its cell: a dome, a sword stuck in the ground). */
  stand?: boolean;
  /**
   * With `stand`: how far down its cell (0 top … 1 bottom) the art's ground centre is (a ring of roots or spikes
   * drawn seen at an angle), put on the effect's spot; missing = the cell's bottom edge on the ground.
   */
  ground?: number;
  /**
   * Drawn on the ground layer whole, after the ground and before the bosses (owner 2026-11-21: a boss's skill goes
   * behind the boss, from its base). Pushing it back in depth hid its lower half under the ground instead.
   */
  under?: boolean;
  /** Multiplies the art's colours (a tinted copy of a row, e.g. the sword's dark-red Execute). */
  tint?: string;
  /** The row is drawn as one seamless loop (all 6 frames at full strength), for zones; otherwise a zone loops frames 2–5. */
  loop?: boolean;
}

/** Draw order of a boss's standing skill picture (`under`): after the ground and everything at 0, before the bosses (BOSS_ORDER). */
export const BOSS_FX_ORDER = 1;
export const BOSS_ORDER = 2;

const EFFECTS: Record<SkillEffect, EffectDef> = {
  slash: { sheet: 'sword', row: 0, life: 0.22, height: 'ground' },
  whirlwind: { sheet: 'sword', row: 1, life: 0.38, height: 'ground' },
  charge: { sheet: 'sword', row: 2, life: 0.32, height: 0.95 },
  quake: { sheet: 'sword', row: 3, life: 0.6, height: 'ground' },
  explosion: { sheet: 'mage', row: 2, life: 0.5, height: 0.9 },
  frost: { sheet: 'mage', row: 3, life: 0.6, height: 'ground' },
  crater: { sheet: 'mage', row: 4, life: 0.7, height: 'ground' },
  muzzle: { sheet: 'gun', row: 0, life: 0.14, height: 0.95 },
  impact: { sheet: 'gun', row: 3, life: 0.32, height: 0.3 },
  // Headshot (Gunslinger R): the reticle locks on over the whole aim, then a big hit on the target.
  reticle: { sheet: 'gun_ult', row: 0, life: 0.8, height: 'ground' },
  headshot_hit: { sheet: 'gun_ult', row: 2, life: 0.42, height: 0.95 },
  // Blacksmith result over the player's head, seen by everyone nearby (row 0 is the hammer, played in the forge window).
  enhance_ok: { sheet: 'enhance', row: 1, life: 0.9, height: 2.5, upright: true },
  enhance_fail: { sheet: 'enhance', row: 2, life: 0.9, height: 2.5, upright: true },
  // Sword skills (owner 2026-11-15, docs/plans/sword-fx.md): one sheet per line, several skills share a row.
  sw_cleave: { sheet: 'sw_blade', row: 0, life: 0.26, height: 'ground' },
  sw_cleave_red: { sheet: 'sw_blade', row: 0, life: 0.3, height: 'ground', tint: '#ff6a6a' },
  sw_wave: { sheet: 'sw_blade', row: 1, life: 0.3, height: 0.9 },
  sw_bigsword: { sheet: 'sw_blade', row: 2, life: 0.5, height: 0, upright: true, stand: true },
  sw_nova: { sheet: 'sw_blade', row: 3, life: 0.5, height: 'ground' },
  sw_streak: { sheet: 'sw_gale', row: 0, life: 0.3, height: 0.95 },
  sw_windring: { sheet: 'sw_gale', row: 1, life: 0.36, height: 'ground' },
  sw_xslash: { sheet: 'sw_gale', row: 2, life: 0.28, height: 1, upright: true },
  sw_xslash_gold: { sheet: 'sw_gale', row: 2, life: 0.28, height: 1, upright: true, tint: '#ffd36a' },
  sw_aura: { sheet: 'sw_gale', row: 3, life: 0.6, height: 0, upright: true, stand: true },
  sw_barrier: { sheet: 'sw_bulwark', row: 0, life: 0.7, height: 0, upright: true, stand: true },
  sw_shout: { sheet: 'sw_bulwark', row: 1, life: 0.55, height: 'ground' },
  sw_crack: { sheet: 'sw_bulwark', row: 2, life: 0.5, height: 'ground' },
  sw_armorhit: { sheet: 'sw_bulwark', row: 3, life: 0.32, height: 0.9 },

  // Mage (art_templates/mage/SKILL_FX_PROMPTS.md). Lasting zones are sent again each tick, so their life ≈ one tick.
  mg_lightning: { sheet: 'mg_a', row: 4, life: 0.35, height: 1.4, upright: true },
  mg_burst: { sheet: 'mg_a', row: 5, life: 0.5, height: 0.9, upright: true },
  mg_starhit: { sheet: 'mg_b', row: 0, life: 0.4, height: 0.9, upright: true },
  mg_firefield: { sheet: 'mg_e', row: 0, life: 0.55, height: 'ground', loop: true },
  mg_flamewave: { sheet: 'mg_b', row: 2, life: 0.4, height: 'ground' },
  mg_poison: { sheet: 'mg_e', row: 1, life: 1.1, height: 'ground', loop: true },
  mg_ash: { sheet: 'mg_b', row: 4, life: 0.5, height: 'ground' },
  mg_decay: { sheet: 'mg_e', row: 2, life: 1, height: 'ground', loop: true },
  mg_shock: { sheet: 'mg_g', row: 0, life: 0.45, height: 'ground' },
  mg_curse: { sheet: 'mg_f', row: 0, life: 0.9, height: 'ground', loop: true },
  mg_vortex: { sheet: 'mg_e', row: 3, life: 0.3, height: 'ground', loop: true },
  mg_empower: { sheet: 'mg_f', row: 1, life: 0.9, height: 'ground', loop: true },
  mg_shield: { sheet: 'mg_f', row: 2, life: 1, height: 'ground', loop: true },
  mg_timewarp: { sheet: 'mg_f', row: 3, life: 1, height: 'ground', loop: true },
  // Frost Nova's own ring (round 2, top-down); the old `frost` row stays for Ice Cage's hit.
  mg_frostnova: { sheet: 'mg_g', row: 1, life: 0.6, height: 'ground' },
  // Gunslinger (art_templates/skills/FX_GUNSLINGER.md). Lasting things (mine, drone, turret, smoke, burning) are
  // played again by the sim every tick, so their life is about one tick.
  // The aura and smoke are drawn already seen at an angle, so they face the camera at the feet instead of lying flat.
  gs_aura_crit: { sheet: 'gs_skill', row: 2, life: 0.5, height: 0.4, upright: true, tint: '#ff5a6a' },
  gs_aura_rapid: { sheet: 'gs_skill', row: 2, life: 0.5, height: 0.4, upright: true, tint: '#ffc85a' },
  gs_burn: { sheet: 'gs_skill', row: 4, life: 0.6, height: 0.8, upright: true },
  gs_smoke: { sheet: 'gs_skill', row: 5, life: 1, height: 0.7, upright: true },
  gs_mine: { sheet: 'gs_gear', row: 1, life: 1, height: 'ground' },
  gs_drone: { sheet: 'gs_gear', row: 2, life: 0.8, height: 1.9, upright: true },
  gs_turret: { sheet: 'gs_gear', row: 3, life: 1, height: 0.7, upright: true },
  gs_blast: { sheet: 'gs_gear', row: 5, life: 0.5, height: 0.9, upright: true },
  gs_hawkeye: { sheet: 'gs_passive', row: 0, life: 0.45, height: 2.2, upright: true },
  gs_trigger: { sheet: 'gs_passive', row: 1, life: 0.3, height: 0.95, upright: true },
  gs_special: { sheet: 'gs_passive', row: 2, life: 0.5, height: 'ground' },
  // Bosses' skills (owner 2026-11-21). `size` is the skill's radius; the ones drawn seen at an angle stand on the ground,
  // their ground centre (measured on the cut sheets) on the skill's spot: the witch's roots floated above her slam's circle.
  boss_bear_claw: { sheet: 'boss_bear', row: 0, life: 0.32, height: 1.1, upright: true },
  boss_bear_slam: { sheet: 'boss_bear', row: 1, life: 0.75, height: 'ground' },
  boss_bear_roar: { sheet: 'boss_bear', row: 2, life: 0.7, height: 'ground' },
  boss_witch_swipe: { sheet: 'boss_witch', row: 0, life: 0.38, height: 1.2 },
  boss_witch_slam: { sheet: 'boss_witch', row: 1, life: 0.85, height: 0, upright: true, stand: true, ground: 0.63, under: true },
  boss_witch_frenzy: { sheet: 'boss_witch', row: 2, life: 0.9, height: 0, upright: true, stand: true, ground: 0.7, under: true },
  boss_yeti_hit: { sheet: 'boss_yeti', row: 0, life: 0.38, height: 0.7, upright: true },
  boss_yeti_slam: { sheet: 'boss_yeti', row: 1, life: 0.8, height: 0, upright: true, stand: true, ground: 0.55, under: true },
  boss_yeti_snow: { sheet: 'boss_yeti', row: 2, life: 0.75, height: 0, upright: true, stand: true, ground: 0.72, under: true },
  boss_yeti_blizzard: { sheet: 'boss_yeti', row: 3, life: 0.9, height: 'ground' },
  boss_heart_impact: { sheet: 'boss_heart', row: 1, life: 0.6, height: 0, upright: true, stand: true, ground: 0.75, under: true },
  boss_heart_blast: { sheet: 'boss_heart', row: 4, life: 1, height: 0, upright: true, stand: true, ground: 0.82, under: true },
};

/** Flying shots, looked up by the colour the simulation gives each projectile. */
const SHOT_ART: Record<string, { sheet: FxSheet; row: number; scale: number }> = {
  '#9fd8ff': { sheet: 'mage', row: 0, scale: 2.6 },
  '#ff7a2a': { sheet: 'mage', row: 1, scale: 2.4 },
  '#ffe08a': { sheet: 'gun', row: 1, scale: 2.4 },
  '#ffc85a': { sheet: 'gun', row: 1, scale: 2.4 },
  '#7affe0': { sheet: 'gun', row: 2, scale: 3 },
  '#ff6a5a': { sheet: 'gun_ult', row: 1, scale: 3 },
  // Sword
  '#ff7a4a': { sheet: 'sw_blade', row: 1, scale: 2.6 },

  // Mage: Arcane Lance, Volatile Orb, Ice Cage, venom bolts (Searing Mark, Crystal Spikes)
  '#ffb06a': { sheet: 'mg_a', row: 0, scale: 3 },
  '#ff9a4a': { sheet: 'mg_a', row: 1, scale: 2.2 },
  '#bfe6ff': { sheet: 'mg_a', row: 2, scale: 2.6 },
  '#9be05a': { sheet: 'mg_a', row: 3, scale: 2.6 },
  // Gunslinger: crit round, buffed basic shot, incendiary, rocket, railgun
  '#ff5a6a': { sheet: 'gs_skill', row: 0, scale: 2.4 },
  '#ffb040': { sheet: 'gs_skill', row: 1, scale: 2.4 },
  '#ff8a3a': { sheet: 'gs_skill', row: 3, scale: 2.6 },
  '#6affc8': { sheet: 'gs_gear', row: 0, scale: 2.8 },
  '#a0fff4': { sheet: 'gs_gear', row: 4, scale: 3.4 },
};

/**
 * Mage passive auras under the feet (sheet mg_g), by worn passive id; everyone sees them (owner 2026-11-15).
 * `center`: where the art's middle is in its 256-px cell (measured over the row's frames), so it can be put
 * under the feet: Arcane Power's is drawn high in its cell and showed up beside the character (owner 2026-11-18).
 */
const PASSIVE_AURA: Record<string, { sheet: FxSheet; row: number; size: number; center: [number, number] }> = {
  mg_elementmastery: { sheet: 'mg_g', row: 2, size: 1.1, center: [131, 109] },
  mg_manasource: { sheet: 'mg_g', row: 3, size: 1.1, center: [132, 93] },
  mg_arcanepower: { sheet: 'mg_g', row: 4, size: 1.1, center: [129, 73] },
};
/** Pixels per frame cell of the fx sheets. */
const FX_CELL = 256;

/** A looping ground aura under a player for the passive they wear (null when that passive or its sheet has none). */
export class PassiveAura {
  readonly mesh: THREE.Mesh;
  private t = 0;

  private constructor(private readonly tex: THREE.Texture, private readonly art: { sheet: FxSheet; row: number; size: number; center: [number, number] }) {
    this.mesh = new THREE.Mesh(
      flat(new THREE.PlaneGeometry(2, 2)),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.mesh.scale.setScalar(art.size);
    showFrame(tex, art.sheet, art.row, 0);
  }

  static for(passive: string | undefined): PassiveAura | null {
    const art = passive ? PASSIVE_AURA[passive] : undefined;
    const tex = art && frameTexture(art.sheet);
    return art && tex ? new PassiveAura(tex, art) : null;
  }

  update(dt: number, x: number, z: number): void {
    this.t += dt;
    showFrame(this.tex, this.art.sheet, this.art.row, Math.floor(this.t * 8) % FRAMES);
    // The plane lies flat: picture right = +x, picture down = +z, 2 × size wide. Slide it so the art's middle is under the feet.
    const k = (2 * this.art.size) / FX_CELL;
    this.mesh.position.set(x - (this.art.center[0] - FX_CELL / 2) * k, 0.07, z - (this.art.center[1] - FX_CELL / 2) * k);
  }

  dispose(): void {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * A zone's `size` is its radius, a magic circle's size the width of its picture, whose outer ring is drawn at 47% of
 * it (magicCircles.ts): this width puts the outer ring on the skill's edge. It was the radius, so the circle showed
 * half the skill's reach (owner 2026-11-18).
 */
const circleWidth = (radius: number): number => (radius * 2) / 0.94;

/** Lasting zones: frames a second, fade in / out seconds, and how often their extra layer plays again (and for how long). */
const ZONE_FPS = 8;
const ZONE_FADE_IN = 0.25;
const ZONE_FADE_OUT = 0.45;
const ZONE_LAYER_EVERY = 0.45;
const ZONE_LAYER_LIFE = 0.9;

let softEdgeTex: THREE.Texture | null = null;
/** Alpha mask for zones: solid in the middle, fading to nothing at the rim, so the art melts into the ground. */
function softEdge(): THREE.Texture {
  if (softEdgeTex) return softEdgeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.62, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  softEdgeTex = new THREE.CanvasTexture(c);
  return softEdgeTex;
}

/** The on-screen angle of a world direction under the camera (its turn only, as before: no pitch squash). */
const screenAngle = (dx: number, dz: number) => Math.atan2(-(dx * SUM_NEAR[0] + dz * SUM_NEAR[1]), dx * SUM_RIGHT[0] + dz * SUM_RIGHT[1]);

function frameTexture(sheet: FxSheet): THREE.Texture | null {
  const base = fxSheets[sheet];
  if (!base) return null;
  const tex = cloneShared(base);
  tex.userData.effectFrame = true;
  return tex;
}

function showFrame(tex: THREE.Texture, sheet: FxSheet, row: number, frame: number): void {
  const rows = SHEET_ROWS[sheet];
  tex.repeat.set(1 / FRAMES, 1 / rows);
  tex.offset.set(frame / FRAMES, 1 - (row + 1) / rows);
}

/** A looping animated projectile sprite that points along its flight. */
export class ShotSprite {
  readonly sprite: THREE.Sprite;
  private t = Math.random();

  /** Its glow and trail (fxLayer.ts), if its colour has one. */
  private readonly layer: ShotLayer | null;
  private readonly glow: THREE.Sprite | null = null;

  constructor(private readonly tex: THREE.Texture, private readonly art: { sheet: FxSheet; row: number; scale: number }, size: number, host: FxLayerHost & { glowSprite(color: string, size: number): THREE.Sprite }, color: string, glow?: string) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, alphaTest: 0.5, transparent: false }));
    // the theme's light round the shot (a child of the sprite: moves and scales with it)
    if (glow) {
      this.glow = host.glowSprite(glow, 2.2);
      this.glow.material.opacity = 0.55;
      this.sprite.add(this.glow);
    }
    this.sprite.scale.setScalar(size * art.scale);
    showFrame(tex, art.sheet, art.row, 0);
    this.layer = ShotLayer.for(host, color, this.sprite);
  }

  update(dt: number, dx: number, dz: number): void {
    this.t += dt;
    // The first and last frames are the small build-up and fade, so a flying shot loops the middle.
    showFrame(this.tex, this.art.sheet, this.art.row, 1 + (Math.floor(this.t * 14) % (FRAMES - 2)));
    if (dx || dz) this.sprite.material.rotation = screenAngle(dx, dz);
    this.layer?.update(dt);
  }

  dispose(): void {
    this.layer?.dispose();
    this.glow?.material.dispose();
    this.tex.dispose();
    this.sprite.material.dispose();
  }
}

/** One Support Drone in flight (Effects.drone). */
interface DroneState {
  x: number;
  z: number;
  /** Recoil of the last shot (1 → 0) and the lean toward it. */
  kick: number;
  tilt: number;
  /** Seconds since it appeared, when it starts to leave, and how long its owner has been missing. */
  t: number;
  end: number;
  gone: number;
  stop(): void;
}

interface Fx {
  obj: THREE.Object3D;
  t: number;
  life: number;
  tick?: (k: number, dt: number) => void;
}

const flat = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);

function disposeObj(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    // Sprite geometry is shared by every sprite in three.js, so only dispose materials there.
    if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      const mat = o.material as THREE.MeshBasicMaterial | THREE.SpriteMaterial;
      // Each animated effect owns a copy of its sheet's texture for its own frame offset.
      if (mat.map?.userData.effectFrame) mat.map.dispose();
      mat.dispose();
    }
  });
}

export class Effects implements FxApi {
  private list: Fx[] = [];
  /** Whose screen this is and the hit feel, for the extra layer (set by Game). */
  layerHooks: FxLayerHooks | null = null;
  /** When and where each skill last scattered its standing pieces (see effect()). */
  private readonly lastProps = new Map<string, { t: number; x: number; z: number }>();
  /** Where a player is now (for zones that follow their caster); set by Game. */
  /** The theme of the skin player `by` wears (docs/systems/cosmetics.md), set by the game; undefined = none / not known. */
  skinKeyOf: ((id: number) => string | undefined) | null = null;

  /** `by`'s skin theme when its themed effects are on (/admin skinShow + skinFx), else undefined. */
  skinTheme(by: number | undefined): SkinTheme | undefined {
    const b = currentBalance();
    if (by === undefined || !b.skinShow || !b.skinFx) return undefined;
    const key = this.skinKeyOf?.(by);
    return key ? SKIN_THEME[key] : undefined;
  }

  /** The extra additive light of a themed basic attack (skinFxLayer + the quarks switch). */
  private themeGlow(theme: SkinTheme, x: number, y: number, z: number, size: number, life: number): void {
    if (!quarksOn() || !currentBalance().skinFxLayer) return;
    const s = this.glowSprite(SKIN_COLORS[theme][0], size * 2.6);
    s.position.set(x, Math.max(y, 0.5), z);
    const m = s.material;
    this.add(s, life * 1.4, (k) => {
      m.opacity = 0.6 * (1 - k);
      s.scale.setScalar(size * 2.6 * (0.85 + 0.3 * k));
    });
  }

  posOf: ((id: number) => { x: number; z: number; alive?: boolean } | null) | null = null;

  /**
   * three.quarks particles (trial, fxLayer.quarks). The library is its own chunk, fetched only once the switch is
   * on (players with it off never download it); until it has arrived, skills play their old look.
   */
  private quarksFx: QuarksFx | null = null;
  /** Loading now, or (after a failed fetch) the time it may be tried again. */
  private quarksLoading: true | number = 0;
  private get quarks(): QuarksFx | null {
    if (!quarksOn()) return null;
    if (!this.quarksFx && this.quarksLoading !== true && performance.now() >= this.quarksLoading) {
      this.quarksLoading = true;
      import('./quarksFx').then((m) => {
        this.quarksFx = new m.QuarksFx(this.scene, (by) => by === undefined || !this.layerHooks || by === this.layerHooks.me());
        // a worn skin's colours for the basic attacks' particles (skinFxLayer)
        this.quarksFx.themeOf = (by) => { const t = this.skinTheme(by); return t && currentBalance().skinFxLayer ? SKIN_COLORS[t] : undefined; };
      }).catch((e) => {
        console.warn('three.quarks failed to load', e);
        this.quarksLoading = performance.now() + 15000;
      });
    }
    return this.quarksFx;
  }

  constructor(private readonly scene: THREE.Scene) {}

  add(obj: THREE.Object3D, life: number, tick?: (k: number, dt: number) => void): void {
    this.scene.add(obj);
    this.list.push({ obj, t: 0, life, tick });
  }

  update(dt: number): void {
    // touching `quarks` starts the fetch as soon as the switch is on, so it is ready before the first cast
    if (this.quarksFx || quarksOn()) this.quarks;
    this.quarksFx?.update(dt);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const fx = this.list[i];
      fx.t += dt;
      fx.tick?.(Math.min(1, fx.t / fx.life), dt);
      if (fx.t >= fx.life) {
        this.scene.remove(fx.obj);
        disposeObj(fx.obj);
        this.list.splice(i, 1);
      }
    }
  }

  private mat(color: string, opacity: number, additive = true, map: THREE.Texture | null = null): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, map,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
  }

  /** Ground decal drawn from a pixel-art circle texture. Scale it by the radius. */
  private decal(m: THREE.MeshBasicMaterial): THREE.Mesh {
    return new THREE.Mesh(flat(new THREE.PlaneGeometry(2, 2)), m);
  }

  glowSprite(color: string, size: number, opacity = 1): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: fxTex.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity,
    }));
    s.scale.set(size, size, 1);
    return s;
  }

  /**
   * The Gunslinger's Support Drone (owner 2026-11-19): one sprite for the whole life of the skill, flying after its owner
   * the way a pet follows (cosmeticViews.ts): eases toward a spot by the owner's shoulder, bobs, tilts toward a shot.
   * `duration` > 0 = appear; 0 with an angle = it fired. It fades out when time is up or its owner is gone / dead / on
   * another map. Off (fxLayer.droneFollow) = nothing here; effect() draws the old picture per shot.
   */
  drone(by: number, duration: number, angle?: number): void {
    const cfg = currentBalance().fxLayer;
    if (!cfg.droneFollow) return;
    if (duration <= 0) {
      const d = this.drones.get(by);
      if (d && angle !== undefined) {
        d.kick = 1;
        // screen-right of the shot's direction (see screenAngle): tilt that way
        d.tilt = Math.max(-1, Math.min(1, (Math.cos(angle) * SUM_RIGHT[0] + Math.sin(angle) * SUM_RIGHT[1]) * 0.7)) * 0.4;
      }
      return;
    }
    const owner = this.posOf?.(by);
    const def = EFFECTS.gs_drone;
    const tex = frameTexture(def.sheet);
    if (!owner || !tex) return;
    this.drones.get(by)?.stop();
    showFrame(tex, def.sheet, def.row, 1);
    const mat = new THREE.SpriteMaterial({ map: tex, alphaTest: 0.5, transparent: true, opacity: 0 });
    const spr = new THREE.Sprite(mat);
    spr.scale.setScalar(0.9);
    const st: DroneState = { x: owner.x + 0.8 * SUM_RIGHT[0], z: owner.z + 0.8 * SUM_RIGHT[1], kick: 0, tilt: 0, stop: () => { st.end = Math.min(st.end, st.t); }, t: 0, end: duration, gone: 0 };
    this.drones.set(by, st);
    spr.position.set(st.x, 1.7, st.z);
    this.add(spr, 1e9, (_k, dt) => {
      st.t += dt;
      const o = this.posOf?.(by);
      // dead or gone (left the map: its id may even belong to someone else now) = leave; a moment of grace for a snapshot gap
      st.gone = o && o.alive !== false ? 0 : st.gone + dt;
      if (st.gone > 0.4) st.end = Math.min(st.end, st.t);
      if (o) {
        const dist = cfg.droneDist;
        // By the owner's shoulder: to their right on screen.
        const tx = o.x + 0.8 * dist * SUM_RIGHT[0];
        const tz = o.z + 0.8 * dist * SUM_RIGHT[1];
        if (Math.hypot(tx - st.x, tz - st.z) > 12) { st.x = tx; st.z = tz; }
        else {
          const k = 1 - Math.exp(-cfg.droneSpeed * dt);
          st.x += (tx - st.x) * k;
          st.z += (tz - st.z) * k;
        }
      }
      st.kick = Math.max(0, st.kick - dt * 6);
      st.tilt *= Math.exp(-dt * 5);
      spr.position.set(st.x, 1.7 + Math.sin(st.t * 3.2) * 0.12 + st.kick * 0.08, st.z);
      mat.rotation = st.tilt;
      showFrame(tex, def.sheet, def.row, 1 + (Math.floor(st.t * 12) % (FRAMES - 2)));
      mat.opacity = Math.max(0, Math.min(1, st.t / 0.25, (st.end - st.t) / 0.3 + 1));
      if (st.t >= st.end + 0.3) {
        // faded out: the list drops it after this tick
        if (this.drones.get(by) === st) this.drones.delete(by);
        fx.life = fx.t;
      }
    });
    const fx = this.list[this.list.length - 1];
  }

  private readonly drones = new Map<number, DroneState>();

  /** Plays one row of a skill's animation sheet, once. */
  effect(name: SkillEffect, x: number, z: number, angle: number, size: number, by?: number, hit?: boolean, skill?: string): void {
    // The drone flies on its own (drone()): its shot's flash goes at the drone, and the shoulder picture is not drawn.
    const drone = name === 'gs_drone' && by !== undefined && currentBalance().fxLayer.droneFollow ? this.drones.get(by) : undefined;
    if (drone) {
      x = drone.x;
      z = drone.z;
    }
    // A boss's skill (bossFx.ts): its picture plus code effects, or with the switch off the old look (a hit's plain slash).
    if (isBossEffect(name)) {
      if (!bossFxOn()) {
        if (isBossMelee(name)) this.slash(x, z, angle, Math.PI * 0.6, size + 0.6, '#ff8a6a');
        return;
      }
      ({ x, z, size } = bossFxSpot(name, x, z, angle, size));
      playBossExtras(this, name, x, z, angle, size);
    }
    // The standing layer of an area skill (zoneProps.ts), once per cast spot: a skill that plays two pictures at the
    // same place (Unleash: ring + quake) shouldn't double it.
    if (skill) {
      const now = performance.now();
      const last = this.lastProps.get(skill);
      if (!last || now - last.t > 150 || Math.hypot(last.x - x, last.z - z) > 0.5) {
        this.lastProps.set(skill, { t: now, x, z });
        playProps(this, skill, x, z, angle, size, EFFECTS[name].life);
        // The skill's own code effects over its painted frames (skillExtras.ts).
        playSkillExtras(this, skill, x, z, angle, size);
      }
    }
    // three.quarks particles over the hand-drawn art of some skills (trial, docs/systems/skill-fx-layer.md).
    if (skill) this.quarks?.onEffect(name, skill, x, z, size, by, angle);
    if (drone) return;
    let def = EFFECTS[name];
    const theme = this.skinTheme(by);
    const alt = theme && currentBalance().skinFx ? SKIN_EFFECT[theme][name] : undefined;
    if (alt) {
      if (fxSheets[alt]) def = { ...def, sheet: alt, row: 0 };
      else ensureFxSheet(alt);
    }
    const glowTheme = alt && skill && SKIN_BASIC_SKILLS.has(skill) ? theme : undefined;
    const tex = frameTexture(def.sheet);
    if (!tex) {
      this.ring(x, z, size, '#ffe6a0');
      return;
    }
    showFrame(tex, def.sheet, def.row, 0);
    const play = (k: number) => showFrame(tex, def.sheet, def.row, Math.min(FRAMES - 1, Math.floor(k * FRAMES)));
    if (def.height === 'ground') {
      const mesh = this.decal(new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, depthWrite: false, side: THREE.DoubleSide, color: def.tint ?? '#ffffff' }));
      // The sword's slash lies at its height, not on the ground (fxLayer.slashLift): the arc then sits around the body the
      // same way whichever way the swing goes.
      mesh.position.set(x, name === 'slash' ? Math.max(0.09, currentBalance().fxLayer.slashLift) : 0.09, z);
      mesh.rotation.y = -angle;
      mesh.scale.setScalar(size);
      this.add(mesh, def.life, play);
      playLayer(this, this.layerHooks, name, mesh, x, 0, z, size, def.life, by, hit);
      if (glowTheme) this.themeGlow(glowTheme, x, 0.5, z, size, def.life);
    } else {
      const rotation = def.upright ? 0 : screenAngle(Math.cos(angle), Math.sin(angle));
      const mat = new THREE.SpriteMaterial({ map: tex, alphaTest: 0.5, transparent: false, rotation, color: def.tint ?? '#ffffff' });
      const spr = new THREE.Sprite(mat);
      // The sprite is size × 2 tall: centred at `size` its bottom edge is on the ground.
      // `ground`: the point that far down the picture (2 × size tall) goes on the ground.
      spr.position.set(x, def.stand ? (def.ground !== undefined ? size * (2 * def.ground - 1) : size * 0.9) : def.height, z);
      if (def.under) {
        mat.depthTest = false;
        mat.depthWrite = false;
        spr.renderOrder = BOSS_FX_ORDER;
      }
      spr.scale.setScalar(size * 2);
      this.add(spr, def.life, play);
      playLayer(this, this.layerHooks, name, spr, x, spr.position.y, z, size, def.life, by, hit);
      if (glowTheme) this.themeGlow(glowTheme, x, spr.position.y, z, size, def.life);
    }
  }

  /**
   * A lasting area (owner 2026-11-15: zones that restart every tick look like a sticker): the row loops for the whole
   * `duration` with a fade in and out, its edge fades softly into the ground, and the extra layer (glow, ground light,
   * particles) is played again lightly while it lasts. `follow` keeps it under that player.
   */
  zone(name: SkillEffect, x: number, z: number, size: number, duration: number, follow?: number | null, skill?: string, by?: number): void {
    if (skill) this.quarks?.onZone(name, skill, x, z, size, duration, follow, by);
    // Owner 2026-11-18: a lasting area is drawn as a magic circle only (no painted area, no standing pieces).
    if (zoneAsCircle() && duration > 0) {
      this.zoneCircle(x, z, size, duration, follow, skill);
      return;
    }
    const def = EFFECTS[name];
    const tex = frameTexture(def.sheet);
    if (!tex || duration <= 0) {
      if (!tex) this.ring(x, z, size, '#ffe6a0', Math.min(duration, 1));
      return;
    }
    // Rows drawn as a full loop use all 6 frames; the older rows (appear, …, fade) loop their middle four.
    const [from, count] = def.loop ? [0, FRAMES] : [1, FRAMES - 2];
    const mat = new THREE.MeshBasicMaterial({
      map: tex, alphaMap: softEdge(), transparent: true, alphaTest: 0.02, depthWrite: false, side: THREE.DoubleSide,
      color: def.tint ?? '#ffffff', opacity: 0,
    });
    const mesh = this.decal(mat);
    mesh.position.set(x, 0.08, z);
    mesh.scale.setScalar(size);
    const pos = { x, z };
    // Its standing layer loops with it and follows it (zoneProps.ts).
    loopProps(this, skill, pos, size, duration);
    let t = 0;
    let layerT = 0;
    // A magic circle under the area while it lasts (magicCircles.ts), in the class's colour.
    const circleAt = new THREE.Group();
    circleAt.position.set(x, 0, z);
    const circle = circlesOn() ? new MagicCircle(circleAt, circleWidth(size)) : null;
    if (circle) this.add(circleAt, duration, (k, dt) => {
      circle.set(duration - k * duration > ZONE_FADE_OUT ? zoneCircle(skill) : null);
      circle.update(dt);
      if (k >= 1) circle.dispose();
    });
    this.add(mesh, duration, (_k, dt) => {
      t += dt;
      const p = follow != null ? this.posOf?.(follow) : null;
      if (p) {
        pos.x = p.x;
        pos.z = p.z;
        mesh.position.set(p.x, 0.08, p.z);
        circleAt.position.set(p.x, 0, p.z);
      }
      showFrame(tex, def.sheet, def.row, from + (Math.floor(t * ZONE_FPS) % count));
      mat.opacity = Math.min(1, t / ZONE_FADE_IN, (duration - t) / ZONE_FADE_OUT);
      // The glow, ground light and particles, again every so often while it lasts.
      layerT -= dt;
      if (layerT <= 0 && duration - t > ZONE_FADE_OUT) {
        layerT = ZONE_LAYER_EVERY;
        playLayer(this, null, name, new THREE.Object3D(), pos.x, 0, pos.z, size, ZONE_LAYER_LIFE);
      }
    });
  }

  /** A lasting area as a magic circle (magicCircles.ts) in the skill's colour, following `follow` when given. */
  private zoneCircle(x: number, z: number, size: number, duration: number, follow?: number | null, skill?: string): void {
    const at = new THREE.Group();
    at.position.set(x, 0, z);
    const circle = new MagicCircle(at, circleWidth(size), true);
    let t = 0;
    this.add(at, duration, (k, dt) => {
      t += dt;
      const p = follow != null ? this.posOf?.(follow) : null;
      if (p) at.position.set(p.x, 0, p.z);
      circle.set(duration - t > ZONE_FADE_OUT ? zoneCircle(skill) : null);
      circle.update(dt);
      if (k >= 1) circle.dispose();
    });
  }

  /** Hand-drawn art for a flying shot, or null when this colour of shot has none. */
  shotSprite(color: string, size: number, by?: number): ShotSprite | null {
    let art = SHOT_ART[color];
    let glow: string | undefined;
    const theme = this.skinTheme(by);
    const alt = theme && SKIN_SHOT[theme]?.[color];
    if (alt) {
      if (fxSheets[alt.sheet]) {
        art = { sheet: alt.sheet, row: 0, scale: alt.scale };
        if (quarksOn() && currentBalance().skinFxLayer) glow = SKIN_COLORS[theme][0];
      } else ensureFxSheet(alt.sheet);
    }
    const tex = art && frameTexture(art.sheet);
    return tex ? new ShotSprite(tex, art, size, this, color, glow) : null;
  }

  /** Arc swipe on the ground. angle = atan2(dz, dx). */
  slash(x: number, z: number, angle: number, arc: number, radius: number, color: string): void {
    const m = this.mat(color, 0.85);
    // Few segments on purpose: a faceted arc reads as pixel art next to the sprites.
    const mesh = new THREE.Mesh(flat(new THREE.RingGeometry(radius * 0.35, radius, 8, 1, -arc / 2, arc)), m);
    mesh.position.set(x, 0.4, z);
    mesh.rotation.y = -angle;
    this.add(mesh, 0.18, (k) => {
      m.opacity = 0.85 * (1 - k);
      mesh.scale.setScalar(0.8 + 0.3 * k);
    });
  }

  /**
   * A crystal cluster standing on the ground (Crystal Spikes, owner 2026-11-15), drawn in code until it has art:
   * it grows out of the ground, glows and bobs gently while it lasts, then sinks away. Faces are shaded light / dark so
   * it reads as a solid gem from the isometric camera.
   */
  crystal(x: number, z: number, duration: number, color: string): void {
    const g = new THREE.Group();
    const base = new THREE.Color(color);
    const shard = (h: number, r: number, ox: number, oz: number, tilt: number, turn: number): void => {
      const geo = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
      geo.scale(r, h, r);
      // Light on the faces turned up and toward the camera, dark on the rest.
      const pos = geo.getAttribute('position');
      const cols: number[] = [];
      for (let i = 0; i < pos.count; i += 3) {
        const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        const c = base.clone().multiplyScalar(cy > 0 ? (cx > 0 ? 1.35 : 1) : cx > 0 ? 0.75 : 0.5);
        for (let k = 0; k < 3; k++) cols.push(c.r, c.g, c.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }));
      m.position.set(ox, h, oz);
      m.rotation.set(tilt, turn, tilt * 0.6);
      g.add(m);
    };
    shard(0.75, 0.22, 0, 0, 0, 0.4);
    shard(0.45, 0.15, 0.28, 0.1, 0.45, 1.1);
    shard(0.4, 0.14, -0.22, 0.18, -0.4, 2.2);
    shard(0.32, 0.12, 0.05, -0.28, 0.35, 0.2);
    const glow = this.glowSprite(color, 2.2, 0.55);
    glow.position.y = 0.7;
    g.add(glow);
    g.position.set(x, 0, z);
    g.scale.setScalar(0.01);
    let t = 0;
    this.add(g, duration, (_k, dt) => {
      t += dt;
      // Grows out in 0.2 s, sinks away in the last 0.3 s.
      const s = Math.min(1, t / 0.2, (duration - t) / 0.3);
      g.scale.setScalar(Math.max(0.01, s));
      g.position.y = 0.05 * Math.sin(t * 3);
      g.rotation.y = t * 0.6;
      glow.material.opacity = 0.35 + 0.15 * Math.sin(t * 5);
    });
    this.ring(x, z, 1.4, color, 0.5);
  }

  ring(x: number, z: number, radius: number, color: string, life = 0.4): void {
    const m = this.mat(color, 0.9, true, fxTex.ring);
    const mesh = this.decal(m);
    mesh.position.set(x, 0.06, z);
    this.add(mesh, life, (k) => {
      mesh.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(k)));
      m.opacity = 0.9 * (1 - k);
    });
  }

  /** An element reaction, drawn in code per reaction (src/client/reactionFx.ts). */
  reaction(id: string, x: number, z: number, r: number, hits: number[]): void {
    playReaction((o, life, tick) => this.add(o, life, tick), id as ReactionId, x, z, r, hits);
  }

  disc(x: number, z: number, radius: number, color: string, life = 0.35): void {
    const m = this.mat(color, 0.55, true, fxTex.disc);
    const mesh = this.decal(m);
    mesh.position.set(x, 0.05, z);
    mesh.scale.setScalar(radius);
    this.add(mesh, life, (k) => {
      m.opacity = 0.55 * (1 - k);
    });
  }

  /** Red warning circle that fills up until the hit lands. */
  telegraph(x: number, z: number, radius: number, duration: number, color = '#ff3a2a', by?: number, skill?: string): void {
    if (skill) this.quarks?.onTelegraph(skill, x, z, duration, by);
    const g = new THREE.Group();
    const edge = this.decal(this.mat(color, 0.7, false, fxTex.edge));
    const fill = this.decal(this.mat(color, 0.28, false, fxTex.disc));
    g.add(edge, fill);
    g.position.set(x, 0.07, z);
    g.scale.setScalar(radius);
    this.add(g, duration, (k) => {
      fill.scale.setScalar(Math.max(0.01, k));
    });
  }

  /**
   * A paper effect picture standing at (x, z) (floor 2's moves: fx_shell_guard, fx_shock, fx_spike_burst), popping in
   * and fading out. `follow` = a player it stays on. Missing picture: a soft glow of the same size instead.
   */
  sprite(key: string, x: number, z: number, size: number, life: number, follow?: number | null): void {
    const sheet = assetSources[key] === 'file' ? sheets[key] : undefined;
    const s = sheet
      ? new THREE.Sprite(new THREE.SpriteMaterial({ map: sheet.texture, transparent: true, depthWrite: false }))
      : this.glowSprite(SPRITE_GLOW[key] ?? '#fff0b0', size * 2, 0.7);
    const aspect = sheet ? sheet.cellAspect : 1;
    const h = size * 2;
    s.scale.set(h * aspect, h, 1);
    s.position.set(x, h * 0.45, z);
    const mat = s.material;
    const base = mat.opacity;
    this.add(s, life, (k) => {
      const at = follow != null ? this.posOf?.(follow) : null;
      if (at) s.position.set(at.x, h * 0.45, at.z);
      const pop = Math.min(1, k * life * 8);
      s.scale.set(h * aspect * (0.7 + 0.3 * pop), h * (0.7 + 0.3 * pop), 1);
      mat.opacity = base * (k > 0.8 ? (1 - k) / 0.2 : 1);
    });
  }

  /** A lightning bolt between two spots, at chest height, flickering out (the chain shock, fx_chain_bolt). */
  bolt(x1: number, z1: number, x2: number, z2: number, life: number): void {
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.05) return;
    const pic = assetSources.fx_chain_bolt === 'file' ? sheets.fx_chain_bolt?.texture ?? null : null;
    const geo = new THREE.PlaneGeometry(len, pic ? 0.9 : 0.35);
    flat(geo);
    const m = pic
      ? new THREE.MeshBasicMaterial({ map: pic, transparent: true, depthWrite: false, side: THREE.DoubleSide })
      : this.mat('#ffe14a', 0.95, true);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set((x1 + x2) / 2, 0.9, (z1 + z2) / 2);
    mesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    this.add(mesh, life, (k) => {
      m.opacity = (1 - k) * (0.6 + 0.4 * Math.random());
    });
  }

  lineTelegraph(x: number, z: number, angle: number, length: number, width: number, duration: number): void {
    const geo = new THREE.PlaneGeometry(length, width);
    geo.translate(length / 2, 0, 0);
    flat(geo);
    const m = this.mat('#ff3a2a', 0.3, false);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, 0.07, z);
    mesh.rotation.y = -angle;
    this.add(mesh, duration, (k) => {
      m.opacity = 0.2 + 0.3 * k;
    });
  }

  /**
   * A footprint picture (paper auras) lying on the ground, toes towards `angle` (rotation about Y: 0 = −Z),
   * `size` long, mirrored for the other foot, fading out over `life` seconds.
   */
  footprint(x: number, z: number, angle: number, tex: THREE.Texture, size: number, mirror: boolean, life: number): void {
    const img = tex.image as { width: number; height: number };
    const geo = new THREE.PlaneGeometry(img.width / img.height, 1);
    geo.rotateX(-Math.PI / 2);
    // Both sides: the mirrored foot is flipped.
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, 0.06, z);
    mesh.rotation.y = angle;
    mesh.scale.set(mirror ? -size : size, 1, size);
    mesh.renderOrder = -1;
    this.add(mesh, life, (k) => {
      m.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    });
  }

  /** A small glow that shrinks and fades out. `fadeIn` = seconds it takes to light up (0 = full at once). */
  puff(x: number, y: number, z: number, color: string, life: number, size: number, fadeIn = 0, alpha = 0.8): void {
    const s = this.glowSprite(color, size, fadeIn > 0 ? 0 : alpha);
    s.position.set(x, y, z);
    const mat = s.material;
    this.add(s, life, (k) => {
      mat.opacity = alpha * (1 - k) * (fadeIn > 0 ? Math.min(1, (k * life) / fadeIn) : 1);
      s.scale.setScalar(size * (1 - 0.5 * k));
    });
  }

  burst(x: number, y: number, z: number, color: string, n = 8, speed = 4, by?: number, skill?: string): void {
    // The dash button's cue (quarksCue, speed = the angle): a worn dash style plays instead of the old one.
    if (skill === 'dash' && by !== undefined && this.dashWith(this.dashOf?.(by), x, z, speed, by)) return;
    // a skill drawn in three.quarks instead (Fire Rain's falling fire)
    if (skill && this.quarks?.onBurst(skill, x, z, by, n, speed, color)) return;
    for (let i = 0; i < n; i++) {
      const s = this.glowSprite(color, 0.35, 1);
      s.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.5 + Math.random() * 0.7);
      const vx = Math.cos(a) * v;
      const vz = Math.sin(a) * v;
      let vy = 2 + Math.random() * 3;
      const mat = s.material;
      this.add(s, 0.45, (k, dt) => {
        s.position.x += vx * dt;
        s.position.z += vz * dt;
        s.position.y = Math.max(0.05, s.position.y + vy * dt);
        vy -= 12 * dt;
        mat.opacity = 1 - k;
      });
    }
  }

  /** The dash cosmetic a player shows (set by the game: the worn one, yours with the shop's try-on). */
  dashOf: ((id: number) => string | undefined) | null = null;
  /** A copy of a player's picture as drawn now, for a dash afterimage (set by the game). */
  ghostOf: ((id: number) => THREE.Sprite | null) | null = null;

  /**
   * Whether player `by`'s dash button shows its worn dash cosmetic instead of the old dash (then the old glow puffs
   * along the way, src/client/views.ts, stay off too). Same checks as dashWith.
   */
  dashCosmeticShown(by: number): boolean {
    const id = this.dashOf?.(by);
    if (!id || !DASH_STYLE[id] || !currentBalance().fxLayer.dashNew) return false;
    const mine = !this.layerHooks || by === this.layerHooks.me();
    const others = mine ? 1 : gfxOthers();
    return gfxParticles() * others > 0 || (gfxQuality() > 0 && others > 0);
  }

  /**
   * Plays the dash cosmetic `id` from (x, z) toward angle `ang`, within the player's graphics menu. The end follows
   * player `by` (or `at`: where the character is t seconds in, for a demo). False = not a dash cosmetic, /admin
   * turned them off, or the graphics menu leaves nothing to draw (the caller plays the old dash).
   */
  dashWith(id: string | undefined, x: number, z: number, ang: number, by?: number, at?: (t: number) => { x: number; z: number } | null): boolean {
    const style = id ? DASH_STYLE[id] : undefined;
    if (!id || !style || !currentBalance().fxLayer.dashNew) return false;
    const mine = by === undefined || !this.layerHooks || by === this.layerHooks.me();
    const q = gfxQuality();
    const others = mine ? 1 : gfxOthers();
    return playDash((o, life, tick) => this.add(o, life, tick), x, z, ang, style, dashLookOf(cosTune(id)), {
      particles: gfxParticles() * others * (TOUCH ? 0.5 : 1),
      extras: q > 0 && others > 0,
      at: at ?? ((): { x: number; z: number } | null => (by === undefined ? null : this.posOf?.(by) ?? null)),
      ghost: by === undefined ? undefined : () => this.ghostOf?.(by) ?? null,
    });
  }

  /**
   * The mage's Warp (class passive, owner 2026-11-27): rings where player `by` vanished and where it appears, in the
   * worn dash cosmetic's style and colours (× the Warp's own size), or the /admin purple when none is worn (or /admin
   * turned dash cosmetics off). Within the graphics menu, as dashWith. Never the old dash's puffs or path.
   */
  warp(x1: number, z1: number, x2: number, z2: number, by: number, cosId?: string): void {
    const w = currentBalance().skills.classPassive.warp.look;
    const id = cosId ?? this.dashOf?.(by);
    const style = id && DASH_STYLE[id] && currentBalance().fxLayer.dashNew ? DASH_STYLE[id] : null;
    const cos = style ? dashLookOf(cosTune(id!)) : null;
    const look = cos ? { size: w.size * cos.size, sec: w.sec, color1: cos.color1, color2: cos.color2 } : { size: w.size, sec: w.sec, color1: w.color1, color2: w.color2 };
    const mine = !this.layerHooks || by === this.layerHooks.me();
    const others = mine ? 1 : gfxOthers();
    playWarp((o, life, tick) => this.add(o, life, tick), x1, z1, x2, z2, style, look, {
      particles: gfxParticles() * others * (TOUCH ? 0.5 : 1),
      extras: gfxQuality() > 0 && others > 0,
    });
  }

  /**
   * The sword's Dash Slash (class passive, owner 2026-11-28): the blade streak along the dash and a cut on each monster
   * hit, in the worn dash cosmetic's colours (or silver when none is worn, or /admin turned dash cosmetics off).
   * Within the graphics menu, as dashWith.
   */
  dashSlash(x1: number, z1: number, x2: number, z2: number, by: number, hits: number[]): void {
    const id = this.dashOf?.(by);
    const style = id && DASH_STYLE[id] && currentBalance().fxLayer.dashNew ? DASH_STYLE[id] : null;
    const cos = style ? dashLookOf(cosTune(id!)) : null;
    const look = cos ? { size: cos.size, color1: cos.color1, color2: cos.color2 } : { size: 1, ...SLASH_PLAIN };
    const mine = !this.layerHooks || by === this.layerHooks.me();
    const others = mine ? 1 : gfxOthers();
    playSlash((o, life, tick) => this.add(o, life, tick), x1, z1, x2, z2, Array.isArray(hits) ? hits : [], style, look, {
      particles: gfxParticles() * others * (TOUCH ? 0.5 : 1),
      extras: gfxQuality() > 0 && others > 0,
    });
  }

  /**
   * Player `by`'s pet picked up the drop at (x, z) (owner 2026-11-27, src/shared/sim/petLoot.ts): a small glow in the
   * drop's colour hops in an arc to the player. Within the graphics menu ("ปิด" or others hidden = nothing for others).
   */
  petLoot(x: number, z: number, by: number, kind: 'gold' | 'item' | 'potion' | 'stone'): void {
    const mine = !this.layerHooks || by === this.layerHooks.me();
    if (!mine && (gfxOthers() <= 0 || gfxQuality() <= 0)) return;
    const color = kind === 'gold' ? '#ffd34a' : kind === 'potion' ? '#ff6a8a' : kind === 'stone' ? '#b98aff' : '#8fe8ff';
    const s = this.glowSprite(color, 0.45, 1);
    s.position.set(x, 0.3, z);
    const mat = s.material;
    let trail = 0;
    this.add(s, 0.5, (k, dt) => {
      const to = this.posOf?.(by) ?? { x, z };
      const e = k * k * (3 - 2 * k);
      s.position.x = x + (to.x - x) * e;
      s.position.z = z + (to.z - z) * e;
      s.position.y = 0.3 + 0.7 * e + Math.sin(Math.PI * k) * 1.2;
      s.scale.setScalar(0.45 * (1 - 0.4 * k));
      mat.opacity = k < 0.85 ? 1 : (1 - k) / 0.15;
      trail += dt;
      if (trail > 0.06 && gfxQuality() > 0) {
        trail = 0;
        this.puff(s.position.x, s.position.y, s.position.z, color, 0.25, 0.25);
      }
    });
  }

  /** Player `by`'s pet got too far fetching drops and is back beside it (the drawn pet jumps there, net/online.ts): a puff. */
  petHome(x: number, z: number, by: number): void {
    const mine = !this.layerHooks || by === this.layerHooks.me();
    if (gfxQuality() <= 0 || (!mine && gfxOthers() <= 0)) return;
    this.puff(x, 0.3, z, '#ffffff', 0.4, 0.3);
  }

  /**
   * A dash cosmetic played as if player `p` had just dashed to where it stands, along its facing (the shop's
   * try-on and the "play again" button: only on this screen, the character doesn't move).
   */
  dashDemo(id: string, p: { id: number; x: number; z: number; faceX: number; faceZ: number; warpOn?: () => boolean }): boolean {
    const ang = Math.atan2(p.faceZ, p.faceX);
    const sx = p.x - Math.cos(ang) * DASH_DIST;
    const sz = p.z - Math.sin(ang) * DASH_DIST;
    // A mage with Warp sees it as it really plays: the two rings (owner 2026-11-27).
    if (p.warpOn?.() && DASH_STYLE[id] && currentBalance().fxLayer.dashNew) {
      this.warp(sx, sz, p.x, p.z, p.id, id);
      return true;
    }
    const k = (t: number) => Math.min(1, t / DASH_TIME);
    return this.dashWith(id, sx, sz, ang, p.id, (t) => ({ x: sx + (p.x - sx) * k(t), z: sz + (p.z - sz) * k(t) }));
  }

  /** The level-up cosmetic a player shows (set by the game: the worn one, yours with the shop's try-on). */
  levelUpOf: ((id: number) => string | undefined) | null = null;
  /** Where a worn style drew its own "LEVEL UP !" title lately (the game then skips the floating text there). */
  private titles: { x: number; z: number; at: number }[] = [];

  levelUp(x: number, z: number, by?: number): void {
    const id = by === undefined ? undefined : this.levelUpOf?.(by);
    if (this.levelUpWith(id, x, z, by)) return;
    this.oldLevelUp(x, z);
  }

  /**
   * Plays the level-up cosmetic `id` at (x, z) (following player `by`), within the player's graphics menu.
   * False = not a level-up cosmetic, or /admin turned them off (the caller plays the old gold column).
   */
  levelUpWith(id: string | undefined, x: number, z: number, by?: number): boolean {
    const style = id ? LEVELUP_STYLE[id] : undefined;
    if (!id || !style || !currentBalance().fxLayer.luNew) return false;
    const look = levelUpLookOf(cosTune(id));
    const mine = by === undefined || !this.layerHooks || by === this.layerHooks.me();
    const q = gfxQuality();
    const others = mine ? 1 : gfxOthers();
    playLevelUp((o, life, tick) => this.add(o, life, tick), x, z, style, look, {
      particles: gfxParticles() * others * (TOUCH ? 0.5 : 1),
      extras: q > 0 && others > 0,
      follow: by === undefined ? undefined : () => this.posOf?.(by) ?? null,
    });
    if (look.text) {
      const now = performance.now();
      this.titles = this.titles.filter((t) => now - t.at < 1500);
      this.titles.push({ x, z, at: now });
    }
    return true;
  }

  /** A worn level-up style drew its own title at (x, z) just now (no floating "LEVEL UP!" on top of it). */
  drewLevelUpTitle(x: number, z: number): boolean {
    const now = performance.now();
    return this.titles.some((t) => now - t.at < 1500 && Math.abs(t.x - x) < 1 && Math.abs(t.z - z) < 1);
  }

  /** The level-up look of a player who wears no level-up cosmetic: a gold column. */
  private oldLevelUp(x: number, z: number): void {
    const m = this.mat('#ffd34a', 0.6);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 4, 8, 1, true), m);
    col.position.set(x, 2, z);
    this.add(col, 1.2, (k) => {
      m.opacity = 0.6 * (1 - k);
      col.scale.set(1 + k * 0.5, 1 + k, 1 + k * 0.5);
    });
    this.ring(x, z, 3, '#ffd34a', 0.8);
    this.burst(x, 1, z, '#ffe27a', 16, 5);
  }

  marker(x: number, z: number): void {
    const m = this.mat('#8cff8c', 0.9, true, fxTex.ring);
    const mesh = this.decal(m);
    mesh.position.set(x, 0.06, z);
    this.add(mesh, 0.35, (k) => {
      mesh.scale.setScalar(0.6 * (1 - k) + 0.1);
      m.opacity = 0.9 * (1 - k);
    });
  }

  /** Visual only: a fireball falling onto (x, z) over `duration`. */
  meteor(x: number, z: number, duration: number, by?: number): void {
    if (this.quarks?.meteorFall(x, z, duration, by)) return;
    const shot = this.shotSprite('#ff7a2a', 1.6);
    const s = shot?.sprite ?? this.glowSprite('#ff7a2a', 1.8);
    let last = 0;
    this.add(s, duration, (k) => {
      const e = k * k;
      s.position.set(x - 4 * (1 - e), 14 * (1 - e) + 0.4, z - 4 * (1 - e));
      // Falling straight down the screen, so the flame trails upward.
      shot?.update(k - last, 0, 0);
      if (shot) s.material.rotation = -Math.PI / 2;
      last = k;
    });
  }
}

/**
 * Touch drag-to-aim guide (mobile plan 3.3): a line along the aimed direction, sized to the skill's reach
 * (with a ring at its end for skills that burst there), or a circle on the ground where an area skill lands.
 * Drawn with plain Three.js shapes, no images. One persistent guide, moved every frame while a finger aims.
 */
export class AimGuide {
  private readonly group = new THREE.Group();
  private readonly line: THREE.Mesh;
  private readonly lineEdge: THREE.Mesh;
  private readonly spot = new THREE.Group();
  private readonly spotEdge: THREE.Mesh;
  private readonly spotDisc: THREE.Mesh;

  constructor(scene: THREE.Scene, color = '#9fd8ff') {
    // Drawn over trees and props (no depth test): an aim hidden behind a tree is no use.
    const mat = (opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    // A 1-unit strip from the origin along +x, stretched to the reach; a thin bright centre line on top.
    this.line = new THREE.Mesh(flat(new THREE.PlaneGeometry(1, 0.7).translate(0.5, 0, 0)), mat(0.3));
    this.lineEdge = new THREE.Mesh(flat(new THREE.PlaneGeometry(1, 0.1).translate(0.5, 0, 0)), mat(0.9));
    this.lineEdge.position.y = 0.005;
    this.spotDisc = new THREE.Mesh(flat(new THREE.CircleGeometry(1, 64)), mat(0.25));
    this.spotEdge = new THREE.Mesh(flat(new THREE.RingGeometry(0.93, 1, 64)), mat(0.85));
    this.spot.add(this.spotDisc, this.spotEdge);
    this.line.renderOrder = this.lineEdge.renderOrder = this.spotDisc.renderOrder = this.spotEdge.renderOrder = 50;
    this.group.add(this.line, this.lineEdge);
    this.group.position.y = 0.08;
    this.spot.position.y = 0.09;
    this.group.visible = this.spot.visible = false;
    scene.add(this.group, this.spot);
  }

  /** A line from (x, z) along `angle` (radians, atan2(dz, dx)) for `length` units; `endRadius` adds a ring at its end. */
  showLine(x: number, z: number, angle: number, length: number, endRadius = 0): void {
    this.group.visible = true;
    this.group.position.x = x;
    this.group.position.z = z;
    this.group.rotation.y = -angle;
    this.line.scale.x = this.lineEdge.scale.x = length;
    if (endRadius > 0) this.placeSpot(x + Math.cos(angle) * length, z + Math.sin(angle) * length, endRadius);
    else this.spot.visible = false;
  }

  /** A circle of `radius` on the ground at (x, z), for skills that land on a spot. */
  showCircle(x: number, z: number, radius: number): void {
    this.group.visible = false;
    this.placeSpot(x, z, radius);
  }

  hide(): void {
    this.group.visible = this.spot.visible = false;
  }

  private placeSpot(x: number, z: number, radius: number): void {
    this.spot.visible = true;
    this.spot.position.x = x;
    this.spot.position.z = z;
    this.spot.scale.setScalar(radius);
  }
}
