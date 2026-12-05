import type { Game } from '../Game';
import { adminAllowed, adminClickWarp } from '../adminModeState';
import { FullMap, fitView, type MapView } from '../fullmap';
import { FloorMapView } from '../floorMapView';
import { $ } from './hudShared';
import { keyHint } from '../keybinds';
import { isTouchMode } from '../touch/device';
import { currentBalance } from '../../shared/balance';
import { floorOf, ZONES } from '../../shared/data/zones';
import { floorWalkLock, floorWalkSpot, MAP_FLOORS } from '../../shared/floorMap';
import { zoneRecText } from './powerHtml';

/** A press that moved more than this (CSS px) is a pan, not a click. */
const DRAG_PX = 6;
const AUTO_OFF = 'ปิด Auto Play — เดินไปแมพที่เลือก';

/**
 * The full map window (M): right click walks there, left click is the player's own pin (owner 2026-12-01; touch screens
 * keep tap = walk, long press = pin). /admin mapRightWalk off = left walks, right pins. The minimap stays in hud.ts.
 * Owner 2026-11-29: zoom (wheel, +/−, pinch) and pan by dragging; a "whole floor" tab where clicking a map of this
 * floor walks there through the portals (the quest walk, src/client/questWalk.ts). /admin: mapZoom, mapZoomMax, mapFloor.
 */
export class MapWindow {
  private fullMap: FullMap;
  private floorMap: FloorMapView;
  private mapOpen = false;
  /** Which tab is showing, and the floor the whole-floor tab shows. */
  private tab: 'zone' | 'floor' = 'zone';
  private floor = 1;
  /** Zoom of each tab; the zone tab's starts over in a new map. */
  private views: Record<'zone' | 'floor', MapView> = { zone: fitView(), floor: fitView() };
  private viewZone: object | null = null;
  /** The player's own map pin. Only for the zone object it was placed in, so a new visit starts clean. Never saved. */
  private pin: { zone: object; x: number; z: number } | null = null;
  /** Pointers down on the map (one pans, two pinch), and whether this press became a pan (its click is dropped). */
  private readonly ptrs = new Map<number, { x: number; y: number }>();
  private moved = false;
  private start = { x: 0, y: 0 };
  /** Whether the last press on the map came from a mouse: only a mouse gets the swapped buttons. */
  private mouse = true;
  private readonly chip: HTMLElement;

  constructor(private readonly g: Game) {
    const cv = $<HTMLCanvasElement>('fullmap-canvas');
    this.fullMap = new FullMap(cv);
    this.floorMap = new FloorMapView(cv, () => this.redraw());
    $('fullmap-close').onclick = () => this.toggleMap(false);
    cv.addEventListener('click', (e) => {
      if (this.moved) {
        this.moved = false;
        return;
      }
      if (this.adminWarpAt(e)) return;
      if (this.rightWalks()) this.togglePin(e);
      else this.walkAt(e);
    });
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.moved) return;
      if (this.adminWarpAt(e)) return;
      if (this.rightWalks()) this.walkAt(e);
      else this.togglePin(e);
    });
    $('fullmap-clearpin').onclick = () => {
      this.pin = null;
      this.syncPinUi();
      this.draw();
    };
    $('fullmap-tab-zone').onclick = () => this.setTab('zone');
    $('fullmap-tab-floor').onclick = () => this.setTab('floor');
    $('fullmap-zoom-in').onclick = () => this.zoomBy(1.25);
    $('fullmap-zoom-out').onclick = () => this.zoomBy(0.8);
    $('fullmap-zoom-fit').onclick = () => {
      this.views[this.tab] = fitView();
      this.draw();
    };
    $('fullmap-travel-stop').onclick = () => this.stopTravel();
    this.chip = $('travel-chip');
    this.chip.querySelector('button')!.addEventListener('click', () => this.stopTravel());
    this.initPointer(cv);
  }

  /** Redraws the open map (the HUD calls it every 0.1 s with the minimap) and keeps the "walking to" line current. */
  redraw(): void {
    this.syncTravel();
    if (this.mapOpen) this.draw();
  }

  // ------------------------------------------------------------ full map

  /** The pin placed in the zone the player is in now, if any. */
  myPin(): { x: number; z: number } | null {
    return this.pin && this.pin.zone === this.g.backend.zone ? this.pin : null;
  }

  /** Right button walks and left button pins; otherwise (touch, or switched off in /admin) the other way round. */
  private rightWalks(): boolean {
    return this.mouse && currentBalance().mapRightWalk;
  }

  /**
   * Admin mode (owner / GM, src/client/adminPanel.ts): with the panel's "click = warp" switch, or Ctrl+click, either button on
   * this map's tab warps there instead (the server checks the role). True when it did.
   */
  private adminWarpAt(e: MouseEvent): boolean {
    if (this.tab !== 'zone' || !adminAllowed() || !(adminClickWarp() || e.ctrlKey)) return false;
    const to = this.fullMap.toWorld(e.clientX, e.clientY);
    this.g.backend.admin({ op: 'warpPt', x: to.x, z: to.z });
    return true;
  }

  /** Walks to the clicked point, or on the whole-floor tab to the clicked map. */
  private walkAt(e: MouseEvent): void {
    if (this.tab === 'floor') {
      this.pickMap(this.floorMap.hit(e.clientX, e.clientY));
      return;
    }
    const to = this.fullMap.toWorld(e.clientX, e.clientY);
    // The map stays open so you can watch the route; M, Esc or ✕ close it.
    this.g.walkTo(to.x, to.z);
  }

  /** Puts the pin at the clicked point, or takes it off when the pin itself is clicked. This map's tab only. */
  private togglePin(e: MouseEvent): void {
    if (this.tab !== 'zone') return;
    const pin = this.myPin();
    if (pin && this.fullMap.onPin(e.clientX, e.clientY, pin)) {
      this.pin = null;
    } else {
      const to = this.fullMap.toWorld(e.clientX, e.clientY);
      const h = this.g.world.half;
      if (Math.abs(to.x) > h || Math.abs(to.z) > h) return;
      this.pin = { zone: this.g.backend.zone, x: to.x, z: to.z };
    }
    this.syncPinUi();
    this.draw();
  }

  private syncPinUi(): void {
    $('fullmap-clearpin').classList.toggle('hidden', !this.myPin() || this.tab !== 'zone');
  }

  toggleMap(force?: boolean): void {
    this.mapOpen = force ?? !this.mapOpen;
    $('fullmap').classList.toggle('hidden', !this.mapOpen);
    if (!this.mapOpen) return;
    // Opening shows the tab used last, on the floor the player is on.
    this.floor = this.myFloor();
    this.setTab(this.tab === 'floor' && currentBalance().mapFloor ? 'floor' : 'zone');
  }

  private myFloor(): number {
    const f = floorOf(this.g.backend.zone);
    return MAP_FLOORS.includes(f) ? f : MAP_FLOORS[0];
  }

  private setTab(tab: 'zone' | 'floor'): void {
    const b = currentBalance();
    if (!b.mapFloor) tab = 'zone';
    this.tab = tab;
    $('fullmap-tabs').classList.toggle('hidden', !b.mapFloor);
    $('fullmap-tab-zone').classList.toggle('on', tab === 'zone');
    $('fullmap-tab-floor').classList.toggle('on', tab === 'floor');
    $('fullmap-zoom').classList.toggle('hidden', !b.mapZoom);
    $('fullmap').classList.toggle('floor-view', tab === 'floor');
    this.renderFloors();
    const z = this.g.backend.zone;
    const zoomHint = b.mapZoom ? ' · ล้อเมาส์/ปุ่ม +− ซูม ลากเพื่อเลื่อน' : '';
    // A touch screen keeps tap = walk, so it keeps the old wording.
    const swap = b.mapRightWalk && !isTouchMode();
    $('fullmap-pin-key').textContent = swap ? 'หมุดของคุณ (คลิกซ้าย)' : 'หมุดของคุณ (คลิกขวา)';
    if (tab === 'zone') {
      const pw = zoneRecText(z.id);
      $('fullmap-title').textContent = `แผนที่ — ${z.nameTh} (Lv.${z.levels[0]}-${z.levels[1]})${pw ? ` · Power แนะนำ ${pw}` : ''}`;
      if (swap) {
        $('fullmap-hint').textContent = this.g.backend.online
          ? `คลิกขวาเพื่อเดินไป · คลิกซ้ายเพื่อปักหมุด (คลิกซ้ายที่หมุดเพื่อลบ)${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด · ออนไลน์จะเห็นจุดมอน/ผู้เล่นเฉพาะที่อยู่ใกล้ตัว`
          : `คลิกขวาเพื่อเดินไป · คลิกซ้ายเพื่อปักหมุด (คลิกซ้ายที่หมุดเพื่อลบ)${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`;
      } else {
        $('fullmap-hint').textContent = this.g.backend.online
          ? `คลิกซ้ายเพื่อเดินไป · คลิกขวาเพื่อปักหมุด (คลิกขวาที่หมุดเพื่อลบ)${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด · ออนไลน์จะเห็นจุดมอน/ผู้เล่นเฉพาะที่อยู่ใกล้ตัว`
          : `คลิกซ้ายเพื่อเดินไป · คลิกขวาเพื่อปักหมุด (คลิกขวาที่หมุดเพื่อลบ)${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`;
      }
    } else {
      const other = this.floor !== floorOf(z);
      $('fullmap-title').textContent = `แผนที่ — ชั้น ${this.floor}`;
      if (swap) {
        $('fullmap-hint').textContent = other
          ? `คลิกขวาแมพของอีกชั้น = เดินไปทางข้ามชั้น (The Seeker ในเมืองกลาง / ประตูกลับ) แล้วหยุด ผู้เล่นคุย/เข้าเอง${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`
          : `คลิกขวาที่แมพเพื่อให้ตัวละครเดินไปเอง (ผ่านประตูทีละแมพ) · เดินเองหรือกดยกเลิกเพื่อหยุด${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`;
      } else {
        $('fullmap-hint').textContent = other
          ? `คลิกแมพของอีกชั้น = เดินไปทางข้ามชั้น (The Seeker ในเมืองกลาง / ประตูกลับ) แล้วหยุด ผู้เล่นคุย/เข้าเอง${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`
          : `คลิกแมพเพื่อให้ตัวละครเดินไปเอง (ผ่านประตูทีละแมพ) · เดินเองหรือกดยกเลิกเพื่อหยุด${zoomHint} · กด ${keyHint('map')} หรือ Esc เพื่อปิด`;
      }
    }
    this.syncPinUi();
    this.syncTravel();
    this.draw();
  }

  /** The floor buttons under the tabs (whole-floor tab only). */
  private renderFloors(): void {
    const box = $('fullmap-floors');
    box.classList.toggle('hidden', this.tab !== 'floor' || MAP_FLOORS.length < 2);
    box.replaceChildren(...MAP_FLOORS.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `ชั้น ${f}`;
      b.classList.toggle('on', f === this.floor);
      b.onclick = () => {
        if (this.floor === f) return;
        this.floor = f;
        this.views.floor = fitView();
        this.setTab('floor');
      };
      return b;
    }));
  }

  private draw(): void {
    if (this.tab === 'floor') {
      this.floorMap.draw(this.g, this.floor, this.views.floor, this.travelTarget());
      return;
    }
    // A new map starts zoomed out.
    if (this.viewZone !== this.g.backend.zone) {
      this.viewZone = this.g.backend.zone;
      this.views.zone = fitView();
    }
    this.fullMap.draw(this.g, this.myPin(), this.views.zone);
  }

  // ------------------------------------------------------------ whole floor: walk to a map

  private pickMap(zone: string | null): void {
    if (!zone) return;
    const g = this.g;
    const here = g.backend.zone;
    const lock = floorWalkLock(here, zone, g.player);
    const name = ZONES[zone]?.nameTh ?? zone;
    if (lock) {
      g.hud.log(`ไป${name}ไม่ได้: ${lock}`, '#ff9a6a');
      return;
    }
    // Another floor: the walk ends at the way between floors (owner's pick), the player goes through themselves.
    if (floorOf(ZONES[zone]) !== floorOf(here)) {
      g.hud.log(floorOf(ZONES[zone]) > floorOf(here) ? `${name} อยู่ชั้นอื่น — เดินไป The Seeker ในเมืองกลาง คุยแล้วเลือก "ไปมิติอื่น"` : `${name} อยู่ชั้นอื่น — เดินไปประตูกลับชั้นล่าง`, '#9fd8ff');
    }
    const spot = floorWalkSpot(zone);
    if (!spot) return;
    if (zone === here.id) g.walkTo(spot.at.x, spot.at.z, AUTO_OFF);
    else g.questWalk.start(spot, AUTO_OFF);
    this.syncTravel();
    this.draw();
  }

  /** The map the current trip is heading to (a whole-floor pick or a quest 📍), while it still has portals to go. */
  private travelTarget(): string | null {
    return this.g.questWalk.pending?.zone ?? null;
  }

  private stopTravel(): void {
    this.g.questWalk.cancel();
    this.g.mapRoute = [];
    this.syncTravel();
    this.g.hud.log('ยกเลิกการเดิน', '#9fd8ff');
  }

  /** "Walking to …" with a cancel button: in the map window's foot, and on screen while the map is shut. */
  private syncTravel(): void {
    const to = this.travelTarget();
    const dest = to ? ZONES[to] : undefined;
    const name = dest?.nameTh ?? to ?? '';
    const text = !to ? '' : dest && floorOf(dest) !== floorOf(this.g.backend.zone) ? `กำลังเดินไปทางข้ามชั้น (ไป${name})` : `กำลังเดินไป ${name}`;
    const foot = $('fullmap-travel');
    foot.classList.toggle('hidden', !to);
    $('fullmap-travel-text').textContent = text;
    this.chip.classList.toggle('hidden', !to || this.mapOpen);
    this.chip.querySelector('span')!.textContent = text;
  }

  // ------------------------------------------------------------ zoom and pan

  /** Zooms by f keeping the canvas point under (clientX, clientY) still (the canvas centre when not given). */
  private zoomBy(f: number, clientX?: number, clientY?: number): void {
    const b = currentBalance();
    if (!b.mapZoom) return;
    const cv = $<HTMLCanvasElement>('fullmap-canvas');
    const rect = cv.getBoundingClientRect();
    const cx = clientX === undefined ? 0.5 : (clientX - rect.left) / rect.width;
    const cy = clientY === undefined ? 0.5 : (clientY - rect.top) / rect.height;
    const v = this.views[this.tab];
    const k = Math.min(b.mapZoomMax / 100, Math.max(1, v.k * f));
    // The picture point under the cursor stays under it.
    const px = (cx - v.fx) / v.k;
    const py = (cy - v.fy) / v.k;
    this.setView({ k, fx: cx - px * k, fy: cy - py * k });
  }

  /** Pans by (dx, dy) in fractions of the canvas side. */
  private panBy(dx: number, dy: number): void {
    const v = this.views[this.tab];
    this.setView({ k: v.k, fx: v.fx + dx, fy: v.fy + dy });
  }

  /** Keeps the picture covering the whole canvas, then redraws. */
  private setView(v: MapView): void {
    const lo = 1 - v.k;
    this.views[this.tab] = { k: v.k, fx: Math.min(0, Math.max(lo, v.fx)), fy: Math.min(0, Math.max(lo, v.fy)) };
    this.draw();
  }

  /** Wheel zooms at the pointer, a drag pans, two fingers pinch. A press that moved is not a click. */
  private initPointer(cv: HTMLCanvasElement): void {
    const on = () => currentBalance().mapZoom;
    cv.addEventListener('wheel', (e) => {
      if (!on()) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    }, { passive: false });
    const pair = () => {
      const [a, b] = [...this.ptrs.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    let pinch = { d: 1, x: 0, y: 0 };
    cv.addEventListener('pointerdown', (e) => {
      this.mouse = e.pointerType === 'mouse';
      if (this.mouse && e.button !== 0) {
        // A drag that ended outside the map never clicked: don't let it swallow this right click.
        if (e.button === 2) this.moved = false;
        return;
      }
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.ptrs.size === 1) {
        this.moved = false;
        this.start = { x: e.clientX, y: e.clientY };
      } else if (this.ptrs.size === 2) {
        this.moved = true;
        pinch = pair();
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const q = this.ptrs.get(e.pointerId);
      if (!q) {
        // Just hovering: light the island under the mouse on the whole-floor tab.
        if (this.tab === 'floor' && e.pointerType === 'mouse') {
          const h = this.floorMap.hit(e.clientX, e.clientY);
          if (h !== this.floorMap.hover) {
            this.floorMap.hover = h;
            cv.style.cursor = h ? 'pointer' : '';
            this.draw();
          }
        }
        return;
      }
      const dx = e.clientX - q.x, dy = e.clientY - q.y;
      q.x = e.clientX;
      q.y = e.clientY;
      if (!on()) return;
      const side = cv.getBoundingClientRect().width || 1;
      if (this.ptrs.size === 2) {
        const n = pair();
        this.zoomBy(n.d / pinch.d, n.x, n.y);
        this.panBy((n.x - pinch.x) / side, (n.y - pinch.y) / side);
        pinch = n;
        return;
      }
      if (!this.moved && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) < DRAG_PX) return;
      if (!this.moved) {
        try { cv.setPointerCapture(e.pointerId); } catch { /* the pointer is gone: panning still works */ }
      }
      this.moved = true;
      this.panBy(dx / side, dy / side);
    });
    const up = (e: PointerEvent) => {
      this.ptrs.delete(e.pointerId);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => {
      if (this.floorMap.hover && !this.ptrs.size) {
        this.floorMap.hover = null;
        this.draw();
      }
    });
  }
}
