// The full map's "whole floor" tab (owner 2026-11-29): the floor's painted picture (public/assets/sprites/paper/ui/
// floor_map_<n>.png, from art_templates/floor_maps/raw) with each map's name and levels on its island, the player's
// map marked, and the maps they cannot walk to now greyed with the reason. Rules: src/shared/floorMap.ts.
import type { Game } from './Game';
import { imgUrl } from './img';
import { drawMapIcon, facingAngle } from './mapIcons';
import type { MapView } from './fullmap';
import { FLOOR_SPOTS, floorHome, floorWalkLock, type FloorSpot } from '../shared/floorMap';
import { ZONES } from '../shared/data/zones';
import { POWER_CSS, POWER_ICON, fmtPower, powerColor, recShown, recommendedFor } from '../shared/power';
import { myPower } from './ui/powerHtml';

const pictures = new Map<number, HTMLImageElement>();

/** The floor's picture, loading on first ask (null until it has arrived). */
function picture(floor: number, onLoad: () => void): HTMLImageElement | null {
  let img = pictures.get(floor);
  if (!img) {
    img = new Image();
    img.onload = onLoad;
    img.src = imgUrl(`assets/sprites/paper/ui/floor_map_${floor}.png`);
    pictures.set(floor, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

export class FloorMapView {
  private readonly ctx: CanvasRenderingContext2D;
  private v: MapView = { k: 1, fx: 0, fy: 0 };
  private floor = 1;
  /** The island under the mouse, lit while it is one the player may walk to. */
  hover: string | null = null;

  constructor(canvas: HTMLCanvasElement, private readonly redraw: () => void) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(g: Game, floor: number, view: MapView, target: string | null): void {
    const ctx = this.ctx;
    const cv = ctx.canvas;
    const want = Math.round(cv.clientWidth * (window.devicePixelRatio || 1));
    if (want > 0 && cv.width !== want) cv.width = cv.height = want;
    const W = cv.width;
    const px = W / 640;
    this.v = view;
    this.floor = floor;
    const k = view.k;
    const ox = view.fx * W;
    const oy = view.fy * W;
    const at = (s: FloorSpot): [number, number] => [ox + s.x * W * k, oy + s.y * W * k];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = '#0c0818';
    ctx.fillRect(0, 0, W, W);
    cv.style.borderColor = '#c9a85a';
    const img = picture(floor, this.redraw);
    if (img) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, ox, oy, W * k, W * k);
    }

    const here = g.backend.zone;
    const home = floorHome(here);
    for (const s of FLOOR_SPOTS[floor] ?? []) {
      const [sx, sy] = at(s);
      const half = s.r * W * k;
      const lock = s.zone === home ? null : floorWalkLock(here, s.zone, g.player);
      // The island as a diamond (the picture draws them so), for the grey veil and the hover ring.
      const diamond = () => {
        ctx.beginPath();
        ctx.moveTo(sx, sy - half * 0.72);
        ctx.lineTo(sx + half, sy);
        ctx.lineTo(sx, sy + half * 0.72);
        ctx.lineTo(sx - half, sy);
        ctx.closePath();
      };
      if (lock) {
        diamond();
        ctx.fillStyle = 'rgba(20, 18, 24, 0.62)';
        ctx.fill();
      } else if (!lock && s.zone === this.hover && s.zone !== home) {
        diamond();
        ctx.lineWidth = 3 * px;
        ctx.strokeStyle = 'rgba(255, 224, 140, 0.95)';
        ctx.stroke();
      }
      const z = ZONES[s.zone];
      const name = z ? `${z.nameTh} Lv.${z.levels[0]}-${z.levels[1]}` : s.zone;
      pill(ctx, sx, sy - half * 0.72 - 6 * px, name, lock ? '#b9b2a6' : '#fff0c0', 13 * px);
      if (lock) pill(ctx, sx, sy + 4 * px, `🔒 ${lock}`, '#ff9a8a', 12 * px);
      // Power (owner 2026-11-30): the map's recommended Power, coloured against the player's.
      const rec = recShown() ? recommendedFor(s.zone) : null;
      if (rec && !lock) pill(ctx, sx, s.zone === home ? sy + 44 * px : sy + 4 * px, `${POWER_ICON} ${fmtPower(rec.power)}`, POWER_CSS[powerColor(myPower(g.player).total, rec.power)], 12 * px);
      if (s.zone === target) drawMapIcon(ctx, 'flag', sx + 22 * px, sy - 8 * px, 30 * px);
      if (s.zone === home) {
        drawMapIcon(ctx, 'player', sx, sy, 34 * px, facingAngle(g.player.faceX, g.player.faceZ));
        pill(ctx, sx, sy + 26 * px, 'คุณอยู่ที่นี่', '#9fe0ff', 11 * px);
      }
    }
  }

  /** The island under a mouse position (uses the last draw), or null. */
  hit(clientX: number, clientY: number): string | null {
    const cv = this.ctx.canvas;
    const rect = cv.getBoundingClientRect();
    const W = cv.width;
    const sx = ((clientX - rect.left) / rect.width) * W;
    const sy = ((clientY - rect.top) / rect.height) * W;
    const u = (sx - this.v.fx * W) / (W * this.v.k);
    const w = (sy - this.v.fy * W) / (W * this.v.k);
    let best: FloorSpot | null = null;
    let bd = Infinity;
    for (const s of FLOOR_SPOTS[this.floor] ?? []) {
      // Diamond distance, the islands' shape.
      const d = Math.abs(u - s.x) / s.r + Math.abs(w - s.y) / (s.r * 0.72);
      if (d < 1 && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best?.zone ?? null;
  }
}

/** A dark rounded label centred on x, its bottom at y. */
function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, colour: string, size: number): void {
  ctx.font = `600 ${size}px Kanit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + size;
  const h = size * 1.6;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h, w, h, h / 2);
  ctx.fillStyle = 'rgba(14, 10, 6, 0.82)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, size / 12);
  ctx.strokeStyle = 'rgba(201, 168, 90, 0.6)';
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y - h / 2 + size * 0.06);
}
