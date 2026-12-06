// Each monster's and boss's own move numbers (owner 2026-12-01: every one of them tunable per monster, no shared value):
// the wind-up of a normal hit, charging, fleeing, calling its pack, shooting, throwing, leaping, the pounce of a boss's
// helpers; a walking boss's rage, speed-up, helpers and ground slam; the Bog Witch's spells and the Volcano Heart's
// attacks (data/bossMoves.ts), and the Forest Bear's own moves (sim/forestBear.ts). The code values are what the game used before they moved here.
// moveTuning.ts adds these to its table as one group per monster (keys `<monster id>.<name>`); the sim reads them with
// Monster.own(). A monster only gets the numbers of what it can do.
import {
  BEAMS, BLAST, FIRST_ATTACK, FIRST_SPELL, GRASP, GROW, HEART_HP_SHARE, HEART_PHASES, HEX, METEOR, PHASE_AT, RESET_AFTER, RING, SPELL_GAP, SPELL_RANGE, VIAL,
} from './data/bossMoves';
import { MONSTERS, type MonsterDef, type ShotDef } from './data/monsters';
import type { MoveParam } from './moveTuning';

/** [name, label "block: number", code, min, max, step, unit, choices (a switch: /admin shows a list)] */
type Row = [string, string, number, number, number, number, string?, string[]?];

/** A move's own on/off switch, on in the code. */
const onOff = (name: string, label: string): Row => [name, label, 1, 0, 1, 1, undefined, ['ปิด', 'เปิด']];

/** Called in by some boss (so it pounces at a player as it appears, unless it leaps instead). */
const isHelper = (def: MonsterDef): boolean => Object.values(MONSTERS).some((b) => b.summon?.monster === def.id);

/** Never walks up and hits: it has a script of its own (the volcano's heart, the kraken and its tentacles, the parrot, a keg). */
const neverHits = (def: MonsterDef): boolean => !!def.anchored || !!def.pattern || def.move === 'parrot' || def.move === 'barrel' || def.move === 'shade' || def.move === 'double';

const shotRows = (kind: 'shot' | 'thrown', block: string, s: ShotDef, spread: boolean): Row[] => [
  [`${kind}.speed`, `${block}: ความเร็วกระสุน`, s.speed, 2, 40, 0.5],
  // The blunderbuss fan's reach and damage are its own move's numbers (spread.range, spread.mult).
  ...(spread ? [] : [
    [`${kind}.range`, `${block}: ระยะกระสุน`, s.range, 1, 30, 0.5],
    [`${kind}.mult`, `${block}: ดาเมจ`, s.mult, 0, 20, 0.1, '×ATK'],
  ] as Row[]),
  [`${kind}.radius`, `${block}: ขนาดกระสุน (รัศมีโดน)`, s.radius, 0.1, 5, 0.05],
];

/** A boss that walks and hits (not the heart or the kraken): it can rage, speed up, call helpers and slam. */
function walkingBossRows(def: MonsterDef): Row[] {
  const ramp = !!def.enrageRamp;
  const out: Row[] = [['rage.at', 'คลั่ง: เมื่อเลือดเหลือ', def.enrageAt ?? 0.5, 0.05, 1, 0.05, '×HP']];
  if (def.frenzy) {
    out.push(
      ['rage.speed', 'คลั่ง: ความเร็ววิ่ง', def.frenzy.speed, 0.5, 5, 0.1, '×'],
      ['rage.skill', 'คลั่ง: คูณคูลดาวน์และเวลาง้างทุกท่า', def.frenzy.skill, 0.1, 2, 0.05, '×'],
    );
  } else {
    // A boss whose rage is the speed-up below has no run speed of its own for it.
    if (!ramp) out.push(['rage.speed', 'คลั่ง: ความเร็ววิ่ง', 1.3, 0.5, 5, 0.1, '×']);
    out.push(['rage.atkcd', 'คลั่ง: คูณคูลดาวน์ตีธรรมดา', 0.75, 0.1, 2, 0.05, '×']);
  }
  out.push(
    ['ramp.step', ramp ? 'เร็วขึ้นเมื่อตีไม่โดน: ต่อวินาที (เฉพาะตอนคลั่ง)' : 'เร็วขึ้นเมื่อตีไม่โดน: ต่อวินาที', ramp ? 0.5 : 0.2, 0, 2, 0.05, '×'],
    ['ramp.max', 'เร็วขึ้นเมื่อตีไม่โดน: วิ่งเร็วได้สูงสุด', ramp ? 4 : 3, 1, 10, 0.1, '×'],
    // Wind-ups stay readable however fast it runs: only running uses the part above this.
    ['ramp.skillMax', 'เร็วขึ้นเมื่อตีไม่โดน: ออกท่าเร็วได้สูงสุด', 3, 1, 10, 0.1, '×'],
  );
  if (ramp) out.push(['ramp.wait', 'เร็วขึ้นเมื่อตีไม่โดน: ตีโดนแล้วรอก่อนเร่งใหม่', 3, 0, 30, 0.5, 'วิ']);
  if (def.summon) {
    const who = MONSTERS[def.summon.monster].nameTh.replace(/\s*\(.*\)/, '');
    out.push(['summon.count', `เรียกลูกน้อง: จำนวน${who}${def.summon.vanish ? '' : ' (ตอนคลั่ง)'}`, def.summon.count, 0, 12, 1, 'ตัว']);
    if (def.summon.vanish) {
      out.push(
        ['summon.at', 'เรียกลูกน้อง: กระโดดหนีเมื่อเลือดเหลือ', 0.5, 0.05, 1, 0.05, '×HP'],
        ['summon.away', 'เรียกลูกน้อง: ไม่มีใครอยู่ใกล้นานเท่านี้ บอสกลับมาเอง', 20, 1, 120, 1, 'วิ'],
        ['summon.near', 'เรียกลูกน้อง: ระยะที่นับว่าอยู่ใกล้', 30, 5, 60, 1],
        // Fixed in the code until 2026-12-05 (owner: every move its own wind-up).
        ['summon.jump', 'เรียกลูกน้อง: ง้าง (ย่อตัวก่อนกระโดดหนี)', 0.9, 0.1, 5, 0.05, 'วิ'],
        ['summon.fall', 'เรียกลูกน้อง: กลับมาทุบพื้น วงเตือนก่อนตก', 1.1, 0.1, 5, 0.05, 'วิ'],
      );
    }
  }
  if (!def.brain) {
    // The cooldowns in use (its skillCd already worked in).
    const k = def.skillCd ?? 1;
    out.push(['slam.cd', 'ทุบพื้น: คูลดาวน์', 7 * k, 0.5, 60, 0.5, 'วิ']);
    if (!def.frenzy) out.push(['slam.cdRage', 'ทุบพื้น: คูลดาวน์ตอนคลั่ง', 5 * k, 0.5, 60, 0.5, 'วิ']);
    out.push(
      // Apart from the circle's size, so a boss can wait until someone is well inside it (owner 2026-12-01).
      ['slam.trigger', 'ทุบพื้น: เริ่มทุบเมื่อผู้เล่นห่างไม่ถึง', def.slamTrigger ?? Math.max(5, def.slamRadius ?? 4.2), 1, 20, 0.1],
      ['slam.warn', 'ทุบพื้น: ง้าง (วงเตือน)', 1.1, 0.1, 5, 0.05, 'วิ'],
      ['slam.radius', 'ทุบพื้น: รัศมี', def.slamRadius ?? 4.2, 0.5, 20, 0.1],
      ['slam.mult', 'ทุบพื้น: ดาเมจ', 2, 0, 20, 0.1, '×ATK'],
      ['slam.stun', 'ทุบพื้น: มึน', 0.7, 0, 10, 0.1, 'วิ'],
      ['slam.kb', 'ทุบพื้น: กระเด็น', 7, 0, 30, 0.5],
    );
  }
  return out;
}

const witchRows = (): Row[] => [
  ['spell.gapMin', 'จังหวะร่ายสกิล: ห่างระหว่างสกิล อย่างน้อย', SPELL_GAP[0], 1, 60, 0.5, 'วิ'],
  ['spell.gapMax', 'จังหวะร่ายสกิล: ห่างระหว่างสกิล ไม่เกิน', SPELL_GAP[1], 1, 60, 0.5, 'วิ'],
  ['spell.first', 'จังหวะร่ายสกิล: สกิลแรกหลังเริ่มสู้', FIRST_SPELL, 0.5, 60, 0.5, 'วิ'],
  ['spell.range', 'จังหวะร่ายสกิล: ร่ายใส่คนในระยะ', SPELL_RANGE, 3, 30, 0.5],
  ['vial.flight', 'ขวดยาพิษ: เวลาขวดลอย', VIAL.flight, 0.1, 5, 0.05, 'วิ'],
  ['vial.hit', 'ขวดยาพิษ: ดาเมจขวด', VIAL.hitMult, 0, 20, 0.05, '×ATK'],
  ['vial.radius', 'ขวดยาพิษ: รัศมีแอ่ง', VIAL.radius, 0.5, 20, 0.1],
  ['vial.pool', 'ขวดยาพิษ: แอ่งอยู่นาน', VIAL.poolTime, 0.5, 30, 0.5, 'วิ'],
  ['vial.every', 'ขวดยาพิษ: แอ่งทำดาเมจทุก', VIAL.tickEvery, 0.2, 10, 0.1, 'วิ'],
  ['vial.mult', 'ขวดยาพิษ: ดาเมจแอ่ง', VIAL.mult, 0, 20, 0.05, '×ATK'],
  ['vial.slow', 'ขวดยาพิษ: เดินช้าลง', VIAL.slow, 0, 0.9, 0.05, '(0–1)'],
  ['vial.slowFor', 'ขวดยาพิษ: ช้าต่อหลังออกจากแอ่ง', VIAL.slowFor, 0, 5, 0.1, 'วิ'],
  ['grasp.warn', 'มือโคลน: เตือนก่อนโผล่', GRASP.warn, 0.1, 5, 0.05, 'วิ'],
  ['grasp.radius', 'มือโคลน: รัศมีมือ', GRASP.radius, 0.5, 8, 0.1],
  ['grasp.mult', 'มือโคลน: ดาเมจ', GRASP.mult, 0, 20, 0.1, '×ATK'],
  ['grasp.hold', 'มือโคลน: ติดโคลนนาน', GRASP.hold, 0, 10, 0.1, 'วิ'],
  ['grasp.extra', 'มือโคลน: มือรอบตัวเพิ่มต่อคน', GRASP.extra, 0, 12, 1, 'มือ'],
  ['grasp.spread', 'มือโคลน: กระจายไกลสุด', GRASP.spread, 1, 15, 0.5],
  ['hex.follow', 'คำสาปคางคก: วงตามตัว', HEX.follow, 0.2, 10, 0.1, 'วิ'],
  ['hex.flash', 'คำสาปคางคก: หยุดกะพริบก่อนลง', HEX.flash, 0.1, 5, 0.05, 'วิ'],
  ['hex.radius', 'คำสาปคางคก: รัศมีวง', HEX.radius, 0.5, 8, 0.1],
  ['hex.toad', 'คำสาปคางคก: เป็นคางคกนาน', HEX.toad, 0, 10, 0.1, 'วิ'],
];

/** The Forest Bear's own moves (sim/forestBear.ts; the numbers the owner chose 2026-12-01). Its warnings never shrink. */
const bearRows = (): Row[] => [
  onOff('rush.on', 'พุ่งชน: ใช้ท่านี้'),
  ['rush.cd', 'พุ่งชน: คูลดาวน์', 11, 1, 60, 0.5, 'วิ'],
  ['rush.first', 'พุ่งชน: ครั้งแรกหลังเริ่มสู้', 6, 0, 60, 0.5, 'วิ'],
  ['rush.warn', 'พุ่งชน: เส้นเตือน', 1, 0.2, 5, 0.1, 'วิ'],
  ['rush.min', 'พุ่งชน: พุ่งใส่คนที่ห่างอย่างน้อย', 4, 0, 20, 0.5],
  ['rush.len', 'พุ่งชน: ระยะพุ่ง', 10, 2, 30, 0.5],
  ['rush.width', 'พุ่งชน: ความกว้างแนว', 2.4, 0.5, 8, 0.1],
  ['rush.speed', 'พุ่งชน: ความเร็ว', 14, 3, 40, 0.5, 'หน่วย/วิ'],
  ['rush.mult', 'พุ่งชน: ดาเมจ', 1.8, 0, 20, 0.1, '×ATK'],
  ['rush.kb', 'พุ่งชน: กระเด็น', 8, 0, 30, 0.5],
  ['rush.daze', 'พุ่งชน: ชนขอบลานหรือของแล้วหมีมึน (0 = ไม่มึน)', 0, 0, 10, 0.1, 'วิ'],
  onOff('swipe.on', 'ตะปบ 3 ครั้ง: ใช้ท่านี้'),
  ['swipe.cd', 'ตะปบ 3 ครั้ง: คูลดาวน์', 9, 1, 60, 0.5, 'วิ'],
  ['swipe.first', 'ตะปบ 3 ครั้ง: ครั้งแรกหลังเริ่มสู้', 4, 0, 60, 0.5, 'วิ'],
  ['swipe.warn', 'ตะปบ 3 ครั้ง: เตือนครั้งแรก', 0.8, 0.2, 5, 0.1, 'วิ'],
  ['swipe.gap', 'ตะปบ 3 ครั้ง: เตือนครั้งที่ 2 และ 3', 0.6, 0.2, 5, 0.1, 'วิ'],
  ['swipe.range', 'ตะปบ 3 ครั้ง: ระยะพัด (เริ่มเมื่อเป้าอยู่ในระยะ)', 4.5, 1, 15, 0.5],
  ['swipe.arc', 'ตะปบ 3 ครั้ง: มุมพัด', 100, 20, 180, 5, '°'],
  ['swipe.mult1', 'ตะปบ 3 ครั้ง: ดาเมจครั้งที่ 1', 0.8, 0, 20, 0.1, '×ATK'],
  ['swipe.mult2', 'ตะปบ 3 ครั้ง: ดาเมจครั้งที่ 2', 0.8, 0, 20, 0.1, '×ATK'],
  ['swipe.mult3', 'ตะปบ 3 ครั้ง: ดาเมจครั้งที่ 3', 1.6, 0, 20, 0.1, '×ATK'],
  ['swipe.kb', 'ตะปบ 3 ครั้ง: กระเด็น (ครั้งที่ 3)', 6, 0, 30, 0.5],
  onOff('rock.on', 'ขว้างหิน/ขอนไม้: ใช้ท่านี้'),
  ['rock.cd', 'ขว้างหิน/ขอนไม้: คูลดาวน์', 8, 1, 60, 0.5, 'วิ'],
  ['rock.first', 'ขว้างหิน/ขอนไม้: ครั้งแรกหลังเริ่มสู้', 3, 0, 60, 0.5, 'วิ'],
  ['rock.warn', 'ขว้างหิน/ขอนไม้: วงเตือนก่อนตก', 1.2, 0.2, 5, 0.1, 'วิ'],
  ['rock.radius', 'ขว้างหิน/ขอนไม้: รัศมีวง', 2.2, 0.5, 8, 0.1],
  ['rock.range', 'ขว้างหิน/ขอนไม้: ขว้างถึงระยะ', 25, 3, 40, 0.5],
  ['rock.count', 'ขว้างหิน/ขอนไม้: จำนวนต่อครั้ง (คนไกลสุดก่อน)', 1, 1, 10, 1, 'ก้อน'],
  ['rock.mult', 'ขว้างหิน/ขอนไม้: ดาเมจ', 1.4, 0, 20, 0.1, '×ATK'],
  ['rock.kb', 'ขว้างหิน/ขอนไม้: กระเด็น', 0, 0, 30, 0.5],
  onOff('roar.on', 'ลุกคำราม: ใช้ท่านี้'),
  ['roar.at', 'ลุกคำราม: เมื่อเลือดเหลือต่ำกว่า', 0.3, 0.05, 1, 0.05, '×HP'],
  ['roar.every', 'ลุกคำราม: คำรามซ้ำทุก', 20, 3, 120, 1, 'วิ'],
  ['roar.warn', 'ลุกคำราม: ง้าง (วงเตือน)', 1, 0.2, 5, 0.1, 'วิ'],
  ['roar.radius', 'ลุกคำราม: รัศมี', 8, 1, 20, 0.5],
  ['roar.slow', 'ลุกคำราม: ผู้เล่นเดินช้าลง', 0.4, 0, 0.9, 0.05, '(0–1)'],
  ['roar.slowFor', 'ลุกคำราม: ช้านาน', 2, 0, 10, 0.1, 'วิ'],
  ['roar.cdMult', 'ลุกคำราม: หลังคำรามครั้งแรก คูณคูลดาวน์ตีและทุกท่า', 0.7, 0.2, 1, 0.05, '×'],
  ['moves.gap', 'จังหวะท่าพิเศษ: เว้นระหว่างพุ่งชน ตะปบ ขว้าง อย่างน้อย', 1.5, 0, 30, 0.5, 'วิ'],
];

const heartRows = (): Row[] => {
  const degrees = (r: number) => Math.round((r * 180) / Math.PI);
  return [
    ['meteor.radius', 'อุกกาบาต: รัศมี', METEOR.radius, 0.5, 8, 0.1],
    ['meteor.count', 'อุกกาบาต: จำนวนระลอก', METEOR.count, 1, 20, 1, 'ระลอก'],
    ['meteor.every', 'อุกกาบาต: ห่างระหว่างระลอก', METEOR.every, 0.1, 10, 0.1, 'วิ'],
    ['meteor.mult', 'อุกกาบาต: ดาเมจ', METEOR.mult, 0, 20, 0.1, '×ATK'],
    ['ring.count', 'คลื่นไฟวงแหวน: จำนวนคลื่น', RING.count, 1, 10, 1, 'คลื่น'],
    ['ring.speed', 'คลื่นไฟวงแหวน: ความเร็วคลื่น', RING.speed, 1, 30, 0.5, 'หน่วย/วิ'],
    ['ring.width', 'คลื่นไฟวงแหวน: ความหนา', RING.width, 0.2, 8, 0.1],
    ['ring.gaps', 'คลื่นไฟวงแหวน: จำนวนช่องว่าง', RING.gaps, 0, 12, 1, 'ช่อง'],
    ['ring.gapArc', 'คลื่นไฟวงแหวน: ความกว้างช่องว่าง', degrees(RING.gapArc), 5, 180, 1, '°'],
    ['ring.mult', 'คลื่นไฟวงแหวน: ดาเมจ', RING.mult, 0, 20, 0.1, '×ATK'],
    ['beam.count', 'ลำไฟหมุน: จำนวนลำ', BEAMS.count, 1, 12, 1, 'ลำ'],
    ['beam.width', 'ลำไฟหมุน: ความกว้าง', BEAMS.width, 0.2, 8, 0.1],
    ['beam.sec', 'ลำไฟหมุน: หมุนนาน', BEAMS.duration, 0.5, 30, 0.5, 'วิ'],
    ['beam.every', 'ลำไฟหมุน: โดนซ้ำได้ทุก', BEAMS.hitEvery, 0.2, 10, 0.1, 'วิ'],
    ['beam.mult', 'ลำไฟหมุน: ดาเมจ', BEAMS.mult, 0, 20, 0.1, '×ATK'],
    ['blast.safeR', 'ระเบิดใหญ่: รัศมีจุดปลอดภัย', BLAST.safeR, 0.5, 8, 0.1],
    ['blast.mult', 'ระเบิดใหญ่: ดาเมจ', BLAST.mult, 0, 100, 0.5, '×ATK'],
    ['blast.spots', 'ระเบิดใหญ่: จำนวนจุดแบบวงรอบบอส (ตอนปิดสุ่ม)', BLAST.spots, 1, 12, 1, 'จุด'],
    ['blast.spotAt', 'ระเบิดใหญ่: ระยะจุดแบบวงรอบบอส', BLAST.spotAt, 3, 20, 0.5],
    ['all.hpShare', 'ทุกท่า: หักเพิ่มตาม HP สูงสุดของผู้เล่น', HEART_HP_SHARE, 0, 1, 0.01, '×HP'],
    ['all.first', 'ทุกท่า: ท่าแรกหลังมีคนเข้าลาน', FIRST_ATTACK, 0, 30, 0.5, 'วิ'],
    ['all.reset', 'ทุกท่า: ไม่มีคนในลานนานเท่านี้ บอสรีเซ็ต', RESET_AFTER, 1, 120, 1, 'วิ'],
    ['grow.after', 'แรงขึ้นตามเวลา: เริ่มหลังโดนตีครั้งแรก', GROW.after, 1, 600, 1, 'วิ'],
    ['grow.every', 'แรงขึ้นตามเวลา: แรงขึ้นอีกทุก', GROW.every, 1, 600, 1, 'วิ'],
    ['grow.step', 'แรงขึ้นตามเวลา: แรงและใหญ่ขึ้นครั้งละ', GROW.step, 0, 1, 0.01, '×'],
    ['phase.2', 'เฟส: เฟส 2 เมื่อเลือดเหลือ', PHASE_AT[0], 0.05, 1, 0.05, '×HP'],
    ['phase.3', 'เฟส: เฟส 3 เมื่อเลือดเหลือ', PHASE_AT[1], 0.05, 1, 0.05, '×HP'],
    ...HEART_PHASES.flatMap((ph, i): Row[] => {
      const n = i + 1;
      return [
        [`p${n}.meteorWarn`, `จังหวะเฟส ${n}: อุกกาบาตเตือน`, ph.meteorWarn, 0.2, 10, 0.05, 'วิ'],
        [`p${n}.ringWarn`, `จังหวะเฟส ${n}: คลื่นไฟเตือน`, ph.ringWarn, 0.2, 10, 0.05, 'วิ'],
        [`p${n}.ringEvery`, `จังหวะเฟส ${n}: คลื่นไฟห่างกัน`, ph.ringEvery, 0.2, 10, 0.05, 'วิ'],
        [`p${n}.beamWarn`, `จังหวะเฟส ${n}: ลำไฟเตือน`, ph.beamWarn, 0.2, 10, 0.05, 'วิ'],
        [`p${n}.beamSpin`, `จังหวะเฟส ${n}: ลำไฟหมุนเร็ว`, degrees(ph.beamSpin), 0, 180, 1, '°/วิ'],
        [`p${n}.blastWarn`, `จังหวะเฟส ${n}: ระเบิดใหญ่เตือน`, ph.blastWarn, 0.5, 10, 0.1, 'วิ'],
        [`p${n}.rest`, `จังหวะเฟส ${n}: พักระหว่างชุดท่า`, ph.rest, 0, 30, 0.1, 'วิ'],
      ];
    }),
  ];
};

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
      // The chance a throw aims where its target is walking to instead of where they are (owner 2026-12-01).
      ['thrown.lead', `${block}: โอกาสปาดัก (เล็งจุดที่กำลังเดินไป)`, t.lead ?? 0, 0, 1, 0.05, '(0–1)'],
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
  if (def.behavior === 'boss' && !neverHits(def)) out.push(...walkingBossRows(def));
  if (def.spells) out.push(...witchRows());
  if (def.extraMoves === 'bear') out.push(...bearRows());
  if (def.pattern === 'volcano_heart') out.push(...heartRows());
  return out;
}

/** This monster's own numbers, as move table entries. */
export const monsterParams = (def: MonsterDef): MoveParam[] =>
  rows(def).map(([name, label, code, min, max, step, unit, choices]) => ({ key: `${def.id}.${name}`, label, code, min, max, step, unit, ...(choices ? { choices } : {}) }));

const keys = new WeakMap<MonsterDef, Record<string, string>>();
/** `<id>.<name>`, the string built once per monster kind (the sim reads some of these every tick). */
export function ownKey(def: MonsterDef, name: string): string {
  let m = keys.get(def);
  if (!m) keys.set(def, (m = {}));
  return (m[name] ??= `${def.id}.${name}`);
}
