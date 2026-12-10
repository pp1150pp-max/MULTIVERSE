// Draws the modular (paper-doll) character (docs/systems/modular-char.md), ported from the creation page mock
// (art: raw/final_swordsman/select_mock/create_mock_v3.html, page 3):
//   - the body of a class comes as pre-rendered sheets, `a` behind the head and `b` in front of it (tools/modular/bake.cjs);
//   - the head is put together once per look in "head layer space" (420 x 480): skin, eyes and mouth, the hair dyed from
//     grey, the class's headwear (mage hat, gunslinger goggles);
//   - each frame places the head with its own matrix (modular.json `T`), so the head follows the body's every move.
// Used by the in-game actor (ModularActor.ts) and the creation / dressing page (charCreate.ts). Browser only.
import { imgUrl } from '../img';
import { sizedUrl } from '../lowMem';
import { EYE_COLORS, HAIR_COLORS, type CharLook } from '../../shared/data/charLook';
import type { ClassId } from '../../shared/types';

export const MOD_DIR = 'assets/sprites/paper/modular/';
export type ModAct = 'idle' | 'walk' | 'attack';
export const MOD_ACTS: ModAct[] = ['idle', 'walk', 'attack'];

interface Wear {
  front: string; back: string | null;
  s0: number; origin: [number, number]; at: [number, number]; pivot: [number, number];
  brim?: [number, number][]; headW: number;
  values?: { all?: Fit; hair?: Record<string, Fit> };
}
interface Fit { dx: number; dy: number; s: number; r: number }
export interface ModClass {
  /** Cell size of each animation's sheet [w, h] (no headroom). */
  cell: Record<ModAct, [number, number]>;
  /** Feet in a cell [x, y]. */
  feet: Record<ModAct, [number, number]>;
  frames: Record<ModAct, number>;
  /** Per frame, head layer px -> cell px [a, b, c, d, e, f]. */
  T: Record<ModAct, number[][]>;
  /** Skin tones with overlays (t1 = the sheets as drawn). */
  tones: string[];
}
export interface ModManifest {
  s: number; cols: number; pin: [number, number]; layer: [number, number];
  classes: Partial<Record<ClassId, ModClass>>;
  wear: Partial<Record<ClassId, Wear>>;
}

/** Head layer space. */
const LW = 420, LH = 480;
/** Room above the head layer for hats (layer px). */
const PAD = 220;
/** Hair below this sways (the chin, so locks beside the face never slide under it); the collar (hair in front of the neck). */
const ROOT = 228, NECK = 240;
/** Headroom above each cell for hats (cell px at S = 0.6). */
export const TOP = 40;

// ------------------------------------------------------------ loading

let manifest: Promise<ModManifest | null> | null = null;
/** modular.json (null when the art is not there: everyone keeps the old pictures). */
export function modManifest(): Promise<ModManifest | null> {
  manifest ??= fetch(MOD_DIR + 'modular.json').then((r) => (r.ok ? (r.json() as Promise<ModManifest>) : null)).catch(() => null);
  return manifest;
}
let loadedManifest: ModManifest | null = null;
void modManifest().then((m) => (loadedManifest = m));
/** The manifest if it has loaded. */
export const modManifestNow = (): ModManifest | null => loadedManifest;

const images = new Map<string, Promise<HTMLImageElement | null>>();
/** A picture under the modular folder (null if missing). `half`: the low-memory mode's half copy when there is one. */
export function modImage(path: string, half = false): Promise<HTMLImageElement | null> {
  const url = MOD_DIR + path;
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = imgUrl(half ? sizedUrl(url) : url);
    });
    images.set(url, p);
  }
  return p;
}

const artOf = (cls: ClassId): string => (cls === 'sword' ? 'full' : cls);

// ------------------------------------------------------------ the head (once per look)

const canvas = (w: number, h: number): HTMLCanvasElement => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx2d = (c: HTMLCanvasElement): CanvasRenderingContext2D => c.getContext('2d')!;
/** A layer-space canvas (with the hat room on top); draw() works in plain layer coordinates. */
function layerCanvas(draw: (x: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = canvas(LW, LH + PAD);
  const x = ctx2d(c);
  x.translate(0, PAD);
  draw(x);
  return c;
}
/** A grey picture dyed by multiply, keeping its own transparency. */
function dyed(img: CanvasImageSource, color: string, w = LW, h = LH + PAD, dy = PAD): HTMLCanvasElement {
  const c = canvas(w, h), x = ctx2d(c);
  x.drawImage(img, 0, dy);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = color;
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(img, 0, dy);
  return c;
}

/** One finished head: hair behind the body, the face, hair in front, the headwear; all layer-space canvases (PAD on top). */
export interface HeadParts {
  back: HTMLCanvasElement;
  face: HTMLCanvasElement;
  front: HTMLCanvasElement;
  /** Whether `front` is real front hair (else it is the whole hair, cut where the body is below the chin). */
  hasFront: boolean;
  /** Headwear behind / in front, already placed (layer space). */
  wearBack: HTMLCanvasElement | null;
  wearFront: HTMLCanvasElement | null;
}

const headCache = new Map<string, Promise<HeadParts | null>>();
const headKey = (l: CharLook, cls: ClassId, eyes: string): string => `${cls}|${l.g}|${l.hair}|${l.hc}|${l.tone}|${eyes}|${l.ec}|${l.mouth}`;

/** The head for a look (eyes = its own, or 'closed' for the blink), cached. Null when a picture is missing. */
export function headParts(look: CharLook, cls: ClassId, eyes = look.eyes): Promise<HeadParts | null> {
  const key = headKey(look, cls, eyes);
  let p = headCache.get(key);
  if (!p) {
    p = buildHead(look, cls, eyes);
    headCache.set(key, p);
    if (headCache.size > 24) headCache.delete(headCache.keys().next().value!);
  }
  return p;
}

async function buildHead(l: CharLook, cls: ClassId, eyes: string): Promise<HeadParts | null> {
  const H = 'head/';
  const [skinI, eyesI, mouthI, maskI, hairI, irisI, frontI] = await Promise.all([
    modImage(`${H}skin_${l.hair}_${l.tone}.png`), modImage(`${H}feat_${l.g}_${eyes}_${l.tone}.png`), modImage(`${H}feat_${l.g}_${l.mouth}_${l.tone}.png`),
    modImage(`${H}mask_${l.hair}.png`), modImage(`${H}hair_${l.hair}.png`), modImage(`${H}iris_${l.g}_${eyes}.png`), modImage(`${H}hairf_${l.hair}.png`),
  ]);
  if (!skinI || !eyesI || !mouthI || !maskI || !hairI) return null;
  const hc = HAIR_COLORS[l.hc]?.[0] ?? HAIR_COLORS[0][0], ec = EYE_COLORS[l.ec]?.[0] ?? EYE_COLORS[0][0];
  const back = dyed(hairI, hc);
  const hasFront = !!frontI;
  const front = frontI ? dyed(frontI, hc) : back;
  const face = layerCanvas((x) => {
    x.drawImage(skinI, 0, 0);
    // eyes (grey iris x colour) and mouth, only on this hairstyle's skin
    const feat = canvas(LW, LH), f = ctx2d(feat);
    f.drawImage(eyesI, 0, 0);
    if (irisI) {
      const iris = canvas(LW, LH), k = ctx2d(iris);
      k.drawImage(eyesI, 0, 0);
      k.globalCompositeOperation = 'multiply';
      k.fillStyle = ec;
      k.fillRect(0, 0, LW, LH);
      k.globalCompositeOperation = 'destination-in';
      k.drawImage(irisI, 0, 0);
      f.drawImage(iris, 0, 0);
    }
    f.drawImage(mouthI, 0, 0);
    f.globalCompositeOperation = 'destination-in';
    f.drawImage(maskI, 0, 0);
    x.drawImage(feat, 0, 0);
  });
  const parts: HeadParts = { back, face, front, hasFront, wearBack: null, wearFront: null };
  const m = await modManifest();
  const w = m?.wear[cls];
  if (w) await addWear(parts, w, l.hair);
  return parts;
}

/** The class's headwear, placed with the fitting page's numbers; hair and head above a hat's brim are hidden. */
async function addWear(parts: HeadParts, w: Wear, hair: string): Promise<void> {
  const [front, back] = await Promise.all([modImage('wear/' + w.front), w.back ? modImage('wear/' + w.back) : Promise.resolve(null)]);
  if (!front) return;
  const v = w.values?.hair?.[hair] ?? w.values?.all ?? { dx: 0, dy: 0, s: 100, r: 0 };
  const m = new DOMMatrix();
  m.translateSelf(w.at[0] + (w.pivot[0] - w.origin[0]) * w.s0 + (v.dx / 100) * w.headW, w.at[1] + (w.pivot[1] - w.origin[1]) * w.s0 + (v.dy / 100) * w.headW);
  m.rotateSelf(v.r);
  m.scaleSelf((w.s0 * v.s) / 100, (w.s0 * v.s) / 100);
  m.translateSelf(-w.pivot[0], -w.pivot[1]);
  const place = (img: HTMLImageElement) => layerCanvas((x) => {
    x.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    x.drawImage(img, 0, 0);
  });
  parts.wearFront = place(front);
  parts.wearBack = back ? place(back) : null;
  if (!w.brim?.length) return;
  const p = w.brim.map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
  const clip = (img: HTMLCanvasElement) => layerCanvas((x) => {
    x.beginPath();
    x.moveTo(-50, p[0].y);
    for (const q of p) x.lineTo(q.x, q.y);
    x.lineTo(LW + 50, p[p.length - 1].y);
    x.lineTo(LW + 50, LH + 40);
    x.lineTo(-50, LH + 40);
    x.closePath();
    x.clip();
    x.drawImage(img, 0, -PAD);
  });
  const sameFront = parts.front === parts.back;
  parts.back = clip(parts.back);
  parts.front = sameFront ? parts.back : clip(parts.front);
  parts.face = clip(parts.face);
}

// ------------------------------------------------------------ one frame

/** The body sheets of a class and tone, loaded together. */
export interface BodySheets {
  cls: ModClass;
  a: Record<ModAct, HTMLImageElement>;
  b: Record<ModAct, HTMLImageElement>;
  /** Skin overlays (none for t1, or when the tone has none). */
  ta: Partial<Record<ModAct, HTMLImageElement>>;
  tb: Partial<Record<ModAct, HTMLImageElement>>;
}

const bodyCache = new Map<string, Promise<BodySheets | null>>();
/** A class's body sheets in a skin tone (null when the class has no modular art: the old pictures are used). */
export function bodySheets(cls: ClassId, tone: string, half = false): Promise<BodySheets | null> {
  const key = `${cls}|${tone}|${half ? 1 : 0}`;
  let p = bodyCache.get(key);
  if (!p) {
    p = (async () => {
      const m = await modManifest();
      const c = m?.classes[cls];
      if (!c) return null;
      const art = artOf(cls);
      const hasTone = tone !== 't1' && c.tones.includes(tone);
      const load = async (dir: string, name: (act: ModAct) => string) => {
        const imgs = await Promise.all(MOD_ACTS.map((act) => modImage(`${dir}/${name(act)}`, half)));
        return imgs.every(Boolean) ? (Object.fromEntries(MOD_ACTS.map((act, i) => [act, imgs[i]!])) as Record<ModAct, HTMLImageElement>) : null;
      };
      const [a, b, ta, tb] = await Promise.all([
        load('body', (act) => `${art}_${act}_a.png`), load('body', (act) => `${art}_${act}_b.png`),
        hasTone ? load('tone', (act) => `${art}_${tone}_${act}_a.png`) : null, hasTone ? load('tone', (act) => `${art}_${tone}_${act}_b.png`) : null,
      ]);
      if (!a || !b) return null;
      return { cls: c, a, b, ta: ta ?? {}, tb: tb ?? {} };
    })();
    bodyCache.set(key, p);
  }
  return p;
}

let bent: HTMLCanvasElement | null = null;
/** Draws a hair picture bent sideways: rows below ROOT shift by up to `amp` layer px at the tips. */
function drawSway(x: CanvasRenderingContext2D, img: HTMLCanvasElement, amp: number): void {
  if (Math.abs(amp) < 0.05) {
    x.drawImage(img, 0, -PAD);
    return;
  }
  bent ??= canvas(LW, LH + PAD);
  const b = ctx2d(bent);
  b.clearRect(0, 0, LW, LH + PAD);
  const root = ROOT + PAD;
  b.drawImage(img, 0, 0, LW, root, 0, 0, LW, root);
  for (let y = root; y < LH + PAD; y += 3) {
    const d = amp * Math.pow((y - root) / 110, 1.5);
    b.drawImage(img, 0, y, LW, 3, d, y, LW, 3);
  }
  x.drawImage(bent, 0, -PAD);
}

let over: HTMLCanvasElement | null = null;

/**
 * Draws frame `i` of `act` into the cell at (ox, oy) of `x` (cell px, TOP headroom included), at `k` times the baked
 * size. `amp` = the hair's sway (layer px).
 */
export function drawFrame(x: CanvasRenderingContext2D, body: BodySheets, head: HeadParts, act: ModAct, i: number, ox: number, oy: number, k = 1, amp = 0): void {
  const c = body.cls, [cw, ch] = c.cell[act];
  const n = c.frames[act], f = ((i % n) + n) % n;
  const T = c.T[act][f];
  const at = (img: HTMLImageElement) => {
    // the sheet may be the half copy: cells are fractions of the picture
    const sx = img.naturalWidth / sheetW(c, act), sy = img.naturalHeight / sheetH(c, act);
    x.drawImage(img, (f % COLS) * cw * sx, Math.floor(f / COLS) * ch * sy, cw * sx, ch * sy, ox, oy + TOP * k, cw * k, ch * k);
  };
  const toCell = (): void => {
    x.setTransform(T[0] * k, T[1] * k, T[2] * k, T[3] * k, ox + T[4] * k, oy + (T[5] + TOP) * k);
  };
  const base = x.getTransform();
  // headwear behind, hair behind
  toCell();
  if (head.wearBack) x.drawImage(head.wearBack, 0, -PAD);
  drawSway(x, head.back, amp);
  x.setTransform(base);
  at(body.a[act]);
  if (body.ta[act]) at(body.ta[act]!);
  toCell();
  x.drawImage(head.face, 0, -PAD);
  x.setTransform(base);
  // hair in front, except over the clothes below the chin
  const W = Math.ceil(cw * k), Hh = Math.ceil((ch + TOP) * k);
  over ??= canvas(W, Hh);
  if (over.width < W || over.height < Hh) {
    over.width = Math.max(over.width, W);
    over.height = Math.max(over.height, Hh);
  }
  const o = ctx2d(over);
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.clearRect(0, 0, over.width, over.height);
  o.setTransform(T[0] * k, T[1] * k, T[2] * k, T[3] * k, T[4] * k, (T[5] + TOP) * k);
  drawSway(o, head.hasFront ? head.front : head.back, amp);
  o.setTransform(1, 0, 0, 1, 0, 0);
  if (!head.hasFront) {
    const chinY = (T[1] * 189 + T[3] * NECK + T[5] + TOP) * k;
    o.save();
    o.globalCompositeOperation = 'destination-out';
    o.beginPath();
    o.rect(0, chinY, over.width, over.height);
    o.clip();
    const img = body.a[act], sx = img.naturalWidth / sheetW(c, act), sy = img.naturalHeight / sheetH(c, act);
    o.drawImage(img, (f % COLS) * cw * sx, Math.floor(f / COLS) * ch * sy, cw * sx, ch * sy, 0, TOP * k, cw * k, ch * k);
    o.restore();
  }
  x.drawImage(over, 0, 0, W, Hh, ox, oy, W, Hh);
  if (head.wearFront) {
    toCell();
    x.drawImage(head.wearFront, 0, -PAD);
    x.setTransform(base);
  }
  at(body.b[act]);
  if (body.tb[act]) at(body.tb[act]!);
}

const COLS = 4;
const sheetW = (c: ModClass, act: ModAct): number => COLS * c.cell[act][0];
const sheetH = (c: ModClass, act: ModAct): number => Math.ceil(c.frames[act] / COLS) * c.cell[act][1];
