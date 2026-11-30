// The tier-aware item tooltip (owner 2026-11-30, docs/systems/items-and-forge.md): the stat lines in two sections with a tier
// badge and a quality bar each, and the panel that holding Shift (or tapping a line on a touch screen) opens under them.
// Display only: every number comes from shared/itemTip.ts, which reads the existing tier tables.
import { lineTierInfo, tierPos, type LineTierInfo } from '../../shared/itemTip';
import { lineCapped, rowRanges, statStep } from '../../shared/data/items';
import { RARITY_COLOR, type StatLine, RARITY_LABEL, SLOT_LABEL, STAT_LABEL, type Item } from '../../shared/types';
import { itemTipHintOn, itemTipOn, tipBarOn, tipShiftMode } from '../itemTipPrefs';
import { fmtNum } from './hudShared';

/** Item lines whose kinds are known (so the two sections can be drawn); null = draw the old tooltip. */
function mainFlags(item: Item): boolean[] | null {
  if (!itemTipOn() || !item.lines?.length) return null;
  const r = rowRanges(item.baseId, item.rarity, item.level, item.lines.map((l) => l.stat), lineCapped(item));
  return r ? r.map((x) => x.main) : null;
}

/** The "ค่าหลัก" / "ค่าเสริม" sections of an item's stat lines, or null for the old tooltip (switch off, no lines, unknown kind). */
export function tierLinesHtml(item: Item): string | null {
  const mains = mainFlags(item);
  if (!mains) return null;
  const bar = tipBarOn();
  const mark = itemTipHintOn() ? '<span class="tt-shift" title="Shift">⇧</span>' : '';
  const lines = item.lines!;
  const row = (i: number, big: boolean): string => {
    const l = lines[i];
    const pos = tierPos(l.value, l.min, l.max);
    return `<div class="tt-line tt2${mains[i] ? '' : ' ext'}${big ? ' big' : ''}" data-li="${i}">` +
      `<span class="tt-ltxt">+${fmtNum(l.value)} ${STAT_LABEL[l.stat]}</span>` +
      `<span class="tier t${l.tier}">T${l.tier}</span>` +
      (bar ? `<span class="tt-bar t${l.tier}" title="${Math.round(pos * 100)}%"><i style="width:${Math.round(pos * 100)}%"></i></span>` : '') +
      mark + `</div>`;
  };
  const idx = lines.map((_, i) => i);
  const mainIdx = idx.filter((i) => mains[i]);
  const extIdx = idx.filter((i) => !mains[i]);
  let html = '';
  if (mainIdx.length) html += `<div class="tt-sec">ค่าหลัก</div>` + mainIdx.map((i, k) => row(i, k === 0)).join('');
  if (extIdx.length) html += `<div class="tt-sec ext">ค่าเสริม</div>` + extIdx.map((i) => row(i, false)).join('');
  return html;
}

/** The small line under the header: which items this item's tiers are measured against. */
export function tierContextHtml(item: Item): string {
  return `<div class="tt-ctx">เทียร์เทียบกับ <span>${SLOT_LABEL[item.slot]}</span> <span>${RARITY_LABEL[item.rarity]}</span> iLv.${item.level}</div>`;
}

const pct = (c: number): string => `${Math.round(c * 1000) / 10}%`;

function tableHtml(item: Item, i: number, info: LineTierInfo): string {
  const mine = item.lines![i].tier;
  const rows = info.tiers.map((t, k) =>
    `<tr${t.tier === mine ? ' class="me"' : ''}><td><span class="tier t${t.tier}">T${t.tier}</span></td>` +
    `<td>${fmtNum(t.min)}–${fmtNum(t.max)}</td><td>${pct(info.chances[k])}</td></tr>`).join('');
  return `<table class="tt-ptab"><tr><th>เทียร์</th><th>ช่วงค่า</th><th>โอกาส</th></tr>${rows}</table>`;
}

function barsHtml(item: Item, i: number, info: LineTierInfo): string {
  const lo = Math.min(...info.bands.map((b) => b.min));
  const top = Math.max(...info.bands.map((b) => b.max));
  // A value covers one whole step of its stat, so the axis runs one step past the highest value: a tier that is a single value
  // (small numbers) still gets a visible segment instead of a zero-width one.
  const step = statStep(info.stat);
  const hi = top + step;
  const span = hi > lo ? hi - lo : 1;
  const at = (v: number) => Math.max(0, Math.min(100, ((v - lo) / span) * 100));
  const value = item.lines![i].value;
  const rows = info.bands.map((b) => {
    // Each tier's colour runs up to where the next better tier begins, so the bar has no gaps.
    const segs = b.tiers.map((t, k) => {
      const from = at(t.min);
      const to = k === 0 ? at(t.max + step) : at(b.tiers[k - 1].min);
      return `<i class="t${t.tier}" style="left:${from}%;width:${Math.max(0, to - from)}%"></i>`;
    }).join('');
    return `<div class="tt-brow${b.rarity === item.rarity ? ' me' : ''}">` +
      `<span class="tt-bname" style="color:${RARITY_COLOR[b.rarity]}">${RARITY_LABEL[b.rarity]}</span>` +
      `<span class="tt-btrack">${segs}</span></div>`;
  }).join('');
  return `<div class="tt-bars"><div class="tt-bplot">${rows}<span class="tt-bmw"><i class="tt-bmark" style="left:${at(value)}%"></i></span></div>` +
    `<div class="tt-baxis"><span>${fmtNum(lo)}</span><span>${fmtNum((lo + top) / 2)}</span><span>${fmtNum(top)}</span></div>` +
    `<div class="tt-bnote">เส้นตั้ง = ค่าของชิ้นนี้ · แถวที่มีกรอบ = ระดับของชิ้นนี้</div></div>`;
}

/** The panel of one stat line: its tier table and/or the rarity comparison, by the player's choice. Null when nothing can be drawn. */
export function tierPanelHtml(item: Item, i: number): string | null {
  const info = lineTierInfo(item, i);
  if (!info) return null;
  const mode = tipShiftMode();
  const l = item.lines![i];
  return `<div class="tt-panel" data-pl="${i}">` +
    `<div class="tt-ph"><span>${STAT_LABEL[l.stat]}</span> · <span>${SLOT_LABEL[item.slot]}</span> <span>${RARITY_LABEL[item.rarity]}</span> iLv.${item.level} · ชิ้นนี้ ${fmtNum(l.value)}</div>` +
    (mode === 'bars' ? '' : tableHtml(item, i, info)) +
    (mode === 'table' ? '' : barsHtml(item, i, info)) +
    `</div>`;
}

/** Shows `i`'s panel inside `root` (replacing any other) and marks its line; the same index again takes it away when `toggle`. */
export function showTierPanel(root: HTMLElement, item: Item, i: number, toggle: boolean): void {
  const old = root.querySelector<HTMLElement>('.tt-panel');
  const was = old ? Number(old.dataset.pl) : -1;
  old?.remove();
  root.querySelectorAll('.tt-line.sel').forEach((el) => el.classList.remove('sel'));
  if (toggle && was === i) return;
  const html = tierPanelHtml(item, i);
  const line = root.querySelector<HTMLElement>(`.tt-line[data-li="${i}"]`);
  if (!html || !line) return;
  line.classList.add('sel');
  // Right under the stat lines (after the last line of the sections), so the panel stays with them.
  const lines = root.querySelectorAll('.tt-line[data-li]');
  (lines[lines.length - 1] ?? line).insertAdjacentHTML('afterend', html);
}

/**
 * Touch (and the chat link window): tapping a stat line opens / closes its panel inside `root`. `root` holds the borrowed
 * tooltip HTML, which is thrown away and rebuilt each time the window opens, so the handler is assigned (not added) so a window reused for the next item never holds two.
 */
export function bindTierTaps(root: HTMLElement, item: Item): void {
  root.onclick = (e) => {
    const line = (e.target as HTMLElement).closest<HTMLElement>('.tt-line[data-li]');
    if (!line || !root.contains(line)) return;
    showTierPanel(root, item, Number(line.dataset.li), true);
  };
}

/**
 * One line in the blacksmith window with the new look (owner 2026-11-30): value, T badge and the quality bar always (the bar
 * is how a reroll's rise or fall is seen at a glance), no range. Null when /admin has the new tooltip off (old `lineHtml`).
 */
export function forgeLineHtml(l: StatLine): string | null {
  if (!itemTipOn()) return null;
  const pos = Math.round(tierPos(l.value, l.min, l.max) * 100);
  return `<span class="tt-ltxt">+${fmtNum(l.value)} ${STAT_LABEL[l.stat]}</span> <span class="tier t${l.tier}">T${l.tier}</span>` +
    `<span class="tt-bar t${l.tier}" title="${pos}%"><i style="width:${pos}%"></i></span>`;
}
