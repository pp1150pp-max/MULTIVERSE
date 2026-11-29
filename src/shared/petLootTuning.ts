// Pets pick up loot (owner 2026-11-27, docs/systems/pet-loot.md): a worn pet cosmetic that may collect fetches drops for
// its owner: the pet walks to a drop at `speed`, picks it up when it gets there (owner 2026-11-29), rests `interval` s
// and goes on to the next one; after `tries` failed tries it skips that drop `skipSec` s. Auto on = anything Auto itself may take inside the Auto circle; Auto off = drops
// from monsters this player got the loot of, within `handRadius` of the player. The Sim decides it (sim/petLoot.ts).
// Tuned on the /admin "ปรับสมดุล" tab; saved inside the balance tuning (`BalanceTuning.petLoot`), only what differs from the code.
import { COSMETICS } from './data/cosmetics';

export interface PetLootConfig {
  /** Server-wide switch: off = no pet picks anything up. */
  on: boolean;
  /** Pets pick up while Auto Play is on (inside the Auto circle, Auto's own rules). */
  auto: boolean;
  /** Pets pick up while playing by hand (own drops near the player). */
  hand: boolean;
  /** Pets have their own pickup ticks and the player's "Auto สัตว์เลี้ยงเก็บของ" switch (owner 2026-11-29). Off = the player's ticks. */
  own: boolean;
  /** Playing by hand: how far from the player (world units) the pet fetches. */
  handRadius: number;
  /** Seconds the pet rests after a pickup (or after coming back) before it sets off for the next drop. */
  interval: number;
  /** How fast the pet walks to a drop and back (world units = metres per second). */
  speed: number;
  /** Failed tries (not there in time, stuck, or there but couldn't take it) before the pet skips a drop. */
  tries: number;
  /** Seconds a drop is skipped after `tries` failures (0 = for good, until it is gone). */
  skipSec: number;
  /** Teleports back beside the player past this distance: from the player by hand, past the Auto circle with Auto on. */
  leash: number;
  /** Which pets collect, by pet cosmetic id. A pet missing here (a new one) collects. */
  pets: Record<string, boolean>;
}

/** What is saved: only what differs from the code. */
export interface PetLootTuning {
  on?: boolean;
  auto?: boolean;
  hand?: boolean;
  own?: boolean;
  handRadius?: number;
  interval?: number;
  speed?: number;
  tries?: number;
  skipSec?: number;
  leash?: number;
  /** Only the pets whose switch differs from the code's (on). */
  pets?: Record<string, boolean>;
}

export const PET_LOOT_RANGE = {
  handRadius: [1, 20],
  interval: [0, 5],
  speed: [1, 20],
  tries: [1, 10],
  skipSec: [0, 600],
  leash: [5, 40],
} as const satisfies Record<string, readonly [number, number]>;
export const PET_LOOT_NUM_NAME: Record<keyof typeof PET_LOOT_RANGE, string> = {
  handRadius: 'สัตว์เลี้ยงเก็บของ: ระยะตอนเล่นเอง (ม.)',
  interval: 'สัตว์เลี้ยงเก็บของ: พักก่อนไปชิ้นถัดไป (วิ)',
  speed: 'ความเร็วสัตว์เลี้ยงเดินไปเก็บ (ม./วิ)',
  tries: 'สัตว์เลี้ยงเก็บของ: พลาดกี่ครั้งแล้วข้ามชิ้นนั้น',
  skipSec: 'สัตว์เลี้ยงเก็บของ: ข้ามชิ้นนั้นนาน (วิ, 0 = ถาวร)',
  leash: 'สัตว์เลี้ยงเก็บของ: ห่างเกินนี้วาร์ปกลับ (ม.)',
};
/** Numbers that must be whole. */
const WHOLE: ReadonlySet<string> = new Set(['tries']);
export const PET_LOOT_FLAG_NAME = {
  on: 'สัตว์เลี้ยงช่วยเก็บของ (ทั้งเซิร์ฟ)',
  auto: 'สัตว์เลี้ยงเก็บของตอนเปิด Auto',
  hand: 'สัตว์เลี้ยงเก็บของตอนเล่นเอง',
  own: 'สัตว์เลี้ยงมีตัวกรองเก็บของแยกจากผู้เล่น',
} as const;
type Flag = keyof typeof PET_LOOT_FLAG_NAME;
const FLAGS = Object.keys(PET_LOOT_FLAG_NAME) as Flag[];
const NUMS = Object.keys(PET_LOOT_RANGE) as (keyof typeof PET_LOOT_RANGE)[];

/** The pet cosmetics' ids, in shop order (read each time: the cosmetics list can grow while the server runs). */
export function petIds(): string[] {
  return COSMETICS.filter((c) => c.slot === 'pet').map((c) => c.id);
}
function petName(id: string): string {
  return COSMETICS.find((c) => c.id === id)?.name ?? id;
}

/** The code's own numbers (a fresh copy): on, every pet collects, 6 m by hand, walks 7 m/s (a player 3.5), rests 0.3 s,
 * skips a drop 30 s after 3 failed tries, teleports back past 12 m. */
export function codePetLoot(): PetLootConfig {
  const pets: Record<string, boolean> = {};
  for (const id of petIds()) pets[id] = true;
  return { on: true, auto: true, hand: true, own: true, handRadius: 6, interval: 0.3, speed: 7, tries: 3, skipSec: 30, leash: 12, pets };
}
const CODE = codePetLoot();

export function mergePetLoot(t: PetLootTuning | undefined): PetLootConfig {
  const c = codePetLoot();
  if (!t) return c;
  for (const k of FLAGS) if (t[k] !== undefined) c[k] = t[k]!;
  for (const k of NUMS) if (t[k] !== undefined) c[k] = t[k]!;
  if (t.pets) for (const [id, v] of Object.entries(t.pets)) if (id in c.pets) c.pets[id] = v;
  return c;
}

/** Whether pet cosmetic `id` may collect under this config (a pet the config doesn't list collects). */
export function petCollects(c: PetLootConfig, id: string | undefined): boolean {
  return !!id && c.on && c.pets[id] !== false && petIds().includes(id);
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Checks the `petLoot` part of a balance tuning (see checkBalance): strict = errors for anything wrong, else wrong entries
 * are dropped. Values equal to the code are left out. Returns the clean tuning (undefined = nothing differs) or a Thai error.
 */
export function checkPetLootTuning(x: unknown, strict: boolean): { tuning: PetLootTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าสัตว์เลี้ยงเก็บของไม่ถูกต้อง' } : { tuning: undefined };
  const TOP: string[] = [...FLAGS, ...NUMS, 'pets'];
  if (strict) {
    const extra = Object.keys(x).find((k) => !TOP.includes(k));
    if (extra) return { error: `สัตว์เลี้ยงเก็บของ: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const out: PetLootTuning = {};
  for (const k of FLAGS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      if (strict) return { error: `${PET_LOOT_FLAG_NAME[k]} ต้องเป็นเปิด/ปิด` };
      continue;
    }
    if (v !== CODE[k]) out[k] = v;
  }
  for (const k of NUMS) {
    const v = x[k];
    if (v === undefined) continue;
    const [lo, hi] = PET_LOOT_RANGE[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (WHOLE.has(k) && !Number.isInteger(v))) {
      if (strict) return { error: `${PET_LOOT_NUM_NAME[k]} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const n = round3(v);
    if (n !== CODE[k]) out[k] = n;
  }
  if (x.pets !== undefined) {
    if (!isObj(x.pets)) {
      if (strict) return { error: 'รายชื่อสัตว์เลี้ยงที่เก็บของไม่ถูกต้อง' };
    } else {
      const ids = petIds();
      const p: Record<string, boolean> = {};
      for (const [id, v] of Object.entries(x.pets)) {
        if (!ids.includes(id)) {
          if (strict) return { error: `สัตว์เลี้ยงเก็บของ: ไม่รู้จักสัตว์เลี้ยง "${id.slice(0, 20)}"` };
          continue;
        }
        if (typeof v !== 'boolean') {
          if (strict) return { error: `สัตว์เลี้ยงเก็บของ "${petName(id)}" ต้องเป็นเปิด/ปิด` };
          continue;
        }
        if (v !== true) p[id] = v;
      }
      if (Object.keys(p).length) out.pets = p;
    }
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function petLootChanges(a: PetLootConfig, b: PetLootConfig): string[] {
  const onOff = (v: boolean) => (v ? 'เปิด' : 'ปิด');
  const out: string[] = [];
  for (const k of FLAGS) if (a[k] !== b[k]) out.push(`${PET_LOOT_FLAG_NAME[k]} ${onOff(a[k])} → ${onOff(b[k])}`);
  for (const k of NUMS) if (a[k] !== b[k]) out.push(`${PET_LOOT_NUM_NAME[k]} ${a[k]} → ${b[k]}`);
  for (const id of petIds()) {
    const x = a.pets[id] !== false;
    const y = b.pets[id] !== false;
    if (x !== y) out.push(`สัตว์เลี้ยงเก็บของ ${petName(id)} ${onOff(x)} → ${onOff(y)}`);
  }
  return out;
}
