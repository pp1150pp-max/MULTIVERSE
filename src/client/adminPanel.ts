// The in-game admin panel (owner 2026-12-04, docs/systems/accounts-and-admin.md): F10 opens it for owner / GM accounts.
// One switch per power, a badge on screen while any is on, warps and test buttons. Every call goes to the server,
// which checks the role in the database and answers with the switches now on (adminModeState.ts).
import type { Game } from './Game';
import { adminAllowed, adminClickWarp, adminState, onAdminState, setAdminClickWarp } from './adminModeState';
import { ADMIN_KILL_RADIUS, ADMIN_SPEEDS } from '../shared/adminMode';
import { ZONES } from '../shared/data/zones';
import { makeDraggable } from './dragwindow';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export class AdminPanel {
  private readonly win: HTMLElement;
  private readonly badge: HTMLElement;
  private readonly god: HTMLInputElement;
  private readonly invis: HTMLInputElement;
  private readonly speed: HTMLSelectElement;
  private readonly click: HTMLInputElement;
  private readonly zone: HTMLSelectElement;
  private readonly ch: HTMLInputElement;
  private readonly name: HTMLInputElement;

  constructor(private readonly g: Game) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'admin-panel';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.toggle(false);
    head.append(el('span', '', 'โหมด admin (F10)'), close);

    const sw = (text: string, tip: string): [HTMLLabelElement, HTMLInputElement] => {
      const box = el('input');
      box.type = 'checkbox';
      const row = el('label', 'adm-row');
      row.title = tip;
      row.append(box, el('span', '', text));
      return [row, box];
    };
    const [godRow, god] = sw('มอนไม่ตี', 'มอนและบอสไม่เล็ง ไม่ทำดาเมจ (รวมสกิลพื้นที่) · ยังตีมอนได้ ได้ของ/EXP ปกติ');
    const [invRow, invis] = sw('ล่องหน', 'ผู้เล่นอื่นมองไม่เห็น ไม่นับในจำนวนคน ไม่มีข้อความเข้า/ออก เพื่อนเห็นว่าออฟไลน์');
    const [clickRow, click] = sw('คลิกแผนที่ใหญ่ = วาร์ป', 'เปิดแผนที่ใหญ่ (M) แล้วคลิกจุดไหนก็วาร์ปไปทันที (Ctrl+คลิกได้เสมอ)');
    this.god = god;
    this.invis = invis;
    this.click = click;
    god.onchange = () => this.g.backend.admin({ op: 'set', god: god.checked });
    invis.onchange = () => this.g.backend.admin({ op: 'set', invis: invis.checked });
    click.onchange = () => setAdminClickWarp(click.checked);

    this.speed = el('select');
    for (const s of ADMIN_SPEEDS) {
      const o = el('option', '', s === 1 ? 'ปกติ' : `×${s}`);
      o.value = String(s);
      this.speed.append(o);
    }
    this.speed.onchange = () => this.g.backend.admin({ op: 'set', speed: Number(this.speed.value) });
    const speedRow = el('div', 'adm-row');
    speedRow.append(el('span', '', 'ความเร็ววิ่ง'), this.speed);

    // Warp to a map (camp), in a channel when given.
    this.zone = el('select');
    const zones = Object.values(ZONES).filter((z) => !z.roomOf && !z.waves).sort((a, b) => (a.floor ?? 1) - (b.floor ?? 1));
    for (const z of zones) {
      const o = el('option', '', `ชั้น ${z.floor ?? 1} · ${z.name}`);
      o.value = z.id;
      this.zone.append(o);
    }
    this.ch = el('input');
    this.ch.type = 'number';
    this.ch.min = '1';
    this.ch.max = '99';
    this.ch.placeholder = 'CH';
    this.ch.className = 'adm-ch';
    const go = el('button', '', 'วาร์ป');
    go.onclick = () => {
      const ch = Math.floor(Number(this.ch.value));
      this.g.backend.admin({ op: 'warp', zone: this.zone.value, ...(this.ch.value && ch >= 1 ? { ch } : {}) });
    };
    const warpRow = el('div', 'adm-row');
    warpRow.append(this.zone, this.ch, go);

    // Warp to an online player.
    this.name = el('input');
    this.name.placeholder = 'ชื่อตัวละคร';
    this.name.maxLength = 24;
    const goTo = el('button', '', 'ไปหา');
    goTo.onclick = () => this.name.value.trim() && this.g.backend.admin({ op: 'warpTo', name: this.name.value.trim() });
    this.name.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') goTo.click();
    });
    this.ch.addEventListener('keydown', (e) => e.stopPropagation());
    const toRow = el('div', 'adm-row');
    toRow.append(this.name, goTo);

    const btn = (text: string, tip: string, f: () => void): HTMLButtonElement => {
      const b = el('button', '', text);
      b.title = tip;
      b.onclick = f;
      return b;
    };
    const tools = el('div', 'adm-row adm-tools');
    tools.append(
      btn('ฟื้นเต็ม', 'HP/MP เต็ม + คูลดาวน์สกิลพร้อมใช้', () => this.g.backend.admin({ op: 'heal' })),
      btn('ฆ่ามอนรอบตัว', `ฆ่ามอนในระยะ ${ADMIN_KILL_RADIUS} รวมบอส ไม่ดรอป ไม่ได้ EXP`, () => this.g.backend.admin({ op: 'kill' })),
      btn('เกิดมอนใหม่', 'มอนที่รอเกิดใหม่ทั้งแมพ (CH นี้) เกิดทันที ไม่รวมบอส', () => this.g.backend.admin({ op: 'respawn' })),
    );

    const sec = (t: string) => el('div', 'adm-sec', t);
    this.win.append(head, sec('สวิตช์'), godRow, invRow, speedRow, sec('วาร์ป'), warpRow, toRow, clickRow, sec('ทดสอบ'), tools);
    document.getElementById('hud')!.append(this.win);
    makeDraggable(this.win, head);

    // The badge: what is on now, for owner / GM only.
    this.badge = el('div', 'hidden');
    this.badge.id = 'admin-badge';
    this.badge.title = 'โหมด admin (F10)';
    this.badge.onclick = () => this.toggle(true);
    document.getElementById('hud')!.append(this.badge);

    onAdminState(() => this.sync());
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'F10' && e.key !== 'F10') return;
      // F10 otherwise moves focus to the browser's menu (Chrome / Edge on Windows).
      e.preventDefault();
      if (adminAllowed()) this.toggle();
    });
    this.sync();
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  toggle(force?: boolean): void {
    const show = (force ?? !this.open) && adminAllowed();
    this.win.classList.toggle('hidden', !show);
    if (show) this.sync();
  }

  /** Switches and badge from the server's state. */
  private sync(): void {
    const st = adminState();
    const ok = adminAllowed();
    if (!ok && this.open) this.win.classList.add('hidden');
    this.god.checked = st.god;
    this.invis.checked = st.invis;
    this.speed.value = String(st.speed);
    this.click.checked = adminClickWarp();
    const on = [st.god && 'มอนไม่ตี', st.invis && 'ล่องหน', st.speed !== 1 && `วิ่ง ×${st.speed}`, adminClickWarp() && 'คลิกวาร์ป'].filter(Boolean);
    this.badge.textContent = `ADMIN${on.length ? ' · ' + on.join(' · ') : ''}`;
    this.badge.classList.toggle('hidden', !ok || !on.length);
  }
}
