// Low-memory mode (owner 2026-12-02). An iPhone 11 (4 GB, iOS Safari) crashed right after the loading bar reached
// 100%: the game loaded every picture of every floor (825 files, ~1.6 GB of pixels) and sent them all to the GPU on
// the first frame, past what Safari lets one tab use. With this mode on:
//   - half-size copies (made by the build, tools/vite-sprites-webp.ts) of the big character, monster, effect and
//     ground pictures: a quarter of the memory;
//   - monsters and character classes start as an empty 1×1 picture and load the first time they are on screen
//     (scanLazy, each frame group), and are freed again `memFreeSec` after they were last on screen;
//   - the pictures go to the GPU as they are first drawn, not all behind the loading screen.
// Who gets it and every number are on /admin (fxLayer mem*, the "เอฟเฟกต์สกิล" card), read before login from
// GET /api/client-mem. The code's values (touch screens on) are what a first visit gets if that request fails.
import * as THREE from 'three';
import { checkMemConfig, CLIENT_MEM_PATH, codeFxLayer, memConfig, type MemConfig } from '../shared/fxLayerTuning';

let cfg: MemConfig = memConfig(codeFxLayer());
let on = false;
/** Full sizes of the pictures that have a half copy, by path under sprites/ (the build's sizes.json; none in dev). */
let sizes: Record<string, [number, number]> = {};

const SPRITES = 'assets/sprites/';
const MS = 2500;

async function getJson(url: string): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), MS);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    return r.ok ? await r.json() : undefined;
  } finally {
    clearTimeout(t);
  }
}

/** A touch screen without a mouse (the same test as touch/device.ts, which this page may not load). */
function touchScreen(): boolean {
  const canTouch = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  return canTouch && !matchMedia('(pointer: fine)').matches;
}

let init: Promise<void> | null = null;
/** Reads /admin's settings and decides for this page load (once; assets.ts waits for it before loading pictures). */
export function initLowMem(): Promise<void> {
  init ??= decide(touchScreen());
  return init;
}

async function decide(touch: boolean): Promise<void> {
  cfg = checkMemConfig(await getJson(CLIENT_MEM_PATH).catch(() => undefined));
  on = cfg.memMode === 2 || (cfg.memMode === 1 && touch);
  if (!on || import.meta.env.DEV) return;
  const s = await getJson(`${SPRITES}sizes.json`).catch(() => undefined);
  if (s && typeof s === 'object') sizes = s as Record<string, [number, number]>;
  console.info(`[lowMem] on: half ${cfg.memHalf} (≥${cfg.memHalfMin}px), lazy ${cfg.memLazy}, slow upload ${cfg.memSlowUpload}`);
}

export const lowMemOn = (): boolean => on;
/** Skip sending every picture to the GPU behind the first loading screen. */
export const slowUpload = (): boolean => on && cfg.memSlowUpload;

const key = (url: string): string => (url.startsWith(SPRITES) ? url.slice(SPRITES.length) : url);

/** The picture's full size, when the build listed it. */
export function fullSize(url: string): [number, number] | undefined {
  return sizes[key(url)];
}

/** The URL to load for `url`: its half copy when the mode wants one and the build made it. */
export function sizedUrl(url: string): string {
  const s = fullSize(url);
  return on && cfg.memHalf && s && Math.max(s[0], s[1]) >= cfg.memHalfMin ? url.replace(/\.png$/, '.half.png') : url;
}

/** Whether `url` can start empty and load when first seen (its size must be known up front). */
export const canLazy = (url: string): boolean => on && cfg.memLazy && !!fullSize(url);

// ------------------------------------------------------------ lazy pictures

/** The 1×1 stand-in while a picture is not loaded (made on first use: Node tests import this file). */
let empty: HTMLCanvasElement | null = null;
function EMPTY_IMG(): HTMLCanvasElement {
  if (!empty) {
    empty = document.createElement('canvas');
    empty.width = empty.height = 1;
  }
  return empty;
}

interface Group {
  urls: Map<string, THREE.Texture>;
  state: 'empty' | 'loading' | 'ready';
  seen: number;
  load?: Promise<void>;
}
const groups = new Map<string, Group>();
/** By the picture itself (Texture.source): actors draw copies of a sheet (texShare.ts cloneShared) that share it. */
const groupOf = new WeakMap<THREE.Source, Group>();
let fetchImage: (url: string) => Promise<HTMLImageElement> = () => Promise.reject(new Error('no loader'));

/** Set by assets.ts: how a picture is fetched and decoded. */
export function setLazyLoader(fn: (url: string) => Promise<HTMLImageElement>): void {
  fetchImage = fn;
}

/**
 * An empty texture for `url` that fills in when its group is first on screen. Pictures of one `group` load and free
 * together (a class's animations: seeing one means the others are needed soon). One texture per URL.
 */
export function lazyTexture(url: string, group: string): THREE.Texture {
  let g = groups.get(group);
  if (!g) groups.set(group, (g = { urls: new Map(), state: 'empty', seen: 0 }));
  let tex = g.urls.get(url);
  if (!tex) {
    tex = new THREE.Texture(EMPTY_IMG());
    tex.needsUpdate = true;
    g.urls.set(url, tex);
    groupOf.set(tex.source, g);
  }
  return tex;
}

function loadGroup(g: Group): Promise<void> {
  if (g.state !== 'empty') return g.load ?? Promise.resolve();
  g.state = 'loading';
  g.load = Promise.all([...g.urls].map(async ([url, tex]) => {
    try {
      const img = await fetchImage(url);
      if (g.state !== 'loading') return;
      tex.image = img;
      tex.needsUpdate = true;
    } catch (e) {
      console.warn('[lowMem]', (e as Error).message);
    }
  })).then(() => {
    if (g.state === 'loading') g.state = 'ready';
  });
  return g.load;
}

function freeGroup(g: Group): void {
  g.state = 'empty';
  g.load = undefined;
  for (const tex of g.urls.values()) {
    tex.dispose();
    tex.image = EMPTY_IMG();
    tex.needsUpdate = true;
  }
}

/** Loads a group now (the player's own class before entering the world). Resolves at once when it isn't lazy. */
export function preloadGroup(group: string): Promise<void> {
  const g = groups.get(group);
  if (!g) return Promise.resolve();
  g.seen = performance.now();
  return loadGroup(g);
}

/** Asks for a lazy texture's picture (e.g. the big map's monster icons); true when it is there already. */
export function wantTexture(tex: THREE.Texture): boolean {
  const g = groupOf.get(tex.source);
  if (!g) return true;
  g.seen = performance.now();
  void loadGroup(g);
  return g.state === 'ready';
}

function touch(tex: unknown, now: number): void {
  if (!(tex instanceof THREE.Texture)) return;
  const g = groupOf.get(tex.source);
  if (!g) return;
  g.seen = now;
  if (g.state === 'empty') void loadGroup(g);
}

let nextScan = 0;
/**
 * Every 0.25 s: marks the lazy pictures of everything visible in the scene as seen (loading those still empty) and
 * frees those not seen for `memFreeSec`.
 */
export function scanLazy(scene: THREE.Object3D, now: number): void {
  if (!groups.size || now < nextScan) return;
  nextScan = now + 250;
  scene.traverseVisible((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      touch((mat as THREE.MeshBasicMaterial).map, now);
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) touch(u[k]?.value, now);
    }
  });
  const old = now - cfg.memFreeSec * 1000;
  for (const g of groups.values()) if (g.state === 'ready' && g.seen < old) freeGroup(g);
}
