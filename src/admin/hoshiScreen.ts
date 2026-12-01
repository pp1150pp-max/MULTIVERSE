// The player's real screen, small, for /admin examples of what Hoshi says (tab "โฮชิ") and of an announcement before it is
// sent (tab "ประกาศ"): the game page as a still example (/?hudMock=1, src/client/hudMock.ts, the same one "จัดหน้าจอเกม"
// uses) with the line drawn on it where and how the player gets it. Mouse and touch screens can be switched.
import type { HoshiMockLine, HudMockApi } from '../client/hudMock';
import { HUD_DEVICE_NAME, HUD_DEVICES, HUD_FRAME, HUD_RANGE, type HudDevice, type HudPos } from '../shared/hudLayout';
import { h } from './core';

export type HoshiScreenLine = HoshiMockLine;
export interface HoshiScreen {
  el: HTMLElement;
  /** Draws a Hoshi line (null = nothing). */
  show(line: HoshiScreenLine | null): void;
  /** Draws the old announcement banner instead (null = none). */
  banner(b: { text: string; from: string } | null): void;
  /** The screen shown now. */
  device(): HudDevice;
  /** Called after the admin switches screens (redraw what depends on it). */
  onDevice: (() => void) | null;
  /**
   * Lets the admin drag what is shown (move) and its gold corner (size), on the screen shown now; [] = nothing. `set` gets
   * the new place and must show the line again.
   */
  editable(list: HoshiDrag[]): void;
}
/** One thing to drag: the element of the example page (`rectId`), its place now, where it grows from. */
export interface HoshiDrag { rectId: string; label: string; pos(): HudPos; origin: string; set(p: HudPos): void }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function hoshiScreen(): HoshiScreen {
  let dev: HudDevice = 'desktop';
  let line: HoshiScreenLine | null = null;
  let ban: { text: string; from: string } | null = null;
  const frame = h('div', { class: 'hl-frame', style: 'flex:none;width:100%' });
  const mocks: Partial<Record<HudDevice, { frame: HTMLIFrameElement; api: HudMockApi | null }>> = {};
  const fit = (): void => {
    for (const d of HUD_DEVICES) {
      const m = mocks[d];
      if (m) m.frame.style.transform = `scale(${frame.clientWidth / HUD_FRAME[d].w})`;
    }
  };
  new ResizeObserver(fit).observe(frame);
  // Drag boxes over what is shown (the example page itself takes no clicks): the frame, and Hoshi on it.
  let eds: HoshiDrag[] = [];
  const boxes: HTMLElement[] = [];
  const placeBoxes = (): void => {
    const api = mocks[dev]?.api;
    eds.forEach((ed, i) => {
      let box = boxes[i];
      if (!box) {
        box = h('div', { class: 'hl-box hl-sel', style: 'display:none' }, h('span', {}), h('div', { class: 'hl-grip' }));
        boxes[i] = box;
        frame.append(box);
      }
      box.style.zIndex = String(3 + i);
      box.title = `${ed.label}: ลากเพื่อย้าย · ลากจุดทองที่มุมเพื่อย่อ/ขยาย`;
      box.querySelector('span')!.textContent = ed.label;
      const r = line ? api?.rect(ed.rectId) : null;
      box.style.display = r && r.w > 0 ? '' : 'none';
      if (!r) return;
      Object.assign(box.style, { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });
      // The grip on the corner away from where it grows from.
      const o = ed.origin;
      box.querySelector('.hl-grip')!.className = `hl-grip hl-grip-${o.includes('bottom') ? 'top' : 'bottom'}-${o.includes('right') ? 'left' : 'right'}`;
      box.onpointerdown = (e) => drag(e, box!, ed);
    });
    for (let i = eds.length; i < boxes.length; i++) boxes[i].style.display = 'none';
  };
  const drag = (e: PointerEvent, box: HTMLElement, ed: HoshiDrag): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const resize = (e.target as HTMLElement).classList.contains('hl-grip');
    const fr = frame.getBoundingClientRect();
    const p0 = { ...ed.pos() };
    const w0 = (mocks[dev]?.api?.rect(ed.rectId)?.w ?? 30) / (p0.s ?? 1);
    const x0 = e.clientX, y0 = e.clientY;
    try { box.setPointerCapture(e.pointerId); } catch { /* gone */ }
    box.onpointermove = (m) => {
      const dx = ((m.clientX - x0) / fr.width) * 100, dy = ((m.clientY - y0) / fr.height) * 100;
      const n = { ...p0 };
      if (resize) {
        const sign = ed.origin.includes('right') ? -1 : 1;
        // Growing from its middle it grows both ways: twice the pointer's move.
        const k = ed.origin.includes('center') ? 2 : 1;
        n.s = clamp((p0.s ?? 1) + (sign * k * dx) / w0, HUD_RANGE.sMin, HUD_RANGE.sMax);
      } else {
        n.x = clamp((p0.x ?? 0) + dx, -HUD_RANGE.move, HUD_RANGE.move);
        n.y = clamp((p0.y ?? 0) + dy, -HUD_RANGE.move, HUD_RANGE.move);
      }
      ed.set(n);
    };
    box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; };
  };
  const draw = (): void => {
    const a = mocks[dev]?.api;
    if (!a) return;
    a.banner(ban);
    a.hoshi(line);
    placeBoxes();
    // Her picture loads a moment later and the frame may move with it.
    setTimeout(placeBoxes, 250);
  };
  const open = (): void => {
    const F = HUD_FRAME[dev];
    frame.style.aspectRatio = `${F.w} / ${F.h}`;
    if (!mocks[dev]) {
      const d = dev;
      const el = h('iframe', { class: 'hl-mock', src: `/?hudMock=1&device=${d}`, title: 'ตัวอย่างหน้าจอผู้เล่น', tabindex: '-1' }) as HTMLIFrameElement;
      el.style.width = `${F.w}px`;
      el.style.height = `${F.h}px`;
      const m = { frame: el, api: null as HudMockApi | null };
      mocks[d] = m;
      el.onload = () => {
        let tries = 0;
        const wait = (): void => {
          const a = (el.contentWindow as (Window & { hudMock?: HudMockApi }) | null)?.hudMock;
          if (!a) {
            if (++tries < 50) setTimeout(wait, 100);
            return;
          }
          m.api = a;
          if (d === dev) draw();
        };
        wait();
      };
      frame.append(el);
      fit();
    }
    for (const d of HUD_DEVICES) mocks[d]?.frame.classList.toggle('hidden', d !== dev);
  };
  const tabs = h('div', { class: 'row', style: 'margin-bottom:6px' });
  const s: HoshiScreen = {
    el: h('div', {}, tabs, frame),
    show(l) {
      line = l;
      draw();
    },
    banner(b) {
      ban = b;
      draw();
    },
    device: () => dev,
    onDevice: null,
    editable(list) {
      eds = list;
      placeBoxes();
    },
  };
  const drawTabs = (): void => {
    tabs.replaceChildren(...HUD_DEVICES.map((d) => h('button', {
      class: d === dev ? 'primary' : '',
      onclick: () => {
        dev = d;
        drawTabs();
        open();
        s.onDevice?.();
        draw();
      },
    }, HUD_DEVICE_NAME[d])));
  };
  drawTabs();
  open();
  return s;
}
