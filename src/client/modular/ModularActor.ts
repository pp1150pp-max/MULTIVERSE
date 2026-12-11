// The modular (paper-doll) character in the game (docs/systems/modular-char.md, owner 2026-12-10).
//
// Wraps the class's usual AnimatedActor the way RigActor does: the old sprite keeps running underneath all the time
// and decides what is shown; this draws only standing, running and attacking (the art has those three) and hands
// everything else (death, riding, revive, skills with their own pictures, dash) back to the old sprite. Until the art
// has loaded, or if it fails, the old sprite simply stays.
//
// One view only, 3/4 facing left; facing right is the whole picture mirrored (the far arm is never flipped on its own).
// Other players: each look is drawn once into sheets shared by everyone with that look. Your own character is drawn
// live every frame instead, so its long hair sways and it blinks (owner 2026-12-10: only your own).
import * as THREE from 'three';
import type { Actor, AnimatedActor, PlayOpts } from '../AnimatedActor';
import { lowMemOn } from '../lowMem';
import { currentBalance } from '../../shared/balance';
import { toScreen } from '../../shared/isoProjection';
import type { CharLook } from '../../shared/data/charLook';
import type { ClassId } from '../../shared/types';
import { bodySheets, drawFrame, headParts, MOD_ACTS, modManifestNow, TOP, type BodySheets, type HeadParts, type ModAct, type ModClass } from './compose';

/**
 * World units per baked pixel (S = 0.6 cells) at 100%. The old sprites stand 1.875 units from feet to the top of the hair
 * (200 px of a 256-px frame = 2.4 units, measured on the sword's idle, owner 2026-12-10: the new figure was smaller);
 * the modular figure is about 257 baked px with a mid-height hairstyle (249 long hair … 270 spiky), so 1.875 / 257.
 */
const UNIT = 0.0073;
/** Per class: the mage's big hat adds about 40 baked px on top, so its body is drawn a bit smaller to stand as tall as the old mage. */
const CLASS_K: Record<string, number> = { sword: 1, gunslinger: 1, mage: 0.88 };
/** Frames per second: idle (one breath of 12 frames), the run (8 frames a stride, at the old run's pace). */
/** Pixels fainter than this are not drawn at all (everything above it is blended; the old pictures cut at 0.5). */
const EDGE = 0.02;
const IDLE_FPS = 5;
const RUN_FPS = 16;
/** An attack with no duration from the server. */
const ATTACK_S = 0.6;
/** Your own character is redrawn at most this often (the sway and blink). */
const LIVE_FPS = 30;

const actOf = (shown: string): ModAct | null =>
  shown === 'idle' ? 'idle' : shown === 'run' || shown === 'run_attack' ? 'walk' : shown.startsWith('attack') ? 'attack' : null;

/** Whether a class has modular art in this build (the manifest has loaded and lists it). */
export function modularClass(cls: ClassId): boolean {
  return !!modManifestNow()?.classes[cls];
}

const lookKey = (l: CharLook): string => `${l.g}|${l.hair}|${l.hc}|${l.tone}|${l.eyes}|${l.ec}|${l.mouth}`;

interface Shared { refs: number; ready: Promise<Record<ModAct, THREE.CanvasTexture> | null>; tex: Record<ModAct, THREE.CanvasTexture> | null }
/** Sheets of a look, shared by every player who wears it. */
const sheets = new Map<string, Shared>();

async function bakeSheets(body: BodySheets, head: HeadParts): Promise<Record<ModAct, THREE.CanvasTexture>> {
  const out = {} as Record<ModAct, THREE.CanvasTexture>;
  const c = body.cls;
  for (const act of MOD_ACTS) {
    const [cw, ch] = c.cell[act], n = c.frames[act], rows = Math.ceil(n / 4);
    const cv = Object.assign(document.createElement('canvas'), { width: cw * 4, height: (ch + TOP) * rows });
    const x = cv.getContext('2d')!;
    for (let i = 0; i < n; i++) drawFrame(x, body, head, act, i, (i % 4) * cw, Math.floor(i / 4) * (ch + TOP));
    const t = new THREE.CanvasTexture(cv);
    t.premultiplyAlpha = true;
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    out[act] = t;
    // one animation per task, so a new look never stalls a frame for long
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

function takeSheets(key: string, cls: ClassId, look: CharLook): Shared {
  let s = sheets.get(key);
  if (!s) {
    const made: Shared = { refs: 0, tex: null, ready: Promise.resolve(null) };
    made.ready = (async () => {
      const [body, head] = await Promise.all([bodySheets(cls, look.tone, lowMemOn()), headParts(look, cls)]);
      if (!body || !head || made.refs <= 0) return null;
      made.tex = await bakeSheets(body, head);
      if (made.refs <= 0) {
        for (const t of Object.values(made.tex)) t.dispose();
        made.tex = null;
      }
      return made.tex;
    })();
    s = made;
    sheets.set(key, s);
  }
  s.refs++;
  return s;
}

function dropSheets(key: string): void {
  const s = sheets.get(key);
  if (!s || --s.refs > 0) return;
  sheets.delete(key);
  if (s.tex) for (const t of Object.values(s.tex)) t.dispose();
  s.tex = null;
}

export class ModularActor implements Actor {
  readonly group = new THREE.Group();
  readonly height: number;
  private readonly sprite: THREE.Sprite;
  private readonly mat: THREE.SpriteMaterial;
  private readonly key: string;
  private shared: Shared | null = null;
  private tex: Record<ModAct, THREE.CanvasTexture> | null = null;
  /** Your own character: drawn live. */
  private live: { body: BodySheets; head: HeadParts; shut: HeadParts | null; cv: HTMLCanvasElement; tex: THREE.CanvasTexture; drawn: string; at: number } | null = null;
  private cls: ModClass | null = null;
  private sx = 0;
  private flip = false;
  private stride = 1;
  private t = 0;
  private act: ModAct = 'idle';
  private attack: { t: number; dur: number } | null = null;
  private flashT = 0;
  private clock = 0;
  private disposed = false;

  private readonly clsId: string;

  constructor(private readonly old: AnimatedActor, cls: ClassId, private readonly look: CharLook, mine: boolean) {
    this.clsId = cls;
    this.height = old.height;
    this.group.add(old.group);
    // Blended, not cut: a thin tip (the scarf's tail, a gun barrel) shrinks to a faint line when drawn small, and a cut-off at any
    // alpha made it blink out from frame to frame (owner 2026-12-10). Premultiplied so the faint edges have no dark fringe.
    this.mat = new THREE.SpriteMaterial({ alphaTest: EDGE, transparent: true, premultipliedAlpha: true, depthWrite: true });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.visible = false;
    this.group.add(this.sprite);
    this.key = `${cls}|${lookKey(look)}`;
    if (mine) void this.startLive(cls);
    else {
      this.shared = takeSheets(this.key, cls, look);
      void this.shared.ready.then((tex) => {
        if (this.disposed || !tex) return;
        this.tex = tex;
        this.cls = modManifestNow()?.classes[cls] ?? null;
      });
    }
  }

  private async startLive(cls: ClassId): Promise<void> {
    const look = this.look;
    const [body, head, shut] = await Promise.all([
      bodySheets(cls, look.tone, lowMemOn()), headParts(look, cls),
      look.eyes === 'open' ? headParts(look, cls, 'closed') : Promise.resolve(null),
    ]);
    if (this.disposed || !body || !head) return;
    const c = body.cls;
    const w = Math.max(...MOD_ACTS.map((a) => c.cell[a][0])), h = Math.max(...MOD_ACTS.map((a) => c.cell[a][1])) + TOP;
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const tex = new THREE.CanvasTexture(cv);
    tex.premultiplyAlpha = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    this.live = { body, head, shut, cv, tex, drawn: '', at: 0 };
    this.cls = c;
  }

  has(name: string): boolean {
    return this.old.has(name);
  }

  face(dx: number, dz: number): void {
    this.old.face(dx, dz);
    if (dx * dx + dz * dz < 1e-6) return;
    this.sx = toScreen(dx, dz)[0];
    // the art faces left: mirror when facing right; straight up / down keeps the last side
    if (Math.abs(this.sx) > 0.05) this.flip = this.sx > 0;
  }

  play(name: string, opts: PlayOpts = {}): boolean {
    const ok = this.old.play(name, opts);
    if (ok && name.startsWith('attack')) this.attack = { t: 0, dur: opts.duration ?? ATTACK_S };
    return ok;
  }

  reset(): void {
    this.old.reset();
    this.attack = null;
  }

  setRide(name: string | null): void {
    this.old.setRide(name);
  }

  setStride(rate: number): void {
    this.old.setStride(rate);
    this.stride = rate;
  }

  flash(): void {
    this.old.flash();
    this.flashT = 0.15;
  }

  setOpacity(o: number): void {
    this.old.setOpacity(o);
    this.mat.opacity = o;
  }

  update(dt: number, moving: boolean): void {
    this.old.update(dt, moving);
    this.clock += dt;
    if (this.attack) {
      this.attack.t += dt;
      if (this.attack.t >= this.attack.dur) this.attack = null;
    }
    const c = this.cls;
    const act = actOf(this.old.shownAnim);
    const ready = !!c && (!!this.tex || !!this.live) && currentBalance().modularChar.on;
    const draws = ready && act !== null;
    this.old.setSpriteVisible(!draws);
    this.sprite.visible = draws;
    if (!draws || !c || !act) return;
    if (act !== this.act) {
      this.act = act;
      this.t = 0;
    }
    const cfg = currentBalance().modularChar;
    this.t += act === 'walk' ? dt * this.stride * (cfg.runPct / 100) : dt;
    const n = c.frames[act];
    const frame = act === 'attack'
      ? Math.min(n - 1, Math.floor(((this.attack?.t ?? 0) / (this.attack?.dur ?? ATTACK_S)) * n))
      : Math.floor(this.t * (act === 'walk' ? RUN_FPS : IDLE_FPS)) % n;
    const [cw, ch] = c.cell[act];
    const H = ch + TOP;
    // size and feet: the cell's own, then the /admin size and shift
    // the owner's per-facing size and nudge of the old pictures (/admin → ท่าตัวละคร) apply to this figure too
    const tune = this.old.shownTune;
    const unit = UNIT * (CLASS_K[this.clsId] ?? 1) * (cfg.sizePct / 100) * (tune?.scale ?? 1);
    const w = cw * unit, h = H * unit;
    this.sprite.scale.set(w, h, 1);
    const [fx, fy] = c.feet[act];
    const cx = fx / cw;
    this.sprite.center.set((this.flip ? 1 - cx : cx) - (tune?.x ?? 0) / w, 1 - (fy + TOP) / H - (cfg.feetY / 100 + (tune?.y ?? 0)) / h);
    if (this.live) this.drawLive(act, frame, cw, H, cfg.sway, cfg.blink);
    else this.showSheet(act, frame, n);
    if (this.flashT > 0) {
      this.flashT -= dt;
      const k = Math.max(0, this.flashT) / 0.15;
      this.mat.color.setRGB(1, 1 - 0.65 * k, 1 - 0.65 * k);
    }
  }

  private setMap(t: THREE.Texture): void {
    if (this.mat.map === t) return;
    this.mat.map = t;
    this.mat.needsUpdate = true;
  }

  private showSheet(act: ModAct, frame: number, n: number): void {
    const t = this.tex![act];
    this.setMap(t);
    const rows = Math.ceil(n / 4), w = 1 / 4, h = 1 / rows;
    const col = frame % 4, row = Math.floor(frame / 4);
    const v = 1 - (row + 1) * h;
    if (this.flip) {
      t.repeat.set(-w, h);
      t.offset.set((col + 1) * w, v);
    } else {
      t.repeat.set(w, h);
      t.offset.set(col * w, v);
    }
  }

  private drawLive(act: ModAct, frame: number, cw: number, H: number, sway: boolean, blink: boolean): void {
    const L = this.live!;
    this.setMap(L.tex);
    const amp = sway ? 3 * Math.sin(this.clock * 1.92) + 1.2 * Math.sin(this.clock * 4.29) : 0;
    const shut = blink && !!L.shut && (this.clock % 3.4) < 0.14;
    const want = `${act}|${frame}|${shut ? 1 : 0}`;
    // redraw when the frame changes, and while the hair sways at most LIVE_FPS times a second
    if (want !== L.drawn || (sway && this.clock - L.at >= 1 / LIVE_FPS)) {
      const x = L.cv.getContext('2d')!;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, L.cv.width, L.cv.height);
      drawFrame(x, L.body, shut ? L.shut! : L.head, act, frame, 0, 0, 1, amp);
      L.tex.needsUpdate = true;
      L.drawn = want;
      L.at = this.clock;
    }
    const w = cw / L.cv.width, h = H / L.cv.height;
    const t = L.tex;
    if (this.flip) {
      t.repeat.set(-w, h);
      t.offset.set(w, 1 - h);
    } else {
      t.repeat.set(w, h);
      t.offset.set(0, 1 - h);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.old.dispose();
    this.mat.dispose();
    if (this.shared) dropSheets(this.key);
    this.shared = null;
    this.live?.tex.dispose();
    this.live = null;
  }
}
