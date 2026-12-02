// The damage meter's browser-side state (docs/systems/dmg-meter.md): whether this account's staff role has the tool
// (from `welcome`), and the newest numbers the server sent (PrivateSnap.dm, only while the window is open).
import { currentBalance } from '../shared/balance';
import { meterAllowed } from '../shared/dmgMeterTuning';
import type { MeterSnap } from '../shared/sim/dmgMeter';

let staff = false;
let latest: MeterSnap | null = null;
/** The window is open (asked again after a reconnect, which starts a fresh meter on the server). */
let wanted = false;
export const meterWanted = (): boolean => wanted;
export function setMeterWanted(v: boolean): void {
  wanted = v;
}
const listeners = new Set<() => void>();

export function setMeterStaff(v: boolean | undefined): void {
  staff = !!v;
}
/** May we open the meter now (the /admin switches, or our role's tool)? */
export function meterOk(): boolean {
  return meterAllowed(currentBalance().dmgMeter, staff);
}
export function setMeterSnap(s: MeterSnap): void {
  latest = s;
  for (const f of listeners) f();
}
export function meterSnap(): MeterSnap | null {
  return latest;
}
export function onMeterSnap(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
