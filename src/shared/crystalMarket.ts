// The crystal market at the crystal merchant (docs/systems/crystal-economy.md, owner 2026-12-01): players
// sell sellable crystals (คริสตัลมิติ) to each other for gold. Rules, /admin settings and message types shared
// by the server and the browser. No imports: balance.ts builds its code values from here while loading.

export interface CrystalMarketConfig {
  /** Off = the market can be looked at, but nothing new is listed or bought (cancel and claim still work). */
  on: boolean;
  /** Taken from the gold of each sale, rounded down; it leaves the game. */
  taxPct: number;
  /** Gold per crystal a listing may ask. */
  priceMin: number;
  priceMax: number;
  /** Fewest crystals in one listing. */
  minLot: number;
  /** Listings one account may have up at once. */
  slots: number;
  /** How long a listing stays up. */
  hours: number;
  /** Lowest character level that may list or buy. */
  minLevel: number;
}
export type CrystalMarketTuning = Partial<CrystalMarketConfig>;

export const codeCrystalMarket = (): CrystalMarketConfig => ({
  on: false, taxPct: 15, priceMin: 1, priceMax: 100_000, minLot: 10, slots: 10, hours: 48, minLevel: 20,
});

type NumKey = Exclude<keyof CrystalMarketConfig, 'on'>;
/** Allowed range of each number (whole numbers). */
export const CMK_RANGE: Record<NumKey, [number, number]> = {
  taxPct: [0, 50], priceMin: [1, 100_000_000], priceMax: [1, 100_000_000], minLot: [1, 100_000], slots: [1, 50], hours: [1, 720], minLevel: [1, 80],
};
export const CMK_NAME: Record<keyof CrystalMarketConfig, string> = {
  on: 'เปิดตลาดคริสตัล', taxPct: 'ภาษีทอง %', priceMin: 'ราคาต่ำสุดต่อเม็ด (G)', priceMax: 'ราคาสูงสุดต่อเม็ด (G)',
  minLot: 'ขั้นต่ำต่อรายการ (เม็ด)', slots: 'รายการต่อบัญชี', hours: 'เวลาวางขาย (ชม.)', minLevel: 'เลเวลขั้นต่ำ',
};
const NUM_KEYS = Object.keys(CMK_RANGE) as NumKey[];

/** Most crystals one listing or one purchase may carry (keeps every total a safe whole number). */
export const CMK_QTY_MAX = 10_000_000;
/** Listings per page. */
export const CMK_PAGE = 20;

export const mergeCrystalMarket = (t: CrystalMarketTuning | undefined): CrystalMarketConfig => ({ ...codeCrystalMarket(), ...t });

/**
 * Checks the `crystalMarket` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else
 * wrong entries are dropped. Values equal to the code are left out.
 */
export function checkCrystalMarket(x: unknown, strict: boolean): { tuning: CrystalMarketTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  const bad = (msg: string) => (strict ? { error: `ตลาดคริสตัล: ${msg}` } : { tuning: undefined });
  if (!x || typeof x !== 'object' || Array.isArray(x)) return bad('ค่าไม่ถูกต้อง');
  const o = x as Record<string, unknown>;
  if (strict) {
    const extra = Object.keys(o).find((k) => k !== 'on' && !(NUM_KEYS as string[]).includes(k));
    if (extra) return bad(`ไม่รู้จักค่า "${extra.slice(0, 20)}"`);
  }
  const code = codeCrystalMarket();
  const out: CrystalMarketTuning = {};
  if (o.on !== undefined) {
    if (typeof o.on !== 'boolean') {
      if (strict) return bad(`${CMK_NAME.on} ต้องเป็นเปิด/ปิด`);
    } else if (o.on !== code.on) out.on = o.on;
  }
  for (const k of NUM_KEYS) {
    const v = o[k];
    if (v === undefined) continue;
    const [lo, hi] = CMK_RANGE[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) {
      if (strict) return bad(`${CMK_NAME[k]} ต้องเป็นเลขเต็ม ${lo.toLocaleString('en-US')}–${hi.toLocaleString('en-US')}`);
      continue;
    }
    if (v !== code[k]) out[k] = v;
  }
  // The two prices must not cross (read from a bad row: both fall back to the code's).
  if ((out.priceMin ?? code.priceMin) > (out.priceMax ?? code.priceMax)) {
    if (strict) return bad('ราคาต่ำสุดต้องไม่เกินราคาสูงสุด');
    delete out.priceMin;
    delete out.priceMax;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

export function crystalMarketChanges(a: CrystalMarketConfig, b: CrystalMarketConfig): string[] {
  const show = (v: boolean | number) => (typeof v === 'boolean' ? (v ? 'เปิด' : 'ปิด') : v.toLocaleString('en-US'));
  return (['on', ...NUM_KEYS] as (keyof CrystalMarketConfig)[]).filter((k) => a[k] !== b[k])
    .map((k) => `ตลาดคริสตัล (${CMK_NAME[k]}) ${show(a[k])} → ${show(b[k])}`);
}

/** Tax on a sale of `total` gold. */
export const crystalTax = (total: number, taxPct: number): number => Math.floor((total * taxPct) / 100);

/** One listing as the browser sees it. */
export interface CrystalRow {
  id: number;
  seller: string;
  /** Crystals still for sale. */
  qty: number;
  /** Gold per crystal. */
  unit: number;
  createdAt: number;
  expiresAt: number;
  /** The viewer's own account listed it. */
  mine?: boolean;
}

/** Gold waiting in the viewer's claim box (one sale each). */
export interface CrystalSaleRow {
  id: number;
  buyer: string;
  qty: number;
  unit: number;
  /** Total the buyer paid, and the tax taken from it (the seller collects gold − tax). */
  gold: number;
  tax: number;
  at: number;
}

export interface CrystalView {
  rows: CrystalRow[];
  total: number;
  page: number;
  mine: CrystalRow[];
  box: CrystalSaleRow[];
}

export type CrystalCall =
  | { op: 'list'; page?: number }
  | { op: 'sell'; qty: number; unit: number }
  /** `unit` = the price per crystal the buyer saw. */
  | { op: 'buy'; id: number; qty: number; unit: number; page?: number }
  | { op: 'cancel'; id: number; page?: number }
  /** id -1 = every row. */
  | { op: 'claim'; id: number; page?: number };

export interface CrystalReply {
  ok: boolean;
  msg?: string;
  view?: CrystalView;
}
