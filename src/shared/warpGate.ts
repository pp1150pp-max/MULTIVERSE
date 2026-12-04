// The warp gate in the middle of each floor's town (owner 2026-12-01): it took the place of nexus_city's angel fountain and the
// harbour's ship's-wheel fountain. Talking to it (F) opens a window of floors to travel to; it no longer restores HP/MP.
// The Seeker still opens floor 2 the first time (his quest); the gate only takes characters who may already go.
// /admin: the "ประตูวาร์ป" card (BalanceTuning.warpGate), saved as overrides only.
// No imports: balance.ts builds its code values from here while loading. The rules per floor are in floors.ts (floorAccess).

export interface WarpGateConfig {
  /** Off = the gate's window says it is closed; The Seeker's "ไปมิติอื่น" still works. */
  on: boolean;
  /** Floors left out of the window. A floor added later shows by itself unless it is listed here. */
  hide: number[];
}
export type WarpGateTuning = Partial<WarpGateConfig>;

export const codeWarpGate = (): WarpGateConfig => ({ on: true, hide: [] });

/** Highest floor number /admin may hide (well above any floor planned). */
export const WARP_FLOOR_MAX = 20;
/** How close (world units) a player must stand to the gate's middle to use it (the fountain's rest range it replaced), for a
 * gate without a WARP_GATE_ART `block`; one with it adds what its ring is wider than the old one (Terrain.warpReach). */
export const WARP_GATE_REACH = 6.5;

/**
 * The gates' pictures (art: CODEX_WARP_GATE.md, tools/cut_warp_gate.cjs). A layout (in the repo or published in /admin) still names
 * the old fountain props at the gate's spot; Terrain swaps in the gate's own size and stance (the picture stands on its dais's
 * middle, `foot` = how far that is above the picture's bottom edge as a share of its height, 150/640 and 168/768 px).
 */
export const WARP_GATE_ART: Record<string, { height: number; foot: number; block: number }> = {
  town_fountain: { height: 13.5, foot: 168 / 768, block: 5.8 },
  hb_wheel_fountain: { height: 11.25, foot: 150 / 640, block: 4.9 },
};

/**
 * The gate's picture is drawn at the depth of its bottom edge (~4 units in front of the dais's middle), so a player standing
 * on the steps, or just before them, was drawn under the dais (owner 2026-12-04: keep the picture, keep players out).
 * `block` = the radius round the gate's middle that nobody walks into: every spot the picture covers wrongly
 * (half the dais's width plus half a player either side, out to the picture's bottom edge in front: ~4.1 by ~4.1,
 * its corner ~5.8 from the middle in the town, ~4.9 at the harbour). The gate is used from up to
 * WARP_GATE_REACH − WARP_GATE_OLD_BLOCK past that ring, as before from the old 3.6 one (Terrain.warpReach).
 */
export const WARP_GATE_OLD_BLOCK = 3.6;

export function mergeWarpGate(t: WarpGateTuning | undefined): WarpGateConfig {
  const c = codeWarpGate();
  if (t?.on !== undefined) c.on = t.on;
  if (t?.hide) c.hide = [...t.hide];
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Checks the `warpGate` part of a balance tuning: strict = errors, else wrong parts are dropped. Parts equal to the code are left out. */
export function checkWarpGate(x: unknown, strict: boolean): { tuning: WarpGateTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าประตูวาร์ปไม่ถูกต้อง' } : { tuning: undefined };
  if (strict) {
    const extra = Object.keys(x).find((k) => k !== 'on' && k !== 'hide');
    if (extra) return { error: `ประตูวาร์ป: ไม่รู้จัก "${extra.slice(0, 20)}"` };
  }
  const code = codeWarpGate();
  const out: WarpGateTuning = {};
  if (x.on !== undefined) {
    if (typeof x.on !== 'boolean') {
      if (strict) return { error: 'สวิตช์เปิดประตูวาร์ปไม่ถูกต้อง' };
    } else if (x.on !== code.on) out.on = x.on;
  }
  if (x.hide !== undefined) {
    const ok = Array.isArray(x.hide) && x.hide.every((f) => Number.isInteger(f) && f >= 1 && f <= WARP_FLOOR_MAX);
    if (!ok) {
      if (strict) return { error: `ชั้นที่ซ่อนในประตูวาร์ปต้องเป็นเลขชั้น 1–${WARP_FLOOR_MAX}` };
    } else {
      const hide = [...new Set(x.hide as number[])].sort((a, b) => a - b);
      if (hide.length) out.hide = hide;
    }
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function warpGateChanges(a: WarpGateConfig, b: WarpGateConfig): string[] {
  const out: string[] = [];
  if (a.on !== b.on) out.push(`ประตูวาร์ป ${a.on ? 'เปิด' : 'ปิด'} → ${b.on ? 'เปิด' : 'ปิด'}`);
  const list = (h: number[]) => (h.length ? h.map((f) => `ชั้น ${f}`).join(', ') : 'ไม่มี');
  if (a.hide.join() !== b.hide.join()) out.push(`ชั้นที่ซ่อนในประตูวาร์ป: ${list(a.hide)} → ${list(b.hide)}`);
  return out;
}
