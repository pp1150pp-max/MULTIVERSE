// Per-monster numbers of monsters and bosses, tunable in /admin ("ปรับ มอน-บอส" menu): floor 2's new moves (plan 5, owner
// 2026-11-20) and floor 1's bosses' HP / ATK multipliers (owner 2026-12-01). One flat table of groups. Saved like the rest of the balance: only what differs
// from the code, every change in admin_audit. Read through currentBalance().moves (see mv in sim/beachMoves.ts).

import { MONSTERS, type MonsterDef } from './data/monsters';
import { monsterParams } from './monsterParams';

export interface MoveParam {
  /** `<group>.<name>`, the key saved in BalanceTuning.moves. */
  key: string;
  label: string;
  code: number;
  min: number;
  max: number;
  step: number;
  /** Shown after the number in /admin (วิ, ×ATK, %, …). */
  unit?: string;
  /** A switch or a mode instead of a number: /admin shows a list, value = the index (min 0, max length − 1, step 1). */
  choices?: string[];
}
export interface MoveGroup { id: string; title: string; params: MoveParam[] }

const p = (key: string, label: string, code: number, min: number, max: number, step: number, unit?: string): MoveParam =>
  ({ key, label, code, min, max, step, unit });
/** A switch or mode (/admin list): `choices[i]` is what value i means. */
const pick = (key: string, label: string, code: number, choices: string[]): MoveParam =>
  ({ key, label, code, min: 0, max: choices.length - 1, step: 1, choices });

/** A walking boss's speed multiplier (owner 2026-12-01). Not for the volcano's heart or the kraken: they never walk. */
const walk = (card: string): MoveParam => p(`${card}.speedMult`, 'เดินเร็ว ×', 1, 0.5, 3, 0.05, '×');

/**
 * Every group, in /admin order. Shipwreck Beach (map 1): owner's numbers of 2026-11-20; Smugglers' Cove (map 2) after it, then the
 * Ghost Ship Graveyard (map 3), then the Kraken Maelstrom (map 4).
 */
export const MOVE_GROUPS: MoveGroup[] = [
  {
    id: 'shell', title: 'ปูเสฉวน: หดกระดอง', params: [
      p('shell.hide', 'หดอยู่นาน', 1.5, 0.2, 10, 0.1, 'วิ'),
      p('shell.cut', 'ลดดาเมจที่รับตอนหด', 0.7, 0, 1, 0.05, '×'),
      p('shell.cd', 'คูลดาวน์', 8, 1, 60, 0.5, 'วิ'),
      p('shell.counter', 'ตีสวนตอนออก', 1.5, 0, 10, 0.1, '×ATK'),
    ],
  },
  {
    id: 'steal', title: 'นกนางนวล: ขโมยทอง', params: [
      p('steal.share', 'ขโมยส่วนของทองที่มี', 0.01, 0, 0.5, 0.005, '×'),
      p('steal.max', 'ขโมยได้สูงสุดต่อครั้ง', 500, 0, 1000000, 10, 'G'),
      p('steal.flee', 'บินหนี (ตีตกในเวลานี้ = ได้ทองคืน)', 8, 1, 60, 0.5, 'วิ'),
      p('steal.fleeSpeed', 'ความเร็วตอนบินหนี', 1.5, 0.5, 5, 0.1, '×'),
    ],
  },
  {
    id: 'chain', title: 'ปลาไหลไฟฟ้า: ไฟฟ้าโซ่', params: [
      p('chain.cd', 'คูลดาวน์', 6, 1, 60, 0.5, 'วิ'),
      p('chain.warn', 'เตือนก่อนช็อต', 0.8, 0.1, 5, 0.1, 'วิ'),
      p('chain.range', 'ระยะช็อตคนแรก', 7, 1, 20, 0.5),
      p('chain.jumps', 'กระโดดต่ออีก (คน)', 2, 0, 10, 1, 'คน'),
      p('chain.jumpRange', 'ระยะกระโดดต่อ', 4, 1, 15, 0.5),
      p('chain.mult', 'ดาเมจคนแรก', 1, 0, 10, 0.1, '×ATK'),
      p('chain.falloff', 'ดาเมจลดต่อทอด', 0.7, 0, 1, 0.05, '×'),
    ],
  },
  {
    id: 'thorns', title: 'เต่าหลังหนาม: สะท้อนดาเมจ', params: [
      p('thorns.range', 'ระยะที่โดนสะท้อน', 2.5, 0.5, 10, 0.1),
      p('thorns.share', 'สะท้อนส่วนของดาเมจที่ทำ', 0.2, 0, 2, 0.05, '×'),
    ],
  },
  {
    id: 'crab', title: 'ปูยักษ์กระดองปืนใหญ่ (บอส)', params: [
      p('crab.hpMult', 'ตัวคูณ HP บอส', 1, 0.1, 10, 0.05, '×'),
      p('crab.atkMult', 'ตัวคูณ ATK บอส', 1, 0.1, 10, 0.05, '×'),
      walk('crab'),
      p('crab.cannonCd', 'ปืนใหญ่: คูลดาวน์', 6, 1, 60, 0.5, 'วิ'),
      // Every move's own wind-up (owner 2026-12-05): these were fixed in the code or shared before.
      p('crab.cannonWindup', 'ปืนใหญ่: ง้าง (ยกกระดองก่อนยิง)', 0.5, 0.1, 5, 0.05, 'วิ'),
      p('crab.cannonShells', 'ปืนใหญ่: จำนวนลูก', 3, 1, 20, 1, 'ลูก'),
      p('crab.cannonRadius', 'ปืนใหญ่: รัศมีวง', 2.2, 0.5, 8, 0.1),
      p('crab.cannonWarn', 'ปืนใหญ่: เตือนก่อนตก', 1.2, 0.2, 5, 0.1, 'วิ'),
      p('crab.cannonMult', 'ปืนใหญ่: ดาเมจ', 1.5, 0, 20, 0.1, '×ATK'),
      p('crab.clawRange', 'ก้ามหนีบ: ระยะ', 3, 0.5, 10, 0.1),
      p('crab.clawMult', 'ก้ามหนีบ: ดาเมจ (ทั้งสองท่า)', 1.2, 0, 20, 0.1, '×ATK'),
      p('crab.holdCd', 'ก้ามจับไว้: คูลดาวน์', 10, 1, 60, 0.5, 'วิ'),
      // crab.clawWindup until 2026-12-05 (one wind-up for both claws): a saved one still counts for both (LEGACY_MOVES).
      p('crab.holdWindup', 'ก้ามจับไว้: ง้าง', 0.7, 0.1, 5, 0.05, 'วิ'),
      p('crab.holdSec', 'ก้ามจับไว้: จับค้าง (แล้วปล่อยตรงนั้น)', 2.3, 0, 10, 0.1, 'วิ'),
      pick('crab.holdCannon', 'ก้ามจับไว้: ปืนใหญ่ระหว่างจับ', 1, ['ยิงตามคูลดาวน์ปืนใหญ่ปกติ', 'ยิงใส่คนที่ถูกจับทันทีเมื่อเริ่มจับ']),
      p('crab.flingCd', 'ก้ามเหวี่ยง: คูลดาวน์', 10, 1, 60, 0.5, 'วิ'),
      p('crab.flingWindup', 'ก้ามเหวี่ยง: ง้าง', 0.7, 0.1, 5, 0.05, 'วิ'),
      p('crab.clawFling', 'ก้ามเหวี่ยง: เหวี่ยงไกล', 10, 0, 30, 0.5, 'หน่วย'),
      p('crab.flingDaze', 'ก้ามเหวี่ยง: มึน (นับตอนหยุดกระเด็น)', 2, 0, 10, 0.1, 'วิ'),
      p('crab.sideCd', 'เดินข้าง: คูลดาวน์ (ใช้ร่วมกับหลบสกิล)', 7, 1, 60, 0.5, 'วิ'),
      p('crab.sideDist', 'เดินข้าง: ระยะ', 5, 1, 15, 0.5, 'หน่วย'),
      p('crab.dodgeRange', 'หลบสกิล: ผู้เล่นที่กดสกิลอยู่ห่างไม่เกิน', 8, 0, 30, 0.5, 'หน่วย'),
      p('crab.dodgeChance', 'หลบสกิล: โอกาสเดินข้างหนี', 0.3, 0, 1, 0.05, '×'),
      pick('crab.dodgeInvuln', 'หลบสกิล: อมตะตอนหลบ (ตีไม่ได้ระหว่างพุ่ง 0.35 วิ)', 0, ['ปิด', 'เปิด']),
      p('crab.lowHp', 'เลือดน้อยเมื่อต่ำกว่า', 0.3, 0, 1, 0.05, '×HP'),
      p('crab.shellCut', 'เลือดน้อย: ลดดาเมจที่รับ (หดกระดองจนลูกระลอกสุดท้ายตก)', 0.8, 0, 1, 0.05, '×'),
      p('crab.barrageWaves', 'ระดมยิง: จำนวนระลอก', 3, 1, 10, 1, 'ระลอก'),
      p('crab.barrageGap', 'ระดมยิง: ห่างระหว่างระลอก', 1.5, 0.2, 10, 0.1, 'วิ'),
      p('crab.barrageFall', 'ระดมยิง: เวลาตก (หลังยิง)', 1.2, 0.2, 5, 0.1, 'วิ'),
      p('crab.barrageShells', 'ระดมยิง: ลูกทั่วลานต่อระลอก (+ใต้เท้าทุกคน)', 12, 0, 60, 1, 'ลูก'),
      p('crab.barrageEvery', 'ระดมยิง: ซ้ำทุก', 20, 3, 120, 1, 'วิ'),
    ],
  },
  // Smugglers' Cove (map 2): owner's numbers of 2026-11-24 (plan 5.2, sim/coveMoves.ts and sim/peglegCaptain.ts).
  {
    id: 'chainball', title: 'นักโทษในเรือ: ลูกตุ้มเหล็ก', params: [
      p('chainball.slow', 'ความเร็วตอนล่ามโซ่', 0.65, 0.1, 2, 0.05, '×'),
      p('chainball.at', 'หลุดโซ่เมื่อ HP เหลือ', 0.8, 0.05, 1, 0.05, '×HP'),
      p('chainball.mult', 'ลูกตุ้มที่โยน: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'),
      p('chainball.free', 'ความเร็วหลังหลุดโซ่', 2.2, 0.5, 5, 0.1, '×'),
    ],
  },
  {
    id: 'combo', title: 'โจรสลัดดาบโค้ง: คอมโบ 3 ฟัน', params: [
      p('combo.gap', 'เว้นระหว่างฟัน', 0.3, 0.1, 2, 0.05, 'วิ'),
      p('combo.mult1', 'ฟันที่ 1', 1, 0, 10, 0.1, '×ATK'),
      p('combo.mult2', 'ฟันที่ 2', 1, 0, 10, 0.1, '×ATK'),
      p('combo.mult3', 'ฟันที่ 3 (พุ่ง)', 1.5, 0, 10, 0.1, '×ATK'),
      p('combo.lunge', 'ฟันที่ 3: ระยะพุ่ง', 2.5, 0, 8, 0.5, 'หน่วย'),
    ],
  },
  {
    id: 'spread', title: 'มือปืนลูกซอง: ยิงกระจาย', params: [
      p('spread.pellets', 'จำนวนลูกต่อนัด', 5, 1, 15, 1, 'ลูก'),
      p('spread.angle', 'มุมกระจาย', 50, 0, 180, 5, '°'),
      p('spread.mult', 'ดาเมจต่อลูก', 0.5, 0, 10, 0.05, '×ATK'),
      p('spread.range', 'ระยะ', 8, 2, 20, 0.5),
    ],
  },
  {
    id: 'keg', title: 'นักโทษถังดินปืน: ระเบิดตอนตาย', params: [
      p('keg.run', 'วิ่งได้นานสุด', 6, 0.5, 30, 0.5, 'วิ'),
      p('keg.speed', 'ความเร็วตอนวิ่ง', 1.6, 0.5, 5, 0.1, '×'),
      p('keg.near', 'จุดชนวนเมื่อเข้าใกล้', 1.5, 0.5, 6, 0.1),
      p('keg.warn', 'เตือนก่อนระเบิด', 0.5, 0.1, 5, 0.1, 'วิ'),
      p('keg.radius', 'รัศมีระเบิด', 2.5, 0.5, 8, 0.1),
      p('keg.mult', 'ดาเมจระเบิด', 2.5, 0, 20, 0.1, '×ATK'),
    ],
  },
  {
    id: 'captain', title: 'กัปตันขาไม้ (บอส)', params: [
      p('captain.hpMult', 'ตัวคูณ HP บอส', 1, 0.1, 10, 0.05, '×'),
      p('captain.atkMult', 'ตัวคูณ ATK บอส', 1, 0.1, 10, 0.05, '×'),
      walk('captain'),
      p('captain.anchorCd', 'ทอดสมอ: คูลดาวน์', 9, 1, 60, 0.5, 'วิ'),
      p('captain.anchorRange', 'ทอดสมอ: ระยะ', 10, 2, 20, 0.5),
      p('captain.anchorWindup', 'ทอดสมอ: ง้าง', 0.8, 0.1, 5, 0.1, 'วิ'),
      p('captain.anchorMult', 'ทอดสมอ: ดาเมจ', 1.4, 0, 20, 0.1, '×ATK'),
      p('captain.anchorPull', 'ทอดสมอ: ดึงมาหยุดห่างบอส', 2.5, 0, 10, 0.5, 'หน่วย'),
      p('captain.parrotCd', 'นกแก้วชี้เป้า: คูลดาวน์', 12, 2, 60, 0.5, 'วิ'),
      p('captain.parrotPerch', 'นกแก้วชี้เป้า: เกาะเป้านาน', 5, 1, 30, 0.5, 'วิ'),
      p('captain.parrotShots', 'นกแก้วชี้เป้า: เรือยิง (นัด)', 3, 1, 20, 1, 'นัด'),
      p('captain.parrotRadius', 'นกแก้วชี้เป้า: รัศมีวง', 2.2, 0.5, 8, 0.1),
      p('captain.parrotWarn', 'นกแก้วชี้เป้า: เตือนก่อนตก', 1.2, 0.2, 5, 0.1, 'วิ'),
      p('captain.parrotMult', 'นกแก้วชี้เป้า: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'),
      p('captain.parrotHp', 'นกแก้ว: HP (×จำนวนกุญแจ)', 15000, 1, 10000000, 100),
      p('captain.parrotDown', 'นกแก้ว: ตีตกแล้วหายไป', 8, 1, 60, 0.5, 'วิ'),
      p('captain.shoutCd', 'ตะโกนสั่ง: คูลดาวน์', 18, 2, 120, 1, 'วิ'),
      p('captain.shoutWindup', 'ตะโกนสั่ง: ง้าง', 0.6, 0.1, 5, 0.05, 'วิ'),
      p('captain.shoutSpeed', 'ตะโกนสั่ง: เร็วขึ้น', 0.4, 0, 3, 0.05, '×'),
      p('captain.shoutSec', 'ตะโกนสั่ง: นาน', 6, 0.5, 30, 0.5, 'วิ'),
      p('captain.shoutRange', 'ตะโกนสั่ง: รัศมีลูกน้อง', 12, 1, 40, 1),
      // His deck moves (owner 2026-12-02, sim/captainMoves.ts).
      p('captain.moveGap', 'จังหวะท่า: เว้นหลังท่าใหญ่ก่อนท่าถัดไป (สมอ สั่งยิง ถัง โหนเชือก ดวลปืน)', 2, 0, 20, 0.5, 'วิ'),
      pick('captain.broadsideOn', 'สั่งยิงเต็มกำลัง: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('captain.broadsideCd', 'สั่งยิงเต็มกำลัง: คูลดาวน์', 25, 3, 180, 1, 'วิ'),
      p('captain.broadsideFirst', 'สั่งยิงเต็มกำลัง: ครั้งแรกหลังเริ่มสู้', 20, 0, 180, 1, 'วิ'),
      p('captain.broadsideWarn', 'สั่งยิงเต็มกำลัง: พื้นแดงเตือน', 2, 0.5, 8, 0.1, 'วิ'),
      p('captain.broadsideMult', 'สั่งยิงเต็มกำลัง: ดาเมจ', 2.5, 0, 20, 0.1, '×ATK'),
      pick('captain.barrelOn', 'ถังกลิ้ง: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('captain.barrelCd', 'ถังกลิ้ง: คูลดาวน์', 14, 2, 120, 0.5, 'วิ'),
      p('captain.barrelFirst', 'ถังกลิ้ง: ครั้งแรกหลังเริ่มสู้', 8, 0, 180, 1, 'วิ'),
      p('captain.barrelCount', 'ถังกลิ้ง: จำนวนถัง', 3, 1, 8, 1, 'ใบ'),
      p('captain.barrelAngle', 'ถังกลิ้ง: มุมห่างระหว่างถัง', 30, 0, 90, 5, '°'),
      p('captain.barrelWindup', 'ถังกลิ้ง: เส้นเตือนก่อนเตะ', 0.8, 0.1, 5, 0.1, 'วิ'),
      p('captain.barrelSpeed', 'ถังกลิ้ง: ความเร็วกลิ้ง', 6, 1, 20, 0.5, 'หน่วย/วิ'),
      p('captain.barrelLife', 'ถังกลิ้ง: กลิ้งนานสุดก่อนระเบิดเอง', 3, 0.5, 15, 0.5, 'วิ'),
      p('captain.barrelRadius', 'ถังกลิ้ง: รัศมีระเบิด', 2.5, 0.5, 8, 0.1),
      p('captain.barrelMult', 'ถังกลิ้ง: ดาเมจผู้เล่น', 1.8, 0, 20, 0.1, '×ATK'),
      p('captain.barrelShare', 'ถังกลิ้ง: กัปตันโดน (ส่วนของ HP เต็ม ฆ่าไม่ได้)', 0.02, 0, 0.5, 0.005, '×HP'),
      p('captain.barrelHp', 'ถังกลิ้ง: HP ถัง (1 = ตีทีเดียวแตก)', 1, 1, 10000000, 1),
      pick('captain.swingOn', 'โหนเชือก: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('captain.swingCd', 'โหนเชือก: คูลดาวน์', 18, 2, 120, 0.5, 'วิ'),
      p('captain.swingFirst', 'โหนเชือก: ครั้งแรกหลังเริ่มสู้', 15, 0, 180, 1, 'วิ'),
      p('captain.swingMin', 'โหนเชือก: ใช้เมื่อคนไกลสุดห่างอย่างน้อย', 7, 0, 25, 0.5),
      p('captain.swingGrab', 'โหนเชือก: คว้าเชือก (ก่อนตัวลอย)', 0.6, 0.1, 5, 0.1, 'วิ'),
      p('captain.swingFly', 'โหนเชือก: เวลาโหนข้ามลาน', 0.8, 0.2, 5, 0.1, 'วิ'),
      p('captain.swingRadius', 'โหนเชือก: รัศมีจุดลง', 3, 0.5, 10, 0.1),
      p('captain.swingMult', 'โหนเชือก: ดาเมจตอนลง', 1.8, 0, 20, 0.1, '×ATK'),
      p('captain.sweepRadius', 'โหนเชือก: ฟันกวาดรัศมี', 4.5, 0.5, 14, 0.1),
      p('captain.sweepWarn', 'โหนเชือก: ฟันกวาดเตือน', 0.7, 0.1, 5, 0.1, 'วิ'),
      p('captain.sweepMult', 'โหนเชือก: ฟันกวาดดาเมจ', 1.5, 0, 20, 0.1, '×ATK'),
      p('captain.sweepKb', 'โหนเชือก: ฟันกวาดกระเด็น', 6, 0, 30, 0.5),
      pick('captain.duelOn', 'ดวลปืน: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('captain.duelCd', 'ดวลปืน: คูลดาวน์', 15, 2, 120, 0.5, 'วิ'),
      p('captain.duelFirst', 'ดวลปืน: ครั้งแรกหลังเริ่มสู้', 12, 0, 180, 1, 'วิ'),
      p('captain.duelAim', 'ดวลปืน: เส้นเล็งตามตัว', 1.5, 0.2, 8, 0.1, 'วิ'),
      p('captain.duelFlash', 'ดวลปืน: เส้นกะพริบก่อนยิง', 0.35, 0.05, 3, 0.05, 'วิ'),
      p('captain.duelRange', 'ดวลปืน: ระยะยิง', 18, 3, 40, 0.5),
      p('captain.duelWidth', 'ดวลปืน: ความกว้างแนวกระสุน', 0.8, 0.2, 4, 0.1),
      p('captain.duelMult', 'ดวลปืน: ดาเมจ', 3, 0, 20, 0.1, '×ATK'),
    ],
  },
  // Ghost Ship Graveyard (map 3): the proposed numbers, owner 2026-11-24 (plan 5.3, sim/graveMoves.ts and sim/ghostCaptain.ts).
  {
    id: 'curse', title: 'ลิงกะลาสีผี: วงคำสาป', params: [
      p('curse.radius', 'วงคำสาป: รัศมี', 1.8, 0.5, 6, 0.1),
      p('curse.sec', 'วงคำสาป: ค้างนาน', 4, 0.5, 20, 0.5, 'วิ'),
      p('curse.slow', 'วงคำสาป: เดินช้าลง', 0.35, 0, 0.9, 0.05, '×'),
    ],
  },
  {
    id: 'phase', title: 'กะลาสีผี: ล่องหน', params: [
      p('phase.cd', 'ล่องหน: คูลดาวน์', 8, 1, 60, 0.5, 'วิ'),
      p('phase.sec', 'ล่องหนนาน', 1.5, 0.2, 10, 0.1, 'วิ'),
      p('phase.speed', 'ความเร็วตอนล่องหน', 1.6, 0.5, 5, 0.1, '×'),
      p('phase.mult', 'โผล่ตี: ดาเมจ', 1.8, 0, 20, 0.1, '×ATK'),
      p('phase.windup', 'โผล่ตี: ง้าง', 0.35, 0.1, 3, 0.05, 'วิ'),
    ],
  },
  {
    id: 'song', title: 'ไซเรนผี: เพลงดึงดูด', params: [
      p('song.cd', 'ร้องเพลง: คูลดาวน์', 10, 2, 60, 0.5, 'วิ'),
      p('song.windup', 'ร้องเพลง: ง้าง', 1, 0.1, 5, 0.1, 'วิ'),
      p('song.radius', 'ร้องเพลง: รัศมี', 6, 1, 15, 0.5),
      p('song.sec', 'ถูกบังคับเดินนาน (แดชตัดได้)', 1.5, 0.2, 5, 0.1, 'วิ'),
      p('song.mult', 'ร้องเพลง: ดาเมจ', 0.5, 0, 20, 0.1, '×ATK'),
    ],
  },
  {
    id: 'split', title: 'ลูกเรือหอยเกาะผี: แยกร่าง', params: [
      p('split.count', 'แตกเป็นตัวเล็ก', 2, 0, 6, 1, 'ตัว'),
    ],
  },
  {
    id: 'ghost', title: 'กัปตันผีเรือคนตาย (บอส)', params: [
      p('ghost.hpMult', 'ตัวคูณ HP บอส', 1, 0.1, 10, 0.05, '×'),
      p('ghost.atkMult', 'ตัวคูณ ATK บอส', 1, 0.1, 10, 0.05, '×'),
      walk('ghost'),
      pick('ghost.fogOn', 'หมอกผี: ใช้ท่านี้ (ปิด = ไม่มีหมอกซ่อนหา/เงาแยกร่าง/ดูดวิญญาณด้วย)', 1, ['ปิด', 'เปิด']),
      p('ghost.fogCd', 'หมอกผี: คูลดาวน์', 22, 3, 120, 1, 'วิ'),
      p('ghost.fogIn', 'หมอกผี: ค่อย ๆ ปิดลาน (เตือนก่อนมืด)', 0.8, 0.1, 5, 0.05, 'วิ'),
      p('ghost.fogSec', 'หมอกผี: นาน', 7, 1, 60, 0.5, 'วิ'),
      p('ghost.fogSight', 'หมอกผี: มองเห็นรอบตัว', 5, 1, 20, 0.5, 'หน่วย'),
      // Darker fog (owner 2026-12-02): it could be seen through before.
      p('ghost.fogDark', 'หมอกผี: ความทึบ (100 = มืดสนิท)', 96, 0, 100, 1, '%'),
      p('ghost.fogEdge', 'หมอกผี: ขอบนุ่มของวงที่เห็น (กว้าง)', 2.5, 0, 10, 0.5, 'หน่วย'),
      // Hide-and-seek (owner 2026-12-06): in his fog he and his look-alikes stand round the arena; step into the right ring.
      pick('ghost.hideOn', 'หมอกซ่อนหา: ใช้ท่านี้ (ปิด = หมอกนานตามเวลา + เงาแยกร่างแบบเดิม)', 1, ['ปิด', 'เปิด']),
      p('ghost.decoys', 'หมอกซ่อนหา: ตัวปลอม', 3, 1, 8, 1, 'ตัว'),
      p('ghost.pickRadius', 'หมอกซ่อนหา: รัศมีวงรอบแต่ละตัว (= รัศมีระเบิดตัวปลอม)', 2.2, 1, 6, 0.1, 'หน่วย'),
      p('ghost.pickSpread', 'หมอกซ่อนหา: ยืนห่างกลางลาน (× รัศมีลาน)', 0.6, 0.2, 0.9, 0.05, '×'),
      p('ghost.pickDelay', 'หมอกซ่อนหา: เข้าวงได้หลังหมอกปิดสนิท', 1, 0, 10, 0.5, 'วิ'),
      p('ghost.decoyWarn', 'หมอกซ่อนหา: เข้าวงตัวปลอมแล้วเตือนก่อนระเบิด', 0.6, 0.1, 5, 0.1, 'วิ'),
      p('ghost.decoyMult', 'หมอกซ่อนหา: ดาเมจระเบิดตัวปลอม', 1.2, 0, 20, 0.1, '×ATK'),
      pick('ghost.bellOn', 'ระฆังเรือผี: ใช้ท่านี้ (ปิด = ไม่มีลูกน้องให้สั่งระเบิด)', 1, ['ปิด', 'เปิด']),
      pick('ghost.sirenOn', 'ระฆังเรือผี: เรียกไซเรนผี ร้องเพลงดึงผู้เล่น (ปิด = กะลาสีผีแบบเดิม)', 1, ['ปิด', 'เปิด']),
      p('ghost.bellCd', 'ระฆังเรือผี: คูลดาวน์', 16, 2, 120, 1, 'วิ'),
      p('ghost.bellWindup', 'ระฆังเรือผี: ง้าง (ตีระฆังก่อนกะลาสีโผล่)', 0.8, 0.1, 5, 0.05, 'วิ'),
      p('ghost.bellCount', 'ระฆังเรือผี: ลูกน้องต่อครั้ง', 2, 0, 10, 1, 'ตัว'),
      p('ghost.bellMax', 'ระฆังเรือผี: ลูกน้องอยู่พร้อมกันไม่เกิน', 6, 0, 30, 1, 'ตัว'),
      pick('ghost.warpOn', 'วาร์ปข้างหลัง: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('ghost.warpCd', 'วาร์ปข้างหลัง: คูลดาวน์', 11, 2, 60, 0.5, 'วิ'),
      p('ghost.warpHide', 'วาร์ปข้างหลัง: หายไปนาน', 0.8, 0.1, 5, 0.1, 'วิ'),
      p('ghost.warpWindup', 'วาร์ปข้างหลัง: ง้างก่อนฟัน', 0.5, 0.1, 3, 0.05, 'วิ'),
      p('ghost.warpRadius', 'วาร์ปข้างหลัง: รัศมีฟัน', 2.4, 0.5, 8, 0.1),
      p('ghost.warpMult', 'วาร์ปข้างหลัง: ดาเมจ', 2.2, 0, 20, 0.1, '×ATK'),
      // His five new moves (owner 2026-12-02, sim/ghostCaptain.ts).
      p('ghost.moveGap', 'จังหวะท่า: เว้นหลังท่าใหญ่ก่อนท่าถัดไป (วาร์ป ดาบผี กะลาสีระเบิด ปืนใหญ่ผี)', 2, 0, 20, 0.5, 'วิ'),
      pick('ghost.shadeOn', 'เงาแยกร่าง: ใช้ท่านี้ (ตอนหมอกปิด เฉพาะเมื่อปิดหมอกซ่อนหา)', 1, ['ปิด', 'เปิด']),
      p('ghost.shadeCount', 'เงาแยกร่าง: จำนวนเงา', 3, 1, 8, 1, 'ตัว'),
      p('ghost.shadeDelay', 'เงาแยกร่าง: แยกหลังหมอกปิดสนิท', 1, 0, 10, 0.5, 'วิ'),
      p('ghost.shadeSpeed', 'เงาแยกร่าง: ความเร็วเดิน', 3, 0.5, 10, 0.1, 'หน่วย/วิ'),
      p('ghost.shadeHp', 'เงาแยกร่าง: HP เงา (1 = ตีทีเดียวสลาย)', 1, 1, 10000000, 1),
      p('ghost.shadeWarn', 'เงาแยกร่าง: ถึงตัวแล้ววงเตือนก่อนระเบิด', 0.6, 0.1, 5, 0.1, 'วิ'),
      p('ghost.shadeRadius', 'เงาแยกร่าง: รัศมีระเบิด', 1.8, 0.5, 6, 0.1),
      p('ghost.shadeMult', 'เงาแยกร่าง: ดาเมจระเบิด', 1.2, 0, 20, 0.1, '×ATK'),
      pick('ghost.cannonOn', 'คำสาปปืนใหญ่: ใช้ท่านี้ (คลั่งเมื่อเลือดน้อย)', 1, ['ปิด', 'เปิด']),
      p('ghost.cannonAt', 'คำสาปปืนใหญ่: คลั่งเมื่อเลือดต่ำกว่า', 0.3, 0.05, 0.95, 0.05, '×HP'),
      p('ghost.cannonCd', 'คำสาปปืนใหญ่: คูลดาวน์ระดมยิง', 9, 2, 120, 0.5, 'วิ'),
      p('ghost.cannonBalls', 'คำสาปปืนใหญ่: ลูกทั่วลานต่อระลอก (+ใต้เท้าทุกคน)', 8, 0, 40, 1, 'ลูก'),
      p('ghost.cannonWarn', 'คำสาปปืนใหญ่: วงเตือนก่อนตก', 1.6, 0.3, 5, 0.1, 'วิ'),
      p('ghost.cannonRadius', 'คำสาปปืนใหญ่: รัศมีวง', 2, 0.5, 6, 0.1),
      p('ghost.cannonMult', 'คำสาปปืนใหญ่: ดาเมจ', 1.5, 0, 20, 0.1, '×ATK'),
      p('ghost.rageCd', 'คำสาปปืนใหญ่: คลั่งแล้วคูณคูลดาวน์ทุกท่า (น้อย = ถี่ขึ้น)', 0.75, 0.2, 1, 0.05, '×'),
      p('ghost.rageFog', 'คำสาปปืนใหญ่: คลั่งแล้วคูณคูลดาวน์หมอกผี (น้อย = ถี่ขึ้น)', 0.6, 0.2, 1, 0.05, '×'),
      pick('ghost.swordOn', 'ดาบผีสิงร่าง: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('ghost.swordCd', 'ดาบผีสิงร่าง: คูลดาวน์', 16, 2, 120, 0.5, 'วิ'),
      p('ghost.swordFirst', 'ดาบผีสิงร่าง: ครั้งแรกหลังเริ่มสู้', 12, 0, 180, 1, 'วิ'),
      // The rings on the ground warn for both (plant + warn), as before.
      p('ghost.swordPlant', 'ดาบผีสิงร่าง: ง้าง (ปักดาบ ก่อนวงเริ่มนับเตือน)', 0.4, 0.1, 5, 0.05, 'วิ'),
      p('ghost.swordWarn', 'ดาบผีสิงร่าง: วงเตือนใต้ผู้เล่น', 1.2, 0.3, 5, 0.1, 'วิ'),
      p('ghost.swordRadius', 'ดาบผีสิงร่าง: รัศมีวง', 2.2, 0.5, 6, 0.1),
      p('ghost.swordMult', 'ดาบผีสิงร่าง: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'),
      p('ghost.swordNoPot', 'ดาบผีสิงร่าง: ห้ามใช้ยานาน', 3, 0, 15, 0.5, 'วิ'),
      pick('ghost.crewOn', 'ลูกน้องพุ่งระเบิด: ใช้ท่านี้', 1, ['ปิด', 'เปิด']),
      p('ghost.crewCd', 'ลูกน้องพุ่งระเบิด: คูลดาวน์', 14, 2, 120, 0.5, 'วิ'),
      p('ghost.crewFirst', 'ลูกน้องพุ่งระเบิด: ครั้งแรกหลังเริ่มสู้', 15, 0, 180, 1, 'วิ'),
      p('ghost.crewCount', 'ลูกน้องพุ่งระเบิด: สั่งพุ่งครั้งละ', 2, 1, 10, 1, 'ตัว'),
      p('ghost.crewSpeed', 'ลูกน้องพุ่งระเบิด: ความเร็วตอนพุ่ง', 1.8, 0.5, 5, 0.1, '×'),
      p('ghost.crewRun', 'ลูกน้องพุ่งระเบิด: พุ่งนานสุดก่อนระเบิดเอง', 6, 1, 30, 0.5, 'วิ'),
      p('ghost.crewWarn', 'ลูกน้องพุ่งระเบิด: ถึงตัวแล้ววงเตือนก่อนระเบิด', 0.7, 0.1, 5, 0.1, 'วิ'),
      p('ghost.crewRadius', 'ลูกน้องพุ่งระเบิด: รัศมีระเบิด', 2.2, 0.5, 8, 0.1),
      p('ghost.crewMult', 'ลูกน้องพุ่งระเบิด: ดาเมจ', 2, 0, 20, 0.1, '×ATK'),
      pick('ghost.drainOn', 'หมอกดูดวิญญาณ: ใช้ท่านี้ (ตอนหมอกปิด)', 1, ['ปิด', 'เปิด']),
      p('ghost.drainDist', 'หมอกดูดวิญญาณ: ดูดเมื่ออยู่ห่างบอสเกิน (เฉพาะเมื่อปิดหมอกซ่อนหา)', 9, 2, 40, 0.5, 'หน่วย'),
      p('ghost.drainGrace', 'หมอกดูดวิญญาณ: เริ่มดูดหลังหมอกปิดสนิท', 1.5, 0, 10, 0.5, 'วิ'),
      p('ghost.drainEvery', 'หมอกดูดวิญญาณ: ดูดทุก', 1, 0.2, 5, 0.1, 'วิ'),
      p('ghost.drainMult', 'หมอกดูดวิญญาณ: ดาเมจต่อครั้ง (แบบเดิม ห่างบอส)', 0.3, 0, 10, 0.05, '×ATK'),
      p('ghost.drainAllMult', 'หมอกดูดวิญญาณ: ดาเมจต่อครั้ง ทั้งลาน (หมอกซ่อนหา)', 0.3, 0, 10, 0.05, '×ATK'),
    ],
  },
  // Kraken Maelstrom (map 4): the proposed numbers, owner 2026-11-24 (plan 5.4, sim/maelstromMoves.ts and sim/kraken.ts).
  {
    id: 'dive', title: 'อัศวินฉลาม: มุดดิน', params: [
      p('dive.cd', 'มุดดิน: คูลดาวน์', 7, 1, 60, 0.5, 'วิ'),
      p('dive.sec', 'มุดอยู่นาน (ตีไม่ได้)', 1.5, 0.2, 10, 0.1, 'วิ'),
      p('dive.speed', 'ความเร็วตอนมุด', 1.6, 0.5, 5, 0.1, '×'),
      p('dive.warn', 'โผล่: วงเตือน', 0.6, 0.1, 3, 0.05, 'วิ'),
      p('dive.radius', 'โผล่: รัศมี', 1.8, 0.5, 6, 0.1),
      p('dive.mult', 'โผล่: ดาเมจ', 1.8, 0, 20, 0.1, '×ATK'),
      pick('dive.hide', 'ตอนมุด: ซ่อนตัว เห็นแค่ครีบ', 1, ['ปิด', 'เปิด']),
    ],
  },
  {
    id: 'bubble', title: 'ม้าน้ำทหาร: ฟองน้ำ', params: [
      p('bubble.sec', 'ติดฟอง (ขยับ/ตี/แดชไม่ได้)', 1.2, 0, 5, 0.1, 'วิ'),
      p('bubble.guard', 'หลุดฟองแล้วกันติดซ้ำ (โดนแค่ดาเมจ, 0 = ไม่กัน)', 3, 0, 30, 0.5, 'วิ'),
    ],
  },
  {
    id: 'wave', title: 'ราชาโจรสลัดผี: คลื่นดาบ', params: [
      p('wave.cd', 'คลื่นดาบ: คูลดาวน์', 6, 1, 60, 0.5, 'วิ'),
      p('wave.len', 'คลื่นดาบ: ระยะ', 10, 2, 25, 0.5),
      p('wave.width', 'คลื่นดาบ: ความกว้าง', 1.4, 0.4, 5, 0.1),
      p('wave.warn', 'คลื่นดาบ: แนวเตือน', 0.6, 0.1, 3, 0.05, 'วิ'),
      p('wave.mult', 'คลื่นดาบ: ดาเมจ', 1.6, 0, 20, 0.1, '×ATK'),
    ],
  },
  {
    id: 'tentacle', title: 'หนวดคราเคน: ฟาดเป็นแนว', params: [
      p('tentacle.cd', 'ฟาด: คูลดาวน์', 3.5, 0.5, 30, 0.5, 'วิ'),
      p('tentacle.len', 'ฟาด: ระยะแนว', 7, 2, 20, 0.5),
      p('tentacle.width', 'ฟาด: ความกว้างแนว (หนวดในห้องบอสด้วย)', 1.6, 0.4, 5, 0.1),
      p('tentacle.warn', 'ฟาด: แนวเตือน', 0.9, 0.1, 3, 0.05, 'วิ'),
      p('tentacle.mult', 'ฟาด: ดาเมจ', 1.5, 0, 20, 0.1, '×ATK'),
    ],
  },
  {
    id: 'kraken', title: 'คราเคน (บอส)', params: [
      p('kraken.hpMult', 'ตัวคูณ HP บอส', 1, 0.1, 10, 0.05, '×'),
      p('kraken.atkMult', 'ตัวคูณ ATK บอส', 1, 0.1, 10, 0.05, '×'),
      // Its room and moves redone with the owner 2026-11-27 (sim/kraken.ts): phases by HP, each adding moves.
      p('kraken.phase2', 'เฟส 2 เริ่มเมื่อเลือดเหลือ', 0.5, 0.05, 0.95, 0.05, '×HP'),
      p('kraken.phase3', 'เฟส 3 (คลั่ง) เริ่มเมื่อเลือดเหลือ', 0.3, 0.05, 0.95, 0.05, '×HP'),
      p('kraken.headShare', 'ตัดหนวดครบ: หัวดำเมื่อเสีย HP (ส่วนของ HP เต็ม)', 0.2, 0.01, 1, 0.01, '×HP'),
      p('kraken.arms', 'หนวด: จำนวนต่อรอบ', 4, 1, 12, 1, 'เส้น'),
      p('kraken.armHp', 'หนวด: HP ต่อเส้น (ส่วนของ HP บอส)', 0.03, 0.001, 0.5, 0.005, '×HP'),
      p('kraken.armSize', 'หนวด: ขนาดภาพ', 1.8, 0.5, 4, 0.1, '×'),
      p('kraken.armOut', 'หนวด: ระยะจากขอบพื้นออกไปในน้ำ', 1, 0, 5, 0.1),
      p('kraken.armCd', 'หนวด: ฟาดคูลดาวน์', 3.5, 0.5, 30, 0.5, 'วิ'),
      p('kraken.armLen', 'หนวด: ระยะฟาด', 13, 2, 30, 0.5),
      p('kraken.armWidth', 'หนวด: ความกว้างแนวฟาด', 1.6, 0.4, 6, 0.1),
      p('kraken.armWarn', 'หนวด: แนวเตือน', 0.9, 0.1, 3, 0.05, 'วิ'),
      p('kraken.armMult', 'หนวด: ดาเมจ', 1.5, 0, 20, 0.1, '×ATK'),
      p('kraken.bossSize', 'คราเคน: ขนาดภาพ', 1.3, 0.5, 4, 0.1, '×'),
      p('kraken.inkCd', 'พ่นหมึก: คูลดาวน์', 9, 1, 60, 0.5, 'วิ'),
      p('kraken.inkTargets', 'พ่นหมึก: จำนวนคน', 2, 0, 10, 1, 'คน'),
      p('kraken.inkSec', 'พ่นหมึก: บังจอนาน', 3, 0.5, 15, 0.5, 'วิ'),
      p('kraken.inkMult', 'พ่นหมึก: ดาเมจ', 0.8, 0, 20, 0.1, '×ATK'),
      p('kraken.eruptCd', 'หนวดทะลุพื้น: คูลดาวน์', 12, 1, 120, 0.5, 'วิ'),
      p('kraken.eruptWarn', 'หนวดทะลุพื้น: วงเตือน', 1, 0.2, 5, 0.1, 'วิ'),
      p('kraken.eruptR', 'หนวดทะลุพื้น: รัศมีวง', 1.8, 0.5, 6, 0.1),
      p('kraken.eruptMult', 'หนวดทะลุพื้น: ดาเมจ', 1.8, 0, 20, 0.1, '×ATK'),
      p('kraken.eruptStun', 'หนวดทะลุพื้น: ลอยมึน', 0.5, 0, 5, 0.1, 'วิ'),
      p('kraken.sweepCd', 'หนวดกวาดพัด (เฟส 2): คูลดาวน์', 16, 2, 120, 0.5, 'วิ'),
      p('kraken.sweepWarn', 'หนวดกวาดพัด: พัดเตือน', 1.5, 0.2, 5, 0.1, 'วิ'),
      p('kraken.sweepArc', 'หนวดกวาดพัด: มุมพัด', 120, 20, 180, 5, '°'),
      p('kraken.sweepLen', 'หนวดกวาดพัด: ระยะจากตัวคราเคน', 15, 4, 30, 0.5),
      p('kraken.sweepMult', 'หนวดกวาดพัด: ดาเมจ', 2.2, 0, 20, 0.1, '×ATK'),
      p('kraken.sweepKb', 'หนวดกวาดพัด: กระเด็น', 3, 0, 10, 0.5),
      p('kraken.suckCd', 'น้ำวนดึงออก (เฟส 2): คูลดาวน์', 20, 3, 120, 1, 'วิ'),
      p('kraken.suckWarn', 'น้ำวนดึงออก: เตือนก่อนดึง', 1, 0.1, 5, 0.05, 'วิ'),
      p('kraken.suckSec', 'น้ำวนดึงออก: นาน', 3, 0.5, 15, 0.5, 'วิ'),
      p('kraken.suckSpeed', 'น้ำวนดึงออก: แรงดึง', 2.6, 0, 8, 0.1, 'หน่วย/วิ'),
      p('kraken.suckMult', 'น้ำวนดึงออก: ดาเมจที่ขอบพื้น (ทุก 0.5 วิ)', 0.4, 0, 20, 0.05, '×ATK'),
      p('kraken.grabCd', 'หนวดรัด (เฟส 2): คูลดาวน์', 25, 3, 120, 1, 'วิ'),
      p('kraken.grabWarn', 'หนวดรัด: วงเตือน', 1, 0.2, 5, 0.1, 'วิ'),
      p('kraken.grabSec', 'หนวดรัด: รัดนาน', 4, 0.5, 15, 0.5, 'วิ'),
      p('kraken.grabSpeed', 'หนวดรัด: แรงลาก', 1.8, 0, 8, 0.1, 'หน่วย/วิ'),
      p('kraken.grabMult', 'หนวดรัด: ดาเมจ (ทุก 0.5 วิ)', 0.3, 0, 20, 0.05, '×ATK'),
      p('kraken.grabHp', 'หนวดรัด: HP หนวด (ส่วนของ HP บอส)', 0.01, 0.001, 0.5, 0.005, '×HP'),
      p('kraken.waveCd', 'คลื่นยักษ์ (เฟส 3): คูลดาวน์', 22, 3, 120, 1, 'วิ'),
      p('kraken.waveWarn', 'คลื่นยักษ์: แถบเตือน', 1.5, 0.2, 5, 0.1, 'วิ'),
      p('kraken.waveSpeed', 'คลื่นยักษ์: ความเร็วคลื่น', 10, 2, 40, 0.5, 'หน่วย/วิ'),
      p('kraken.waveMult', 'คลื่นยักษ์: ดาเมจ', 1.4, 0, 20, 0.1, '×ATK'),
      p('kraken.waveKb', 'คลื่นยักษ์: ผลัก', 4, 0, 12, 0.5),
      p('kraken.sharkCd', 'เรียกฉลาม (เฟส 3): คูลดาวน์', 35, 5, 180, 1, 'วิ'),
      p('kraken.sharkWarn', 'เรียกฉลาม: วงเตือนก่อนโผล่', 1, 0.1, 5, 0.05, 'วิ'),
      p('kraken.sharks', 'เรียกฉลาม: จำนวน (บนพื้นพร้อมกันไม่เกินนี้)', 3, 0, 10, 1, 'ตัว'),
      p('kraken.sharkHp', 'เรียกฉลาม: ตัวคูณ HP ฉลาม', 1, 0.1, 10, 0.05, '×'),
      p('kraken.sharkAtk', 'เรียกฉลาม: ตัวคูณดาเมจฉลาม', 1, 0.1, 10, 0.05, '×'),
      p('kraken.rageCd', 'คลั่ง (เฟส 3): คูณคูลดาวน์ทุกท่า', 0.75, 0.2, 1, 0.05, '×'),
      p('kraken.rageArms', 'คลั่ง: หนวดเพิ่ม', 1, 0, 6, 1, 'เส้น'),
    ],
  },
];

// Floor 1's bosses: the same multipliers floor 2's have, in a group named by the boss's id (owner 2026-12-01).
for (const def of Object.values(MONSTERS)) {
  if (def.behavior !== 'boss' || def.brain) continue;
  MOVE_GROUPS.push({
    id: def.id, title: def.nameTh, params: [
      p(`${def.id}.hpMult`, 'ตัวคูณ HP บอส', 1, 0.1, 10, 0.05, '×'),
      p(`${def.id}.atkMult`, 'ตัวคูณ ATK บอส', 1, 0.1, 10, 0.05, '×'),
      ...(def.pattern ? [] : [walk(def.id)]),
    ],
  });
}

// Every monster's own numbers (monsterParams.ts, owner 2026-12-01), added to its group (one is made when it has none).
for (const def of Object.values(MONSTERS)) {
  const params = monsterParams(def);
  if (!params.length) continue;
  const g = MOVE_GROUPS.find((x) => x.id === def.id);
  if (g) g.params.push(...params);
  else MOVE_GROUPS.push({ id: def.id, title: def.nameTh, params });
}

/** Floor 2's bosses keep their multipliers inside their own group above, named by their brain. */
const BRAIN_CARD: Record<string, string> = { cannon_crab: 'crab', pegleg_captain: 'captain', ghost_captain: 'ghost', kraken: 'kraken' };
/**
 * The key prefix of a boss's own HP / ATK / speed multipliers (`<prefix>.hpMult`), null for anything that is not a boss.
 * Monster.bossMults and Power both read this.
 */
export const bossCardKey = (def: MonsterDef): string | null =>
  (def.behavior === 'boss' ? BRAIN_CARD[def.brain ?? ''] ?? def.id : null);

export const MOVE_PARAMS: Record<string, MoveParam> = Object.fromEntries(MOVE_GROUPS.flatMap((g) => g.params.map((q) => [q.key, q])));

/** Every move number in use, by key. */
export type MoveConfig = Record<string, number>;
/** What is saved: only the numbers that differ from the code. */
export type MoveTuning = Record<string, number>;

export function codeMoves(): MoveConfig {
  return Object.fromEntries(Object.values(MOVE_PARAMS).map((q) => [q.key, q.code]));
}

/**
 * Keys that were split into one per move (owner 2026-12-05: every boss move its own wind-up). A number saved under the old
 * key counts for each new one the save has no number of its own for; the old key is never kept. Read by checkMoveTuning
 * (every load and save) and mergeMoves, so the database is never changed for it.
 */
export const LEGACY_MOVES: Record<string, string[]> = {
  'crab.clawWindup': ['crab.holdWindup', 'crab.flingWindup'],
};

/** `t` with its old keys (LEGACY_MOVES) turned into the new ones; a new key already there wins. */
export function upgradeMoves<T>(t: Record<string, T>): Record<string, T> {
  if (!Object.keys(LEGACY_MOVES).some((k) => k in t)) return t;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(t)) if (!(k in LEGACY_MOVES)) out[k] = v;
  for (const [old, keys] of Object.entries(LEGACY_MOVES)) {
    if (!(old in t)) continue;
    for (const k of keys) if (!(k in t)) out[k] = t[old];
  }
  return out;
}

export function mergeMoves(t: MoveTuning | undefined): MoveConfig {
  const c = codeMoves();
  for (const [k, v] of Object.entries(upgradeMoves(t ?? {}))) if (k in c) c[k] = v;
  return c;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * Checks the `moves` part of a balance tuning: strict = errors for anything wrong, else wrong numbers are dropped.
 * Numbers equal to the code are left out. Returns the clean tuning (undefined = nothing differs) or a Thai error.
 */
export function checkMoveTuning(x: unknown, strict: boolean): { tuning: MoveTuning | undefined } | { error: string } {
  if (x === undefined) return { tuning: undefined };
  if (!isObj(x)) return strict ? { error: 'ค่าท่ามอน/บอสไม่ถูกต้อง' } : { tuning: undefined };
  const out: MoveTuning = {};
  for (const [k, v] of Object.entries(upgradeMoves(x))) {
    const q = MOVE_PARAMS[k];
    if (!q) {
      if (strict) return { error: `ท่ามอน/บอส: ไม่รู้จัก "${k.slice(0, 30)}"` };
      continue;
    }
    if (typeof v !== 'number' || !Number.isFinite(v) || v < q.min || v > q.max || (q.step >= 1 && !Number.isInteger(v))) {
      if (strict) return { error: `${q.label} ต้องเป็นตัวเลข ${q.min}–${q.max}` };
      continue;
    }
    if (v !== q.code) out[k] = v;
  }
  return { tuning: Object.keys(out).length ? out : undefined };
}

/** Audit lines of what differs between two configs. */
export function moveChanges(a: MoveConfig, b: MoveConfig): string[] {
  const out: string[] = [];
  for (const g of MOVE_GROUPS) {
    for (const q of g.params) {
      if (a[q.key] !== b[q.key]) out.push(`${g.title} ${q.label} ${a[q.key]} → ${b[q.key]}`);
    }
  }
  return out;
}
