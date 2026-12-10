// Clouds when the camera is zoomed out (owner 2026-12-10): zoomed all the way out it feels like looking down from
// high up, with separate clumps of cloud (some thin, some thick) drifting past on the wind, mostly around the screen
// edge; zooming back in thins them until they are gone at the standard zoom. Drawn by code on a canvas: a few cloud
// pictures made once, then moved every frame (only while any cloud shows). Above the game picture, below the name
// tags / damage numbers (#float-layer) and the HUD. Values in /admin → "กล้องในเกม" (cameraTuning.ts).

import type { CameraConfig } from '../shared/cameraTuning';
import { CAMERA_MAX_VIEW } from '../shared/cameraTuning';

/** Cloud pictures made once (different shapes and thickness). */
const KINDS = 7;
/** Clouds drifting over the screen at once. */
const COUNT = 22;
/** Wind (screen widths a second, before each cloud's own speed); a little downward, like the camera's slant. */
const WIND_X = 0.018;
const WIND_Y = 0.006;
/** Clouds live in this box around the screen (screen sizes), wrapping when they drift out. */
const LO = -0.35;
const HI = 1.35;

/** A small fixed random (same clouds every time). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** One clump: a lumpy top, a flatter bottom, a thicker core, a grey-blue underside. `dense` 0.35–1. */
function makeCloud(r: () => number, dense: number): HTMLCanvasElement {
  const W = 320;
  const H = 180;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const puffs: [number, number, number][] = [];
  const n = 9 + Math.floor(r() * 9);
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1; // across the clump
    const rad = (26 + r() * 30) * (1 - Math.abs(u) * 0.45);
    const x = W / 2 + u * W * 0.3;
    // Taller in the middle, flat along the bottom.
    const y = H * 0.62 - (1 - Math.abs(u)) * r() * H * 0.28;
    puffs.push([x, y, rad]);
  }
  const blob = (x: number, y: number, rad: number, colour: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${colour},${a})`);
    g.addColorStop(0.6, `rgba(${colour},${a * 0.75})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const [x, y, rad] of puffs) blob(x + 4, y + rad * 0.3, rad * 1.02, '138,152,180', 0.3 * dense); // underside shade
  for (const [x, y, rad] of puffs) blob(x, y, rad, '255,252,246', 0.62 * dense);
  for (const [x, y, rad] of puffs) blob(x - rad * 0.15, y - rad * 0.2, rad * 0.55, '255,255,255', 0.45 * dense); // sunlit tops
  return cv;
}

interface Cloud { x: number; y: number; kind: number; size: number; speed: number }

export class CloudEdge {
  private readonly cv: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly kinds: HTMLCanvasElement[] = [];
  private readonly clouds: Cloud[] = [];
  private shown = false;

  constructor(after: HTMLElement) {
    this.cv = document.createElement('canvas');
    this.cv.id = 'cloud-edge';
    this.ctx = this.cv.getContext('2d')!;
    after.after(this.cv);
    const r = rng(11);
    for (let k = 0; k < KINDS; k++) this.kinds.push(makeCloud(r, 0.35 + (k / (KINDS - 1)) * 0.65));
    for (let i = 0; i < COUNT; i++) {
      this.clouds.push({ x: LO + r() * (HI - LO), y: LO + r() * (HI - LO), kind: Math.floor(r() * KINDS), size: 0.22 + r() * 0.26, speed: 0.7 + r() * 0.6 });
    }
  }

  /**
   * Called every frame. Thickness from the zoom: none at the standard view (or closer), /admin's most at the furthest
   * zoom out. Clouds show around the edge; zoomed further out they also reach further in.
   */
  update(view: number, cam: CameraConfig, dt: number): void {
    const span = CAMERA_MAX_VIEW - cam.view;
    const t = !cam.cloudOn || span <= 0 ? 0 : Math.max(0, Math.min(1, (view - cam.view) / span));
    const alpha = t * t * (3 - 2 * t) * (cam.cloudPct / 100);
    if (alpha < 0.005) {
      if (this.shown) {
        this.shown = false;
        this.cv.style.visibility = 'hidden';
      }
      return;
    }
    if (!this.shown) {
      this.shown = true;
      this.cv.style.visibility = 'visible';
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.cv.width !== w || this.cv.height !== h) {
      this.cv.width = w;
      this.cv.height = h;
    }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);
    // The clear middle shrinks as the camera goes further out.
    const clear = 0.66 - t * 0.26;
    for (const c of this.clouds) {
      c.x += WIND_X * c.speed * dt;
      c.y += WIND_Y * c.speed * dt;
      if (c.x > HI) c.x -= HI - LO;
      if (c.y > HI) c.y -= HI - LO;
      const pic = this.kinds[c.kind];
      const cw = c.size * Math.max(w, h * 1.4);
      const ch = cw * (pic.height / pic.width);
      // How far the cloud's middle is from the screen's middle (0 middle, 1 at the edge, as an ellipse).
      const d = Math.hypot((c.x - 0.5) * 2, (c.y - 0.5) * 2);
      const edge = Math.max(0, Math.min(1, (d - clear) / 0.45));
      if (edge <= 0) continue;
      ctx.globalAlpha = alpha * edge;
      ctx.drawImage(pic, c.x * w - cw / 2, c.y * h - ch / 2, cw, ch);
    }
    ctx.globalAlpha = 1;
  }
}
