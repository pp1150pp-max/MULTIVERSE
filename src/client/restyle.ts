// The papercraft-object UI (owner 2026-12-11, CODEX_UI_RESTYLE_ALL.md): every main window as a real object (old map board,
// quest notice board, wall calendar, card binder, mailbox, velvet tray in front of a vault, market stall, auction board,
// trophy board, newspaper), the other windows in a wooden frame, the HUD in wood and rope, and a soft black dim behind
// any open window. All of it is CSS (src/styles/restyle.css) under html.rs-ui; the pictures are in
// public/assets/sprites/paper/ui/restyle/ (cut by tools/cut_restyle.cjs).
// - switch: BalanceTuning.uiRestyle (/admin ปรับสมดุล, off in code = the current look). Browser side only.
// - not touched: the skills window, the bag (the backpack menu of allInOne.ts), the cash shop, the NPC talk window.
import { currentBalance } from '../shared/balance';

let shown: boolean | null = null;

/**
 * Puts html.rs-ui on or off to follow the /admin switch (cheap: called from the HUD's minimap tick, does nothing when
 * the switch has not changed). The first call also adds the dim layer: one element right before the first window in
 * #hud, so the HUD drawn before it is dimmed and every window after it stays bright (one layer, so two open windows
 * don't double the dark, and the bag beside a shop is not dimmed by the shop).
 */
export function syncRestyle(): void {
  const on = currentBalance().uiRestyle;
  if (on === shown) return;
  shown = on;
  document.documentElement.classList.toggle('rs-ui', on);
  if (on && !document.getElementById('rs-dim')) {
    const hud = document.getElementById('hud');
    const first = hud?.querySelector(':scope > .panel');
    if (hud && first) {
      const dim = document.createElement('div');
      dim.id = 'rs-dim';
      hud.insertBefore(dim, first);
    }
  }
}
