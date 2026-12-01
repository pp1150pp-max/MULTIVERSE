// The crystal market at the crystal merchant (docs/systems/crystal-economy.md, owner 2026-12-01): an exchange
// where players trade sellable crystals (คริสตัลมิติ) for gold with buy and sell orders, matched best price first.
// Rules, /admin settings, message types and the chart's numbers shared by the server and the browser.
// No imports: balance.ts builds its code values from here while loading.

export interface CrystalMarketConfig {
  /** Off = the board can be looked at, but no new order is taken (cancel and claim still work). */
  on: boolean;
  /** Buying / selling at once at the board's prices. */
  instant: boolean;
  /** The price chart. */
  chart: boolean;
  /** Taken from the seller's gold on each match, rounded down; it leaves the game. */
  taxPct: number;
  /** Gold per crystal a price order may ask. */
  priceMin: number;
  priceMax: number;
  /** Fewest crystals in one price order (buying or selling at once may be 1). */
  minLot: number;
  /** Open orders one account may have, buy and sell together. */
  slots: number;
  /** How long an order stays on the board. */
  hours: number;
  /** Price levels shown on each side of the board. */
  depth: number;
  /** Lowest character level that may send orders. */
  minLevel: number;
}
export type CrystalMarketTuning = Partial<CrystalMarketConfig>;

export const codeCrystalMarket = (): CrystalMarketConfig => ({
  on: false, instant: true, chart: true, taxPct: 15, priceMin: 1, priceMax: 100_000, minLot: 10, slots: 10, hours: 48, depth: 5, minLevel: 20,
});

export const CMK_FLAGS = ['on', 'instant', 'chart'] as const;
type Flag = (typeof CMK_FLAGS)[number];
type NumKey = Exclude<keyof CrystalMarketConfig, Flag>;
/** Allowed range of each number (whole numbers). */
export const CMK_RANGE: Record<NumKey, [number, number]> = {
  taxPct: [0, 50], priceMin: [1, 100_000_000], priceMax: [1, 100_000_000], minLot: [1, 100_000], slots: [1, 50], hours: [1, 720], depth: [1, 20], minLevel: [1, 80],
};
export const CMK_NAME: Record<keyof CrystalMarketConfig, string> = {
  on: 'เปิดตลาดคริสตัล', instant: 'ซื้อ/ขายทันที', chart: 'แสดงกราฟราคา', taxPct: 'ภาษีทองผู้ขาย %', priceMin: 'ราคาต่ำสุดต่อเม็ด (G)',
  priceMax: 'ราคาสูงสุดต่อเม็ด (G)', minLot: 'ขั้นต่ำคำสั่งตั้งราคา (เม็ด)', slots: 'คำสั่งค้างต่อบัญชี', hours: 'อายุคำสั่ง (ชม.)',
  depth: 'ระดับราคาต่อฝั่ง', minLevel: 'เลเวลขั้นต่ำ',
};
const NUM_KEYS = Object.keys(CMK_RANGE) as NumKey[];

/** Most crystals one order may carry (keeps every total a safe whole number). */
export const CMK_QTY_MAX = 10_000_000;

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
    const extra = Object.keys(o).find((k) => !(CMK_FLAGS as readonly string[]).includes(k) && !(NUM_KEYS as string[]).includes(k));
    if (extra) return bad(`ไม่รู้จักค่า "${extra.slice(0, 20)}"`);
  }
  const code = codeCrystalMarket();
  const out: CrystalMarketTuning = {};
  for (const k of CMK_FLAGS) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return bad(`${CMK_NAME[k]} ต้องเป็นเปิด/ปิด`);
    } else if (v !== code[k]) out[k] = v;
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
  return ([...CMK_FLAGS, ...NUM_KEYS] as (keyof CrystalMarketConfig)[]).filter((k) => a[k] !== b[k])
    .map((k) => `ตลาดคริสตัล (${CMK_NAME[k]}) ${show(a[k])} → ${show(b[k])}`);
}

/** Tax on a match worth `total` gold. */
export const crystalTax = (total: number, taxPct: number): number => Math.floor((total * taxPct) / 100);

export type CrystalSide = 'buy' | 'sell';

/** One price on the board: every open order there added together (no names anywhere, owner). */
export interface CrystalLevel { price: number; qty: number }

/** A finished match, for the chart. */
export interface CrystalPrint { price: number; qty: number; at: number }

// ------------------------------------------------------------ chart and 24-hour numbers

export type CrystalInterval = 'h' | 'd';
/** Candle length and how many are shown. Days are cut at Thai midnight. */
export const CMK_CANDLES: Record<CrystalInterval, { ms: number; n: number }> = {
  h: { ms: 3_600_000, n: 48 },
  d: { ms: 86_400_000, n: 30 },
};
const THAI_OFFSET = 7 * 3_600_000;

export interface CrystalCandle {
  /** Start of the candle (ms). */
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
}

/** Start of the first candle shown at `now`. */
export function candleFrom(now: number, iv: CrystalInterval): number {
  const { ms, n } = CMK_CANDLES[iv];
  return (Math.floor((now + THAI_OFFSET) / ms) - (n - 1)) * ms - THAI_OFFSET;
}

/**
 * The candles up to now from the matches since candleFrom (oldest first); `before` = the last price before them. A span
 * with no match is flat at the price before it; spans before the first ever match are left out.
 */
export function crystalCandles(prints: readonly CrystalPrint[], before: number | null, now: number, iv: CrystalInterval): CrystalCandle[] {
  const { ms, n } = CMK_CANDLES[iv];
  const from = candleFrom(now, iv);
  const out: CrystalCandle[] = [];
  let last = before;
  let k = 0;
  while (k < prints.length && prints[k].at < from) last = prints[k++].price;
  for (let i = 0; i < n; i++) {
    const t = from + i * ms;
    let c: CrystalCandle | null = null;
    // The last candle also takes anything stamped past it (a clock stepping back).
    while (k < prints.length && (prints[k].at < t + ms || i === n - 1)) {
      const p = prints[k++];
      if (!c) c = { t, open: p.price, high: p.price, low: p.price, close: p.price, vol: p.qty };
      else {
        c.high = Math.max(c.high, p.price);
        c.low = Math.min(c.low, p.price);
        c.close = p.price;
        c.vol += p.qty;
      }
    }
    if (!c && last !== null) c = { t, open: last, high: last, low: last, close: last, vol: 0 };
    if (c) {
      last = c.close;
      out.push(c);
    }
  }
  return out;
}

export interface CrystalStats {
  /** Price of the latest match; null = never traded. */
  last: number | null;
  /** Percent against the last price before the past 24 hours; null = nothing to compare with. */
  change: number | null;
  high: number | null;
  low: number | null;
  /** Crystals matched in the past 24 hours. */
  vol: number;
}

// ------------------------------------------------------------ messages

/** One of the viewer's own open orders. */
export interface CrystalOrder {
  id: number;
  side: CrystalSide;
  price: number;
  qty: number;
  /** Still unmatched. */
  left: number;
  createdAt: number;
  expiresAt: number;
}

/** Gold waiting in the viewer's claim box. */
export interface CrystalPayout {
  id: number;
  /** 'sale' = a resting sell order matched; 'refund' = a buy order cancelled or out of time. */
  kind: 'sale' | 'refund';
  qty: number;
  price: number;
  /** The viewer collects gold − tax. */
  gold: number;
  tax: number;
  at: number;
}

export interface CrystalView {
  /** Buy side, highest price first. */
  bids: CrystalLevel[];
  /** Sell side, lowest price first. */
  asks: CrystalLevel[];
  stats: CrystalStats;
  interval: CrystalInterval;
  /** Empty while /admin hides the chart. */
  candles: CrystalCandle[];
  mine: CrystalOrder[];
  box: CrystalPayout[];
}

/** What buying / selling at once would do now. */
export interface CrystalQuote {
  side: CrystalSide;
  want: number;
  /** How many can be matched. */
  qty: number;
  /** Total gold before tax. */
  gold: number;
  /** Tax taken from it (selling only). */
  tax: number;
}

export type CrystalCall =
  | { op: 'view'; iv?: CrystalInterval }
  /** A price order: it matches what it can at once, the rest waits on the board. */
  | { op: 'place'; side: CrystalSide; price: number; qty: number; iv?: CrystalInterval }
  | { op: 'quote'; side: CrystalSide; qty: number }
  /** At once, exactly `qty`: refused unless it costs at most (buy) / pays at least (sell) `gold`, as quoted. */
  | { op: 'instant'; side: CrystalSide; qty: number; gold: number; iv?: CrystalInterval }
  | { op: 'cancel'; id: number; iv?: CrystalInterval }
  /** id -1 = every row. */
  | { op: 'claim'; id: number; iv?: CrystalInterval };

/** The answer to a call sent too soon after the last one: the open tab asks again shortly. */
export const CMK_FAST_MSG = 'กดเร็วเกินไป ลองอีกครั้ง';

export interface CrystalReply {
  ok: boolean;
  msg?: string;
  view?: CrystalView;
  quote?: CrystalQuote;
}
