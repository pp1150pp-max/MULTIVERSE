// Each monster's own numbers for the things every monster of a kind does the same way (owner 2026-12-01: every one of them
// tunable per monster, no shared value): the wind-up of a normal hit, charging, fleeing, calling its pack, shooting,
// throwing, leaping, and the pounce of a boss's helpers. The code values are what the game used before they moved here.
// moveTuning.ts adds these to its table as one group per monster (keys `<monster id>.<name>`); the sim reads them with
// Monster.own(). A monster only gets the numbers of what it can do.
import { MONSTERS, type MonsterDef, type ShotDef } from './data/monsters';
import type { MoveParam } from './moveTuning';

/** [name, label "block: number", code, min, max, step, unit] */
type Row = [string, string, number, number, number, number, string?];

/** Called in by some boss (so it pounces at a player as it appears, unless it leaps instead). */
const isHelper = (def: MonsterDef): boolean => Object.values(MONSTERS).some((b) => b.summon?.monster === def.id);

/** Never walks up and hits: it has a script of its own (the volcano's heart, the kraken and its tentacles, the parrot). */
const neverHits = (def: MonsterDef): boolean => !!def.anchored || !!def.pattern || def.move === 'parrot';

const shotRows = (kind: 'shot' | 'thrown', block: string, s: ShotDef, spread: boolean): Row[] => [
  [`${kind}.speed`, `${block}: ความเร็วกระสุน`, s.speed, 2, 40, 0.5],
  // The blunderbuss fan's reach and damage are its own move's numbers (spread.range, spread.mult).
  ...(spread ? [] : [
    [`${kind}.range`, `${block}: ระยะกระสุน`, s.range, 1, 30, 0.5],
    [`${kind}.mult`, `${block}: ดาเมจ`, s.mult, 0, 20, 0.1, '×ATK'],
  ] as Row[]),
  [`${kind}.radius`, `${block}: ขนาดกระสุน (รัศมีโดน)`, s.radius, 0.1, 5, 0.05],
];

function rows(def: MonsterDef): Row[] {
  const out: Row[] = [];
  if (!neverHits(def)) {
    out.push(['hit.warn', 'ตีธรรมดา: ง้าง', def.behavior === 'boss' || def.shot ? 0.5 : 0.35, 0.05, 5, 0.05, 'วิ']);
  }
  if (def.behavior === 'charger') {
    out.push(
      ['charge.cd', 'พุ่งชน: คูลดาวน์', 6, 1, 60, 0.5, 'วิ'],
      ['charge.warn', 'พุ่งชน: ง้าง (เส้นเตือน)', 0.65, 0.1, 5, 0.05, 'วิ'],
      ['charge.min', 'พุ่งชน: เริ่มพุ่งเมื่อห่างเกิน', 2.5, 0, 30, 0.5],
      ['charge.max', 'พุ่งชน: เริ่มพุ่งเมื่อห่างไม่ถึง', 8, 1, 30, 0.5],
      ['charge.len', 'พุ่งชน: ระยะพุ่ง', 8, 1, 30, 0.5],
      ['charge.speed', 'พุ่งชน: ความเร็วตอนพุ่ง', 3.6, 0.5, 10, 0.1, '×'],
      ['charge.mult', 'พุ่งชน: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'],
      ['charge.kb', 'พุ่งชน: กระเด็น', 9, 0, 30, 0.5],
    );
  }
  if (def.behavior === 'skittish') {
    out.push(
      ['flee.chance', 'วิ่งหนี: โอกาสเมื่อโดนตี', 0.4, 0, 1, 0.05, '(0–1)'],
      ['flee.sec', 'วิ่งหนี: หนีนาน', 1.2, 0.1, 10, 0.1, 'วิ'],
      ['flee.speed', 'วิ่งหนี: ความเร็วตอนหนี', 1.1, 0.5, 5, 0.1, '×'],
    );
  }
  if (def.pack) out.push(['pack.range', 'เรียกพวก: พวกในระยะนี้รุมตามเมื่อตัวนี้โดนตี', 9, 0, 30, 0.5]);
  if (def.shot) out.push(...shotRows('shot', 'ยิงกระสุน', def.shot, def.move === 'spread'));
  if (def.thrown) {
    const t = def.thrown;
    const block = t.art === 'snowball' ? 'ปาหิมะ' : t.art === 'bomb' ? 'ปาระเบิด' : t.art === 'ghost_skull' ? 'ปาหัวกะโหลก' : 'ขว้างของ';
    out.push(
      // The cooldown in use (a boss's skillCd already worked in).
      ['thrown.cd', `${block}: คูลดาวน์`, t.cooldown * (def.skillCd ?? 1), 0.5, 60, 0.5, 'วิ'],
      ['thrown.warn', `${block}: ง้าง`, 0.8, 0.1, 5, 0.05, 'วิ'],
      ['thrown.min', `${block}: ปาเมื่อห่างเกิน`, t.minRange, 0, 30, 0.5],
      ...shotRows('thrown', block, t, false),
    );
  }
  if (def.leap) {
    const l = def.leap;
    out.push(
      ['leap.cd', 'กระโดดใส่: คูลดาวน์', l.cooldown, 1, 60, 0.5, 'วิ'],
      ['leap.warn', 'กระโดดใส่: วงเตือนก่อนกระโดด', l.windup, 0.1, 5, 0.05, 'วิ'],
      ['leap.radius', 'กระโดดใส่: รัศมีตอนลง', l.radius, 0.5, 8, 0.1],
      ['leap.mult', 'กระโดดใส่: ดาเมจ', l.mult, 0, 20, 0.1, '×ATK'],
      ['leap.kb', 'กระโดดใส่: กระเด็น', 5, 0, 30, 0.5],
      ['leap.min', 'กระโดดใส่: ระยะใกล้สุด', l.minRange, 0, 30, 0.5],
      ['leap.max', 'กระโดดใส่: ระยะไกลสุด', l.maxRange, 1, 30, 0.5],
    );
  } else if (isHelper(def)) {
    out.push(
      ['pounce.warn', 'พุ่งใส่ตอนบอสเรียก: ง้าง', 0.35, 0.05, 5, 0.05, 'วิ'],
      ['pounce.len', 'พุ่งใส่ตอนบอสเรียก: ระยะพุ่ง', 8, 1, 30, 0.5],
      ['pounce.speed', 'พุ่งใส่ตอนบอสเรียก: ความเร็วตอนพุ่ง', 3.6, 0.5, 10, 0.1, '×'],
      ['pounce.mult', 'พุ่งใส่ตอนบอสเรียก: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'],
      ['pounce.kb', 'พุ่งใส่ตอนบอสเรียก: กระเด็น', 9, 0, 30, 0.5],
    );
  }
  return out;
}

/** This monster's own numbers, as move table entries. */
export const monsterParams = (def: MonsterDef): MoveParam[] =>
  rows(def).map(([name, label, code, min, max, step, unit]) => ({ key: `${def.id}.${name}`, label, code, min, max, step, unit }));

const keys = new WeakMap<MonsterDef, Record<string, string>>();
/** `<id>.<name>`, the string built once per monster kind (the sim reads some of these every tick). */
export function ownKey(def: MonsterDef, name: string): string {
  let m = keys.get(def);
  if (!m) keys.set(def, (m = {}));
  return (m[name] ??= `${def.id}.${name}`);
}
