// Sprites for simulation entities. Each view reads its entity every frame; the simulation never
// touches Three.js, so the same entities can come from a local Sim or (later) the server.
import { DebuffFx } from './debuffFx';
import { buffCircle, debuffCircle, MagicCircle } from './magicCircles';
import * as THREE from 'three';
import type { Player } from '../shared/sim/Player';
import type { Monster } from '../shared/sim/Monster';
import { itemArt } from '../shared/data/items';
import { STONE_COLOR } from '../shared/data/stones';
import { MONSTERS } from '../shared/data/monsters';
import { LOOT_POP_TIME, type Loot } from '../shared/sim/Loot';
import type { SimEvent } from '../shared/sim/types';
import { SpriteActor } from './SpriteActor';
import { OrbRing } from './orbs';
import { CosmeticRig, rideScale, ridePose } from './cosmeticViews';
import { shownCos } from './cosLook';
import { orbItemLook } from '../shared/orbItems';
import { AnimatedActor, strideRate, type Actor, type AnimSet } from './AnimatedActor';
import { RigActor, swordRigReady } from './rig/RigActor';
import { paperSwordOn } from './rig/paperSwitch';
import { ModularActor, modularClass } from './modular/ModularActor';
import { sameLook, type CharLook } from '../shared/data/charLook';
import { rigLookOf } from '../shared/rigLookTuning';
import { currentBalance } from '../shared/balance';
import { finOnly } from '../shared/sim/maelstromMoves';
import { animSets, decalTex, fxTex, sheets, skinAnimSet } from './assets';
import { BOSS_ORDER, PassiveAura, type Effects, type ShotSprite } from './effects';
import type { ProjectileLike } from './backend';
import { SUM_NEAR, SUM_RIGHT, TO_CAMERA } from '../shared/isoProjection';

type AnimEvent = Extract<SimEvent, { t: 'anim' }>;

/**
 * Enhancement aura by tier (+7 / +10 / +13 / +15 on the best worn item). Placeholder look until the
 * real art exists: a glow on the ground, and sparks rising from the higher tiers.
 */
/** World size of the crater a dead player lies in (the player is about 1.9 units tall). */
const CRATER_SIZE = 3.2;
/**
 * The lying body in the last death frame stands about 0.7 units above the feet line on its billboard (paper art,
 * 2026-11-22), which the camera shows over the ground about 1 unit behind the player (fxLayer.craterBack, /admin), so
 * the crater moves back to sit under it.
 */
const craterBack = (): number => currentBalance().fxLayer.craterBack;
/**
 * How much bigger a monster is drawn than its def says: the kraken and its arms in its room (/admin card "คราเคน (บอส)", owner
 * 2026-11-27: bigger arms). Read when its view is made.
 */
const drawScale = (m: Monster): number => {
  const mv = currentBalance().moves;
  return m.def.id === 'kraken_arm' ? mv['kraken.armSize'] ?? 1 : m.def.id === 'kraken' ? mv['kraken.bossSize'] ?? 1 : 1;
};

const AURA: { color: string; size: number; sparks: number }[] = [
  { color: '', size: 0, sparks: 0 },
  { color: '#6fb8ff', size: 1.5, sparks: 0 },
  { color: '#c56dff', size: 1.9, sparks: 3 },
  { color: '#ff9a2e', size: 2.3, sparks: 6 },
  { color: '#ffd34a', size: 2.7, sparks: 12 },
];

/** How long a diving shark knight's body still shows (its dive pictures) before only the fin is left; the fin's height. */
const DIVE_SHOWN = 0.35;
const FIN_SIZE = 1.5;

/** The aura's opacity before it breathes. */
const AURA_ALPHA = 0.7;

let smoothGlowTex: THREE.Texture | null = null;
/**
 * The aura's glow picture filtered smoothly. The shared one (fxTex.glow) is 32 px of hard steps drawn as hard pixels:
 * stretched to the +15 aura's size each texel is several screen pixels, and as the aura breathes in size its pixel
 * edges jump every frame, which showed as flicker (owner 2026-11-23, worse the bigger and brighter the aura).
 */
function smoothGlow(): THREE.Texture {
  if (!smoothGlowTex) {
    smoothGlowTex = fxTex.glow.clone();
    smoothGlowTex.magFilter = THREE.LinearFilter;
    smoothGlowTex.minFilter = THREE.LinearFilter;
    smoothGlowTex.needsUpdate = true;
  }
  return smoothGlowTex;
}

/** The gold of the light around a player who just got up with a phoenix feather. */
const GUARD_GOLD = '#ffd04a';

export class PlayerView {
  actor: Actor;
  /** The skin whose pictures the actor draws (its cosmetic id), or undefined for the class's own. */
  private skinId: string | undefined;
  /** The modular look the actor draws (ModularActor), or undefined for the class's pictures. */
  private modLook: CharLook | undefined;
  private aura: THREE.Mesh | null = null;
  /** One orb per worn item at +7 or higher (on top of the aura). */
  private readonly orbs: OrbRing;
  /** Wings, mount, pet and aura cosmetics. */
  private readonly cos: CosmeticRig;
  private auraTier = 0;
  private clock = 0;
  private combo = 0;
  private lastAttackAt = -99;
  private crater: THREE.Mesh | null = null;
  /** Ground speed actually seen on screen (smoothed), and where the player was last frame. */
  private seenSpeed = 0;
  private lastX = NaN;
  private lastZ = NaN;
  /** Shown instead of the character while the Bog Witch's curse lasts. */
  private toad: SpriteActor | null = null;
  /** The worn passive's aura under the feet, and which passive it was made for. */
  private passiveAura: PassiveAura | null = null;
  private passiveId: string | undefined;
  /** A magic circle under the feet while a skill buff runs (magicCircles.ts). */
  private circle: MagicCircle;
  /** Gold light around the body while untouchable after a phoenix-feather revive (made on first use). */
  private guardGlow: THREE.Sprite | null = null;

  /** `mine`: your own character (the modular one is drawn live: its hair sways, it blinks). */
  constructor(readonly p: Player, private readonly scene: THREE.Scene, private readonly mine = false) {
    this.modLook = this.wantModular();
    this.actor = this.makeActor();
    scene.add(this.actor.group);
    this.circle = new MagicCircle(this.actor.group, 1.7);
    this.orbs = new OrbRing(scene, p.id * 3.7);
    this.cos = new CosmeticRig(scene);
    this.sync();
    // Came into view (or logged in) while already lying dead: no fall, just the body in its crater.
    if (!p.alive) {
      this.showDead(true);
      this.cos.skipDeathFade();
    }
  }

  /** The class's own pictures, or a worn skin's (`skin`, its missing animations already filled from the class). */
  private makeActor(skin?: AnimSet): Actor {
    const p = this.p;
    const anim = skin ?? animSets[p.cls.id];
    const animated = anim ? new AnimatedActor(anim, 0.4) : null;
    // The modular character (docs/systems/modular-char.md): never over a skin; the old pictures stay under it.
    if (animated && !skin && this.modLook) return new ModularActor(animated, p.cls.id, this.modLook, this.mine);
    // The papercraft sword knight trial (rig/RigActor.ts): only in a browser with the switch on, once it has loaded.
    // Never over a skin: the rig would draw the knight's body on top.
    const rig = animated && !skin && p.cls.id === 'sword' && paperSwordOn() ? swordRigReady() : null;
    return rig && animated ? new RigActor(animated, rig) : (animated ?? new SpriteActor(sheets[p.cls.id], 1.9, 0.4));
  }

  /**
   * A worn skin (docs/systems/cosmetics.md "สกิน"): its pictures replace the class's once loaded (the class's are drawn
   * meanwhile). Yours includes the shop's try-on. Off on /admin (Balance.skinShow) = the class's own for everyone.
   */
  private updateSkin(): void {
    const p = this.p;
    const def = currentBalance().skinShow ? shownCos(p, 'skin') : undefined;
    const set = def?.skinKey && def.cls === p.cls.id ? skinAnimSet(p.cls.id, def.skinKey) : undefined;
    const id = set ? def!.id : undefined;
    const mod = set ? undefined : this.wantModular();
    if (id === this.skinId && (mod === this.modLook || sameLook(mod, this.modLook))) return;
    this.skinId = id;
    this.modLook = mod;
    const old = this.actor;
    const visible = old.group.visible;
    this.scene.remove(old.group);
    old.dispose();
    this.actor = this.makeActor(set);
    this.actor.group.visible = visible;
    this.scene.add(this.actor.group);
    this.circle.dispose();
    this.circle = new MagicCircle(this.actor.group, 1.7);
    this.sync();
    // Lying dead: straight to the last frame, as when coming into view dead.
    if (!p.alive) this.showDead(true);
  }

  /** The look to draw as a modular character: the switch on, a look chosen, and the class has the art (else undefined). */
  private wantModular(): CharLook | undefined {
    const p = this.p;
    return currentBalance().modularChar.on && p.look && modularClass(p.cls.id) ? p.look : undefined;
  }

  update(dt: number, fx: Effects): void {
    const p = this.p;
    this.clock += dt;
    this.updateSkin();
    this.actor.face(p.faceX, p.faceZ);
    // The old dash's glow puffs; a worn dash cosmetic draws its own instead (the dash button only, not a skill's charge).
    if (p.isDashing && !(p.dashKind === 'dash' && fx.dashCosmeticShown(p.id)) && Math.random() < 0.7) fx.puff(p.x, 0.9, p.z, p.dashKind === 'charge' ? '#ffcf7a' : '#cfe8ff', 0.25, 1.1);
    this.matchStride(dt);
    this.actor.setRide?.(ridePose(p));
    if (this.actor instanceof RigActor) {
      const look = rigLookOf(currentBalance().rigLook, p.seenGear.wpn, p.seenGear.arm);
      this.actor.setLook(look.armor, look.weapon);
    }
    this.actor.update(dt, p.moving, p.isDashing ? 14 : undefined);
    this.placeCrater();
    this.updateAura(dt, fx);
    // Owner 2026-11-10: the orbs stay while dead (only the aura goes).
    this.orbs.update(this.clock, p.x, p.z, p.orbs, true, orbItemLook(shownCos(p, 'orb')?.id) ?? null);
    this.cos.update(dt, p, fx);
    this.updateToad(dt, fx);
    this.updateGuardBlink(dt, fx);
    this.updatePassiveAura(dt);
    this.circle.set(p.alive && p.toadT <= 0 ? buffCircle(p.buffBits, p.buffSkill) : null);
    this.circle.update(dt);
    this.sync();
  }

  /** The aura of the worn passive (owner 2026-11-15: everyone sees it), hidden while dead or a toad. */
  private updatePassiveAura(dt: number): void {
    const p = this.p;
    const id = p.skillBook.worn.passive;
    if (id !== this.passiveId) {
      this.passiveId = id;
      this.disposePassiveAura();
      this.passiveAura = PassiveAura.for(id);
      if (this.passiveAura) this.scene.add(this.passiveAura.mesh);
    }
    if (!this.passiveAura) return;
    this.passiveAura.mesh.visible = p.alive && p.toadT <= 0;
    this.passiveAura.update(dt, p.x, p.z);
  }

  private disposePassiveAura(): void {
    if (!this.passiveAura) return;
    this.scene.remove(this.passiveAura.mesh);
    this.passiveAura.dispose();
    this.passiveAura = null;
  }

  /**
   * Cursed: the marsh's own Bog Toad (its sprite and idle animation, owner 2026-11-10) sits where the
   * character stands, with a puff each time it appears or goes.
   */
  private updateToad(dt: number, fx: Effects): void {
    const p = this.p;
    const on = p.alive && p.toadT > 0;
    if (on !== !!this.toad?.group.visible) {
      fx.puff(p.x, 0.8, p.z, '#9a7aff', 0.8, 1.6);
      this.actor.group.visible = !on;
      if (!this.toad) {
        const def = MONSTERS.bog_toad;
        this.toad = new SpriteActor(sheets[def.id], def.height, def.radius * 1.1);
        this.scene.add(this.toad.group);
      }
      this.toad.group.visible = on;
    }
    if (!this.toad?.group.visible) return;
    this.toad.group.position.set(p.x, 0, p.z);
    this.toad.face(p.faceX, p.faceZ);
    this.toad.update(dt, false, 6);
  }

  /**
   * Untouchable after a phoenix-feather revive, everyone sees it: a gold light glowing around the body with gold sparks
   * rising (owner 2026-11-21, /admin fxLayer.guardGlow). Off = the character blinks instead (owner 2026-11-20).
   */
  private updateGuardBlink(dt: number, fx: Effects): void {
    const p = this.p;
    const toad = p.alive && p.toadT > 0;
    const guard = p.alive && p.guardT > 0 && !toad;
    const glow = guard && currentBalance().fxLayer.guardGlow;
    const off = guard && !glow && Math.floor(this.clock * 8) % 2 === 0;
    this.actor.group.visible = !toad && !off;
    if (glow && !this.guardGlow) {
      this.guardGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: fxTex.glow, color: GUARD_GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6,
      }));
      this.scene.add(this.guardGlow);
    }
    if (!this.guardGlow) return;
    this.guardGlow.visible = glow;
    if (!glow) return;
    const pulse = Math.sin(this.clock * 4);
    this.guardGlow.position.set(p.x, p.topY * 0.5, p.z);
    this.guardGlow.scale.set(2.3 + pulse * 0.15, 2.9 + pulse * 0.15, 1);
    this.guardGlow.material.opacity = 0.5 + pulse * 0.12;
    if (Math.random() < 10 * dt) {
      const ang = Math.random() * Math.PI * 2;
      fx.puff(p.x + Math.cos(ang) * 0.45, 0.3 + Math.random() * 1.2, p.z + Math.sin(ang) * 0.45, GUARD_GOLD, 0.7, 0.3);
    }
  }

  /**
   * Plays the run cycle as fast as the player really moves, so each step covers the same ground: slow at
   * the start (few long steps instead of many short ones), quicker with move speed, slowed or iced alike.
   */
  private matchStride(dt: number): void {
    const p = this.p;
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const v = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt;
      // Snapshots arrive in steps: smooth over ~0.25 s, and ignore teleports (zone change, respawn).
      if (v < 40) this.seenSpeed += (v - this.seenSpeed) * Math.min(1, dt * 4);
    }
    this.lastX = p.x;
    this.lastZ = p.z;
    if (this.actor.setStride) {
      this.actor.setStride(strideRate(this.seenSpeed));
    }
  }

  private updateAura(dt: number, fx: Effects): void {
    const p = this.p;
    const tier = p.alive ? Math.max(0, Math.min(AURA.length - 1, p.aura)) : 0;
    if (tier !== this.auraTier) {
      this.auraTier = tier;
      this.disposeAura();
      if (tier > 0) {
        const mat = new THREE.MeshBasicMaterial({
          map: fxTex.glow, color: AURA[tier].color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: AURA_ALPHA,
        });
        this.aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        this.aura.rotation.x = -Math.PI / 2;
        this.aura.renderOrder = -1;
        this.scene.add(this.aura);
      }
    }
    if (!this.aura) return;
    const a = AURA[tier];
    // Breathing, tuned on /admin → ปรับสมดุล → เอฟเฟกต์สกิล (fxLayer.enhAura*).
    const fl = currentBalance().fxLayer;
    const mat = this.aura.material as THREE.MeshBasicMaterial;
    const map = fl.enhAuraSmooth ? smoothGlow() : fxTex.glow;
    if (mat.map !== map) {
      mat.map = map;
      mat.needsUpdate = true;
    }
    const wave = Math.sin(this.clock * fl.enhAuraSpeed);
    const pulse = 1 + wave * fl.enhAuraPulse;
    mat.opacity = Math.min(1, AURA_ALPHA * fl.enhAuraGlow * (1 + wave * fl.enhAuraBreath));
    this.aura.position.set(p.x, 0.06, p.z);
    this.aura.scale.set(a.size * pulse, a.size * pulse, 1);
    if (a.sparks && Math.random() < a.sparks * fl.enhSparkRate * dt) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * a.size * 0.35;
      fx.puff(p.x + Math.cos(ang) * r, 0.2, p.z + Math.sin(ang) * r, a.color, 0.9, 0.35, fl.enhSparkFadeIn, 0.8 * fl.enhSparkGlow);
    }
  }

  private disposeAura(): void {
    if (!this.aura) return;
    this.scene.remove(this.aura);
    this.aura.geometry.dispose();
    (this.aura.material as THREE.Material).dispose();
    this.aura = null;
  }

  private sync(): void {
    this.actor.group.position.x = this.p.x;
    this.actor.group.position.z = this.p.z;
    // Sitting on a mount.
    this.actor.group.position.y = this.p.alive ? this.cos.seat(this.p) : 0;
    // Riding: drawn bigger, with the mount and the wings (see rideScale).
    this.actor.group.scale.setScalar(this.p.alive ? rideScale(this.p) : 1);
  }

  /** Cycles attack → attack_2 → attack_3 while hits keep coming within a second. */
  private playAttack(duration?: number): void {
    const names = ['attack', 'attack_2', 'attack_3'].filter((n) => this.actor.has(n));
    if (!names.length) return;
    this.combo = this.clock - this.lastAttackAt < 1 ? (this.combo + 1) % names.length : 0;
    this.lastAttackAt = this.clock;
    this.actor.play(names[this.combo], { duration });
  }

  onAnim(ev: AnimEvent): void {
    if (ev.name === 'attack') this.playAttack(ev.duration);
    else if (ev.fallback === 'attack') {
      // A dedicated skill animation wins over the dash animation a movement skill just started.
      if (this.actor.has(ev.name)) {
        this.actor.reset();
        this.actor.play(ev.name);
      } else if (!this.p.isDashing) this.playAttack(ev.duration);
    } else this.actor.play(ev.name, { duration: ev.duration });
  }

  /** A copy of the character's picture as drawn now, for a dash afterimage (dashFx.ts); null = none to copy. */
  ghost(): THREE.Sprite | null {
    if (!this.actor.group.visible || !(this.actor instanceof AnimatedActor)) return null;
    return this.actor.snapshot();
  }

  onDied(): void {
    this.showDead(false);
  }

  private showDead(atEnd: boolean): void {
    this.actor.reset();
    if (!this.actor.play('death', { hold: true, atEnd })) {
      this.actor.setOpacity(0.4);
      return;
    }
    // Only with the death animation: a fading stand-in standing in a crater would look odd.
    const tex = decalTex.deathCrater;
    if (!tex || this.crater) return;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    this.crater = new THREE.Mesh(new THREE.PlaneGeometry(CRATER_SIZE, CRATER_SIZE).rotateX(-Math.PI / 2), mat);
    // Away from the camera (TO_CAMERA; B looks from +x +z).
    this.placeCrater();
    this.crater.renderOrder = -1;
    this.scene.add(this.crater);
  }

  /**
   * Under the body: placed again every frame, as the body slides from where this screen saw it die to where the server
   * has it (owner 2026-11-23: the body lay off to one side of its crater).
   */
  private placeCrater(): void {
    if (!this.crater) return;
    const back = craterBack();
    this.crater.position.set(this.p.x - back * TO_CAMERA[0], 0.03, this.p.z - back * TO_CAMERA[1]);
  }

  private disposeCrater(): void {
    if (!this.crater) return;
    this.scene.remove(this.crater);
    this.crater.geometry.dispose();
    (this.crater.material as THREE.Material).dispose();
    this.crater = null;
  }

  onRevived(): void {
    this.disposeCrater();
    this.actor.reset();
    this.actor.setOpacity(1);
    this.actor.play('revive');
    this.sync();
  }

  dispose(): void {
    this.circle.dispose();
    this.disposeAura();
    if (this.guardGlow) {
      this.scene.remove(this.guardGlow);
      this.guardGlow.material.dispose();
    }
    this.disposePassiveAura();
    if (this.toad) {
      this.scene.remove(this.toad.group);
      this.toad.dispose();
    }
    this.orbs.dispose();
    this.cos.dispose();
    this.disposeCrater();
    this.scene.remove(this.actor.group);
    this.actor.dispose();
  }
}

export class MonsterView {
  readonly actor: SpriteActor;
  /** Its debuffs' effects on the body (debuffFx.ts). */
  private readonly debuffFx: DebuffFx;
  /** A magic circle under it while a debuff runs, tinted by the debuff (magicCircles.ts). */
  private readonly circle: MagicCircle;
  /** The opacity last set while alive (faded ghosts). */
  private opacity = 1;
  /** A diving shark knight: seconds it has been under, the fin drawn for it then, and when the next spray comes. */
  private underT = 0;
  private fin: THREE.Sprite | null = null;
  private sprayT = 0;

  constructor(readonly m: Monster, private readonly scene: THREE.Scene) {
    const scale = drawScale(m);
    // A keg the captain kicks is drawn with the cove's powder keg picture (a map prop, one view); the Ghost Captain's shades as him.
    const sheet = sheets[m.def.move === 'barrel' ? 'powder_keg' : m.def.move === 'shade' || m.def.move === 'double' ? 'ghost_captain' : m.def.id];
    this.actor = new SpriteActor(sheet, m.def.height * scale, m.def.radius * 1.1 * scale);
    // Over its own skill pictures (Effects: `under`), which go after the ground layer.
    if (m.shownAsBoss) this.actor.sprite.renderOrder = BOSS_ORDER;
    this.debuffFx = new DebuffFx(this.actor.group);
    this.circle = new MagicCircle(this.actor.group, Math.max(1.4, m.def.radius * 3));
    this.actor.face(m.faceX, m.faceZ);
    scene.add(this.actor.group);
    this.update(0, null);
  }

  /** A Sim 'anim' event (paperMoves.ts): a powder-keg runner's fuse ('attack') holds the lit keg (owner 2026-11-28). */
  onAnim(name: string, duration?: number): void {
    const fuse = name === 'attack' && this.m.def.move === 'keg' && this.m.freed;
    this.actor.play(fuse ? 'fuse' : name, { duration });
  }

  update(dt: number, fx: Effects | null): void {
    const m = this.m;
    this.updateDive(dt, fx);
    // A ship prisoner that threw its ball runs free (sheet move 'run': no ball at the leg, owner 2026-11-25).
    if (m.def.move === 'chainball') this.actor.setWalkMove(m.freed ? 'run' : 'walk');
    // A powder-keg prisoner's last run: running with the lit keg (sheet move 'charge').
    if (m.def.move === 'keg') this.actor.setWalkMove(m.freed ? 'charge' : 'walk');
    if (fx) this.debuffFx.update(dt, m, fx);
    this.circle.set(m.alive ? debuffCircle(m.debuffs, m.debuffSkill) : null);
    this.circle.update(dt);
    const g = this.actor.group;
    g.position.x = m.x;
    g.position.z = m.z;
    this.actor.setLift(m.lift);
    if (!m.alive) {
      this.actor.setOpacity(Math.max(0, 1 - m.deadT / 0.8));
      g.position.y = -m.deadT * 0.25;
      return;
    }
    // A faded monster (a ghost, the Ghost Captain's warp, a diving shark or Kraken) shows as a faint shimmer.
    const op = m.fade ? currentBalance().fxLayer.ghostAlpha : 1;
    if (op !== this.opacity) {
      this.opacity = op;
      this.actor.setOpacity(op);
    }
    this.actor.face(m.faceX, m.faceZ);
    // A keg the captain kicked rocks from side to side as it rolls (sim/captainMoves.ts).
    if (m.def.move === 'barrel') this.actor.sprite.material.rotation = Math.sin(performance.now() / 55) * 0.3;
    // The fight is off (walking home): drop a long move, such as the crab's hide.
    if ((m.def.brain || m.def.extraMoves) && m.state === 'return') this.actor.reset();
    this.actor.update(dt, m.moving, m.state === 'idle' ? 6 : 10);
  }

  /**
   * A shark knight under the ground (finOnly): once its dive pictures have shown, the whole body (shadow and debuffs too)
   * is hidden and only a fin swims where it is, throwing up spray.
   */
  private updateDive(dt: number, fx: Effects | null): void {
    const m = this.m;
    const under = m.alive && finOnly(m);
    this.underT = under ? this.underT + dt : 0;
    const hidden = under && this.underT >= DIVE_SHOWN;
    this.actor.group.visible = !hidden;
    if (!hidden) {
      this.disposeFin();
      return;
    }
    if (!this.fin) {
      const sheet = sheets.fx_shark_fin;
      this.fin = new THREE.Sprite(new THREE.SpriteMaterial({ map: sheet.texture, transparent: true, depthWrite: false }));
      this.fin.center.set(0.5, 0.15);
      this.fin.scale.set(FIN_SIZE * sheet.cellAspect, FIN_SIZE, 1);
      this.scene.add(this.fin);
    }
    // Bobbing as it swims.
    this.fin.position.set(m.x, Math.sin(this.underT * 12) * 0.08, m.z);
    this.sprayT -= dt;
    if (fx && this.sprayT <= 0) {
      this.sprayT = 0.08;
      fx.puff(m.x + (Math.random() - 0.5) * 0.9, 0.15, m.z + (Math.random() - 0.5) * 0.9, '#bfe8ff', 0.4, 0.45);
    }
  }

  private disposeFin(): void {
    if (!this.fin) return;
    this.scene.remove(this.fin);
    this.fin.material.dispose();
    this.fin = null;
  }

  dispose(): void {
    this.disposeFin();
    this.circle.dispose();
    this.debuffFx.dispose();
    this.scene.remove(this.actor.group);
    this.actor.dispose();
  }
}

/** A monster's shot, drawn from its own picture and pointing the way it flies (the picture points right). */
function enemyShotSprite(art: string, size: number): THREE.Sprite {
  const sheet = sheets[`fx_${art}`];
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sheet.texture, alphaTest: 0.5, transparent: false }));
  s.scale.set(size * sheet.cellAspect, size, 1);
  return s;
}

export class ProjectileView {
  private readonly sprite: THREE.Sprite;
  private readonly shot: ShotSprite | null;
  private readonly art: boolean;
  private lastX: number;
  private lastZ: number;

  constructor(readonly pr: ProjectileLike, private readonly scene: THREE.Scene, private readonly fx: Effects) {
    this.art = !!pr.o.art;
    this.shot = pr.o.art ? null : fx.shotSprite(pr.o.color, pr.o.size, pr.by);
    this.sprite = pr.o.art ? enemyShotSprite(pr.o.art, pr.o.size) : this.shot?.sprite ?? fx.glowSprite(pr.o.color, pr.o.size);
    this.lastX = pr.x;
    this.lastZ = pr.z;
    scene.add(this.sprite);
    this.update();
  }

  update(): void {
    const pr = this.pr;
    this.sprite.position.set(pr.x, 0.85, pr.z);
    if (this.art) {
      const dx = pr.x - this.lastX;
      const dz = pr.z - this.lastZ;
      // Turned to its heading on screen (the camera's turn; up squashed 0.7 as before).
      if (dx || dz) this.sprite.material.rotation = Math.atan2(-(dx * SUM_NEAR[0] + dz * SUM_NEAR[1]) * 0.7, dx * SUM_RIGHT[0] + dz * SUM_RIGHT[1]);
      this.lastX = pr.x;
      this.lastZ = pr.z;
    } else if (this.shot) {
      // Works out its heading from how it moved, so local and online shots behave the same.
      this.shot.update(1 / 60, pr.x - this.lastX, pr.z - this.lastZ);
      this.lastX = pr.x;
      this.lastZ = pr.z;
    } else if (Math.random() < 0.5) {
      this.fx.puff(pr.x, 0.85, pr.z, pr.o.color, 0.18, pr.o.size * 0.6);
    }
  }

  dispose(): void {
    this.scene.remove(this.sprite);
    if (this.shot) this.shot.dispose();
    else this.sprite.material.dispose();
  }
}

const GLOW: Record<string, string> = { uncommon: '#62d862', rare: '#4fa0ff', epic: '#c56dff', legendary: '#ff9a2e' };

export class LootView {
  private readonly sprite: THREE.Sprite;
  private readonly glow: THREE.Sprite | null = null;

  constructor(readonly l: Loot, private readonly scene: THREE.Scene, fx: Effects) {
    const k = l.kind;
    const key = k.type === 'gold' ? 'icon_coin'
      : k.type === 'potion' ? `icon_potion_${k.pot}`
      : k.type === 'stone' ? `icon_stone_${k.stone}`
      : itemArt(k.item);
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: (sheets[key] ?? sheets.icon_stone_mystery_box).texture, alphaTest: 0.5, transparent: true }));
    const size = k.type === 'item' ? 0.85 : 0.55;
    this.sprite.scale.set(size, size, 1);
    // Drawn after the glow, so the rarity light sits behind the picture instead of washing it out.
    this.sprite.renderOrder = 2;
    scene.add(this.sprite);
    if (k.type === 'stone') {
      this.glow = fx.glowSprite(STONE_COLOR[k.stone], 1.5, 0.55);
      scene.add(this.glow);
    } else if (k.type === 'item' && k.item.rarity !== 'common') {
      this.glow = fx.glowSprite(GLOW[k.item.rarity], 1.5, 0.55);
      scene.add(this.glow);
    }
    this.update();
  }

  update(): void {
    const l = this.l;
    const k = Math.min(1, l.t / LOOT_POP_TIME);
    const px = l.fromX + (l.x - l.fromX) * k;
    const pz = l.fromZ + (l.z - l.fromZ) * k;
    const y = k < 1 ? 0.3 + Math.sin(k * Math.PI) * 1.2 : 0.3 + Math.sin(l.t * 3) * 0.06;
    this.sprite.position.set(px, y, pz);
    this.glow?.position.set(px, 0.3, pz);
    // Blink during the last 5 seconds.
    const blink = l.t > l.life - 5 && Math.floor(l.t * 6) % 2 === 0;
    this.sprite.visible = !blink;
    if (this.glow) this.glow.visible = !blink;
  }

  dispose(): void {
    this.scene.remove(this.sprite);
    this.sprite.material.dispose();
    if (this.glow) {
      this.scene.remove(this.glow);
      this.glow.material.dispose();
    }
  }
}

/** Keeps one view per entity in sync with a list that the simulation adds to and removes from. */
export class ViewSet<E, V extends { dispose(): void }> {
  private readonly views = new Map<E, V>();

  constructor(private readonly make: (e: E) => V) {}

  sync(list: readonly E[], each?: (v: V) => void): void {
    const alive = new Set(list);
    for (const [e, v] of this.views) {
      if (!alive.has(e)) {
        v.dispose();
        this.views.delete(e);
      }
    }
    for (const e of list) {
      let v = this.views.get(e);
      if (!v) {
        v = this.make(e);
        this.views.set(e, v);
      }
      each?.(v);
    }
  }

  get(e: E): V | undefined {
    return this.views.get(e);
  }

  values(): IterableIterator<V> {
    return this.views.values();
  }
}
