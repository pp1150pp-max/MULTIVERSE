// What a character-bound item may still do, per kind (owner 2026-12-01, docs/systems/items-and-forge.md): the
// megaphone and the two boost scrolls, set in /admin. Only what differs from the code is saved
// (BalanceTuning.boundItems). The checks the game makes are in boundRules.ts. Type imports only: balance.ts builds
// its code values from here while loading.
import type { StoneKind } from './types';

/** Must be REWARD_ITEMS (types.ts), the kinds that are bound. */
export const BOUND_KINDS = ['megaphone', 'exp_scroll', 'drop_scroll'] as const;
export type BoundKind = (typeof BOUND_KINDS)[number];
export const BOUND_KIND_NAME: Record<BoundKind, string> = { megaphone: 'โทรโข่ง', exp_scroll: 'ใบคูณ EXP', drop_scroll: 'ใบคูณดรอป' };
export const isRuleKind = (k: StoneKind): k is BoundKind => (BOUND_KINDS as readonly string[]).includes(k);

export const BOUND_FLAGS = ['stash', 'trade', 'market', 'drop'] as const;
export type BoundFlag = (typeof BOUND_FLAGS)[number];
export const BOUND_FLAG_NAME: Record<BoundFlag, string> = { stash: 'ฝากคลัง', trade: 'เทรด', market: 'ลงตลาด', drop: 'ทิ้ง' };
/** Most the merchant may be set to pay for one. */
export const BOUND_SELL_MAX = 1_000_000;

/** `sell`: what the merchant pays for one, 0 = it can't be sold. */
export type BoundRule = Record<BoundFlag, boolean> & { sell: number };
export type BoundConfig = Record<BoundKind, BoundRule>;
export type BoundTuning = Partial<Record<BoundKind, Partial<BoundRule>>>;

const locked = (): BoundRule => ({ stash: false, trade: false, market: false, drop: false, sell: 0 });

/** In code: only the megaphone may go into the stash (so another character of the account can use it). */
export const codeBoundItems = (): BoundConfig => ({ megaphone: { ...locked(), stash: true }, exp_scroll: locked(), drop_scroll: locked() });

export function mergeBoundItems(t: BoundTuning | undefined): BoundConfig {
  const c = codeBoundItems();
  for (const k of BOUND_KINDS) Object.assign(c[k], t?.[k]);
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * Checks the `boundItems` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong
 * entries are dropped. Values equal to the code are left out.
 */
export function checkBoundItems(x: unknown, strict: boolean): { tuning: BoundTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  const bad = { error: 'ค่าของผูกตัวไม่ถูกต้อง' };
  if (!isObj(x)) return strict ? bad : { tuning: undefined };
  if (strict && Object.keys(x).some((k) => !(BOUND_KINDS as readonly string[]).includes(k))) return bad;
  const code = codeBoundItems();
  const out: BoundTuning = {};
  for (const k of BOUND_KINDS) {
    const v = x[k];
    if (v === undefined) continue;
    if (!isObj(v) || (strict && Object.keys(v).some((f) => f !== 'sell' && !(BOUND_FLAGS as readonly string[]).includes(f)))) {
      if (strict) return bad;
      continue;
    }
    const rule: Partial<BoundRule> = {};
    for (const f of BOUND_FLAGS) {
      if (v[f] === undefined) continue;
      if (typeof v[f] !== 'boolean') {
        if (strict) return { error: `ของผูกตัว: ${BOUND_KIND_NAME[k]} (${BOUND_FLAG_NAME[f]}) ต้องเป็นเปิด/ปิด` };
      } else if (v[f] !== code[k][f]) rule[f] = v[f] as boolean;
    }
    const sell = v.sell;
    if (sell !== undefined) {
      if (typeof sell !== 'number' || !Number.isInteger(sell) || sell < 0 || sell > BOUND_SELL_MAX) {
        if (strict) return { error: `ของผูกตัว: ราคาขาย${BOUND_KIND_NAME[k]} ต้องเป็นจำนวนเต็ม 0–${BOUND_SELL_MAX.toLocaleString()}` };
      } else if (sell !== code[k].sell) rule.sell = sell;
    }
    if (Object.keys(rule).length) out[k] = rule;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

export function boundItemChanges(a: BoundConfig, b: BoundConfig): string[] {
  const on = (v: boolean) => (v ? 'ได้' : 'ไม่ได้');
  const out: string[] = [];
  for (const k of BOUND_KINDS) {
    for (const f of BOUND_FLAGS) if (a[k][f] !== b[k][f]) out.push(`${BOUND_KIND_NAME[k]} ${BOUND_FLAG_NAME[f]} ${on(a[k][f])} → ${on(b[k][f])}`);
    if (a[k].sell !== b[k].sell) out.push(`${BOUND_KIND_NAME[k]} ราคาขายพ่อค้า ${a[k].sell.toLocaleString()} → ${b[k].sell.toLocaleString()} G`);
  }
  return out;
}
