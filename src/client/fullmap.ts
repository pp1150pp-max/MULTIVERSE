import { t } from './i18n';
import type { Game } from './Game';
import type { NpcId } from '../shared/data/npcs';
import { MONSTERS } from '../shared/data/monsters';
import { zoneById } from '../shared/data/zones';
import { sheets } from './assets';
import { wantTexture } from './lowMem';
import { drawMapIcon, drawPin, facingAngle, partyDot } from './mapIcons';
import { bossShortName } from '../shared/bossRoom';
import type { MapIcon } from './mapIconNames';
import { bossRecommendedFor, recShown, recommendedFor, fmtPower, POWER_ICON, POWER_CSS, powerColor } from '../shared/power';
import { myPower } from './ui/powerHtml';
import { SUM_NEAR, SUM_RIGHT, groundToMap, mapSpan } from '../shared/isoProjection';

// The market broker borrows the merchant's marker until icons/map_market.png is painted.
export const NPC_MAP_ICON: Record<NpcId, MapIcon> = { seeker: 'seeker', merchant: 'merchant', blacksmith: 'blacksmith', keeper: 'keeper', broker: 'market', stylist: 'merchant', crystal: 'merchant', navigator: 'seeker' };

/** How a monster's level compares with the player's, as a colour for its spawn area and label. */
function dangerColour(monsterLevel: number, playerLevel: number): string {
  if (monsterLevel > playerLevel + 2) return '#ff8a7a';
  if (monsterLevel < playerLevel - 2) return '#a9d98a';
  return '#ffd98a';
}

interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * Zoom and pan of a map view (owner 2026-11-29): k = scale on top of the fit-to-window size (1 = whole map),
 * fx/fy = the picture's top-left corner as fractions of the canvas side (0 at k = 1, down to 1 - k).
 */
export interface MapView { k: number; fx: number; fy: number }
export const fitView = (): MapView => ({ k: 1, fx: 0, fy: 0 });

/**
 * Whole-zone map (M or click the minimap). Drawn turned like the camera, as the minimap (B: 45°, the zone a diamond; C: not turned).
 * Spawn areas are labelled from zone data; markers are what this client can see right now
 * (online that is only what is near the player).
 */
export class FullMap {
  private readonly ctx: CanvasRenderingContext2D;
  /** Centre and scale of the last draw, for turning a click back into world coordinates. */
  private c = 0;
  private sc = 1;
  private px = 1;
  /** The view of the last draw. */
  private v: MapView = fitView();

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** `pin` is the player's own pin for this zone, if any. */
  draw(g: Game, pin: { x: number; z: number } | null = null, view: MapView = fitView()): void {
    const ctx = this.ctx;
    const cv = ctx.canvas;
    // Keep the backing store sharp at the size CSS gives it.
    const want = Math.round(cv.clientWidth * (window.devicePixelRatio || 1));
    if (want > 0 && cv.width !== want) cv.width = cv.height = want;
    const W = cv.width;
    const px = W / 640; // text and marker sizes are designed for a 640px map
    const c = W / 2;
    const H = g.world.half;
    const sc = (W * 0.96) / (2 * H * mapSpan());
    const zone = g.backend.zone;
    const me = g.player;
    const k = view.k;
    const ox = view.fx * W;
    const oy = view.fy * W;
    const at = (x: number, z: number): [number, number] => {
      const [mx, my] = groundToMap(x, z);
      return [(c + mx * sc) * k + ox, (c + my * sc) * k + oy];
    };
    this.c = c;
    this.sc = sc;
    this.px = px;
    this.v = view;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(g.world.mapImage, ox, oy, W * k, W * k);
    cv.style.borderColor = g.world.mapEdge;

    const icon = (name: MapIcon, x: number, z: number, size: number, angle = 0) => drawMapIcon(ctx, name, ...at(x, z), size * px, angle);
    const dot = (x: number, z: number, r: number, color: string) => {
      const [sx, sy] = at(x, z);
      ctx.beginPath();
      ctx.arc(sx, sy, r * px, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.2 * px;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.stroke();
    };
    const area = (x: number, z: number, r: number, colour: string) => {
      const [sx, sy] = at(x, z);
      ctx.beginPath();
      ctx.arc(sx, sy, r * sc * k, 0, Math.PI * 2);
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.2 * px;
      ctx.setLineDash([5 * px, 4 * px]);
      ctx.strokeStyle = colour;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };

    // Spawn areas and the boss lair.
    for (const sp of zone.spawns) {
      const d = MONSTERS[sp.monster];
      area(sp.x, sp.z, Math.max(sp.radius, 2.5), dangerColour(d.levels[1], me.level));
    }
    // The boss in its room, or the summoner where it used to stand on its map.
    const b = zone.boss ? { x: zone.boss.x, z: zone.boss.z, monster: zone.boss.monster } : zone.lair && { x: zone.lair.x, z: zone.lair.z, monster: zone.lair.boss };
    if (b) area(b.x, b.z, 5, '#ff5a46');
    if (zone.safe) {
      // The walled town: a square in the world (a diamond on the map at 45°).
      const { x, z, half } = zone.safe;
      ctx.beginPath();
      for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.lineTo(...at(x + cx * half, z + cz * half));
      ctx.closePath();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = '#9fe0ff';
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.2 * px;
      ctx.strokeStyle = '#9fe0ff';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Live markers.
    for (const m of g.monsters) {
      if (!m.alive || m.shownAsBoss) continue;
      if (m.isHostile) icon('fight', m.x, m.z, 15);
      else dot(m.x, m.z, 2.8, '#f2a640');
    }
    for (const r of g.backend.terrain.restSpots) icon('camp', r.x, r.z, 20);
    const wg = g.backend.terrain.warpGate;
    if (wg) icon('portal', wg.x, wg.z, 26);
    for (const n of g.shownNpcs) icon(NPC_MAP_ICON[n.id], n.x, n.z, 22);
    for (const p of g.backend.players) if (p !== me && !g.party.memberOf(p)) icon('ally', p.x, p.z, 24, facingAngle(p.faceX, p.faceZ));
    // Party members on this map, wherever they are.
    for (const m of g.party.mapMates()) partyDot(ctx, ...at(m.x, m.z), 7 * px);

    // Labels go on top of every marker, each nudged clear of the ones already placed.
    const placed: Box[] = [];
    /** A dark pill with optional picture and text, centred on x. `step` is which way to dodge. */
    const label = (x: number, y: number, th: string, colour: string, opts: { size?: number; step?: number; art?: (ax: number, ay: number, s: number) => void } = {}) => {
      const text = t(th); // drawn on a canvas, so the page translator can't reach it
      const size = (opts.size ?? 12) * px;
      ctx.font = `600 ${size}px Kanit, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const art = opts.art ? size * 1.5 : 0;
      const w = ctx.measureText(text).width + art + 12 * px;
      const h = size + 8 * px;
      let top = y - h / 2;
      const hits = (t: number) => placed.some((q) => x - w / 2 < q.x1 && x + w / 2 > q.x0 && t < q.y1 && t + h > q.y0);
      for (let i = 0; i < 12 && hits(top); i++) top += (h + 2 * px) * (opts.step ?? -1);
      placed.push({ x0: x - w / 2, y0: top, x1: x + w / 2, y1: top + h });
      ctx.beginPath();
      ctx.roundRect(x - w / 2, top, w, h, h / 2);
      ctx.fillStyle = 'rgba(14, 10, 6, 0.82)';
      ctx.fill();
      ctx.lineWidth = 1 * px;
      ctx.strokeStyle = 'rgba(201, 168, 90, 0.55)';
      ctx.stroke();
      if (opts.art) opts.art(x - w / 2 + 5 * px + art / 2, top + h / 2, art);
      ctx.fillStyle = colour;
      ctx.fillText(text, x - w / 2 + art + 7 * px, top + h / 2 + 1 * px);
    };

    // The fixed places first, so the rest move out of their way.
    if (b) {
      const bd = MONSTERS[b.monster];
      const [bx, by] = at(b.x, b.z);
      icon('boss', b.x, b.z, 34);
      const name = `${bossShortName(bd.nameTh)} Lv.${bd.levels[0]}`;
      label(bx, by - 30 * px, zone.boss ? name : `แท่นเรียกบอส · ${name}`, '#ff9a8a', { size: 13 });
      // Power (owner 2026-11-30): what the boss wants, coloured against the player's.
      const brec = !recShown() ? null : zone.boss ? recommendedFor(zone.id) : bossRecommendedFor(zone.id);
      if (brec) label(bx, by - 50 * px, `${POWER_ICON} Power แนะนำ ${fmtPower(brec.power)}`, POWER_CSS[powerColor(myPower(me).total, brec.power)], { size: 12 });
    }
    if (zone.npcs) {
      const [cx, cy] = at(zone.start.x, zone.start.z);
      // Above the town rather than over it: the NPCs and often the player are standing there.
      label(cx, cy - 46 * px, zone.nameTh, '#fff0c0', {
        size: 13,
        art: (ax, ay, s) => drawMapIcon(ctx, 'camp', ax, ay, s),
      });
    }
    for (const pt of zone.portals) {
      const to = zoneById(pt.to);
      // A harbour pier whose map isn't in the game yet: named, and marked shut.
      const name = pt.soonName ? `${pt.soonName} (ยังไม่เปิด)` : to.nameTh;
      const [sx, sy] = at(pt.x, pt.z);
      icon('portal', pt.x, pt.z, 26);
      const prec = recShown() && !pt.soonName ? recommendedFor(to.id) : null;
      const lv = (pt.minLevel > 0 ? ` (Lv.${pt.minLevel}+)` : '') + (prec ? ` ${POWER_ICON} ${fmtPower(prec.power)}` : '');
      // Toward the middle of the map, so a portal near the left or right edge keeps its label on screen.
      const side = sx > c + 40 * px ? -1 : sx < c - 40 * px ? 1 : 0;
      label(sx + side * 92 * px, sy + (side ? 0 : (sy < c ? 30 : -30) * px), `วาปไป ${name}${lv}`, '#e0c8ff', { step: sy < c ? 1 : -1 });
    }

    // Areas of the same monster get one label, so the text doesn't pile up. A farm map: one per kind for the whole map (owner
    // 2026-11-25: with x2.25 the spots the old 24-unit groups gave a wall of labels); each kind has its own band from camp to boss.
    const labelled: { monster: string; x: number; z: number }[] = [];
    for (const sp of zone.spawns) {
      // The hub's single monsters stand in a long line in front of each portal: one label per kind per corner.
      const together = zone.quadrants ? 60 : Infinity;
      if (labelled.some((l) => l.monster === sp.monster && Math.hypot(l.x - sp.x, l.z - sp.z) < together)) continue;
      labelled.push({ monster: sp.monster, x: sp.x, z: sp.z });
      // In the middle of its group, not at its first spot (which in the hub is the one nearest town); on the group's own spot
      // nearest that middle, so the label sits where the monster really is.
      const group = zone.spawns.filter((o) => o.monster === sp.monster && Math.hypot(o.x - sp.x, o.z - sp.z) < together);
      const mx = group.reduce((t, o) => t + o.x, 0) / group.length;
      const mz = group.reduce((t, o) => t + o.z, 0) / group.length;
      const mid = group.reduce((a, o) => (Math.hypot(o.x - mx, o.z - mz) < Math.hypot(a.x - mx, a.z - mz) ? o : a));
      const [gx, gz] = zone.quadrants ? [mx, mz] : [mid.x, mid.z];
      const d = MONSTERS[sp.monster];
      const [sx, sy] = at(gx, gz);
      const sheet = sheets[sp.monster];
      label(sx, sy, `${d.nameTh} Lv.${d.levels[0]}-${d.levels[1]}`, dangerColour(d.levels[1], me.level), {
        art: (ax, ay, s) => {
          // Low-memory mode: a monster not seen yet has no picture; ask for it (there next time the map opens).
          if (!wantTexture(sheet.texture)) return;
          // The first frame of the sheet: the monster facing the camera.
          const image = sheet.texture.image as HTMLImageElement;
          const fw = image.width / sheet.cols;
          const fh = image.height / sheet.rows;
          const dh = s * 1.15;
          const dw = dh * (fw / fh);
          ctx.drawImage(image, 0, 0, fw, fh, ax - dw / 2, ay - dh / 2, dw, dh);
        },
      });
    }
    for (const p of g.backend.players) {
      if (p === me || g.party.memberOf(p)) continue;
      const [sx, sy] = at(p.x, p.z);
      label(sx, sy - 20 * px, p.name, '#bfe6ff', { size: 11 });
    }
    for (const m of g.party.mapMates()) {
      const [sx, sy] = at(m.x, m.z);
      label(sx, sy - 20 * px, m.name, '#5dff8a', { size: 11 });
    }

    // Where the player is walking to from a map click.
    const route = g.mapRoute;
    if (route.length) {
      ctx.beginPath();
      ctx.moveTo(...at(me.x, me.z));
      for (const pt of route) ctx.lineTo(...at(pt.x, pt.z));
      ctx.setLineDash([6 * px, 5 * px]);
      ctx.lineWidth = 2.5 * px;
      ctx.strokeStyle = 'rgba(255,243,192,0.9)';
      ctx.stroke();
      ctx.setLineDash([]);
      const end = route[route.length - 1];
      icon('flag', end.x, end.z, 26);
    }

    if (pin) drawPin(ctx, ...at(pin.x, pin.z), 30 * px);

    // The player on top of everything.
    icon('player', me.x, me.z, 32, facingAngle(me.faceX, me.faceZ));
  }

  /** Whether a mouse position on the canvas is on the pin (uses the last draw). */
  onPin(clientX: number, clientY: number, pin: { x: number; z: number }): boolean {
    const cv = this.ctx.canvas;
    const rect = cv.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * cv.width;
    const sy = ((clientY - rect.top) / rect.height) * cv.height;
    const v = this.v;
    const [mx, my] = groundToMap(pin.x, pin.z);
    const px = (this.c + mx * this.sc) * v.k + v.fx * cv.width;
    const py = (this.c + my * this.sc) * v.k + v.fy * cv.width;
    // The teardrop's head sits above its tip.
    return Math.hypot(sx - px, sy - (py - 10 * this.px)) < 14 * this.px;
  }

  /** The world point under a mouse position on the map canvas (uses the last draw). */
  toWorld(clientX: number, clientY: number): { x: number; z: number } {
    const cv = this.ctx.canvas;
    const rect = cv.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * cv.width;
    const sy = ((clientY - rect.top) / rect.height) * cv.height;
    const view = this.v;
    const bx = (sx - view.fx * cv.width) / view.k;
    const by = (sy - view.fy * cv.width) / view.k;
    // u, v: the map point as the 45° camera's x − z and x + z (SUM_RIGHT, SUM_NEAR); undone by their transpose / 2.
    const u = (bx - this.c) / (Math.SQRT1_2 * this.sc);
    const v = (by - this.c) / (Math.SQRT1_2 * this.sc);
    return { x: (u * SUM_RIGHT[0] + v * SUM_NEAR[0]) / 2, z: (u * SUM_RIGHT[1] + v * SUM_NEAR[1]) / 2 };
  }
}
