// The /admin switches of the "what you got" window (claimGot.ts), one per place; on in code. Only what differs is
// saved (BalanceTuning.claimWin). No imports: balance.ts builds its code values from here while loading.

export const CLAIM_PLACES = ['mail', 'market', 'dquest', 'box'] as const;
export type ClaimPlace = (typeof CLAIM_PLACES)[number];
export const CLAIM_PLACE_NAME: Record<ClaimPlace, string> = {
  mail: 'กล่องจดหมาย', market: 'กล่องรับของตลาด', dquest: 'หีบคะแนนเควสรายสัปดาห์', box: 'กล่องปริศนา',
};

export type ClaimWinConfig = Record<ClaimPlace, boolean>;
export type ClaimWinTuning = Partial<ClaimWinConfig>;

export const codeClaimWin = (): ClaimWinConfig => ({ mail: true, market: true, dquest: true, box: true });

export const mergeClaimWin = (t: ClaimWinTuning | undefined): ClaimWinConfig => ({ ...codeClaimWin(), ...t });

/**
 * Checks the `claimWin` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong
 * entries are dropped. Values equal to the code are left out.
 */
export function checkClaimWin(x: unknown, strict: boolean): { tuning: ClaimWinTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!x || typeof x !== 'object' || Array.isArray(x)) return strict ? { error: 'ค่าหน้าต่างสรุปของที่ได้ไม่ถูกต้อง' } : { tuning: undefined };
  const o = x as Record<string, unknown>;
  if (strict) {
    const extra = Object.keys(o).find((k) => !(CLAIM_PLACES as readonly string[]).includes(k));
    if (extra) return { error: `หน้าต่างสรุปของที่ได้: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const code = codeClaimWin();
  const out: ClaimWinTuning = {};
  for (const k of CLAIM_PLACES) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `หน้าต่างสรุปของที่ได้ (${CLAIM_PLACE_NAME[k]}) ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== code[k]) out[k] = v;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

export function claimWinChanges(a: ClaimWinConfig, b: ClaimWinConfig): string[] {
  const on = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  return CLAIM_PLACES.filter((k) => a[k] !== b[k]).map((k) => `หน้าต่างสรุปของที่ได้ (${CLAIM_PLACE_NAME[k]}) ${on(a[k])} → ${on(b[k])}`);
}
