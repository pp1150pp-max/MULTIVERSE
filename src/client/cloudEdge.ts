// Clouds around the screen edge when the camera is zoomed out (owner 2026-12-10): zoomed all the way out it feels like
// looking down from high up through drifting cloud; zooming back in thins them until they are gone at the standard
// zoom. Drawn by code (soft puffs on a canvas, used as two drifting picture layers), above the game picture and
// below the name tags / damage numbers (#float-layer) and the HUD. Values in /admin → "กล้องในเกม" (cameraTuning.ts).

import type { CameraConfig } from '../shared/cameraTuning';
import { CAMERA_MAX_VIEW } from '../shared/cameraTuning';

/** The cloud picture's size; it is stretched over the whole screen (soft puffs hide the stretch). */
const W = 640;
const H = 360;

/** A small fixed random (same clouds every time). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** One layer of puffs hugging the edges, thicker in the corners, clear in the middle. */
function drawLayer(seed: number, puffs: number): string {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const r = rng(seed);
  // A faint haze over everything, a little more towards the edges.
  const haze = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, W * 0.62);
  haze.addColorStop(0, 'rgba(255,250,240,0.10)');
  haze.addColorStop(1, 'rgba(255,250,240,0.55)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, W, H);
  const puff = (x: number, y: number, rad: number, colour: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${colour},${a})`);
    g.addColorStop(0.55, `rgba(${colour},${a * 0.55})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < puffs; i++) {
    // A point on the border, then pulled in a little (mostly near the edge).
    const side = Math.floor(r() * 4);
    const along = r();
    const inset = Math.pow(r(), 2.2) * H * 0.32;
    const x = side === 0 ? along * W : side === 1 ? W - inset : side === 2 ? along * W : inset;
    const y = side === 0 ? inset : side === 1 ? along * H : side === 2 ? H - inset : along * H;
    // Corners get bigger puffs.
    const corner = Math.min(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y)) / (H * 0.9);
    const rad = (36 + r() * 70) * (1.5 - Math.min(1, corner) * 0.6);
    puff(x + rad * 0.12, y + rad * 0.16, rad, '150,162,186', 0.22); // a soft grey-blue underside
    puff(x, y, rad, '255,251,244', 0.7);
  }
  return cv.toDataURL('image/png');
}

export class CloudEdge {
  private readonly el: HTMLDivElement;
  private shown = -1;

  constructor(after: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'cloud-edge';
    const a = document.createElement('div');
    const b = document.createElement('div');
    a.className = 'cloud-layer cloud-a';
    b.className = 'cloud-layer cloud-b';
    a.style.backgroundImage = `url(${drawLayer(7, 110)})`;
    b.style.backgroundImage = `url(${drawLayer(23, 70)})`;
    this.el.append(a, b);
    after.after(this.el);
    this.el.style.opacity = '0';
  }

  /** Thickness from the zoom: none at the standard view (or closer), /admin's most at the furthest zoom out. */
  update(view: number, cam: CameraConfig): void {
    const span = CAMERA_MAX_VIEW - cam.view;
    const t = !cam.cloudOn || span <= 0 ? 0 : Math.max(0, Math.min(1, (view - cam.view) / span));
    // Eased so a small zoom out shows only a wisp, and the last steps thicken quickly.
    const alpha = Math.round(t * t * (3 - 2 * t) * (cam.cloudPct / 100) * 100) / 100;
    if (alpha === this.shown) return;
    this.shown = alpha;
    this.el.style.opacity = String(alpha);
    this.el.style.visibility = alpha > 0 ? 'visible' : 'hidden';
  }
}
