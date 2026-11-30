// The "what you got" window (owner 2026-12-01): pops up after collecting mail, the market claim box or a mystery box,
// and when a weekly point chest pays itself. One row per thing (the bag's own cell and tooltip, name, amount), gold
// first; closed with ตกลง / ✕ (or Enter / Esc, confirmKeys.ts). The list is the server's (claimGot.ts). A second
// result of the same place adds to the open list; another place waits for this one to be closed. One /admin switch
// per place (Balance.claimWin).
import type { Game } from './Game';
import { t } from './i18n';
import { COIN_ICON } from './icons';
import { currentBalance } from '../shared/balance';
import { addGotEntry, hasGot, mergeGot, type Got } from '../shared/claimGot';
import type { ClaimPlace } from '../shared/claimWinTuning';
import { itemName } from '../shared/data/enhance';
import { potionName } from '../shared/data/potions';
import { STONE_NAME } from '../shared/data/stones';
import { isPotion, isStone, RARITY_COLOR, type BagEntry } from '../shared/types';

export interface ClaimView {
  from: ClaimPlace;
  got: Got;
  /** Mystery boxes opened (`box`). */
  opened?: number;
  /** Point chests reached (`dquest`). */
  points?: number[];
}

const TITLE: Record<ClaimPlace, string> = {
  mail: 'ได้รับของจากจดหมาย', market: 'ได้รับของจากกล่องรับของ', dquest: 'ได้หีบคะแนนเควสรายสัปดาห์', box: 'ได้ของจากกล่องปริศนา',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The lines under the title (already translated). */
function subLines(v: ClaimView): string[] {
  const left = !!v.got.left;
  switch (v.from) {
    case 'mail': return [t('รับเรียบร้อยแล้ว'), ...(left ? [t('บางฉบับยังรับไม่ได้ ดูข้อความในกล่องจดหมาย')] : [])];
    case 'market': return [t('รับเรียบร้อยแล้ว'), ...(left ? [t('กระเป๋าเต็ม ของบางชิ้นยังอยู่ในกล่อง')] : [])];
    case 'dquest': return [t('ถึง {0} คะแนน', [(v.points ?? []).join(', ')]), t('รางวัลส่งไปที่จดหมายแล้ว กดรับของแนบได้ที่จดหมาย')];
    case 'box': return [t('เปิดไป {0} กล่อง', [v.opened ?? 0]), ...(left ? [t('กระเป๋าเต็ม กล่องที่เหลือยังไม่ได้เปิด')] : [])];
  }
}

export class ClaimWin {
  private readonly win = el('div', 'panel hidden');
  private readonly title = el('span');
  private readonly sub = el('div', 'cw-sub');
  private readonly list = el('div', 'cw-list');
  private current: ClaimView | null = null;
  private waiting: ClaimView[] = [];

  constructor(private readonly g: Game) {
    this.win.id = 'claim-win';
    const head = el('div', 'panel-head');
    const x = el('button', 'cw-x', '✕');
    x.onclick = () => this.close();
    head.append(this.title, x);
    const ok = el('button', 'primary cw-ok', t('ตกลง'));
    ok.onclick = () => this.close();
    this.win.append(head, this.sub, this.list, ok);
    document.getElementById('hud')!.append(this.win);
  }

  /** Shows what the server says was given (nothing when that place is switched off, or nothing came). */
  show(v: ClaimView): void {
    if (!currentBalance().claimWin[v.from] || !hasGot(v.got)) return;
    const same = [this.current, ...this.waiting].find((o) => o?.from === v.from);
    if (same) {
      mergeGot(same.got, v.got);
      if (v.opened) same.opened = (same.opened ?? 0) + v.opened;
      if (v.points) same.points = [...(same.points ?? []), ...v.points];
    } else {
      // Our own copy: later results are added into it.
      const copy: ClaimView = { ...v, got: { gold: v.got.gold, entries: [], ...(v.got.left ? { left: true } : {}) } };
      for (const e of v.got.entries) addGotEntry(copy.got, e);
      if (this.current) this.waiting.push(copy);
      else this.current = copy;
    }
    this.render();
  }

  close(): void {
    this.current = this.waiting.shift() ?? null;
    this.g.hud.hideTip();
    this.render();
  }

  private render(): void {
    const v = this.current;
    this.win.classList.toggle('hidden', !v);
    if (!v) return;
    this.title.textContent = t(TITLE[v.from]);
    this.sub.replaceChildren(...subLines(v).map((line) => el('div', '', line)));
    this.g.hud.hideTip(); // the cell it points at is about to go
    const rows = v.got.entries.map((e) => this.row(e));
    if (v.got.gold) {
      const gold = el('div', 'cw-row');
      gold.innerHTML = `<div class="cell" style="--rc:#d8b45a">${COIN_ICON}</div>`;
      gold.append(el('span', 'cw-name', t('ทอง')), el('b', 'cw-n', `${v.got.gold.toLocaleString()} G`));
      rows.unshift(gold);
    }
    this.list.replaceChildren(...rows);
  }

  private row(e: BagEntry): HTMLElement {
    const row = el('div', 'cw-row');
    row.innerHTML = this.g.hud.itemCell(e, ''); // our own icon markup only
    const cell = row.querySelector<HTMLElement>('.cell');
    if (cell) {
      cell.onmousemove = (ev) => this.g.hud.showEntryTip(e, ev, '');
      cell.onmouseleave = () => this.g.hud.hideTip();
    }
    const name = el('span', 'cw-name', isPotion(e) ? potionName(e.potion, e.size) : isStone(e) ? STONE_NAME[e.stone] : itemName(e));
    if (!isPotion(e) && !isStone(e)) name.style.color = RARITY_COLOR[e.rarity];
    row.append(name, el('b', 'cw-n', `×${isPotion(e) || isStone(e) ? e.count.toLocaleString() : 1}`));
    return row;
  }
}
