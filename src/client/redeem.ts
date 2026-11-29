// The redeem code box ("ใส่โค้ด", owner 2026-11-29, docs/systems/redeem-codes.md): a text box, a button and the
// server's answer. Shown in the cash shop (the "ใส่โค้ด" button by the crystals) and in เมนู → ตั้งค่า → ทั่วไป.
// The server checks everything (server/redeem.ts); the crystals and the mail notice arrive on their own.
import type { Game } from './Game';
import { REDEEM_CODE_MAX } from '../shared/redeem';
import { playSound } from './audio/sfx';

export const REDEEM_GUEST_TEXT = 'Guest ใช้โค้ดไม่ได้ — บันทึกตัวละครก่อน';

/** A new form. `onDone` runs after every answer (the cash shop redraws its crystals). */
export function redeemForm(g: Game, onDone?: (ok: boolean) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'redeem-form';
  if (g.backend.guest) {
    const note = document.createElement('div');
    note.className = 'redeem-msg';
    note.textContent = REDEEM_GUEST_TEXT;
    box.append(note);
    return box;
  }
  const row = document.createElement('div');
  row.className = 'redeem-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'redeem-input';
  input.maxLength = REDEEM_CODE_MAX + 8;
  input.placeholder = 'พิมพ์โค้ด';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('autocapitalize', 'characters');
  input.setAttribute('translate', 'no');
  const btn = document.createElement('button');
  btn.className = 'redeem-btn primary';
  btn.textContent = 'ใช้โค้ด';
  const msg = document.createElement('div');
  msg.className = 'redeem-msg';
  const go = async (): Promise<void> => {
    const code = input.value.trim();
    if (!code || btn.disabled) return;
    btn.disabled = true;
    msg.className = 'redeem-msg';
    msg.textContent = 'กำลังตรวจโค้ด…';
    const r = await g.backend.redeem(code);
    btn.disabled = false;
    msg.className = r.ok ? 'redeem-msg ok' : 'redeem-msg bad';
    msg.textContent = r.msg;
    if (r.ok) {
      input.value = '';
      playSound('cash_buy');
    }
    onDone?.(r.ok);
  };
  btn.onclick = () => void go();
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') void go();
  });
  row.append(input, btn);
  box.append(row, msg);
  return box;
}
