// Admin mode in the browser (src/shared/adminMode.ts): whether this account may use it (owner / GM, from `welcome`),
// the switches the server says are on, and the panel's "click the big map to warp" choice. The server decides everything;
// this only shows it and sends the calls.
import { ADMIN_MODE_OFF, type AdminModeState } from '../shared/adminMode';

let allowed = false;
let state: AdminModeState = { ...ADMIN_MODE_OFF };
/** The big map's click warps instead of walking (the panel's switch; kept for this tab only). */
let clickWarp = false;
const listeners = new Set<(msg?: string) => void>();

/** From `welcome`: present = owner / GM (may open the panel), with the switches remembered for the account. */
export function useAdminWelcome(st: AdminModeState | undefined): void {
  allowed = !!st;
  state = st ? { ...st } : { ...ADMIN_MODE_OFF };
  if (!allowed) clickWarp = false;
  for (const f of listeners) f();
}

/** The server's answer to a panel call (or a refusal: the role was taken away). */
export function setAdminState(st: AdminModeState, msg?: string): void {
  state = { ...st };
  if (msg === 'ไม่มีสิทธิ์ใช้โหมด admin') {
    allowed = false;
    clickWarp = false;
  }
  for (const f of listeners) f(msg);
}

export const adminAllowed = (): boolean => allowed;
export const adminState = (): Readonly<AdminModeState> => state;
export const adminClickWarp = (): boolean => allowed && clickWarp;
export function setAdminClickWarp(v: boolean): void {
  clickWarp = v;
  for (const f of listeners) f();
}

export function onAdminState(f: (msg?: string) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
