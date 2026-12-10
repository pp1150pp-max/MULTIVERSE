// Is the modular character on (/admin Balance.modularChar.on, docs/systems/modular-char.md)? In the game the balance
// says so; before login (the creation and dressing pages) only GET /api/lang does, remembered here.
import { currentBalance } from '../../shared/balance';

let menuOn: boolean | null = null;

/** The server's answer from /api/lang (undefined = an older server: off). */
export function setModularMenu(on: boolean | undefined): void {
  menuOn = on === true;
}

/** Before login: the last /api/lang answer, else the balance this page has (the code's, off). */
export const modularMenuOn = (): boolean => menuOn ?? currentBalance().modularChar.on;

/** In the game. */
export const modularOn = (): boolean => currentBalance().modularChar.on;
