// Wings drawn from ONE wing picture (public/assets/sprites/paper/cosmetics/<id>_one.png, cut by tools/cut_cosmetics.cjs:
// 5 views × 3 flap frames, each frame's root at the cell's left edge half way down), mirrored into the pair
// (owner 2026-11-12, after the mock-ups):
// - front / back: the pair, behind the body from the front, over the back from behind;
// - side: the near wing over the back, the far one a little further back and darker behind the body;
// - diagonals: the front (or back) pair turned with the body: tilted, the far wing narrower; on the front
//   diagonal the near wing behind the body but over the cape where it reaches past the arm.
// Positions are in the class sheets' pixels (a body is 200 px tall), for a character facing LEFT on screen (as the
// pictures are); facing right mirrors everything.
import * as THREE from 'three';
import type { SheetInfo } from './assets';
import { ISO_DIR } from './world';
import { cloneShared } from './texShare';

/** World units per pixel of the class sheets (sprite.json: 256 px cells, 2.4 units tall). */
export const PX = 2.4 / 256;
const COS_CYCLE = [0, 1, 0, 2];

/** Screen right and screen up, as world directions (both square to the camera, so moving along them keeps the depth). */
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3(0, 1, 0).addScaledVector(ISO_DIR, -ISO_DIR.y).normalize();

/** One wing in a view: the sheet row, root (px, + = toward the back / down), mirrored, squeeze, tilt, in front, shade. */
interface WingPart { row: number; x: number; y: number; mirror: boolean; squeeze: number; tilt: number; front: boolean; shade?: number; order?: number }

/** What each view draws (index = view row: front, front diagonal, side, back diagonal, back), bottom layer first. */
function viewParts(view: number, tilt: number, squeeze: number): WingPart[] {
  switch (view) {
    case 0: return [
      { row: 0, x: -4, y: 0, mirror: false, squeeze: 1, tilt: 0, front: false },
      { row: 0, x: 4, y: 0, mirror: true, squeeze: 1, tilt: 0, front: false },
    ];
    case 1: return [
      { row: 0, x: 14, y: 0, mirror: true, squeeze, tilt, front: false },
      { row: 0, x: 14, y: 0, mirror: false, squeeze: 1, tilt, front: false },
    ];
    case 2: return [
      { row: 2, x: 20, y: -16, mirror: false, squeeze: 1, tilt: 0, front: false, shade: 0.7 },
      { row: 2, x: 10, y: -4, mirror: false, squeeze: 1, tilt: 0, front: true },
    ];
    case 3: return [
      { row: 4, x: 16, y: 10, mirror: false, squeeze, tilt: -tilt, front: true, order: 0 },
      { row: 4, x: 16, y: 10, mirror: true, squeeze: 1, tilt: -tilt, front: true, order: 1 },
    ];
    default: return [
      { row: 4, x: 4, y: 0, mirror: true, squeeze: 1, tilt: 0, front: true, order: 0 },
      { row: 4, x: -4, y: 0, mirror: false, squeeze: 1, tilt: 0, front: true, order: 1 },
    ];
  }
}

/** On the front diagonal, the near wing's part past the arm (this many px from the middle, toward the back) is drawn over the cape. */
// Owner 2026-12-04: 40 -> 28 so the wing is drawn over the pirate captain's long hair too, which swings past the
// old line when running and cut the wing with a straight vertical edge.
const PAST_ARM = 28;

export interface WingPose {
  /** The character's feet in the world (y = the rider's seat, 0 on foot). */
  x: number; y: number; z: number;
  /** Sheet view row (0 front … 4 back) and whether the character faces left on screen. */
  view: number; left: boolean;
  /** Root height above the feet, the wing picture's height scale, and how far from the body (depth) the wings sit. */
  back: number; size: number; depth: number;
  tilt: number; squeeze: number;
  /** Seconds of flapping (the frame comes from it) and frames per second. */
  t: number; fps: number;
  /** Extra world shift (the bench's per-view offsets). */
  dx: number; dy: number; dz: number;
  alpha: number;
}

/** A wing's tip may not hang lower than this above the ground: the ground and its rings are in the depth buffer and cut a tip that dips into them flat. */
const TIP_CLEARANCE = 0.06;

/**
 * Per sheet row and flap frame, the lowest opaque point of the wing as fractions of its cell (x from the root edge,
 * y from the top). Read once from the picture; null when it can't be read (not loaded yet), then nothing is lifted.
 */
function lowestPoints(sheet: SheetInfo): { x: number; y: number }[][] | null {
  const img = sheet.texture.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img || img.width < sheet.cols * 8 || typeof document === 'undefined') return null;
  try {
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, cv.width, cv.height).data;
    const cw = cv.width / sheet.cols;
    const ch = cv.height / sheet.rows;
    const rows: { x: number; y: number }[][] = [];
    for (let r = 0; r < sheet.rows; r++) {
      const cols: { x: number; y: number }[] = [];
      for (let c = 0; c < sheet.cols; c++) {
        let low = { x: 0, y: 0.5 };
        for (let y = Math.floor(ch) - 1; y >= 0; y--) {
          let hit = -1;
          for (let x = 0; x < Math.floor(cw); x++) {
            // alphaTest 0.5: only what is really drawn counts.
            if (px[(Math.floor(r * ch + y) * cv.width + Math.floor(c * cw + x)) * 4 + 3] > 128) { hit = x; break; }
          }
          if (hit >= 0) { low = { x: hit / cw, y: y / ch }; break; }
        }
        cols.push(low);
      }
      rows.push(cols);
    }
    return rows;
  } catch {
    return null;
  }
}

export class WingPair {
  private readonly parts: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.Texture }[] = [];
  private readonly lowest: { x: number; y: number }[][] | null;
  private readonly clip = new THREE.Plane();
  private alpha = 1;

  constructor(private readonly scene: THREE.Scene, private readonly sheet: SheetInfo) {
    // Two wings, plus the front diagonal's near wing again (cut past the arm).
    for (let i = 0; i < 3; i++) {
      const tex = cloneShared(sheet.texture);
      tex.repeat.set(1 / sheet.cols, 1 / sheet.rows);
      const mat = new THREE.SpriteMaterial({ map: tex, alphaTest: 0.5, transparent: false });
      const sprite = new THREE.Sprite(mat);
      scene.add(sprite);
      this.parts.push({ sprite, mat, tex });
    }
    this.parts[2].mat.clippingPlanes = [this.clip];
    this.lowest = lowestPoints(sheet);
  }

  update(w: WingPose): void {
    if (w.alpha !== this.alpha) {
      this.alpha = w.alpha;
      for (const p of this.parts) {
        p.mat.transparent = w.alpha < 1;
        p.mat.alphaTest = w.alpha < 1 ? 0.02 : 0.5;
        p.mat.opacity = w.alpha;
        p.mat.needsUpdate = true;
      }
    }
    const img = this.sheet.texture.image as { width: number; height: number };
    const cellH = img.height / this.sheet.rows;
    const cellW = img.width / this.sheet.cols;
    const h = cellH * PX * w.size;
    const col = COS_CYCLE[Math.floor(w.t * w.fps) % COS_CYCLE.length];
    const side = w.left ? 1 : -1;
    const feet = new THREE.Vector3(w.x, w.y, w.z);
    const list = viewParts(w.view, w.tilt, w.squeeze);
    // The front diagonal adds the near wing (the last part) again, over the body past the arm.
    const shown = w.view === 1 ? [...list, { ...list[1], front: true, order: 2 }] : list;
    this.parts.forEach((p, i) => {
      const part = shown[i];
      p.sprite.visible = !!part;
      if (!part) return;
      // Mirrored by flipping the picture (a sprite ignores a negative scale): the root moves to the right edge.
      const mirror = part.mirror !== !w.left;
      const u = 1 / this.sheet.cols;
      p.tex.repeat.set(mirror ? -u : u, 1 / this.sheet.rows);
      p.tex.offset.set((col + (mirror ? 1 : 0)) * u, 1 - (part.row + 1) / this.sheet.rows);
      p.sprite.center.set(mirror ? 1 - 1 / cellW : 1 / cellW, 0.5);
      p.sprite.scale.set(h * (cellW / cellH) * part.squeeze, h, 1);
      p.mat.rotation = -part.tilt * side;
      p.mat.color.setScalar(part.shade ?? 1);
      // Root on screen: `back` above the feet, then the part's px offset (x toward the back = right when facing left).
      const pos = feet.clone()
        .addScaledVector(UP, w.back - part.y * PX)
        .addScaledVector(RIGHT, part.x * PX * side)
        .add(new THREE.Vector3(w.dx, w.dy, w.dz))
        .addScaledVector(ISO_DIR, (part.front ? 1 : -1) * w.depth + (part.order ?? 0) * 0.01);
      // The lowest tip of any flap frame must stay above the ground, or the ground cuts it flat: lift the whole wing.
      const need = this.lowest ? this.tipLift(pos.y, part, h, h * (cellW / cellH) * part.squeeze) : 0;
      if (need > 0) pos.addScaledVector(UP, need);
      p.sprite.position.copy(pos);
    });
    if (w.view === 1) {
      // Keep only what lies past the arm, toward the back (screen right facing left).
      this.clip.normal.copy(RIGHT).multiplyScalar(side);
      this.clip.constant = -(this.clip.normal.dot(feet) + PAST_ARM * PX);
    }
  }

  /** How far (along screen up) a part must rise so that its lowest tip of every flap frame clears the ground. */
  private tipLift(rootY: number, part: WingPart, h: number, width: number): number {
    const rot = Math.abs(part.tilt);
    let need = 0;
    for (const low of this.lowest![part.row] ?? []) {
      // Below the root (the middle of the cell) and out from it, turned by the tilt: the worst case of the turn.
      const down = (low.y - 0.5) * h;
      const out = low.x * width;
      const drop = (down * Math.cos(rot) + out * Math.sin(rot)) * UP.y;
      need = Math.max(need, (TIP_CLEARANCE + drop - rootY) / UP.y);
    }
    return need;
  }

  dispose(): void {
    for (const p of this.parts) {
      this.scene.remove(p.sprite);
      p.tex.dispose();
      p.mat.dispose();
    }
  }
}
