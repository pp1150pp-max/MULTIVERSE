// Minigame "รอดมอนเป็นระลอก" (survive the waves, owner 2026-11-21): a map made in the editor with this minigame gives every group
// that walks in its own room; after a countdown, waves of monsters come out of the map's wave spots, each wave bigger and stronger;
// clearing one pays gold, clearing the last pays a bonus. All the numbers are here, server-wide, adjustable in /admin (BalanceTuning.waves,
// stored as what differs from the code). Shared by the server's Sim, the browser and /admin.
import type { LoadWait } from './bossRoom';

export interface WaveConfig {
  /** The minigame on at all (/admin switch "minigameWaves"). Off: its maps' doors say it is closed. */
  on: boolean;
  /** Waves in one run. */
  waves: number;
  /** Monsters in wave 1, and how many more each wave after it. */
  base: number;
  grow: number;
  /** % more HP and attack per wave after the first. */
  statUp: number;
  /** Seconds from entering to wave 1, and between waves. */
  countdown: number;
  rest: number;
  /** Gold for clearing wave n: goldPerWave × n, to everyone in the room. */
  goldPerWave: number;
  /** For clearing the last wave: gold and EXP to everyone in the room. */
  bonusGold: number;
  bonusExp: number;
  /** Runs one character may start per day (Thai time); 0 = no limit. */
  dailyLimit: number;
  /** Seconds the winners stay (to see the result) before being sent out. */
  endSec: number;
  /**
   * Smarter wave monsters (owner 2026-11-29): % of each wave that runs ahead of the player to cut them off (where they will be
   * `lead` seconds from now, from how they move), and % that spread round them on a ring of `ringRadius` m, each to its own side,
   * before closing in. The rest chase as before. Only where they walk changes; their hits and moves are the same.
   */
  cutPct: number;
  ringPct: number;
  lead: number;
  ringRadius: number;
  /** Server load (owner 2026-11-29): at most this many wave monsters stand at once in a run; the rest wait and come out as others fall. */
  maxAlive: number;
  /** How many waiting monsters may come out a second. */
  spawnPerSec: number;
  /** Runs on at once over the whole server (0 = no limit); full = the door says to wait. */
  maxRooms: number;
  /**
   * A wave monster going straight at its player but stuck on a prop / wall (moved under 0.5 m in a second, no pathfinding) walks
   * along it, square to the way to the player, for `sideSec` s, then tries again (owner switch 2026-11-29). Off: it just presses on.
   */
  sideStep: boolean;
  sideSec: number;
}

export type WaveTuning = Partial<WaveConfig>;
type BoolKey = 'on' | 'sideStep';
export type WaveNumKey = Exclude<keyof WaveConfig, BoolKey>;
type NumKey = WaveNumKey;
/** The switches' names for the audit log. */
const WAVE_BOOLS: Record<BoolKey, string> = { on: 'มินิเกมรอดมอนเป็นระลอก', sideStep: 'มินิเกมระลอก: มอนติดของเดินเลียบ' };

/** Each number's name in /admin and its allowed range. */
export const WAVE_NUMS: Record<NumKey, { name: string; range: [number, number]; step?: number }> = {
  waves: { name: 'จำนวนระลอก', range: [1, 50] },
  base: { name: 'มอนระลอกแรก (ตัว)', range: [1, 200] },
  grow: { name: 'มอนเพิ่มต่อระลอก (ตัว)', range: [0, 50] },
  statUp: { name: 'มอนแรงขึ้นต่อระลอก (% HP/พลังโจมตี)', range: [0, 100] },
  countdown: { name: 'นับถอยหลังก่อนระลอกแรก (วิ)', range: [0, 60] },
  rest: { name: 'พักระหว่างระลอก (วิ)', range: [0, 60] },
  goldPerWave: { name: 'ทองต่อระลอก (× เลขระลอก)', range: [0, 100000] },
  bonusGold: { name: 'โบนัสทองเมื่อผ่านครบ', range: [0, 1000000] },
  bonusExp: { name: 'โบนัส EXP เมื่อผ่านครบ', range: [0, 10000000] },
  dailyLimit: { name: 'เล่นได้ต่อวันต่อตัวละคร (0 = ไม่จำกัด)', range: [0, 100] },
  endSec: { name: 'รอก่อนส่งออกหลังชนะ (วิ)', range: [0, 120] },
  cutPct: { name: 'AI: มอนดักหน้า (% ของระลอก)', range: [0, 100] },
  ringPct: { name: 'AI: มอนล้อมวง (% ของระลอก)', range: [0, 100] },
  lead: { name: 'AI ดักหน้า: คาดล่วงหน้า (วิ)', range: [0, 2], step: 0.1 },
  ringRadius: { name: 'AI ล้อมวง: รัศมีวง (ม.)', range: [2, 12], step: 0.5 },
  maxAlive: { name: 'ภาระ: มอนยืนพร้อมกันสูงสุดต่อห้อง', range: [5, 200] },
  spawnPerSec: { name: 'ภาระ: ทยอยออกจากคิว (ตัว/วิ)', range: [1, 60] },
  maxRooms: { name: 'ภาระ: ห้องมินิเกมพร้อมกันทั้งเซิร์ฟ (0 = ไม่จำกัด)', range: [0, 100] },
  sideSec: { name: 'AI ติดของ: เดินเลียบนาน (วิ)', range: [0.5, 5], step: 0.1 },
};
const NUM_KEYS = Object.keys(WAVE_NUMS) as NumKey[];

/** The values in code (owner 2026-11-21; more monsters, the AI and the load limits 2026-11-29). */
export function codeWaves(): WaveConfig {
  return {
    on: true, waves: 10, base: 8, grow: 3, statUp: 10, countdown: 10, rest: 5, goldPerWave: 100, bonusGold: 2000, bonusExp: 1000, dailyLimit: 0, endSec: 10,
    cutPct: 25, ringPct: 35, lead: 0.8, ringRadius: 5, maxAlive: 40, spawnPerSec: 10, maxRooms: 8, sideStep: true, sideSec: 1.5,
  };
}

export function mergeWaves(t: WaveTuning | undefined): WaveConfig {
  return { ...codeWaves(), ...(t ?? {}) };
}

/** Cleans what /admin sent: unknown keys and bad values are errors when `strict`, else dropped. Keeps only what differs from the code. */
export function checkWaveTuning(x: unknown, strict: boolean): { tuning: WaveTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!x || typeof x !== 'object' || Array.isArray(x)) return strict ? { error: 'ค่ามินิเกมระลอกไม่ถูกต้อง' } : { tuning: undefined };
  const o = x as Record<string, unknown>;
  if (strict) {
    const extra = Object.keys(o).find((k) => !(k in WAVE_BOOLS) && !(NUM_KEYS as string[]).includes(k));
    if (extra) return { error: `มินิเกมระลอก: ไม่รู้จักค่า "${extra.slice(0, 20)}"` };
  }
  const code = codeWaves();
  const out: WaveTuning = {};
  for (const k of Object.keys(WAVE_BOOLS) as BoolKey[]) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') { if (strict) return { error: 'สวิตช์มินิเกมระลอกต้องเป็นเปิด/ปิด' }; } else if (v !== code[k]) out[k] = v;
  }
  for (const k of NUM_KEYS) {
    const v = o[k];
    if (v === undefined) continue;
    const [lo, hi] = WAVE_NUMS[k].range;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      if (strict) return { error: `${WAVE_NUMS[k].name} ต้องอยู่ระหว่าง ${lo} ถึง ${hi}` };
      continue;
    }
    const step = WAVE_NUMS[k].step ?? 1;
    const n = Math.round(Math.round(v / step) * step * 100) / 100;
    if (n !== code[k]) out[k] = n;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** What changed, in Thai, for the audit log. */
export function waveChanges(a: WaveConfig, b: WaveConfig): string[] {
  const out: string[] = [];
  for (const k of Object.keys(WAVE_BOOLS) as BoolKey[]) if (a[k] !== b[k]) out.push(`${WAVE_BOOLS[k]} ${a[k] ? 'เปิด' : 'ปิด'} → ${b[k] ? 'เปิด' : 'ปิด'}`);
  for (const k of NUM_KEYS) if (a[k] !== b[k]) out.push(`มินิเกมระลอก: ${WAVE_NUMS[k].name} ${a[k]} → ${b[k]}`);
  return out;
}

/** Monsters in wave `n` (1-based). */
export const waveCount = (c: WaveConfig, n: number): number => c.base + c.grow * (n - 1);
/** How a wave monster walks at its player (Monster.waveRole): runs ahead to cut them off, takes its side of a ring, or just chases. */
export type WaveRole = 'cut' | 'ring' | 'chase';

/** The roles of a wave of `count`, shuffled with `r` (cut and ring shares rounded; ring cut back when both add up past 100%). */
export function waveRoles(c: WaveConfig, count: number, r: () => number): WaveRole[] {
  const cut = Math.min(count, Math.round((count * c.cutPct) / 100));
  const ring = Math.min(count - cut, Math.round((count * c.ringPct) / 100));
  const out: WaveRole[] = [];
  for (let i = 0; i < count; i++) out.push(i < cut ? 'cut' : i < cut + ring ? 'ring' : 'chase');
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The strength multiplier of wave `n`. */
export const waveStats = (c: WaveConfig, n: number): number => 1 + (c.statUp / 100) * (n - 1);

/** What the browser shows of a run (in the snapshot). */
export interface WaveSnap {
  /** The wave on now (0 = not started yet). */
  wave: number;
  of: number;
  /** Monsters of this wave still standing. */
  left: number;
  /** Seconds before the next wave (the countdown, or the rest). */
  nextIn?: number;
  /** The countdown to wave 1 waits for players still loading the map (owner 2026-11-24). */
  wait?: LoadWait;
  /** Won: seconds before everyone is sent out. */
  wonIn?: number;
  /** Everyone is down: seconds left to get up before the group has lost. */
  wipeIn?: number;
  /** How many more times you may get up here with a phoenix feather. */
  revives: number;
}

/** A wave spot drawn on the map in the editor (MapData.waveSpots). */
export interface WaveSpot { x: number; z: number; radius: number }
