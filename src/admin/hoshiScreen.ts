// The player's real screen, small, for /admin examples of what Hoshi says (tab "โฮชิ") and of an announcement before it is
// sent (tab "ประกาศ"): the game page as a still example (/?hudMock=1, src/client/hudMock.ts, the same one "จัดหน้าจอเกม"
// uses) with the line drawn on it where and how the player gets it. Mouse and touch screens can be switched.
import type { HoshiMockLine, HudMockApi } from '../client/hudMock';
import { HUD_DEVICE_NAME, HUD_DEVICES, HUD_FRAME, type HudDevice } from '../shared/hudLayout';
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
}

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
  const draw = (): void => {
    const a = mocks[dev]?.api;
    if (!a) return;
    a.banner(ban);
    a.hoshi(line);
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
