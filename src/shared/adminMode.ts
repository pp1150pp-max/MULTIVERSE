// In-game admin mode (owner 2026-12-04, docs/systems/accounts-and-admin.md): staff switches used from the game screen (F10).
// Only owner and GM accounts; the server checks the role in the database on every admin action and trusts nothing the
// browser says. The switches are remembered per account (settings key `adminMode:<accountId>`).

/** The roles that may use admin mode (fixed, not a /admin permission switch: owner 2026-12-04). */
export const ADMIN_MODE_ROLES: readonly string[] = ['owner', 'gm'];

export function isAdminModeRole(role: string | null | undefined): boolean {
  return !!role && ADMIN_MODE_ROLES.includes(role);
}

/** Run speed multipliers to pick from. */
export const ADMIN_SPEEDS = [1, 2, 3] as const;
export type AdminSpeed = (typeof ADMIN_SPEEDS)[number];

export interface AdminModeState {
  /** Monsters and bosses don't target this character and nothing hurts it (it can still fight, with normal drops / EXP). */
  god: boolean;
  /** Other players don't get this character at all: not drawn, not counted, no join / leave line, not online for friends. */
  invis: boolean;
  /** Run speed multiplier. */
  speed: AdminSpeed;
}

export const ADMIN_MODE_OFF: Readonly<AdminModeState> = { god: false, invis: false, speed: 1 };

/** Anything (a saved row, a message) made into a valid state; unknown values fall back to off. */
export function cleanAdminMode(v: unknown): AdminModeState {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const speed = ADMIN_SPEEDS.find((s) => s === o.speed) ?? 1;
  return { god: o.god === true, invis: o.invis === true, speed };
}

export function adminModeOn(st: AdminModeState): boolean {
  return st.god || st.invis || st.speed !== 1;
}

/** How far "kill monsters nearby" reaches (world units). */
export const ADMIN_KILL_RADIUS = 12;

/** The admin panel's calls (ActionMsg `{ a: 'admin', op }`). */
export type AdminOp =
  | { op: 'set'; god?: boolean; invis?: boolean; speed?: number }
  /** To a map's camp, in channel `ch` when given. */
  | { op: 'warp'; zone: string; ch?: number }
  /** To a point of this map (the big map's click). */
  | { op: 'warpPt'; x: number; z: number }
  /** Next to an online character, by name. */
  | { op: 'warpTo'; name: string }
  /** Full HP / MP and every cooldown ready. */
  | { op: 'heal' }
  /** Every monster within ADMIN_KILL_RADIUS dies, bosses too, with no drops or EXP. */
  | { op: 'kill' }
  /** Every monster of this map that is waiting to respawn comes back now. */
  | { op: 'respawn' };
