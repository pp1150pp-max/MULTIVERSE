// Power on screen (owner 2026-11-30, docs/systems/power.md): the item tooltip line, the character window's total and
// where it comes from, and the coloured "recommended Power" tags of maps, portals, quest targets and boss altars.
// Every number comes from src/shared/power.ts; nothing shows while /admin has Power off.
import { currentBalance } from '../../shared/balance';
import {
  POWER_CSS, POWER_ICON, bossRecommendedFor, characterPower, fmtPower, itemPower, powerColor, powerOn, recShown, recommendedFor,
  type PowerParts,
} from '../../shared/power';
import type { Player } from '../../shared/sim/Player';
import type { Item } from '../../shared/types';

// The browser's own player: worked out again only when something it depends on changes (the HUD asks every frame).
let memoKey = '';
let memo: PowerParts | null = null;
let memoBal: unknown = null;
/** The local player's Power (gear, level, cards and album as the browser has them). */
export function myPower(p: Player): PowerParts {
  const eq = Object.values(p.equipment).map((it) => (it ? `${it.uid}+${it.plus ?? 0}:${it.sockets ?? ''}:${(it.cards ?? []).join('.')}:${JSON.stringify(it.stats)}` : '-')).join('|');
  const key = `${p.cls.id}|${p.level}|${p.album.length}|${eq}`;
  const bal = currentBalance();
  if (!memo || key !== memoKey || bal !== memoBal) {
    memo = characterPower({ cls: p.cls.id, level: p.level, equipment: p.equipment, album: p.album });
    memoKey = key;
    memoBal = bal;
  }
  return memo;
}

/** "⚔ Power 2,058 ▲ 312" under an item's name (compared with `worn`, the piece it would replace). Empty when Power is off. */
export function itemPowerHtml(item: Item, worn: Item | null): string {
  if (!powerOn()) return '';
  const mine = itemPower(item);
  let cmp = '';
  if (worn) {
    const d = mine - itemPower(worn);
    cmp = d === 0 ? ' <span class="pw-same">= เท่าที่ใส่อยู่</span>'
      : ` <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmtPower(Math.abs(d))}</span>`;
  }
  return `<div class="tt-pow"><span class="pw-ic">${POWER_ICON}</span> Power <b>${fmtPower(mine)}</b>${cmp}</div>`;
}

/** The character window's Power row, with where it comes from in the title. Empty when Power is off. */
export function charPowerHtml(p: Player): string {
  if (!powerOn()) return '';
  const pw = myPower(p);
  const parts = [`อาชีพ+เลเวล ${fmtPower(pw.base)}`, `อุปกรณ์ ${fmtPower(pw.gear)}`, `การ์ด ${fmtPower(pw.cards)}`,
    `เซ็ต ${fmtPower(pw.sets)}`, `อัลบั้ม ${fmtPower(pw.album)}`].join(' · ');
  return `<div class="stat stat-power" title="${parts} (ไม่นับบัฟชั่วคราว)"><span>${POWER_ICON} Power</span><b>${fmtPower(pw.total)}</b></div>` +
    `<div class="stat-power-parts">${parts}</div>`;
}

/** A coloured "Power แนะนำ 5,100" for `need`, against the player's `have`. */
export function recTagHtml(need: number, have: number, label = 'Power แนะนำ'): string {
  const c = powerColor(have, need);
  return `<span class="pw-rec pw-${c}" style="color:${POWER_CSS[c]}" title="Power ของคุณ ${fmtPower(have)}">${POWER_ICON} ${label} ${fmtPower(need)}</span>`;
}

/** A farm map's tag, plus its boss's when `withBoss` (big map, portals, quest targets). Empty for towns or with Power off. */
export function zoneRecHtml(zoneId: string, have: number, withBoss = false): string {
  if (!recShown()) return '';
  const rec = recommendedFor(zoneId);
  if (!rec) return '';
  let html = recTagHtml(rec.power, have, rec.kind === 'boss' ? 'Power แนะนำบอส' : 'Power แนะนำ');
  const boss = withBoss && rec.kind === 'farm' ? bossRecommendedFor(zoneId) : null;
  if (boss) html += ' ' + recTagHtml(boss.power, have, 'บอส');
  return html;
}

/** Plain text of the same, for places that take text (portal labels, titles). Empty for towns or with Power off. */
export function zoneRecText(zoneId: string): string {
  if (!recShown()) return '';
  const rec = recommendedFor(zoneId);
  return rec ? `${POWER_ICON} ${fmtPower(rec.power)}` : '';
}
