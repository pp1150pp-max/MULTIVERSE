// The /admin "ปรับสมดุล" tab: every class's stats and the item tier tables: central, per stat and per item-level band,
// with a preview of the real numbers an item rolls (src/shared/balance.ts).
// Edits a draft with a live preview (class stats at Lv1/10/50/80 with nothing worn, tier chances); saving
// sends the whole draft, the server checks it, stores only what differs from the code, logs the change
// and applies it to everyone online at once.
import { foldable } from './ui';
import { dailyQuestCard } from './dailyQuests';
import { CIRCLE_FALLBACKS, FX_LAYER_NAME, FX_LAYER_RANGE, QUARKS_SKILLS, quarksKey, SKILL_FX_RANGE, type FxLayerNum, type QuarksSkill, type SkillFxTune } from '../shared/fxLayerTuning';
import { circleDesign, drawInner, drawOuter } from '../client/circleDesigns';
import { skillExtras } from '../client/skillExtras';
import { ATTACK_ROOT_RANGE, NO_ATTACK_ROOT } from '../shared/attackRootTuning';
import { DODGE_NAME, DODGE_RANGE } from '../shared/dodgeTuning';
import { CRIT_RANGE_RANGE, CRIT_RARITY_NAME, critLevelPct } from '../shared/critRangeTuning';
import { statT1Tuning } from '../shared/statT1Tuning';
import { statT1Card } from './statT1';
import { AUDIO_GAIN_RANGE, BOSS_SONG_NAME, BOSS_SONGS, ROOM_BOSS_NAME, ROOM_BOSSES, SFX_GROUP_NAME, SFX_GROUPS, type RoomSong } from '../shared/audioTuning';
import { FORGE_RANGE, PLUS_CAP, PLUS_NEVER } from '../shared/forgeTuning';
import { LOCK_RANGE, LOCK_ROWS } from '../shared/lockTuning';
import { MAIN_REROLL_RANGE } from '../shared/mainRerollTuning';
import { RIG_ARMOR_ITEMS, RIG_ARMOR_NAME, RIG_ARMORS, RIG_WEAPON_ITEMS, RIG_WEAPON_NAME, RIG_WEAPONS } from '../shared/rigLookTuning';
import {
  applyBalance, BALANCE_RANGE, expTuneOf, balanceChanges, checkBalance, classStatsAt, skillMpCost, codeBalance, currentBalanceTuning, hasParts, mergeBalance,
  STAT_MAX, STAT_PART_NAME, STAT_PARTS, STAT_TIER_PARTS, statTierTable, tierLabelsChange,
  tierSourceName, withItemStatMult, withStatT1, POTION_KINDS, POTION_RANGE,
  type Balance, type BalanceTuning, type StatPart, type TierParts,
} from '../shared/balance';
import {
  AUTO_GOLD_CAT_NAME, LOOT_CAT_NAME, LOOT_CATS, LOOT_LV_MAX, LOOT_TIER_ANY,
  AUTO_ALLOW_NAME, AUTO_ALLOWS, AUTO_HOME_WAIT_NAME, AUTO_OFFLINE_NAME, AUTO_PRIORITY_LOOT_NAME, AUTO_SUMMARY_NAME, AUTO_AOE_GUARD_NAME, AUTO_DEFAULT_NAME, AUTO_LOOT_ORDERS, AUTO_NUM_NAME, AUTO_OUT_ACTIONS, AUTO_RANGE, AUTO_TARGET_MODES, autoDefaultValueName,
  type AutoAllow, type AutoDefaults,
} from '../shared/autoTuning';
import { BOSS_ROOMS, FLOOR_HUBS, GENERATED_ZONES, ZONES } from '../shared/data/zones';
import { codeSceneGrade, sceneGradeOf, SCENE_GRADE_NAME, SCENE_GRADE_RANGE, type SceneGrade, type SceneGradeKey } from '../shared/sceneGrade';
import { customDefs } from '../shared/customZones';
import { CLASSES, CLASS_IDS } from '../shared/data/classes';
import { ITEM_BASES, itemRowKinds, statStep, rowRanges, TIER_BAND_NAME, TIER_BANDS, tierBandOf, tierChances, tierRanges } from '../shared/data/items';
import { expToNext, MAX_LEVEL } from '../shared/formulas';
import { ITEM_ONLY_STATS, RARITIES, RARITY_LABEL, SLOT_LABEL, STAT_KEYS, STAT_LABEL, type ClassId, type PotionSize, type Rarity, type SlotId, type StatKey } from '../shared/types';
import { FLOOR_GATE_LEVEL_MAX, FLOOR_GATE_LEVEL_MIN } from '../shared/floorGate';
import { GEAR_KILLS_MAX, GEAR_KILLS_MIN, gearFloors, gearMaps } from '../shared/gearTuning';
import { NPC_INFO, type NpcId } from '../shared/data/npcs';
import { PANE_LINES, TALK_LINE_LEN, TALK_LINES_MAX, TALK_NPCS, TALK_NUM_KEYS, TALK_NUMS, type PanePart, type TalkNumKey } from '../shared/npcTalk';
import { TUT_ACCEPT_GOLD, TUT_COUNT_MAX, TUT_GOLD_MAX, TUT_LINES_MAX, TUT_REWARD_KEYS, TUT_REWARD_NAME, TUT_STONES, tutRewardText, type TutRewardKey } from '../shared/tutorial';
import type { MailAttachItem } from '../shared/mail';
import { PCT_SIZE, POTION_SIZES, potionName } from '../shared/data/potions';
import { STONE_NAME } from '../shared/data/stones';
import { CODE_SET_STEPS, SET_BONUS_MAX, SET_IDS, SET_MAX_PIECES, SET_NAME, setPieceKinds } from '../shared/data/sets';
import { takeMobPart } from '../shared/mobPart';
import { CHAT_FADE_FLAG_NAME, CHAT_FADE_NUM_NAME, CHAT_FADE_RANGE } from '../shared/chatFadeTuning';
import { MODULAR_FLAG_NAME, MODULAR_NUM_NAME, MODULAR_RANGE } from '../shared/modularCharTuning';
import { CAMERA_FLAG_NAME, CAMERA_NUM_NAME, CAMERA_RANGE } from '../shared/cameraTuning';
import { DMG_METER_FLAG_NAME, DMG_METER_NUM_NAME, DMG_METER_RANGE } from '../shared/dmgMeterTuning';
import { PET_LOOT_FLAG_NAME, PET_LOOT_NUM_NAME, PET_LOOT_RANGE, petIds } from '../shared/petLootTuning';
import { POWER_FLAG_NAME, POWER_NUM_NAME, POWER_RANGE, POWER_RARITY_NAME } from '../shared/powerTuning';
import { fmtPower, recommendedFor, recommendedTable, withKeys } from '../shared/power';
import type { FarmGroup, FightGroup } from '../shared/powerStats';
import { MONSTERS } from '../shared/data/monsters';
import { CARD_FX, CARD_FX_NAME, type CardFx } from '../shared/data/cards';
import { COSMETICS } from '../shared/data/cosmetics';
import { CLAIM_PLACES, CLAIM_PLACE_NAME } from '../shared/claimWinTuning';
import { CMK_FLAGS, CMK_NAME, CMK_RANGE } from '../shared/crystalMarket';
import { BOUND_FLAGS, BOUND_FLAG_NAME, BOUND_KINDS, BOUND_KIND_NAME, BOUND_SELL_MAX } from '../shared/boundTuning';
import { BAG_EXPAND_FLAG_NAME, BAG_EXPAND_NUMS, BAG_TAB_START } from '../shared/bagTabs';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const PREVIEW_LEVELS = [1, 10, 50, 80];
/** Levels shown in the skill MP preview. */
const MP_COST_LEVELS = [1, 20, 40, 50, 80];
/** Stats shown with one decimal (the % ones and regen); the rest are whole numbers in the game. */
const DECIMAL = new Set<StatKey>(['crit', 'critDmg', 'atkSpeed', 'moveSpeed', 'hpRegen', 'mpRegen', 'cdr', 'buffDur', 'armorPen', 'dotRate']);
/** Stats a class has (the item-only mods are left out of the class table). */
const CLASS_STATS = STAT_KEYS.filter((k) => !ITEM_ONLY_STATS.includes(k));
const show = (k: StatKey, v: number): string => (DECIMAL.has(k) ? (Math.round(v * 10) / 10).toString() : Math.round(v).toLocaleString());
const pct = (n: number): string => `${(Math.round(n * 1000) / 10).toString()}%`;
/** An item kind's readable name: the one name, or each class's (offhand pieces carry their class, e.g. "Nautilus Orb (จอมเวท)"). */
const baseName = (b: (typeof ITEM_BASES)[number]): string => {
  if (b.names.any) return b.names.any;
  const per = CLASS_IDS.filter((id) => b.names[id]);
  if (per.length === 1) return `${b.names[per[0]]} (${CLASSES[per[0]].nameTh})`;
  return per.map((id) => b.names[id]).join(' / ') || b.id;
};

/** The server's answer to GET/POST /api/admin/balance. */
interface BalanceState { tuning: BalanceTuning }

/**
 * Draws the tab into `view`. `onSaved` gets the new tuning after a save, so the page's other tools (the
 * custom-item tiers) can use it too.
 */
export async function renderBalance(view: HTMLElement, h: H, api: Api, onSaved: (t: BalanceTuning) => void, canConfirmMult = false): Promise<void> {
  const box = h('div', {}, h('div', { class: 'muted' }, 'กำลังโหลด…'));
  view.append(box);
  const fold = foldable(box);
  let saved: BalanceTuning;
  try {
    saved = (await api<BalanceState>('GET', '/admin/balance')).tuning;
  } catch (e) {
    box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    return;
  }
  const code = codeBalance();
  let draft: Balance = mergeBalance(saved);
  let cls: ClassId = 'sword';
  const msg = h('div', { class: 'msg' });

  /** A number box bound to a draft value; marked when it differs from the code. */
  const numBox = (get: () => number, set: (n: number) => void, codeVal: number, lo: number, hi: number, step: number, refresh: () => void): HTMLInputElement => {
    const inp = h('input', { type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(get()), title: `ค่าในโค้ด: ${codeVal} · ช่วง ${lo}–${hi}` });
    inp.className = 'bal-num';
    const mark = () => inp.classList.toggle('bal-changed', get() !== codeVal);
    mark();
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      const ok = inp.value !== '' && Number.isFinite(n) && n >= lo && n <= hi;
      inp.classList.toggle('bal-bad', !ok);
      if (!ok) return;
      set(n);
      mark();
      refresh();
    });
    return inp;
  };

  // ---------------------------------------------------------- classes
  const classCard = h('div', { class: 'card' });
  const drawClass = (): void => {
    const c = draft.classes[cls];
    const cc = code.classes[cls];
    const tabs = h('div', { class: 'subtabs' }, ...CLASS_IDS.map((id) =>
      h('button', { class: id === cls ? 'on' : '', onclick: () => { cls = id; drawClass(); } }, CLASSES[id].nameTh)));
    const previewCells = new Map<StatKey, HTMLTableCellElement[]>();
    const mpCostOut = h('div', { class: 'muted' });
    const refresh = (): void => {
      const at = PREVIEW_LEVELS.map((lv) => classStatsAt(cls, lv, draft));
      for (const k of CLASS_STATS) previewCells.get(k)!.forEach((td, i) => { td.textContent = show(k, at[i][k]); });
      // Real MP of each paid skill at a few levels, e.g. "ลูกไฟ Lv1 10 → Lv40 22 → Lv50 25".
      mpCostOut.replaceChildren(...CLASSES[cls].skills.filter((sk) => sk.mp > 0).map((sk) =>
        h('div', {}, `${sk.nameTh} ${MP_COST_LEVELS.map((lv) => `Lv${lv} ${skillMpCost(sk.mp, cls, lv, draft)}`).join(' → ')}`)));
      updateSummary();
    };
    const rows = CLASS_STATS.map((k) => {
      const cells = PREVIEW_LEVELS.map(() => h('td', { class: 'bal-out' }));
      previewCells.set(k, cells);
      const inputs = STAT_PARTS.map((part: StatPart) => {
        const [lo, hi] = part === 'mult' ? BALANCE_RANGE.mult : [0, STAT_MAX[k]];
        const step = part === 'mult' ? 0.05 : DECIMAL.has(k) || part === 'growth' ? 0.01 : 1;
        return h('td', {}, numBox(() => c[part][k], (n) => { c[part][k] = n; }, cc[part][k], lo, hi, step, refresh));
      });
      return h('tr', {}, h('td', {}, STAT_LABEL[k]), ...inputs, ...cells);
    });
    const table = h('table', { class: 'bal-table' },
      h('thead', {}, h('tr', {},
        h('th', {}, 'สเตตัส'), ...STAT_PARTS.map((p) => h('th', {}, STAT_PART_NAME[p])),
        ...PREVIEW_LEVELS.map((lv) => h('th', { class: 'bal-out' }, `ได้จริง Lv${lv}`)))),
      h('tbody', {}, ...rows));
    const boss = numBox(() => c.bossDmgMult, (n) => { c.bossDmgMult = n; }, cc.bossDmgMult, ...BALANCE_RANGE.bossDmgMult, 0.05, refresh);
    const mpCost = numBox(() => c.mpCostPerLevel, (n) => { c.mpCostPerLevel = n; }, cc.mpCostPerLevel, ...BALANCE_RANGE.mpCostPerLevel, 0.5, refresh);
    classCard.replaceChildren(
      h('h2', {}, 'ค่าอาชีพ'),
      tabs,
      h('div', { class: 'muted' }, '"ได้จริง" = ค่าตอนไม่ใส่ของ หลังคูณตัวคูณอาชีพและตัวตัดฟื้นแล้ว · ตัวคูณใช้กับค่ารวมของใส่ด้วย · ช่องสีทอง = ต่างจากค่าในโค้ด (ชี้ค้างดูค่าในโค้ด)'),
      h('div', { class: 'bal-scroll' }, table),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ดาเมจใส่บอส (×)', boss)),
      h('div', { class: 'row bal-line' }, h('label', {}, 'MP สกิลเพิ่ม % ต่อเลเวล', mpCost)),
      h('div', { class: 'muted' }, 'MP ที่สกิลใช้ = MP ในโค้ด × (1 + % × (เลเวล − 1)) ปัดเป็นจำนวนเต็มใกล้สุด · โจมตีปกติและพุ่งยังไม่ใช้ MP · ค่าจริงตามเลเวล:'),
      mpCostOut,
    );
    refresh();
  };

  // ---------------------------------------------------------- game-wide regen cut
  const regenCard = h('div', { class: 'card' });
  const drawRegen = (): void => {
    const refresh = (): void => { drawClass(); };
    regenCard.replaceChildren(
      h('h2', {}, 'ตัวตัดฟื้นทั้งเกม'),
      h('div', { class: 'muted' }, 'คูณค่าฟื้น HP/MP ต่อวินาทีของทุกอาชีพ (รวมจากของใส่) เช่น 0.4 = เหลือ 40%'),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'ตัวคูณฟื้น HP', numBox(() => draft.hpRegenMult, (n) => { draft.hpRegenMult = n; }, code.hpRegenMult, ...BALANCE_RANGE.regenMult, 0.05, refresh)),
        h('label', {}, 'ตัวคูณฟื้น MP', numBox(() => draft.mpRegenMult, (n) => { draft.mpRegenMult = n; }, code.mpRegenMult, ...BALANCE_RANGE.regenMult, 0.05, refresh)),
      ),
    );
  };

  // ---------------------------------------------------------- extra lines: weights, cooldown cut cap
  const affixCard = h('div', { class: 'card' });
  const drawAffix = (): void => {
    const refresh = (): void => { updateSummary(); };
    const total = (): number => STAT_KEYS.reduce((a, k) => a + Math.max(0, draft.affixWeight[k]), 0);
    const chanceOut = new Map<StatKey, HTMLElement>();
    const showChances = (): void => {
      const t = total();
      for (const k of STAT_KEYS) chanceOut.get(k)!.textContent = t > 0 ? pct(Math.max(0, draft.affixWeight[k]) / t) : '-';
    };
    const boxes = STAT_KEYS.map((k) => {
      const out = h('span', { class: 'muted' });
      chanceOut.set(k, out);
      return h('label', {}, `${STAT_LABEL[k]}`,
        numBox(() => draft.affixWeight[k], (n) => { draft.affixWeight[k] = n; }, code.affixWeight[k], ...BALANCE_RANGE.affixWeight, 0.1, () => { showChances(); refresh(); }),
        out);
    });
    affixCard.replaceChildren(
      h('h2', {}, 'สเตตัสเสริม: น้ำหนักสุ่ม · ลดคูลดาวน์สูงสุด · ความถี่ดาเมจต่อเนื่องสูงสุด · คริสูงสุด · ความเร็วเคลื่อนที่สูงสุด'),
      h('div', { class: 'muted' }, 'น้ำหนักสุ่ม = โอกาสที่บรรทัดเสริม 1 บรรทัดจะได้สเตตัสนั้น เทียบกับตัวอื่น (ค่าในโค้ด 1 ทุกตัว = เท่ากัน, 0 = ไม่ออก) ใช้กับดรอปและ "สุ่มสเตตัส" ที่ช่างตีเหล็ก · % ข้างช่อง = โอกาสต่อบรรทัดเมื่อยังไม่มีสเตตัสอื่นบนของ · มีผลกับของใหม่เท่านั้น'),
      h('div', { class: 'row bal-line' }, ...boxes),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.statRerollDup, onchange: (e: Event) => { draft.statRerollDup = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' "สุ่มสเตตัส" ซ้ำกับค่าเสริมแถวอื่นได้ไม่จำกัด (เช่น คริทุกแถว) · ปิด = ค่าเสริมไม่ซ้ำกัน')),
      h('div', { class: 'muted' }, 'มีผลเฉพาะหินสุ่มสเตตัสที่ช่างตีเหล็ก · ดรอปยังไม่ซ้ำเสมอ · ปิดแล้วของที่ซ้ำอยู่ยังคงเดิม แค่สุ่มครั้งใหม่ไม่ได้สเตตัสที่แถวเสริมอื่นมี · คริและความเร็วโจมตีไม่มีเพดานรวมต่อชิ้น (คริรวมตัวละครตัดที่ "อัตราคริสูงสุด")'),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'ลดคูลดาวน์สกิลได้สูงสุด %', numBox(() => draft.cdrCap, (n) => { draft.cdrCap = n; }, code.cdrCap, ...BALANCE_RANGE.cdrCap, 1, refresh))),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด 100 · ค่า "ความถี่ดาเมจต่อเนื่อง %" จากของทุกชิ้นรวมกันนับได้ไม่เกินนี้ · 100 = ดาเมจต่อเนื่องติ๊กถี่สุด 2 เท่าในเวลาเท่าเดิม (ดาเมจรวม ×2)' }, 'ความถี่ดาเมจต่อเนื่องสูงสุด %', numBox(() => draft.dotRateCap, (n) => { draft.dotRateCap = n; }, code.dotRateCap, ...BALANCE_RANGE.dotRateCap, 1, refresh))),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด 100 · ใช้กับค่าคริในหน้าตัวละครและทุกครั้งที่สุ่มคริ (รวมคริเพิ่มจากสกิล/เป้าที่ติดมาร์ก)' }, 'อัตราคริสูงสุด %', numBox(() => draft.critCap, (n) => { draft.critCap = n; }, code.critCap, ...BALANCE_RANGE.critCap, 1, refresh))),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด 50 · นับรวมความเร็วจากของทุกชิ้น (ค่าหลัก บรรทัดเสริม ตีบวก) + โบนัสเซ็ต ไม่แตะค่าบนไอเทม มีผลทันที · ค่าอาชีพ พาสซีฟ บัฟสกิล และสัตว์ขี่ บวกเพิ่มนอกเพดาน' }, 'ความเร็วเคลื่อนที่จากไอเทมสูงสุด %', numBox(() => draft.moveCap, (n) => { draft.moveCap = n; }, code.moveCap, ...BALANCE_RANGE.moveCap, 1, refresh))),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด 0.003 (ค่าหลักอื่นทุกตัว 0.12) · ค่าหลักความเร็วของรองเท้า = ค่าฐาน × (1 + (เลเวลไอเทม − 1) × ค่านี้) × ความหายาก · รองเท้าตำนาน T1 ราว 10 ที่ Lv1, 30 ที่ Lv40, 50 ที่ Lv80 · บันทึกแล้วรองเท้าที่มีอยู่ทุกคู่ปรับบรรทัดหลักตามสัดส่วนเอง (ออนไลน์ทันที ออฟไลน์ตอนโหลด) บรรทัดเสริมไม่เปลี่ยน' }, 'ค่าหลักความเร็วเคลื่อนที่ (รองเท้า) โตต่อเลเวล (ใช้เฉพาะตอนปิดตาราง T1)', numBox(() => draft.moveGrowth, (n) => { draft.moveGrowth = n; }, code.moveGrowth, ...BALANCE_RANGE.moveGrowth, 0.001, refresh))),
      h('div', { class: 'muted' }, 'ดูช่วงค่าจริงของรองเท้าแต่ละเลเวลได้ที่การ์ด "ตัวอย่างค่าจริงที่สุ่มได้" (ช่อง รองเท้า) คิดจากค่าที่กำลังแก้'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.buffDurSummons, onchange: (e: Event) => { draft.buffDurSummons = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' "เพิ่มเวลาบัฟ %" นับ summon ด้วย (ป้อมปืน โดรนสนับสนุน กับระเบิด อยู่นานขึ้นตาม %) · ปิด = นับแค่บัฟ')),
      h('div', { class: 'muted' }, 'สเตตัส "ลดคูลดาวน์สกิล %" จากของทุกชิ้นบวกกัน แล้วคูลดาวน์ Q/E/R × (1 − รวม%) ไม่เกินค่านี้ (ตีธรรมดาและแดชไม่ลด) · "เพิ่มเวลาบัฟ %" = เวลาบัฟที่สกิลให้ตัวเอง/ทีม × (1 + รวม%) · "เจาะเกราะ %" = DEF มอนที่ใช้คิดดาเมจ × (1 − รวม%) ต่อจากลดเกราะของสกิล'),
    );
    showChances();
  };

  // ---------------------------------------------------------- the T1 table of every item stat (src/admin/statT1.ts)
  // Its own save (backup + every item brought to it); the "ตัวอย่างค่าจริง" card below follows its draft.
  const t1 = statT1Card(h, api, () => saved, (t) => {
    saved = t;
    draft.statT1 = mergeBalance(saved).statT1;
    onSaved(saved);
    drawCrit();
    drawAffix();
    updateSummary();
  }, () => drawPreview());

  // ---------------------------------------------------------- crit lines: T1 top (src/shared/critRangeTuning.ts)
  const critCard = h('div', { class: 'card' });
  const drawCrit = (): void => {
    const d = draft.critRange;
    const cd = code.critRange;
    const tableOut = h('div', { class: 'bal-scroll' });
    const showTable = (): void => {
      const lvls = [5, 15, 25, 40, 80];
      const r1 = (n: number) => Math.round(n * 10) / 10;
      const head = h('tr', {}, h('th', {}, 'ความหายาก'), ...lvls.map((lv) => h('th', {}, `Lv${lv} หลัก / เสริม`)));
      const rows = RARITIES.map((rar, i) => h('tr', {}, h('td', {}, RARITY_LABEL[rar]),
        ...lvls.map((lv) => {
          const k = (d.rarity[i] / 100) * (critLevelPct(d, lv) / 100) * draft.itemStatMult.crit;
          return h('td', { class: 'bal-out' }, `${r1(d.main * k)} / ${r1(d.extra * k)}`);
        })));
      tableOut.replaceChildren(h('table', { class: 'bal-table' }, head, ...rows));
    };
    const refresh = (): void => { showTable(); updateSummary(); };
    const arrBox = (arr: number[], i: number, codeArr: number[], range: readonly [number, number], step: number) =>
      numBox(() => arr[i], (n) => { arr[i] = n; }, codeArr[i], range[0], range[1], step, refresh);
    const lvName = (i: number) => (i === 0 ? `Lv1–${d.lv[0]}` : i < d.lv.length ? `Lv${d.lv[i - 1] + 1}–${d.lv[i]}` : `Lv${d.lv[d.lv.length - 1] + 1}+`);
    critCard.replaceChildren(
      h('h2', {}, 'ช่วงคริบนไอเทม (เพดาน T1)'),
      h('div', { class: draft.statT1.on ? 'msg bad' : 'muted' }, draft.statT1.on ? 'ตอนนี้การ์ดนี้ไม่มีผล: ตาราง T1 สเตตัสไอเทมเปิดอยู่ (คริใช้แถวในตารางนั้น) · ใช้เฉพาะตอนปิดตาราง T1' : 'ใช้อยู่เพราะตาราง T1 สเตตัสไอเทมปิดอยู่'),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-30: บรรทัดคริบนไอเทมมีเพดาน T1 แทนสูตรเดิมที่โตตามเลเวล · T1 สูงสุด = เพดาน (ค่าหลัก = คริของชนิดเช่นสร้อย + คริประจำช่องอาวุธ / ค่าเสริม) × % ความหายาก × % ขั้นเลเวลไอเทม × ตัวคูณคริบนไอเทม · ต่ำสุด = T1 สูงสุด × "ค่าต่ำสุดของช่วง" ในตาราง tier · เทียร์แบ่งตามความกว้าง tier เดิม โอกาส T เดิม · เลยขั้นสุดท้ายไม่โตต่อ (Lv80 = Lv31)'),
      h('div', { class: 'muted' }, 'สวิตช์ = วิธีสุ่มบรรทัดคริใหม่ (ดรอป ร้าน หีบ รางวัล สุ่มค่า สุ่มสเตตัส แอดมินสร้าง) · ปิด = สูตรเดิม · บรรทัดคริเก่า (ก่อนมีระบบนี้) คงค่า+ป้ายตามสูตรเดิมตลอด จนกว่าจะถูกสุ่มค่า/สุ่มสเตตัสใหม่ · บรรทัดที่สุ่มด้วยเพดานแล้ว ป้าย T/ช่วงคิดตามตัวเลขข้างล่างล่าสุดเสมอ (ค่าไม่เปลี่ยน) แม้ปิดสวิตช์'),
      h('div', { class: 'row bal-line' },
        h('label', { class: d.on !== cd.on ? 'bal-changed' : '', title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: d.on, onchange: (e: Event) => { d.on = (e.target as HTMLInputElement).checked; refresh(); drawCrit(); } }),
          ' สุ่มคริด้วยเพดาน T1 (ของใหม่)')),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'เพดาน T1 ค่าหลัก % ', numBox(() => d.main, (n) => { d.main = n; }, cd.main, ...CRIT_RANGE_RANGE.top, 0.1, refresh)),
        h('label', {}, 'เพดาน T1 ค่าเสริม % ', numBox(() => d.extra, (n) => { d.extra = n; }, cd.extra, ...CRIT_RANGE_RANGE.top, 0.1, refresh))),
      h('div', { class: 'row bal-line' }, h('span', {}, '% ต่อความหายาก:'),
        ...CRIT_RARITY_NAME.map((name, i) => h('label', {}, `${name} `, arrBox(d.rarity, i, cd.rarity, CRIT_RANGE_RANGE.rarity, 1)))),
      h('div', { class: 'row bal-line' }, h('span', {}, 'เลเวลขอบ (ถึง Lv):'),
        ...d.lv.map((_, i) => h('label', {}, `ขั้น ${i + 1} `, numBox(() => d.lv[i], (n) => { d.lv[i] = n; }, cd.lv[i], ...CRIT_RANGE_RANGE.lv, 1, () => { refresh(); drawCrit(); })))),
      h('div', { class: 'row bal-line' }, h('span', {}, '% ต่อขั้นเลเวล:'),
        ...d.pct.map((_, i) => h('label', {}, `${lvName(i)} `, arrBox(d.pct, i, cd.pct, CRIT_RANGE_RANGE.pct, 1)))),
      h('div', { class: 'muted' }, `ค่าในโค้ด: ค่าหลัก ${cd.main}% ค่าเสริม ${cd.extra}% · ความหายาก ${cd.rarity.join('/')}% · Lv1–10 ${cd.pct[0]}% Lv11–20 ${cd.pct[1]}% Lv21–30 ${cd.pct[2]}% Lv31+ ${cd.pct[3]}% · T1 สูงสุดตามค่าที่กำลังแก้ (หลัก / เสริม, ก่อนปัด 0.1):`),
      tableOut,
      h('div', { class: 'muted' }, 'ช่วงทุกเทียร์ของแต่ละชิ้นดูได้ที่การ์ด "ตัวอย่างค่าจริงที่สุ่มได้" (คิดจากค่าที่กำลังแก้)'),
    );
    showTable();
  };

  // ---------------------------------------------------------- tiers
  /** One tier table being edited: the central one (bound to the draft's fields) or a stat's own. */
  interface TierEdit { weight: number[]; width: number[]; floor: number; bossBoost: number }
  const central: TierEdit = {
    get weight() { return draft.tierWeight; },
    get width() { return draft.tierWidth; },
    get floor() { return draft.rangeFloor; },
    set floor(n: number) { draft.rangeFloor = n; },
    get bossBoost() { return draft.bossTierBoost; },
    set bossBoost(n: number) { draft.bossTierBoost = n; },
  };
  /** Stats with their own table in the draft, in STAT_KEYS order. */
  /** The draft's own parts for a stat (null = every stat) at a band (null = every level); null stat and band = none (the central table). */
  const scopeParts = (stat: StatKey | null, band: number | null): TierParts | undefined => {
    const id = band === null ? null : TIER_BANDS[band];
    if (stat === null) return id ? draft.bandTiers[id] : undefined;
    const st = draft.statTiers[stat];
    return id ? st?.bands?.[id] : st;
  };
  const setScope = (stat: StatKey | null, band: number | null, t: TierParts): void => {
    const id = band === null ? null : TIER_BANDS[band];
    if (stat === null) {
      if (id) draft.bandTiers[id] = t;
      return;
    }
    const st = (draft.statTiers[stat] ??= {});
    if (id) (st.bands ??= {})[id] = t;
    else Object.assign(st, t);
  };
  const clearScope = (stat: StatKey | null, band: number | null): void => {
    const id = band === null ? null : TIER_BANDS[band];
    if (stat === null) {
      if (id) delete draft.bandTiers[id];
      return;
    }
    const st = draft.statTiers[stat];
    if (!st) return;
    if (id) {
      if (st.bands) delete st.bands[id];
      if (st.bands && !Object.keys(st.bands).length) delete st.bands;
    } else {
      for (const p of STAT_TIER_PARTS) delete st[p];
    }
    if (!hasParts(st) && !st.bands) delete draft.statTiers[stat];
  };
  /** Every stat × band with a table of its own in the draft. */
  const ownScopes = (): [StatKey | null, number | null][] => {
    const out: [StatKey | null, number | null][] = [];
    TIER_BANDS.forEach((_, b) => { if (hasParts(scopeParts(null, b))) out.push([null, b]); });
    for (const k of STAT_KEYS) {
      if (hasParts(scopeParts(k, null))) out.push([k, null]);
      TIER_BANDS.forEach((_, b) => { if (hasParts(scopeParts(k, b))) out.push([k, b]); });
    }
    return out;
  };
  const first = ownScopes()[0];
  let tierStat: StatKey | null = first ? first[0] : 'moveSpeed';
  let tierBand: number | null = first ? first[1] : null;

  /** The table, width total and floor/boss boxes of one tier table. Boxes are gold where they differ from the code's central table. */
  const tierEditor = (t: TierEdit, refresh: () => void): Node[] => {
    const chanceCells = t.weight.map(() => h('td', { class: 'bal-out' }));
    const bossCells = t.weight.map(() => h('td', { class: 'bal-out' }));
    const edgeCells = t.weight.map(() => h('td', { class: 'bal-out' }));
    const widthSum = h('span');
    const update = (): void => {
      const total = t.weight.reduce((a, b) => a + b, 0);
      const bw = t.weight.map((w, i) => w * (1 + t.bossBoost * (4 - i)));
      const btotal = bw.reduce((a, b) => a + b, 0);
      t.weight.forEach((w, i) => {
        chanceCells[i].textContent = total > 0 ? pct(w / total) : '—';
        bossCells[i].textContent = btotal > 0 ? pct(bw[i] / btotal) : '—';
      });
      // Where each tier sits in a line's range, as % of its highest roll (floor at 0 of the range).
      let top = 100;
      t.width.forEach((w, i) => {
        const lo = top - w;
        const at = (x: number) => Math.round((t.floor + (100 - t.floor) * x / 100) * 10) / 10;
        edgeCells[i].textContent = `${at(lo)}–${at(top)}%`;
        top = lo;
      });
      const sum = Math.round(t.width.reduce((a, b) => a + b, 0) * 1000) / 1000;
      widthSum.textContent = `รวม ${sum}%`;
      widthSum.className = Math.abs(sum - 100) <= 0.001 ? 'good' : 'warn';
    };
    const changed = (): void => { update(); refresh(); };
    const rows = t.weight.map((_, i) => h('tr', {},
      h('td', {}, `T${i + 1}`),
      h('td', {}, numBox(() => t.weight[i], (n) => { t.weight[i] = n; }, code.tierWeight[i], ...BALANCE_RANGE.tierWeight, 1, changed)),
      chanceCells[i], bossCells[i],
      h('td', {}, numBox(() => t.width[i], (n) => { t.width[i] = n; }, code.tierWidth[i], ...BALANCE_RANGE.tierWidth, 0.5, changed)),
      edgeCells[i],
    ));
    update();
    return [
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Tier'), h('th', {}, 'น้ำหนักโอกาส'), h('th', { class: 'bal-out' }, 'โอกาส'), h('th', { class: 'bal-out' }, 'โอกาส (บอส)'),
          h('th', {}, 'ความกว้าง %'), h('th', { class: 'bal-out' }, 'ช่วง (% ของค่าสูงสุด)'))),
        h('tbody', {}, ...rows))),
      h('div', { class: 'muted' }, widthSum),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'ค่าต่ำสุดของช่วง (% ของค่าสูงสุด)', numBox(() => t.floor, (n) => { t.floor = n; }, code.rangeFloor, ...BALANCE_RANGE.rangeFloor, 1, changed)),
        h('label', {}, 'บอสเพิ่มโอกาส tier ดี', numBox(() => t.bossBoost, (n) => { t.bossBoost = n; }, code.bossTierBoost, ...BALANCE_RANGE.bossTierBoost, 0.1, changed)),
      ),
    ];
  };

  const tierCard = h('div', { class: 'card' });
  const drawTiers = (): void => {
    const labelNote = h('div', { class: 'muted' });
    const refresh = (): void => {
      const c = draftTuning();
      labelNote.textContent = c.tuning && tierLabelsChange(saved, c.tuning)
        ? '⚠ เปลี่ยนความกว้าง/ค่าต่ำสุดแล้ว: ของที่ผู้เล่นมีอยู่ ค่าเดิมไม่เปลี่ยน แต่ป้าย tier และช่วง min–max ที่แสดงจะคำนวณใหม่ (สุ่มค่าตัวเลขที่ช่างตีเหล็กใช้ tier ใหม่)'
        : '';
      updateSummary();
    };

    // A table of its own for a stat and/or a level band: pick both, then edit it or give it one.
    const scopeName = (stat: StatKey | null, band: number | null): string =>
      `${stat ? STAT_LABEL[stat] : 'ทุกสเตตัส'} · ${band === null ? 'ทุกเลเวล' : TIER_BAND_NAME[TIER_BANDS[band]]}`;
    const own = scopeParts(tierStat, tierBand);
    let ownEdit: TierEdit | null = null;
    if (own && hasParts(own)) {
      // Parts left out (only possible through the API) are filled from the table they fall through to.
      const fill = statTierTable(draft, tierStat, tierBand);
      own.weight ??= [...fill.weight];
      own.width ??= [...fill.width];
      own.floor ??= fill.floor;
      own.bossBoost ??= fill.bossBoost;
      ownEdit = own as TierEdit;
    }
    const list = ownScopes().map(([k, b]) => scopeName(k, b));
    const pickStat = h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; tierStat = v ? v as StatKey : null; drawTiers(); } },
      h('option', { value: '', selected: tierStat === null }, 'ทุกสเตตัส'),
      ...STAT_KEYS.map((k) => h('option', { value: k, selected: k === tierStat }, STAT_LABEL[k])));
    const pickBand = h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; tierBand = v === '' ? null : Number(v); drawTiers(); } },
      h('option', { value: '', selected: tierBand === null }, 'ทุกเลเวล'),
      ...TIER_BANDS.map((id, i) => h('option', { value: String(i), selected: i === tierBand }, TIER_BAND_NAME[id])));
    let ownPart: Node[];
    if (tierStat === null && tierBand === null) {
      ownPart = [h('div', { class: 'muted' }, 'ทุกสเตตัส ทุกเลเวล = ตารางกลางด้านบน')];
    } else if (ownEdit) {
      ownPart = [
        ...tierEditor(ownEdit, refresh),
        h('div', { class: 'row bal-line' }, h('button', { onclick: () => { clearScope(tierStat, tierBand); drawTiers(); } }, '↩ เลิกตั้งตารางนี้ (กลับไปใช้ตารางที่ครอบอยู่)')),
      ];
    } else {
      ownPart = [
        h('div', { class: 'muted' }, `ตอนนี้ใช้: ${tierSourceName(draft, tierStat, tierBand)}`),
        h('div', { class: 'row bal-line' }, h('button', { onclick: () => {
          const t = statTierTable(draft, tierStat, tierBand);
          setScope(tierStat, tierBand, { weight: [...t.weight], width: [...t.width], floor: t.floor, bossBoost: t.bossBoost });
          drawTiers();
        } }, '✎ ตั้งตารางเอง (เริ่มจากค่าที่ใช้อยู่ตอนนี้)')),
      ];
    }

    tierCard.replaceChildren(
      h('h2', {}, 'Tier T1–T5 ของสเตตัสบนไอเทม'),
      h('div', { class: 'muted' }, 'โอกาสเป็นน้ำหนัก (คิดเป็น % ให้เอง) · เปลี่ยนโอกาสมีผลกับของดรอปใหม่เท่านั้น ช่วงค่าไม่เลื่อน · ความกว้างรวมกันต้องได้ 100%'),
      h('h3', {}, 'ตารางกลาง'),
      h('div', { class: 'muted' }, 'ใช้กับทุกสเตตัสทุกเลเวลที่ไม่ได้ตั้งตารางเอง'),
      ...tierEditor(central, refresh),
      h('h3', {}, 'ตารางแยกตามสเตตัส / ช่วงเลเวลไอเทม'),
      h('div', { class: 'muted' }, 'ลำดับที่ใช้ (ทีละช่อง): สเตตัส+ช่วงเลเวล → สเตตัสทุกเลเวล → ทุกสเตตัสในช่วงเลเวล → ตารางกลาง · ช่วงเลเวลดูจากเลเวลของไอเทม'),
      h('div', { class: 'muted' }, list.length ? `ตั้งเองอยู่: ${list.join(', ')}` : 'ยังไม่มี ทุกอย่างใช้ตารางกลาง'),
      h('div', { class: 'row bal-line' }, h('label', {}, 'สเตตัส', pickStat), h('label', {}, 'ช่วงเลเวล', pickBand)),
      ...ownPart,
      labelNote,
    );
    refresh();
  };

  // ---------------------------------------------------------- preview: real numbers
  const previewCard = h('div', { class: 'card' });
  let pvBase = ITEM_BASES[0].id;
  let pvRarity: Rarity = 'rare';
  let pvLevel = 10;
  // Item stat multipliers (owner 2026-11-11): typed here, "ทดลอง" shows them in the table (nothing saved),
  // "คอนเฟิร์ม" (owner only) applies them server-wide and scales every item. The normal save never sends them.
  const savedMult = (): Record<StatKey, number> => ({ ...mergeBalance(saved).itemStatMult });
  let multDraft = savedMult();
  let multTrial: Record<StatKey, number> | null = null;
  const multMsg = h('div', { class: 'msg' });
  const nonOne = (m: Record<StatKey, number>): Partial<Record<StatKey, number>> => {
    const out: Partial<Record<StatKey, number>> = {};
    for (const k of STAT_KEYS) if (m[k] !== 1) out[k] = m[k];
    return out;
  };
  const confirmMult = async (): Promise<void> => {
    if (!multTrial) {
      multMsg.className = 'msg bad';
      multMsg.textContent = 'กด "ทดลอง" ดูตัวอย่างก่อนคอนเฟิร์ม';
      return;
    }
    const before = mergeBalance(saved).itemStatMult;
    const list = STAT_KEYS.filter((k) => multTrial![k] !== before[k]).map((k) => `${STAT_LABEL[k]} ×${before[k]} → ×${multTrial![k]}`);
    if (!list.length) {
      multMsg.className = 'msg';
      multMsg.textContent = 'ตัวคูณเท่าที่ใช้อยู่แล้ว ไม่มีอะไรเปลี่ยน';
      return;
    }
    if (!confirm(`คูณค่าสเตตัสของไอเทมทุกชิ้นในเซิร์ฟจริงเลยไหม?\n\n${list.join('\n')}\n\n`
      + '• ของที่ใส่อยู่ กระเป๋า คลัง ตลาด ของบนพื้น และของดรอปใหม่ทั้งหมด\n'
      + '• สำรอง DB ให้อัตโนมัติก่อนคูณ\n'
      + '• ตั้งกลับ ×1 ทีหลัง ค่าอาจไม่กลับมาเท่าเดิมเป๊ะ (ปัดเศษ)\n'
      + '• ระหว่างคูณ เกมอาจกระตุกแวบเดียว')) return;
    multMsg.className = 'msg';
    multMsg.textContent = 'กำลังคูณ…';
    try {
      const r = await api<BalanceState & { scaled?: { characters: number; stashes: number; listings: number }; backup?: string; ms?: number }>(
        'POST', '/admin/balance/item-mult', { mult: nonOne(multTrial) });
      saved = r.tuning;
      // Only the multipliers change in the draft: other unsaved edits stay.
      draft.itemStatMult = { ...mergeBalance(saved).itemStatMult };
      multDraft = savedMult();
      multTrial = null;
      onSaved(saved);
      updateSummary();
      multMsg.className = 'msg good';
      multMsg.textContent = r.scaled
        ? `คูณแล้วทั้งเซิร์ฟ · ของที่บันทึกไว้: ตัวละคร ${r.scaled.characters} คลัง ${r.scaled.stashes} ตลาด ${r.scaled.listings} · ใช้เวลา ${r.ms ?? 0} ms · สำรองไว้ที่ ${r.backup ?? '-'}`
        : 'ไม่มีอะไรเปลี่ยน';
    } catch (e) {
      multMsg.className = 'msg bad';
      multMsg.textContent = (e as Error).message;
    }
  };
  const drawPreview = (): void => {
    const c = draftTuning();
    const body = h('div');
    const current = mergeBalance(saved).itemStatMult;
    const multBoxes = STAT_KEYS.map((k) => {
      const inp = h('input', { type: 'number', min: String(BALANCE_RANGE.itemStatMult[0]), max: String(BALANCE_RANGE.itemStatMult[1]), step: '0.05', value: String(multDraft[k]),
        title: `ใช้อยู่: ×${current[k]} · ช่วง ${BALANCE_RANGE.itemStatMult[0]}–${BALANCE_RANGE.itemStatMult[1]}` });
      inp.className = 'bal-num';
      inp.classList.toggle('bal-changed', multDraft[k] !== current[k]);
      inp.addEventListener('input', () => {
        const n = Number(inp.value);
        const ok = inp.value !== '' && Number.isFinite(n) && n >= BALANCE_RANGE.itemStatMult[0] && n <= BALANCE_RANGE.itemStatMult[1];
        inp.classList.toggle('bal-bad', !ok);
        if (!ok) return;
        multDraft[k] = Math.round(n * 1000) / 1000;
        inp.classList.toggle('bal-changed', multDraft[k] !== current[k]);
      });
      return h('label', {}, `${STAT_LABEL[k]} ×`, inp);
    });
    const multPart = h('div', {},
      h('h3', {}, 'ตัวคูณค่าสเตตัสบนไอเทม'),
      h('div', { class: 'muted' }, 'คูณทุกบรรทัดของสเตตัสนั้น (หลัก ล็อก เสริม) ทุกเลเวล ทุก tier เช่น 0.75 = ลด 25% · กด "ทดลอง" ดูในตารางข้างล่างก่อน (ยังไม่มีผล) · "คอนเฟิร์ม" = คูณของทุกชิ้นในเซิร์ฟจริง' + (canConfirmMult ? '' : ' (คอนเฟิร์มได้เฉพาะ owner)')),
      h('div', { class: 'row bal-line' }, ...multBoxes),
      h('div', { class: 'row bal-line' },
        h('button', { onclick: () => {
          if (multPart.querySelector('input.bal-bad')) {
            multMsg.className = 'msg bad';
            multMsg.textContent = 'มีช่องตัวคูณที่ใส่ค่าไม่ถูกต้อง (กรอบแดง)';
            return;
          }
          multTrial = { ...multDraft };
          multMsg.className = 'msg';
          multMsg.textContent = 'กำลังทดลอง: ตารางข้างล่างแสดง เดิม → ใหม่ (ยังไม่มีผลในเกม)';
          drawPreview();
        } }, '🧪 ทดลอง'),
        h('button', { onclick: () => { multTrial = null; multDraft = savedMult(); multMsg.textContent = ''; drawPreview(); } }, 'ยกเลิกทดลอง'),
        canConfirmMult ? h('button', { class: 'primary', onclick: () => void confirmMult() }, '✔ คอนเฟิร์ม คูณทั้งเซิร์ฟ') : null,
      ),
      multMsg,
    );
    const base = ITEM_BASES.find((b) => b.id === pvBase)!;
    // Slot first, then that slot's kinds by level (owner 2026-11-26: the one long list was hard to use).
    // Picking a kind sets the item level to the kind's own (owner 2026-11-26); the box can still be changed after.
    const pickKind = (id: string) => { pvBase = id; pvLevel = ITEM_BASES.find((b) => b.id === id)!.minLevel; drawPreview(); };
    const ofSlot = (slot: SlotId) => ITEM_BASES.filter((b) => b.slot === slot).sort((x, y) => x.minLevel - y.minLevel);
    const pickSlot = h('select', { onchange: (e: Event) => { pickKind(ofSlot((e.target as HTMLSelectElement).value as SlotId)[0].id); } },
      ...(Object.keys(SLOT_LABEL) as SlotId[]).filter((sl) => ofSlot(sl).length).map((sl) =>
        h('option', { value: sl, selected: sl === base.slot }, SLOT_LABEL[sl])));
    const pickBase = h('select', { onchange: (e: Event) => { pickKind((e.target as HTMLSelectElement).value); } },
      ...ofSlot(base.slot).map((b) => h('option', { value: b.id, selected: b.id === pvBase }, `Lv.${b.minLevel}+ · ${baseName(b)}`)));
    const pickRarity = h('select', { onchange: (e: Event) => { pvRarity = (e.target as HTMLSelectElement).value as Rarity; drawPreview(); } },
      ...RARITIES.map((r) => h('option', { value: r, selected: r === pvRarity }, RARITY_LABEL[r])));
    const lv = h('input', { type: 'number', min: '1', max: String(MAX_LEVEL), step: '1', value: String(pvLevel) });
    lv.className = 'bal-num';
    lv.addEventListener('change', () => {
      const n = Math.round(Number(lv.value));
      if (Number.isFinite(n) && n >= 1 && n <= MAX_LEVEL) { pvLevel = n; drawPreview(); }
    });
    if (!c.tuning) {
      body.append(h('div', { class: 'msg bad' }, `แก้ค่าที่ผิดก่อนถึงจะดูตัวอย่างได้: ${c.error}`));
    } else {
      // Work the numbers out with the draft's tables (and the multipliers in use, then the ones being tried),
      // then put the saved ones back.
      const keep = currentBalanceTuning();
      const rows = itemRowKinds(pvBase) ?? [];
      const rangesWith = (mult: Record<StatKey, number>) => {
        applyBalance(withItemStatMult(withStatT1(c.tuning!, statT1Tuning(t1.draft())), nonOne(mult)));
        const ranges = rowRanges(pvBase, pvRarity, pvLevel, rows.map((r) => r.stat)) ?? [];
        return rows.map((row, i) => tierRanges(row.stat, pvLevel, ranges[i].lo, ranges[i].hi));
      };
      try {
        const oldT = rangesWith(current);
        const newT = multTrial ? rangesWith(multTrial) : oldT;
        const kindName = { main: 'หลัก', locked: 'ล็อก', extra: 'เสริม' } as const;
        const band = tierBandOf(pvLevel);
        const span = (x: { min: number; max: number }) => (x.min === x.max ? String(x.min) : `${x.min}–${x.max}`);
        const tr = rows.map((row, i) => {
          const ch = tierChances(row.stat, pvLevel);
          const bch = tierChances(row.stat, pvLevel, true);
          const moved = !!multTrial && multTrial[row.stat] !== current[row.stat];
          return h('tr', {},
            h('td', {}, STAT_LABEL[row.stat]),
            h('td', {}, kindName[row.kind]),
            ...newT[i].map((x, j) => h('td', { class: moved ? 'bal-out bal-changed' : 'bal-out', title: `โอกาส ${pct(ch[j])} · บอส ${pct(bch[j])}` },
              moved ? `${span(oldT[i][j])} → ${span(x)}` : span(x))),
            h('td', { class: 'muted' }, tierSourceName(mergeBalance(c.tuning!), row.stat, band) + (moved ? ` · ×${current[row.stat]} → ×${multTrial![row.stat]}` : current[row.stat] !== 1 ? ` · ×${current[row.stat]}` : '')),
          );
        });
        body.append(
          h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
            h('thead', {}, h('tr', {}, h('th', {}, 'สเตตัส'), h('th', {}, 'บรรทัด'),
              ...[1, 2, 3, 4, 5].map((n) => h('th', { class: 'bal-out' }, `T${n}`)), h('th', {}, 'ใช้ตาราง'))),
            h('tbody', {}, ...tr))),
        );
      } finally {
        applyBalance(keep);
      }
    }
    previewCard.replaceChildren(
      h('h2', {}, 'ตัวอย่างค่าจริงที่สุ่มได้'),
      h('div', { class: 'muted' }, 'คิดจากค่าที่กำลังแก้ (ยังไม่บันทึกก็เห็น) · ชี้ค้างที่ช่องเพื่อดูโอกาสของ tier นั้น (ปกติ/บอส) · บรรทัด "เสริม" = สเตตัสที่สุ่มจากความหายาก'),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ช่อง', pickSlot), h('label', {}, 'ชิ้น', pickBase), h('label', {}, 'ความหายาก', pickRarity), h('label', {}, 'เลเวลไอเทม', lv)),
      multPart,
      h('h3', {}, 'ตาราง'),
      h('div', { class: 'muted' }, `${baseName(base)} ${RARITY_LABEL[pvRarity]} Lv.${pvLevel} · ช่วงเลเวล ${TIER_BAND_NAME[TIER_BANDS[tierBandOf(pvLevel)]]}`),
      body,
    );
  };

  // ---------------------------------------------------------- VIP (monsters, boss rooms and the hub moved to mobBoss.ts, owner 2026-12-01)
  const vipCard = h('div', { class: 'card' });
  const uiCard = h('div', { class: 'card' });
  const auraBox = h('div');
  const drawVip = (): void => {
    vipCard.replaceChildren(
      h('h2', {}, 'VIP: โบนัส EXP/ดรอป และเทรด'),
      h('div', { class: 'muted' }, 'VIP ซื้อในแคชช็อป ผูกบัญชี · ซ้อนกับใบคูณ ×2 ได้ · เทรดไม่จำกัด · แพ็กวันและราคาตั้งในแท็บ ', h('a', { href: '#cashShop' }, 'แคชช็อป')),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${code.vipExpPct}% (ปัดลง)` }, 'โบนัส EXP %', numBox(() => draft.vipExpPct, (n) => { draft.vipExpPct = n; }, code.vipExpPct, ...BALANCE_RANGE.vipExpPct, 1, updateSummary)),
        h('label', { title: `ค่าในโค้ด: ${code.vipDropPct}%` }, 'โบนัสโอกาสดรอป %', numBox(() => draft.vipDropPct, (n) => { draft.vipDropPct = n; }, code.vipDropPct, ...BALANCE_RANGE.vipDropPct, 1, updateSummary)),
      ),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.buffTotal, onchange: (e: Event) => { draft.buffTotal = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ป้ายบัฟรวมบนจอ: "EXP +x%" / "ดรอป +x%" รวมใบคูณกับ VIP ชี้เมาส์เห็นแยกแหล่งและเวลาที่เหลือ (ปิด = ป้ายใบคูณ ×2 แบบเดิม ไม่โชว์ VIP)'),
      ),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${code.tradeDailyMax} (นับเฉพาะเทรดที่สำเร็จ ตัดวันเที่ยงคืนไทย)` }, 'เทรดต่อวันต่อบัญชี (ไม่ใช่ VIP)', numBox(() => draft.tradeDailyMax, (n) => { draft.tradeDailyMax = n; }, code.tradeDailyMax, ...BALANCE_RANGE.tradeDailyMax, 1, updateSummary)),
      ),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${code.vipTradeFree ? 'เปิด' : 'ปิด'}` },
          h('input', { type: 'checkbox', checked: draft.vipTradeFree, onchange: (e: Event) => { draft.vipTradeFree = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' VIP ชวนเทรดไม่นับโควตาอีกฝ่าย: VIP เป็นคนกดขอ = เทรดได้แม้อีกฝ่ายครบโควตาวันนี้ และเทรดนั้นไม่นับโควตาของอีกฝ่าย (ปิด = ทั้งสองฝ่ายต้องมีโควตาเหลือแบบเดิม)'),
      ),
    );
  };

  // ---------------------------------------------------------- save bar
  const summary = h('div', { class: 'muted' });
  /** The draft as the server would store it, or a Thai error. */
  // ---------------------------------------------------------- potions (owner 2026-11-17)
  // ---------------------------------------------------------- EXP needed to level, × per 10 levels
  const expCard = h('div', { class: 'card' });
  const drawExp = (): void => {
    const codeTune = expTuneOf(code);
    const fmt = (n: number) => n.toLocaleString();
    const rows = TIER_BANDS.map((id, i) => {
      const first = i * 10 + 1;
      const last = Math.min(MAX_LEVEL - 1, first + 9);
      const out = h('td', { class: 'bal-out' });
      const show = (): void => {
        const tune = expTuneOf(draft);
        const before = `${fmt(expToNext(first, codeTune))} … ${fmt(expToNext(last, codeTune))}`;
        const after = `${fmt(expToNext(first, tune))} … ${fmt(expToNext(last, tune))}`;
        out.textContent = before === after ? before : `${before} → ${after}`;
        out.classList.toggle('bal-changed', before !== after);
      };
      show();
      const box = numBox(() => draft.expMult[id] ?? 1, (n) => {
        if (n === 1) delete draft.expMult[id];
        else draft.expMult[id] = n;
      }, 1, ...BALANCE_RANGE.expMult, 0.05, () => { show(); updateSummary(); });
      return h('tr', {}, h('td', {}, TIER_BAND_NAME[id]), h('td', {}, box), out);
    });
    expCard.replaceChildren(
      h('h2', {}, `EXP ที่ต้องใช้อัปเลเวล (เพดาน Lv.${MAX_LEVEL})`),
      h('div', { class: 'muted' },
        `คูณ EXP ที่ต้องใช้อัปเลเวลตามสูตรในโค้ด แยกทีละ 10 เลเวล · ใส่ได้ ×${BALANCE_RANGE.expMult[0]}–×${BALANCE_RANGE.expMult[1]} (×2 = ต้องเก็บ EXP มากขึ้น 2 เท่า) · ` +
        'มีผลทันทีกับหลอด EXP ทุกคน (EXP ที่มีอยู่ไม่เปลี่ยน ลดตัวคูณจนเกินหลอด = เลเวลอัปตอนได้ EXP ครั้งถัดไป) · โทษตายเสีย 10% ของหลอดตามค่าใหม่'),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'ช่วงเลเวล'), h('th', {}, 'EXP ×'), h('th', { class: 'bal-out' }, 'EXP ต่อเลเวล (ต้นช่วง … ท้ายช่วง)'))),
        h('tbody', {}, ...rows))),
    );
  };

  const potionCard = h('div', { class: 'card' });
  const drawPotions = (): void => {
    const pb = draft.potions;
    const outs: (() => void)[] = [];
    const refresh = (): void => { outs.forEach((f) => f()); updateSummary(); };
    const rows = POTION_KINDS.flatMap((k) => POTION_SIZES.map((z) => {
      const v = pb[k][z];
      const cv = code.potions[k][z];
      const out = h('td', { class: 'bal-out' });
      outs.push(() => {
        const pct = z === PCT_SIZE;
        out.textContent = `${pct ? 'ไม่ขายในร้าน · ' : ''}ขายคืน ${Math.floor(v.price / 2).toLocaleString()} G` +
          (pct ? ` · ฟื้น ${v.amount}% ของ ${k.toUpperCase()} สูงสุด ไม่มีโบนัสนักดาบ` : k === 'hp' ? ` · นักดาบฟื้น ${Math.round((v.amount * (100 + pb.swordBonus)) / 100).toLocaleString()}` : '');
      });
      return h('tr', {},
        h('td', {}, potionName(k, z)),
        h('td', {}, numBox(() => v.amount, (n) => { v.amount = Math.round(n); }, cv.amount, (z === PCT_SIZE ? POTION_RANGE.pctAmount : POTION_RANGE.amount)[0], (z === PCT_SIZE ? POTION_RANGE.pctAmount : POTION_RANGE.amount)[1], 1, refresh), z === PCT_SIZE ? ' %' : ''),
        h('td', {}, numBox(() => v.price, (n) => { v.price = Math.round(n); }, cv.price, ...POTION_RANGE.price, 1, refresh)),
        out);
    }));
    potionCard.replaceChildren(
      h('h2', {}, 'ยา'),
      h('div', { class: 'muted' }, 'ฟื้นต่อขวด (HP/MP ตามชนิดยา) และราคาที่พ่อค้าขาย · ยาเทพฟื้นเป็น % ของ HP/MP สูงสุด ไม่ขายในร้าน (ราคาใช้คิดราคาขายคืนอย่างเดียว) · พ่อค้ารับซื้อคืนครึ่งราคา (ปัดลง) · มีผลทันทีกับร้าน tooltip การกินยา และการเรียงตามมูลค่า · ของที่อยู่ในกระเป๋าแล้วใช้ค่าใหม่'),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'ยา'), h('th', {}, 'ฟื้น'), h('th', {}, 'ราคา (G)'), h('th', { class: 'bal-out' }, 'ได้จริง'))),
        h('tbody', {}, ...rows))),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.pctInstant, onchange: (e: Event) => { draft.pctInstant = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' ยาเทพเติมทันที (ฟื้นทั้งก้อนตอนกิน โดนตีก็ไม่หยุด · ปิด = ค่อย ๆ เติมใน 3 วิ และหยุดเมื่อโดนตีเหมือนยาขนาดอื่น)')),
      h('div', { class: 'row bal-line' }, h('label', {}, 'นักดาบฟื้นจากยา HP เพิ่ม (%)', numBox(() => pb.swordBonus, (n) => { pb.swordBonus = n; }, code.potions.swordBonus, ...POTION_RANGE.swordBonus, 5, refresh))),
      h('div', { class: 'muted' }, 'ยาที่มอนดรอป (ทั้งมอนธรรมดาและบอส) ขนาดตามเลเวลของมอน: ต่ำกว่าเลเวลยากลาง = ยาเล็ก · 81 = ไม่ดรอปขนาดนั้น'),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ดรอปยากลางตั้งแต่ Lv', numBox(() => pb.dropM, (n) => { pb.dropM = Math.round(n); }, code.potions.dropM, ...POTION_RANGE.dropLevel, 1, refresh))),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ดรอปยาใหญ่ตั้งแต่ Lv', numBox(() => pb.dropL, (n) => { pb.dropL = Math.round(n); }, code.potions.dropL, ...POTION_RANGE.dropLevel, 1, refresh))),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ดรอปยาใหญ่พิเศษตั้งแต่ Lv', numBox(() => pb.dropXl, (n) => { pb.dropXl = Math.round(n); }, code.potions.dropXl, ...POTION_RANGE.dropLevel, 1, refresh))),
      h('div', { class: 'muted' }, 'ยาเทพ (HP หรือ MP อย่างละครึ่ง ขวดละ 1) ดรอปเพิ่มจากขนาดตามเลเวล · มอนธรรมดาที่ดรอปไอเทมได้ (ไม่รวมลูกน้องที่บอสเรียก) · บอสสุ่มทุกกุญแจ · ใบดรอป ×2 คูณด้วย · 0 = ไม่ดรอป'),
      h('div', { class: 'row bal-line' }, h('label', {}, 'โอกาสมอนธรรมดาดรอปยาเทพ (%)', numBox(() => pb.pctMob, (n) => { pb.pctMob = n; }, code.potions.pctMob, ...POTION_RANGE.pctChance, 0.1, refresh))),
      h('div', { class: 'row bal-line' }, h('label', {}, 'โอกาสบอสดรอปยาเทพ (%)', numBox(() => pb.pctBoss, (n) => { pb.pctBoss = n; }, code.potions.pctBoss, ...POTION_RANGE.pctChance, 1, refresh))),
    );
    outs.forEach((f) => f());
  };

  // ---------------------------------------------------------- blacksmith (forgeAuto: browser-side Auto enhance)
  const forgeCard = h('div', { class: 'card' });
  const drawForge = (): void => {
    const f = draft.forge;
    const cf = code.forge;
    const outs: (() => void)[] = [];
    const refresh = (): void => { outs.forEach((fn) => fn()); updateSummary(); };
    const COST_LEVELS = [1, 40, 80];
    const cost = (lv: number, t: number) => Math.round((f.costBase + lv * f.costPerLevel) * f.costMult[t]);
    const rows: HTMLTableRowElement[] = [];
    for (let t = 1; t <= PLUS_CAP; t++) {
      const out = h('td', { class: 'bal-out' });
      outs.push(() => {
        let sum = 0;
        for (let i = 1; i <= t; i++) sum += f.bonusStep[i];
        const notes = [
          `โบนัสรวม +${Math.round(sum * 1000) / 1000}%`,
          `ราคา ${COST_LEVELS.map((lv) => `Lv${lv} ${cost(lv, t).toLocaleString()}`).join(' / ')} G`,
          t > f.maxPlus ? 'เกินเพดาน (ตีไม่ได้)' : '',
          t >= f.dropFrom ? 'ล้ม = ระดับ −1' : '',
          t >= f.stoneFrom && f.stonesPerTry > 0 ? `หิน ${f.stonesPerTry}` : '',
          t >= f.hiddenFrom ? 'ผู้เล่นเห็น ??' : '',
        ].filter(Boolean);
        out.textContent = notes.join(' · ');
      });
      rows.push(h('tr', {},
        h('td', {}, `+${t}`),
        h('td', {}, numBox(() => f.rate[t], (n) => { f.rate[t] = Math.round(n * 100) / 100; }, cf.rate[t], ...FORGE_RANGE.rate, 0.5, refresh)),
        h('td', {}, numBox(() => f.costMult[t], (n) => { f.costMult[t] = n; }, cf.costMult[t], ...FORGE_RANGE.costMult, 1, refresh)),
        h('td', {}, numBox(() => f.bonusStep[t], (n) => { f.bonusStep[t] = n; }, cf.bonusStep[t], ...FORGE_RANGE.bonusStep, 1, refresh)),
        out));
    }
    type FNum = 'costBase' | 'costPerLevel' | 'pity' | 'dropFrom' | 'stoneFrom' | 'stonesPerTry' | 'announceFrom' | 'bannerFrom' | 'maxPlus' | 'cd' | 'orbMin' | 'sellPerPlus' | 'hiddenFrom';
    const num = (k: FNum, label: string, range: readonly [number, number], step: number, whole: boolean) =>
      h('label', {}, label, numBox(() => f[k], (n) => { f[k] = whole ? Math.round(n) : n; }, cf[k], range[0], range[1], step, refresh));
    const never = `${PLUS_NEVER} = ไม่มี`;
    const aura = f.aura.map((_, i) => numBox(() => f.aura[i], (n) => {
      f.aura[i] = Math.round(n);
    }, cf.aura[i], ...FORGE_RANGE.from, 1, refresh));
    const auraNote = h('span', { class: 'muted' });
    outs.push(() => {
      const ok = f.aura.every((n, i) => i === 0 || n >= f.aura[i - 1]);
      auraNote.textContent = ok ? '' : ' ⚠ ต้องเรียงจากน้อยไปมาก (server จะไม่รับ)';
    });
    forgeCard.replaceChildren(
      h('h2', {}, 'ตีบวก'),
      h('div', { class: 'muted' },
        'โอกาส ราคา โบนัส และกติกาตีบวกทั้งหมด (เจ้าของ 2026-11-20) · มีผลทันทีทั้ง server และหน้าต่างช่างตีเหล็ก · ' +
        `ราคา = (ราคาพื้นฐาน + เลเวลไอเทม × ราคาเพิ่มต่อเลเวล) × ตัวคูณของระดับเป้าหมาย · ล้มแต่ละครั้งได้ pity เพิ่มจนกว่าจะสำเร็จ · ` +
        `ระดับ "เริ่ม…" ใส่ ${never} · ลดเพดานแล้ว ของที่ตีเกินไปแล้วคงระดับ/โบนัส/ลูกแก้วเดิม แค่ตีต่อไม่ได้ (เพดานสูงสุด +${PLUS_CAP}) · ` +
        'แก้โบนัส % = ค่าสเตตัสของของที่ตีแล้วทุกชิ้นเปลี่ยนทันที'),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'ระดับเป้าหมาย'), h('th', {}, 'โอกาสสำเร็จ %'), h('th', {}, 'ตัวคูณราคา'), h('th', {}, 'โบนัส % ที่ได้เพิ่ม'), h('th', { class: 'bal-out' }, 'ได้จริง'))),
        h('tbody', {}, ...rows))),
      h('div', { class: 'row bal-line' },
        num('costBase', 'ราคาพื้นฐาน (G) ', FORGE_RANGE.costBase, 1, true),
        num('costPerLevel', 'ราคาเพิ่มต่อเลเวลไอเทม (G) ', FORGE_RANGE.costPerLevel, 1, false),
        num('pity', 'pity ต่อครั้งที่ล้ม (%) ', FORGE_RANGE.pity, 0.5, false),
        num('maxPlus', 'ระดับสูงสุด (+) ', FORGE_RANGE.maxPlus, 1, true),
        num('cd', 'คูลดาวน์ช่างตีเหล็ก (วิ, ตีบวก+สุ่ม) ', FORGE_RANGE.cd, 0.1, false)),
      h('div', { class: 'row bal-line' },
        num('dropFrom', 'ระดับเริ่มตกเมื่อล้ม (+) ', FORGE_RANGE.from, 1, true),
        num('stoneFrom', 'ระดับเริ่มใช้หินตีบวก (+) ', FORGE_RANGE.from, 1, true),
        num('stonesPerTry', 'หินตีบวกต่อครั้ง ', FORGE_RANGE.stonesPerTry, 1, true),
        num('announceFrom', 'ระดับเริ่มประกาศทั้งเซิร์ฟ (+) ', FORGE_RANGE.from, 1, true),
        num('bannerFrom', 'ระดับเริ่มป้ายประกาศกลางจอ (+) ', FORGE_RANGE.from, 1, true),
        num('hiddenFrom', 'ระดับเริ่มซ่อนโอกาสเป็น ?? (+) ', FORGE_RANGE.from, 1, true)),
      h('div', { class: 'row bal-line' },
        num('orbMin', 'ระดับเริ่มมีลูกแก้ว (+) ', FORGE_RANGE.from, 1, true),
        h('label', {}, 'ออร่าขั้น 1–4 เริ่มที่ (+) ', ...aura, auraNote),
        num('sellPerPlus', 'ราคาขายให้พ่อค้าเพิ่มต่อระดับ (%) ', FORGE_RANGE.sellPerPlus, 5, false)),
      h('h3', {}, 'ตีบวก Auto'),
      h('div', { class: 'muted' },
        'ตีบวก Auto: ปุ่มในหน้าต่างช่างตีเหล็ก (เมนูตีบวก) เลือกระดับเป้าหมายแล้วตีให้เองทีละครั้ง เร็วเท่ากดเอง (รอหลอดคูลดาวน์ + แสดงผลทุกครั้ง) · ' +
        'หยุดเมื่อถึงเป้า / ทองหรือหินไม่พอ / หินกันระดับลดหมด (ถ้าติ๊กไว้) / กดหยุด / ปิดหน้าต่าง เดินห่าง เปลี่ยนของ ตาย เปลี่ยนแมพ หลุด · ' +
        'server ตรวจทอง/หิน/คูลดาวน์ทุกครั้งเหมือนกดเอง (โอกาสและราคาไม่เปลี่ยน) · ปิด = ซ่อนปุ่ม และ Auto ที่กำลังตีอยู่หยุดทันที'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.forgeAuto, onchange: (e: Event) => { draft.forgeAuto = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เปิดใช้ตีบวก Auto'),
      ),
      auraBox,
    );
    outs.forEach((fn) => fn());
  };

  // ---------------------------------------------------------- stat lock stone (lockTuning.ts, owner 2026-12-02)
  const lockCard = h('div', { class: 'card' });
  const drawLock = (): void => {
    const c = draft.lock;
    const cc = code.lock;
    const outs: (() => void)[] = [];
    const refresh = (): void => { outs.forEach((fn) => fn()); updateSummary(); };
    const flag = (k: 'on' | 'stat' | 'values' | 'main', label: string) =>
      h('label', { title: `ค่าในโค้ด: ${cc[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: c[k], onchange: (e: Event) => { c[k] = (e.target as HTMLInputElement).checked; refresh(); } }),
        ` ${label}`);
    // Example prices: a legendary Lv40 / Lv80 "สุ่มสเตตัส" (plain price (15 + iLv × 6) × 6 × 5).
    const plain = (lv: number) => Math.round((15 + lv * 6) * 6 * 5);
    const rows: HTMLTableRowElement[] = [];
    for (let n = 1; n <= LOCK_ROWS; n++) {
      const out = h('td', { class: 'bal-out' });
      outs.push(() => {
        const g = c.gold[n - 1];
        out.textContent = (n > c.maxLock ? 'เกินที่ล็อกได้ (ไม่ใช้) · ' : '') +
          `สุ่มสเตตัส ตำนาน Lv40 ${Math.round(plain(40) * g).toLocaleString()} G / Lv80 ${Math.round(plain(80) * g).toLocaleString()} G`;
      });
      rows.push(h('tr', {},
        h('td', {}, `${n} แถว`),
        h('td', {}, numBox(() => c.stones[n - 1], (v) => { c.stones[n - 1] = Math.round(v); }, cc.stones[n - 1], ...LOCK_RANGE.stones, 1, refresh)),
        h('td', {}, numBox(() => c.gold[n - 1], (v) => { c.gold[n - 1] = Math.round(v * 100) / 100; }, cc.gold[n - 1], ...LOCK_RANGE.gold, 0.5, refresh)),
        out));
    }
    lockCard.replaceChildren(
      h('h2', {}, 'หินกันเปลี่ยนสเตตัส'),
      h('div', { class: 'muted' },
        'ช่างตีเหล็ก เมนูสุ่มสเตตัส / สุ่มค่าตัวเลข: ติ๊ก 🔒 หน้าแถวที่ไม่อยากให้เปลี่ยน (เจ้าของ 2026-12-02) · ' +
        'สุ่มสเตตัส ล็อกได้เฉพาะแถวค่าเสริม (ของธรรมดาที่ไม่มีค่าเสริม ล็อกค่าหลักได้ เพราะเมนูนี้สุ่มค่าหลักแทน) · สุ่มค่าตัวเลข ล็อกได้ทุกแถว (แถวที่ล็อกคงค่า+เทียร์เดิม) · ' +
        'ต้องเหลือแถวที่สุ่มได้อย่างน้อย 1 แถวเสมอ · ต่อการสุ่ม 1 ครั้ง ใช้หินตามตาราง + ทองปกติ × ตัวคูณ (ยังใช้หินสุ่ม 1 ก้อนเหมือนเดิม) · ' +
        'ไม่ติ๊ก = สุ่มแบบเดิม · ปิด = ไม่มีช่องติ๊ก และ server ไม่รับการล็อก · ดรอปเฉพาะบอส ต่อกุญแจ (ใบคูณดรอป ×2 มีผล) · ราคาในแคชช็อปตั้งที่แท็บแคชช็อป'),
      h('div', { class: 'row bal-line' },
        flag('on', 'เปิดระบบหินกันเปลี่ยนสเตตัส'),
        flag('stat', 'ใช้กับสุ่มสเตตัส'),
        flag('values', 'ใช้กับสุ่มค่าตัวเลข'),
        flag('main', 'ใช้กับสุ่มค่าหลัก')),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'ล็อกได้สูงสุด (แถว) ', numBox(() => c.maxLock, (v) => { c.maxLock = Math.round(v); }, cc.maxLock, ...LOCK_RANGE.maxLock, 1, refresh)),
        h('label', {}, 'โอกาสบอสดรอป ต่อกุญแจ (%) ', numBox(() => c.bossPct, (v) => { c.bossPct = v; }, cc.bossPct, ...LOCK_RANGE.bossPct, 0.5, refresh))),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'ล็อก'), h('th', {}, 'หินกันเปลี่ยนสเตตัส (ก้อน)'), h('th', {}, 'ตัวคูณทอง ×'), h('th', { class: 'bal-out' }, 'ตัวอย่างค่าบริการ'))),
        h('tbody', {}, ...rows))),
    );
    outs.forEach((fn) => fn());
  };

  // ---------------------------------------------------------- "สุ่มค่าหลัก" (mainRerollTuning.ts, owner 2026-12-05)
  const mainRerollCard = h('div', { class: 'card' });
  const drawMainReroll = (): void => {
    const c = draft.mainReroll;
    const cc = code.mainReroll;
    const outs: (() => void)[] = [];
    const refresh = (): void => { outs.forEach((fn) => fn()); updateSummary(); };
    const w = (k: StatKey): number => c.weight[k] ?? 1;
    const chanceOut = new Map<StatKey, HTMLElement>();
    outs.push(() => {
      const t = STAT_KEYS.reduce((a, k) => a + Math.max(0, w(k)), 0);
      for (const k of STAT_KEYS) chanceOut.get(k)!.textContent = t > 0 ? pct(Math.max(0, w(k)) / t) : pct(1 / STAT_KEYS.length);
    });
    const boxes = STAT_KEYS.map((k) => {
      const out = h('span', { class: 'muted' });
      chanceOut.set(k, out);
      return h('label', {}, STAT_LABEL[k], numBox(() => w(k), (n) => { c.weight[k] = n; }, cc.weight[k] ?? 1, ...MAIN_REROLL_RANGE.weight, 0.1, refresh), out);
    });
    // Example prices: a legendary Lv40 / Lv80 item ((15 + iLv × 6) × multiplier × 5).
    const price = h('span', { class: 'muted' });
    outs.push(() => {
      const at = (lv: number) => Math.round((15 + lv * 6) * c.gold * 5).toLocaleString();
      price.textContent = `ตัวอย่าง ตำนาน Lv40 ${at(40)} G / Lv80 ${at(80)} G (ไม่ล็อก)`;
    });
    mainRerollCard.replaceChildren(
      h('h2', {}, 'สุ่มค่าหลัก (ช่างตีเหล็ก)'),
      h('div', { class: 'muted' },
        'เมนูที่ 4 ของช่างตีเหล็ก (เจ้าของ 2026-12-05): สุ่มค่าหลัก 1 แถวที่ไม่ล็อก (รวมแถวคริประจำอาวุธ) ให้เป็นสเตตัสใหม่ พร้อม tier และค่าใหม่ · ค่าเสริมไม่เปลี่ยน · ' +
        'ได้สเตตัสเดิม/ซ้ำค่าหลักแถวอื่น/ซ้ำค่าเสริมได้ · ตัวเลขตามตาราง T1 ค่าหลักของช่องนั้น ถ้าช่องไม่มีสเตตัสนั้นใช้แถวค่าเสริม · ' +
        'ใช้ทองปกติ × ตัวคูณ × ความหายาก + หินสุ่มค่าหลัก 1 ก้อน · หินกันเปลี่ยนสเตตัสใช้ได้ (สวิตช์ในการ์ด "หินกันเปลี่ยนสเตตัส") · ' +
        'ปิด = ไม่มีเมนู server ไม่รับ บอสไม่ดรอปหิน · ราคาหินในแคชช็อปตั้งที่แท็บแคชช็อป'),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${cc.on ? 'เปิด' : 'ปิด'}` },
          h('input', { type: 'checkbox', checked: c.on, onchange: (e: Event) => { c.on = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' เปิดเมนูสุ่มค่าหลัก')),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'ตัวคูณทอง × ', numBox(() => c.gold, (v) => { c.gold = Math.round(v * 100) / 100; }, cc.gold, ...MAIN_REROLL_RANGE.gold, 0.5, refresh)),
        price,
        h('label', {}, 'โอกาสบอสดรอปหินสุ่มค่าหลัก ต่อกุญแจ (%) ', numBox(() => c.bossPct, (v) => { c.bossPct = v; }, cc.bossPct, ...MAIN_REROLL_RANGE.bossPct, 0.5, refresh))),
      h('div', { class: 'muted' }, 'น้ำหนักสุ่มสเตตัสใหม่ (แยกจากค่าเสริม, ค่าในโค้ด 1 ทุกตัว, 0 = ไม่ออก) · % ข้างช่อง = โอกาสได้สเตตัสนั้น'),
      h('div', { class: 'row bal-line' }, ...boxes),
    );
    outs.forEach((fn) => fn());
  };

  // ---------------------------------------------------------- item sets (src/shared/data/sets.ts)
  const setCard = h('div', { class: 'card' });
  const drawSets = (): void => {
    const sc = draft.sets;
    const rows = SET_IDS.map((id) => h('tr', {},
      h('td', {}, SET_NAME[id]),
      ...CODE_SET_STEPS.map((_, i) => h('td', {}, numBox(() => sc.steps[id][i], (n) => { sc.steps[id][i] = n; }, code.sets.steps[id][i], 1, SET_MAX_PIECES, 1, updateSummary)))));
    setCard.replaceChildren(
      h('h2', {}, 'เซ็ตไอเทม'),
      h('div', { class: 'muted' },
        `ชิ้นเซ็ตนับทุกช่องที่ใส่ (แหวน 2 วงนับ 2 ชิ้น) สูงสุด ${SET_MAX_PIECES} ชิ้น · หน้ารายละเอียดไอเทมแสดง "ชื่อเซ็ต (ใส่อยู่/${SET_MAX_PIECES})" และขั้นโบนัส · ` +
        'โบนัสสะสม: ถึงขั้นไหนได้โบนัสของขั้นนั้นบวกขั้นก่อนหน้า (6 ชิ้น = ขั้น 1 + ขั้น 2) · ได้ตามเลขที่ตั้งตรง ๆ ไม่คูณตัวคูณอาชีพ · ' +
        'ค่าในโค้ดเป็น 0 ทุกช่อง · บันทึกแล้วคนที่ออนไลน์ได้ค่าใหม่ทันที · ปิด = ไม่แสดงเซ็ตบนไอเทม และไม่คิดโบนัส'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: sc.on, onchange: (e: Event) => { sc.on = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เปิดระบบเซ็ตไอเทม'),
      ),
      h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'เซ็ต'), ...CODE_SET_STEPS.map((_, i) => h('th', {}, `ขั้น ${i + 1} (ชิ้น)`)))),
        h('tbody', {}, ...rows)),
      h('div', { class: 'muted' }, `แต่ละขั้นต้องมากกว่าขั้นก่อน (1–${SET_MAX_PIECES}) · ค่าในโค้ด ${CODE_SET_STEPS.join(' / ')}`),
      h('h3', {}, 'โบนัสต่อขั้น'),
      ...SET_IDS.map((id) => h('details', { class: 'bal-line' },
        h('summary', {}, `${SET_NAME[id]} (${setPieceKinds(id).length} ชนิด, Lv${Math.min(...setPieceKinds(id).map((b) => b.minLevel))})`),
        h('table', { class: 'bal-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'สเตตัส'), ...CODE_SET_STEPS.map((_, i) => h('th', {}, `ขั้น ${i + 1}`)))),
          h('tbody', {}, ...STAT_KEYS.map((k) => h('tr', {},
            h('td', {}, STAT_LABEL[k]),
            ...CODE_SET_STEPS.map((_, i) => h('td', {}, numBox(() => sc.bonus[id][i][k] ?? 0, (n) => {
              if (n) sc.bonus[id][i][k] = n;
              else delete sc.bonus[id][i][k];
            }, 0, 0, SET_BONUS_MAX, statStep(k), updateSummary))))))))),
    );
  };

  // ---------------------------------------------------------- floor gates (src/shared/floors.ts, plan 4.2)
  const floorCard = h('div', { class: 'card' });
  const drawFloor = (): void => {
    const box = (key: 'floorGateOpen' | 'floorGateQuest', label: string): HTMLElement =>
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft[key], onchange: (e: Event) => { draft[key] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ` ${label}`));
    const fg = draft.floorGate;
    const cg = code.floorGate;
    floorCard.replaceChildren(
      h('h2', {}, 'ทางขึ้นชั้น 2'),
      h('div', { class: 'muted' },
        'ขึ้นชั้น 2 ครั้งแรกผ่านปุ่ม "ภารกิจ: ทางสู่ทะเลเมฆ" ในหน้าคุย The Seeker ในเมืองศูนย์กลางมิติ = ส่งเควส เปิดทาง + รางวัลทางจดหมาย (ผูกตัว ครั้งเดียวต่อตัวละคร Guest ส่งไม่ได้) แล้วพาไปท่าเรือมิติ · หลังจากนั้นเดินทางผ่านประตูวาร์ปกลางเมือง (การ์ด "ประตูวาร์ป") อย่างเดียว · ' +
        'ปิด "เปิดทาง" = ไม่มีใครขึ้นได้ แม้ทำเควสแล้ว (เข้าเกมใหม่ไปเกิดที่เมืองชั้น 1) · ' +
        'ปิด "ต้องทำเควส" = ถึงเลเวลขั้นต่ำก็ขึ้นได้เลย ไม่ต้องปราบบอส ไม่ได้รางวัล · ตัวที่อยู่ชั้น 2 อยู่แล้วไม่ถูกย้ายออก'),
      box('floorGateOpen', 'เปิดทางขึ้นชั้น 2'),
      box('floorGateQuest', 'ต้องทำเควสก่อนขึ้น'),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'เลเวลขั้นต่ำ ', numBox(() => fg.minLevel, (n) => { fg.minLevel = n; }, cg.minLevel, FLOOR_GATE_LEVEL_MIN, FLOOR_GATE_LEVEL_MAX, 1, () => updateSummary())),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cg.minLevel}`)),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${cg.needBoss ? 'เปิด' : 'ปิด'}` },
          h('input', { type: 'checkbox', checked: fg.needBoss, onchange: (e: Event) => { fg.needBoss = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ต้องเคยปราบหัวใจภูเขาไฟ')),
      floorRewardBox(),
    );
  };

  // ---------------------------------------------------------- the warp gate in each floor's town (src/shared/warpGate.ts)
  const warpCard = h('div', { class: 'card' });
  const drawWarp = (): void => {
    const w = draft.warpGate;
    const floors = Object.keys(FLOOR_HUBS).map(Number).sort((a, b) => a - b);
    warpCard.replaceChildren(
      h('h2', {}, 'ประตูวาร์ป'),
      h('div', { class: 'muted' },
        'ประตูวาร์ปกลางเมืองของแต่ละชั้น (แทนน้ำพุเดิม ไม่ฟื้น HP/MP แล้ว) กดที่ประตู = หน้าต่างเลือกชั้น ชั้นที่ยังไปไม่ได้ขึ้นเทาพร้อมเหตุผล · ' +
        'เงื่อนไขชั้น 2 ใช้ค่าในการ์ด "ทางขึ้นชั้น 2" (ครั้งแรกต้องคุยกับ The Seeker) · ไม่เสียทอง · ชั้นใหม่ที่เพิ่มในเกมขึ้นในรายการเอง เว้นแต่ติ๊กซ่อนไว้'),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ${code.warpGate.on ? 'เปิด' : 'ปิด'}` },
          h('input', { type: 'checkbox', checked: w.on, onchange: (e: Event) => { w.on = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เปิดประตูวาร์ป (ปิด = หน้าต่างบอกว่าปิดอยู่ ผู้ที่ยังไม่เคยรับเควสที่ The Seeker ก็ยังรับได้)')),
      h('div', { class: 'muted' }, 'ชั้นที่แสดงในหน้าต่าง (ค่าในโค้ด: ทุกชั้น)'),
      ...floors.map((f) => h('div', { class: 'row bal-line' },
        h('label', {},
          h('input', { type: 'checkbox', checked: !w.hide.includes(f), onchange: (e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            w.hide = on ? w.hide.filter((x) => x !== f) : [...w.hide, f].sort((a, b) => a - b);
            updateSummary();
          } }),
          ` ชั้น ${f} — ${ZONES[FLOOR_HUBS[f]]?.nameTh ?? FLOOR_HUBS[f]}`))),
    );
  };

  // ---------------------------------------------------------- gear quests (src/shared/gearTuning.ts)
  const gearCard = h('div', { class: 'card' });
  const drawGear = (): void => {
    const gc = draft.gear;
    const cc = code.gear;
    const floorRows = gearFloors().map((f) => {
      const row = gc.floors[f];
      const cr = cc.floors[f];
      return h('div', { class: 'bal-line' },
        h('h3', {}, f === 1 ? 'ชั้น 1 (The Seeker ในเมืองศูนย์กลางมิติ)' : `ชั้น ${f}` + (f === 2 ? ' (นักเดินเรือแห่งมิติในท่าเรือมิติ)' : '')),
        h('div', { class: 'row bal-line' },
          h('label', { title: `ค่าในโค้ด: ${cr.on ? 'เปิด' : 'ปิด'}` },
            h('input', { type: 'checkbox', checked: row.on, onchange: (e: Event) => { row.on = (e.target as HTMLInputElement).checked; updateSummary(); } }),
            ' เปิดเควสอุปกรณ์ชั้นนี้')),
        h('div', { class: 'row bal-line' },
          h('label', {}, 'ล่ามอนต่อเควส ', numBox(() => row.kills, (n) => { row.kills = n; }, cr.kills, GEAR_KILLS_MIN, GEAR_KILLS_MAX, 1, () => updateSummary())),
          h('span', { class: 'muted' }, ` ตัว · ค่าในโค้ด ${cr.kills}`)),
        ...gearMaps().filter((m) => (m.floor ?? 1) === f).map((m) => h('div', { class: 'row bal-line' },
          h('label', {}, `เกรดของ ${m.nameTh} (Lv${m.levels[0]}) `,
            h('select', { onchange: (e: Event) => { gc.rarity[m.id] = (e.target as HTMLSelectElement).value as Rarity; updateSummary(); } },
              ...RARITIES.map((r) => h('option', { value: r, selected: r === gc.rarity[m.id] }, RARITY_LABEL[r])))),
          h('span', { class: 'muted' }, ` ค่าในโค้ด ${RARITY_LABEL[cc.rarity[m.id]]}`))));
    });
    gearCard.replaceChildren(
      h('h2', {}, 'เควสอุปกรณ์'),
      h('div', { class: 'muted' },
        'แต่ละแมพฟาร์มมี 3 เควสต่อกัน อาวุธ → ชุดเกราะ → เครื่องประดับ รับได้ตั้งแต่เลเวลแรกของแมพ ล่ามอนของแมพนั้นครบแล้วได้ของครบ 9 ช่อง (ตามอาชีพ+เลเวล ไม่ผูกตัว) · ' +
        'ชั้น 1 รับจาก The Seeker ชั้น 2 รับจากนักเดินเรือแห่งมิติในท่าเรือ (ของชั้น 2 เป็นชิ้นเซ็ตของแมพนั้น) · ' +
        'ปิดชั้นไหน = ชั้นนั้นไม่มีเควสให้รับ/ส่ง และไม่นับตัวที่ล่า แต่ความคืบหน้าที่เซฟไว้ไม่หาย · ลดจำนวนล่าแล้วคนที่ล่าเกินแล้วส่งได้ทันที'),
      ...floorRows,
    );
  };

  // ---------------------------------------------------------- bag tabs + buying slots (src/shared/bagTabs.ts)
  const bagCard = h('div', { class: 'card' });
  const drawBag = (): void => {
    const b = draft.bagExpand;
    const cb = code.bagExpand;
    const out = h('div', { class: 'muted' });
    const refresh = (): void => {
      // The price of each buy from 30 slots up to the top, as players would see it.
      const rows: string[] = [];
      for (let n = BAG_TAB_START, k = 0; n < b.max && k < 30; n += b.step, k++) {
        const add = Math.min(b.step, b.max - n);
        rows.push(`${n}→${n + add}: ${Math.round(b.goldBase * b.goldGrow ** k).toLocaleString()} G / ${Math.round(b.crystalBase * b.crystalGrow ** k).toLocaleString()} คริสตัล`);
      }
      out.textContent = rows.length ? `ราคาแต่ละครั้ง (ต่อแท็บ): ${rows.join(' · ')}` : 'ขยายไม่ได้ (สูงสุดไม่เกิน 30)';
      updateSummary();
    };
    const flag = (k: 'on' | 'gold' | 'crystal') =>
      h('label', { title: `ค่าในโค้ด: ${cb[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: b[k], onchange: (e: Event) => { b[k] = (e.target as HTMLInputElement).checked; refresh(); } }),
        ` ${BAG_EXPAND_FLAG_NAME[k]}`);
    const num = (k: keyof typeof BAG_EXPAND_NUMS, step: number) =>
      h('label', {}, `${BAG_EXPAND_NUMS[k].name} `, numBox(() => b[k], (n) => { b[k] = BAG_EXPAND_NUMS[k].dp ? n : Math.round(n); }, cb[k], ...BAG_EXPAND_NUMS[k].range, step, refresh));
    bagCard.replaceChildren(
      h('h2', {}, 'กระเป๋า ร้านค้า แชท'),
      h('h3', {}, 'กระเป๋าและขยายช่อง'),
      h('div', { class: 'muted' }, 'จำนวนซ้อนต่อช่อง (เจ้าของ 2026-11-29): ยา หิน กุญแจ ขนนก ม้วน ใบคูณ โทรโข่ง การ์ด ลูกแก้ว ในกระเป๋าและคลัง รวมปุ่มลัดซื้อเต็มช่องที่พ่อค้า · กล่องปริศนาคง 100 · ลดค่าลง = กองที่เกินอยู่แล้วไม่ถูกตัด แค่เติมเพิ่มไม่ได้ · กองที่แยกอยู่หลังเพิ่มค่า ผู้เล่นกดปุ่มเรียงเพื่อรวม · มีผลทันที'),
      h('div', { class: 'row bal-line' },
        h('label', {}, 'จำนวนซ้อนต่อช่อง ', numBox(() => draft.useStack, (n) => { draft.useStack = Math.round(n); }, code.useStack, ...BALANCE_RANGE.useStack, 1, updateSummary))),
      h('div', { class: 'muted' }, 'กระเป๋ามี 2 แท็บ (เจ้าของ 2026-11-23): "กระเป๋า" ของสวมใส่ 30 ช่อง · "ประเภทใช้งาน" ยา หิน กุญแจ ขนนก ม้วน ใบคูณ โทรโข่ง กล่องปริศนา ลูกแก้ว 30 ช่อง · แท็บเต็ม = เก็บ/ซื้อ/รับไม่ได้'),
      h('div', { class: 'muted' }, 'ขยายช่อง: ปิด = ผู้เล่นไม่เห็นปุ่มและ server ไม่รับ · เปิด = ปุ่มใต้ช่องกระเป๋า ขยายทีละแท็บ ต่อตัวละคร · ครั้งที่ k (เริ่ม 0) ราคา = ราคาครั้งแรก × ตัวคูณ^k · คริสตัลหักใน transaction เดียวกับการเซฟ · Guest จ่ายคริสตัลไม่ได้'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('gold'), flag('crystal')),
      h('div', { class: 'row bal-line' }, num('step', 1), num('max', 10)),
      h('div', { class: 'row bal-line' }, num('goldBase', 1000), num('goldGrow', 0.1)),
      h('div', { class: 'row bal-line' }, num('crystalBase', 10), num('crystalGrow', 0.1)),
      out,
      // The "what you got" window, one switch per place (owner 2026-12-01, claimWinTuning.ts).
      h('h3', {}, 'หน้าต่างสรุปของที่ได้'),
      h('div', { class: 'row bal-line' }, ...CLAIM_PLACES.map((k) => h('label', { title: `ค่าในโค้ด: ${code.claimWin[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: draft.claimWin[k], onchange: (e: Event) => { draft.claimWin[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${CLAIM_PLACE_NAME[k]}`))),
      h('div', { class: 'muted' }, 'เปิด = หลังกดรับจดหมาย (รวม "รับทั้งหมด") รับของจากกล่องรับของตลาด หรือเปิดกล่องปริศนา และตอนหีบคะแนนเควสรายสัปดาห์ส่งรางวัลเอง จะเด้งหน้าต่างบอกว่าได้อะไร ผู้เล่นกดปิดเอง · ปิด = ไม่เด้ง มีแค่ข้อความแบบเดิม'),
      // The crystal market (owner 2026-12-01, docs/systems/crystal-economy.md).
      h('h3', {}, 'ตลาดคริสตัล'),
      h('div', { class: 'muted' }, 'กระดานซื้อขายคริสตัลมิติ "ขายได้" (จากเติมเงิน) กับทอง ที่พ่อค้าคริสตัล ราคามาจากผู้เล่นล้วนๆ · ปิด = ดูกระดานได้แต่ส่งคำสั่งใหม่ไม่ได้ (ยกเลิกและรับทองยังได้) · ภาษีทองหักจากผู้ขายและหายจากเกม · ช่วงราคากันตั้งราคาบ้าๆ เพื่อโอนทองให้ตัวสำรอง · เปลี่ยนช่วงราคา คำสั่งเดิมยังอยู่ · คริสตัลผูกบัญชี (โค้ดแลกของ, กิจกรรม) ขายไม่ได้'),
      h('div', { class: 'row bal-line' }, ...CMK_FLAGS.map((k) => h('label', { title: `ค่าในโค้ด: ${code.crystalMarket[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: draft.crystalMarket[k], onchange: (e: Event) => { draft.crystalMarket[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${CMK_NAME[k]}`))),
      h('div', { class: 'row bal-line' }, ...(Object.keys(CMK_RANGE) as (keyof typeof CMK_RANGE)[]).map((k) =>
        h('label', {}, `${CMK_NAME[k]} `, numBox(() => draft.crystalMarket[k], (n) => { draft.crystalMarket[k] = Math.round(n); }, code.crystalMarket[k], ...CMK_RANGE[k], 1, updateSummary)))),
      // Shop and chat switches (owner 2026-11-24: moved here from the Auto Play card, same save as before).
      h('h3', {}, 'ร้านพ่อค้าและแชท'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.shopNoEquip, onchange: (e: Event) => { draft.shopNoEquip = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ห้ามถอด/สวมขณะเปิดร้านพ่อค้า'),
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.confirmKeys, onchange: (e: Event) => { draft.confirmKeys = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' Enter/Esc ในหน้าต่างยืนยัน'),
        h('label', { title: 'จอสัมผัส/จอเตี้ย: หน้าจอ "คุณพ่ายแพ้" แผนที่ใหญ่ เมนู วิธีเล่น ปาร์ตี้ เพื่อน จดหมาย พอดีจอเตี้ย (ปุ่มไม่ตกขอบ) + แผงเควสซ้ายบนเริ่มแบบยุบและเล็กลง · ปิด = แบบเดิม · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.touchFit, onchange: (e: Event) => { draft.touchFit = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' จอสัมผัสพอดีจอ (หน้าจอตาย/แผนที่/เมนู/หน้าต่าง/แผงเควส)'),
        h('label', { title: 'จอสัมผัส: ปุ่ม 💬 เล็กมุมซ้ายล่างของกล่องข้อความ แตะ = เปิดช่องพิมพ์+คีย์บอร์ด ระหว่างพิมพ์ = ➤ ส่ง / ✕ ปิด (โทรศัพท์ไม่มีปุ่ม Enter) · ปิด = ไม่มีปุ่ม แบบเดิม · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.touchChat, onchange: (e: Event) => { draft.touchChat = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ปุ่มแชทบนจอสัมผัส'),
        h('label', { title: 'แถบ EXP ล่างจอแสดง "EXP 12,345 / 50,800 (24.3%)" จอแคบย่อเป็น K/M · เลเวลเต็มแสดง "EXP MAX" หลอดเต็ม · ปิด = แสดงแค่ % แบบเดิม · ฝั่งเบราว์เซอร์ · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.expNum, onchange: (e: Event) => { draft.expNum = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ตัวเลขบนแถบ EXP'),
        h('label', { title: 'หน้าต่างข้อมูลอุปกรณ์แบบใหม่ (เจ้าของ 2026-11-30): แบ่งค่าหลัก/ค่าเสริม ป้ายเทียร์ T1–T5 สีตามความดี แถบความดีท้ายบรรทัด กด Shift ที่ tooltip ดูตารางเทียร์+แถบเทียบ 5 ระดับ (จอสัมผัส: แตะบรรทัด) · ปิด = tooltip แบบเดิมทุกอย่าง · เปลี่ยนแค่การแสดงผล ไม่แตะตัวเลข/การสุ่ม · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.itemTip, onchange: (e: Event) => { draft.itemTip = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' tooltip ไอเทมแบบใหม่ (เทียร์/แผง Shift)'),
        h('label', { title: 'ค่าเริ่มต้นของตัวเลือกผู้เล่น (เมนู → ตั้งค่า → ทั่วไป) คนที่เคยเลือกเองใช้ค่าของตัวเอง · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.itemTipBar, onchange: (e: Event) => { draft.itemTipBar = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ค่าเริ่มต้นผู้เล่น: แถบความดีท้ายบรรทัด'),
        h('label', { title: 'ท้ายบรรทัดคำใบ้ของ tooltip อุปกรณ์ต่อด้วย " · ชี้บรรทัด + Shift ดูช่วงเทียร์" (จอสัมผัส: แตะบรรทัด) และมีป้าย ⇧ จาง ๆ ท้ายแต่ละบรรทัดสเตตัส (จอคอม) · ปิด = ไม่มีทั้งสองอย่าง · ไม่มีผลเมื่อปิด tooltip แบบใหม่ · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.itemTipHint, onchange: (e: Event) => { draft.itemTipHint = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ข้อความบอกให้กด Shift + ป้าย ⇧'),
        h('label', { title: 'ค่าเริ่มต้นของตัวเลือกผู้เล่น "กด Shift แสดง" · ค่าในโค้ด: ทั้งคู่' },
          ' ค่าเริ่มต้นผู้เล่น: กด Shift แสดง ',
          h('select', { onchange: (e: Event) => { draft.itemTipShift = (e.target as HTMLSelectElement).value as typeof draft.itemTipShift; updateSummary(); } },
            ...([['table', 'ตารางเทียร์'], ['bars', 'แถบเทียบ'], ['both', 'ทั้งคู่']] as const).map(([v, t]) => h('option', { value: v, selected: draft.itemTipShift === v }, t)))),
        h('label', { title: 'หน้าเข้าสู่ระบบ / Guest / เลือกตัวละคร ใช้สีและปุ่มทองแบบหน้าแนะนำเกม · ปิด = หน้าตาเดิม · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.loginLook, onchange: (e: Event) => { draft.loginLook = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' หน้า login แบบใหม่'),
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.tryOnTownOnly, onchange: (e: Event) => { draft.tryOnTownOnly = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ลองสวมของแต่งตัวได้เฉพาะในเมือง'),
        h('label', { title: 'ตัวละครที่สวมสกินวาดเป็นภาพสกิน (ทั้งตัวเองและที่คนอื่นเห็น) · ปิด = ทุกคนเป็นภาพอาชีพเดิม ของที่สวมไม่หาย · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.skinShow, onchange: (e: Event) => { draft.skinShow = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' แสดงสกินในเกม'),
        h('label', { title: 'ตัวละครที่สวมสกินใช้ภาพเอฟเฟกต์ตีธรรมดาของสกิน (ดาบโจรสลัด/ไฟมังกร/ไซเบอร์) แทนของอาชีพ ทั้งตัวเองและที่คนอื่นเห็น · ปิด = ภาพของอาชีพเดิม · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.skinFx, onchange: (e: Event) => { draft.skinFx = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เอฟเฟกต์โจมตีของสกิน'),
        h('label', { title: 'แสงเรืองและอนุภาค three.quarks ของการตีธรรมดาเปลี่ยนเป็นสีของสกิน · ทำงานเมื่อเปิด "ใช้ three.quarks" ด้วย · ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.skinFxLayer, onchange: (e: Event) => { draft.skinFxLayer = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' แสงและอนุภาคเสริมของสกิน (ธีมสี)'),
        h('label', { title: 'ค่าในโค้ด: ปิด' },
          h('input', { type: 'checkbox', checked: draft.wardrobeMenu, onchange: (e: Event) => { draft.wardrobeMenu = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เปิดหน้าต่าง "แต่งตัว" (ปุ่มในเมนู)'),
        h('label', { title: 'ค่าในโค้ด: ปิด' },
          h('input', { type: 'checkbox', checked: draft.allInOneMenu, onchange: (e: Event) => { draft.allInOneMenu = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เมนูรวมแบบกระเป๋าเป้ (หน้าต่างกระเป๋าแบบใหม่)'),
        h('label', { title: 'ค่าในโค้ด: ปิด' },
          h('input', { type: 'checkbox', checked: draft.uiRestyle, onchange: (e: Event) => { draft.uiRestyle = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' UI แบบของจริง (แผนที่เก่า บอร์ดเควส ปฏิทิน สมุดการ์ด … + HUD ไม้)'),
      ),
      h('div', { class: 'muted' }, 'UI แบบของจริง (เจ้าของ 2026-12-11): เปิด = หน้าต่างหลักเป็นของจริง (แผนที่ = กระดานแผนที่เก่า, เควส = บอร์ดประกาศ, ล็อกอินรายวัน = ปฏิทิน, อัลบั้ม = สมุดสะสมการ์ด, จดหมาย = ตู้ไปรษณีย์, คลัง = ถาดกำมะหยี่หน้าตู้เซฟ, พ่อค้า = แผงร้าน, ตลาด = กระดานประมูล, ช่างตีเหล็ก = โต๊ะทั่ง, อันดับ = กระดานถ้วย, ข่าว = หนังสือพิมพ์) หน้าต่างอื่นเป็นกรอบไม้ HUD เป็นไม้ + เชือก มีฟิลเตอร์ดำหลังหน้าต่าง · ไม่แตะหน้าสกิล กระเป๋า แคชช็อป หน้าคุย NPC · ปิด = หน้าตาเดิมทุกอย่าง · ผู้เล่นเห็นทันทีที่บันทึก'),
      h('div', { class: 'muted' }, 'เมนูรวมแบบกระเป๋าเป้ (เจ้าของ 2026-12-10): เปิด = หน้าต่างกระเป๋า (ปุ่มกระเป๋า/I/B) เปลี่ยนเป็นกระเป๋าเป้นักผจญภัย มีป้ายห้อยเป็นแท็บหน้า ปิด = หน้าต่างกระเป๋าแบบเดิมทุกอย่าง · จอแนวตั้งแคบใช้แบบเดิมเสมอ · ผู้เล่นเห็นหลังรีโหลดหน้าเกม'),
      h('div', { class: 'muted' }, 'เปิดหน้าต่าง "แต่งตัว" (เจ้าของ 2026-11-28): ปิด = ผู้เล่นไม่เห็นปุ่ม "แต่งตัว" ในเมนู แถวไอคอน และปุ่มลัดที่เปิดหน้านี้ (แม้จัดไว้ใน "จัดเมนูเกม") · อย่างอื่นเหมือนเดิม: กระเป๋าแท็บ "แฟชั่น" ยังสวม/ถอดได้ ชุดที่สวมยังแสดง ขี่สัตว์ได้ แคชช็อปขายและลองสวมได้ · ไม่ลบของของใคร · ฝั่งเบราว์เซอร์เท่านั้น'),
      h('div', { class: 'muted' }, 'ลองสวมได้เฉพาะในเมือง (เจ้าของ 2026-11-25): ปุ่ม "ลองสวม" ในแคชช็อปและหน้าต่างแต่งตัวกดได้เฉพาะในเมือง/safe zone นอกเมืองขึ้น "ลองสวมได้เฉพาะในเมือง" · ลองค้างแล้วเดินออกนอกเมือง = ถอดที่ลองให้เอง · ฝั่งเบราว์เซอร์เท่านั้น (ของที่ลองเห็นแค่ตัวเอง server ไม่รู้) · ปิด = ลองได้ทุกที่ตามเดิม'),
      h('div', { class: 'muted' }, 'Enter/Esc ในหน้าต่างยืนยัน (เจ้าของ 2026-11-28): หน้าต่างยืนยัน (ทิ้งของ ถอดการ์ด ขาย/ซื้อในร้านพ่อค้า ซื้อในแคชช็อป คืนแต้มสกิล ฯลฯ) กด Enter = ปุ่มยืนยัน กด Esc = ยกเลิก · ตอนหน้าต่างนั้นเปิด Enter ไม่เปิดช่องแชท Esc ไม่ปิดหน้าต่างอื่น · ฝั่งเบราว์เซอร์เท่านั้น · ปิด = ต้องคลิกปุ่มเหมือนเดิม'),
      h('div', { class: 'muted' }, 'ห้ามถอด/สวมขณะเปิดร้านพ่อค้า: ตอนหน้าต่างร้านพ่อค้าเปิด คลิก/ลาก/ปุ่มในรายละเอียดที่จะสวมหรือถอดอุปกรณ์ (และของแต่งตัวในกระเป๋าแฟชั่น) ไม่ทำงาน ขึ้นข้อความ "ปิดร้านก่อน" กันกดขายผิด · หน้าต่างอื่น (ช่างตีเหล็ก คลัง ตลาด) ไม่โดน · ยาที่เลือกให้ปุ่มด่วนไม่โดน · กันกดผิดฝั่งเบราว์เซอร์เท่านั้น (server ไม่รู้ว่าหน้าต่างร้านเปิดอยู่) · ปิด = ถอด/สวมได้ตามเดิม'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.chatLinks, onchange: (e: Event) => { draft.chatLinks = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' ลิงก์ไอเทมในแชท'),
      ),
      h('div', { class: 'muted' }, 'ลิงก์ไอเทมในแชท: Ctrl+คลิกไอเทมในกระเป๋า/ชุดที่ใส่/คลัง/ร้านพ่อค้า = ใส่ [ชื่อไอเทม] ในช่องแชท (หรือโทรโข่งถ้าเปิดอยู่) ข้อความละไม่เกิน 3 ชิ้น · คนที่เห็นคลิกชื่อ (สีตามความหายาก) เปิดหน้าต่างข้อมูลของชิ้นนั้นตอนส่ง (+ตีบวก ค่าที่สุ่มได้) · server หาของจริงในตัวผู้ส่งเอง ปลอมไม่ได้ · ปิด = server ไม่ส่งลิงก์ (ชื่อเป็นข้อความธรรมดา) และ Ctrl+คลิกไม่ทำอะไร'),
      // What character-bound items may still do (src/shared/boundTuning.ts, owner 2026-12-01).
      h('h3', {}, 'ของผูกตัว'),
      h('div', { class: 'muted' }, 'โทรโข่งและใบคูณผูกกับตัวละคร · ติ๊กสิ่งที่ผู้เล่นทำได้ ราคาขายพ่อค้า 0 = ขายไม่ได้ · ฝากคลัง = ตัวละครอื่นในบัญชีเดียวกันเบิกไปใช้ได้ · ⚠ เปิดเทรดหรือลงตลาด = ส่งต่อของจากแคชช็อป ล็อกอินรายวัน และจดหมาย ให้ผู้เล่นอื่นได้ · ปิดทีหลัง: ของที่อยู่ในคลังยังเบิกออกได้ ของที่ลงตลาดไว้แล้วยังขายต่อจนหมดเวลา · มีผลทันที'),
      ...BOUND_KINDS.map((k) => {
        const rule = draft.boundItems[k];
        const base = code.boundItems[k];
        return h('div', { class: 'row bal-line' },
          h('b', {}, BOUND_KIND_NAME[k]),
          ...BOUND_FLAGS.map((f) => h('label', { title: `ค่าในโค้ด: ${base[f] ? 'เปิด' : 'ปิด'}` },
            h('input', { type: 'checkbox', checked: rule[f], onchange: (e: Event) => { rule[f] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
            ` ${BOUND_FLAG_NAME[f]}`)),
          h('label', {}, 'ราคาขายพ่อค้า (G) ', numBox(() => rule.sell, (n) => { rule.sell = Math.round(n); }, base.sell, 0, BOUND_SELL_MAX, 100, updateSummary)));
      }),
    );
    refresh();
  };

  // ---------------------------------------------------------- English (docs/systems/i18n.md)
  const langCard = h('div', { class: 'card' });
  const drawLang = (): void => {
    langCard.replaceChildren(
      h('h2', {}, 'ภาษาอังกฤษ'),
      h('div', { class: 'muted' },
        'ผู้เล่นเลือกภาษา ไทย / English ได้ที่ เมนู → ตั้งค่า (ครั้งแรกเลือกตามภาษาของเบราว์เซอร์) มีผลตอนเปิดเกมครั้งถัดไป · ' +
        'ปิด = ทุกคนเห็นภาษาไทย และซ่อนปุ่มเลือกภาษา (คนที่เปิดเกมค้างเป็นอังกฤษอยู่จะกลับเป็นไทยตอนเปิดเกมใหม่)'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.english, onchange: (e: Event) => { draft.english = (e.target as HTMLInputElement).checked; updateSummary(); } }),
          ' เปิดให้เลือกภาษาอังกฤษ'),
      ),
    );
  };

  // ---------------------------------------------------------- Auto Play (src/shared/autoTuning.ts)
  const autoCard = h('div', { class: 'card' });
  const drawAuto = (): void => {
    const a = draft.auto;
    const ca = code.auto;
    const refresh = (): void => { updateSummary(); };
    const pick = <K extends keyof AutoDefaults>(k: K, values: readonly AutoDefaults[K][]): HTMLSelectElement => {
      const sel = h('select', {
        title: `ค่าในโค้ด: ${autoDefaultValueName(k, ca.defaults[k])}`,
        onchange: (e: Event) => {
          const i = (e.target as HTMLSelectElement).selectedIndex;
          a.defaults[k] = values[i];
          sel.classList.toggle('bal-changed', a.defaults[k] !== ca.defaults[k]);
          refresh();
        },
      }, ...values.map((v) => h('option', { selected: v === a.defaults[k] }, autoDefaultValueName(k, v))));
      sel.classList.toggle('bal-changed', a.defaults[k] !== ca.defaults[k]);
      return sel;
    };
    const num = (k: keyof typeof AUTO_RANGE, step: number) =>
      h('label', {}, AUTO_NUM_NAME[k], numBox(() => a[k], (n) => { a[k] = n; }, ca[k], AUTO_RANGE[k][0], AUTO_RANGE[k][1], step, refresh));
    const allow = (k: AutoAllow) => {
      const cb = h('input', { type: 'checkbox', checked: a.allow[k], onchange: (e: Event) => { a.allow[k] = (e.target as HTMLInputElement).checked; refresh(); } });
      return h('label', {}, cb, ` ${AUTO_ALLOW_NAME[k]}`);
    };
    autoCard.replaceChildren(
      h('h2', {}, 'Auto Play'),
      h('h3', {}, 'ค่าเริ่มต้นของผู้เล่น'),
      h('div', { class: 'muted' }, 'ค่าเริ่มต้น = ใช้กับตัวเลือกที่ผู้เล่นยังไม่เคยเปลี่ยนเองในหน้าต่างตั้งค่า Auto (มีผลทันทีแม้คนที่ออนไลน์ · ช่องที่ผู้เล่นเปลี่ยนเองแล้วใช้ค่าของเขา)'),
      h('div', { class: 'row bal-line' },
        h('label', {}, `${AUTO_DEFAULT_NAME.lootOrder} `, pick('lootOrder', AUTO_LOOT_ORDERS)),
        h('label', {}, `${AUTO_DEFAULT_NAME.othersLoot} `, pick('othersLoot', [true, false])),
        h('label', {}, `${AUTO_DEFAULT_NAME.target} `, pick('target', AUTO_TARGET_MODES)),
      ),
      h('div', { class: 'row bal-line' },
        h('label', {}, `${AUTO_DEFAULT_NAME.skillsOnly} `, pick('skillsOnly', [false, true])),
        num('skillGap', 0.1),
      ),
      h('div', { class: 'muted' }, 'ใช้สกิลอย่างเดียว = Auto ไม่ตีธรรมดา ยืนรอสกิล (สกิลพร้อมแต่ไม่ถึงเป้า = เดินเข้าไปใกล้) · เว้นระหว่างสกิล = หลัง Auto กดสกิลหนึ่ง รอเท่านี้ก่อนกดสกิลถัดไป (0 = ไม่เว้น) ผู้เล่นตั้งเองได้ในหน้าต่างตั้งค่า Auto'),
      h('div', { class: 'row bal-line' },
        h('label', {}, `${AUTO_DEFAULT_NAME.noHp} `, pick('noHp', AUTO_OUT_ACTIONS)),
        h('label', {}, `${AUTO_DEFAULT_NAME.noMp} `, pick('noMp', AUTO_OUT_ACTIONS)),
        h('label', {}, `${AUTO_DEFAULT_NAME.bagFull} `, pick('bagFull', AUTO_OUT_ACTIONS)),
      ),
      h('div', { class: 'row bal-line' }, num('giveUpSec', 0.5), num('nearDist', 0.5), num('threatDist', 0.5)),
      h('div', { class: 'muted' }, 'ข้ามของ = เดินไปหาของชิ้นเดิมแล้วไม่เข้าใกล้ขึ้นเลยนานเท่านี้ (ติดสิ่งกีดขวาง/เก็บไม่ได้) จะเลิกสนใจชิ้นนั้น · ระยะ 2 ช่องหลังใช้กับลำดับ "สมดุล" (1 ช่องในแมพ = 50 px)'),
      h('h3', {}, 'สวิตช์ทั้งเซิร์ฟ: ตัวเลือกที่ผู้เล่นเลือกได้'),
      h('div', { class: 'muted' }, 'สวิตช์ทั้งเซิร์ฟ (ติ๊กออก = ผู้เล่นเลือกไม่ได้ Auto ใช้แบบปลอดภัยแทน: เก็บของก่อน→สมดุล, ของคนอื่น→ของตัวเอง, ม้วน→หยุด Auto, ชนิดมอนที่ไม่ตี→ตีทุกชนิด)'),
      h('div', { class: 'row bal-line' }, ...AUTO_ALLOWS.map(allow)),
      h('h3', {}, 'ตัวกรองเก็บของ: ค่าเริ่มต้นของผู้เล่น'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด · ปิด = ทองเก็บเสมอ (ทั้งผู้เล่นและสัตว์เลี้ยง) ซ่อนช่องทองในหน้าต่างตั้งค่า Auto ค่าที่ผู้เล่นติ๊กไว้ยังจำอยู่' },
          h('input', { type: 'checkbox', checked: a.goldCat, onchange: (e: Event) => { a.goldCat = (e.target as HTMLInputElement).checked; refresh(); } }),
          ` ${AUTO_GOLD_CAT_NAME}`),
      ),
      h('div', { class: 'row bal-line' }, ...LOOT_CATS.map((c) =>
        h('label', { title: 'ค่าในโค้ด: เก็บ' }, h('input', {
          type: 'checkbox', checked: a.pickup.cats.includes(c),
          onchange: (e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            a.pickup.cats = LOOT_CATS.filter((k) => (k === c ? on : a.pickup.cats.includes(k)));
            refresh();
          },
        }), ` ${LOOT_CAT_NAME[c]}`))),
      h('div', { class: 'row bal-line' },
        h('label', { title: `ค่าในโค้ด: ทุกเทียร์` }, 'อุปกรณ์: เทียร์ ', h('select', {
          onchange: (e: Event) => { a.pickup.gearTier = (e.target as HTMLSelectElement).selectedIndex + 1; refresh(); },
        }, ...Array.from({ length: LOOT_TIER_ANY }, (_, i) => i + 1).map((n) =>
          h('option', { selected: n === a.pickup.gearTier }, n === LOOT_TIER_ANY ? 'ทุกเทียร์' : `มี T${n} ขึ้นไป`)))),
        h('label', {}, 'เลเวลต่ำสุด', numBox(() => a.pickup.gearLvMin, (n) => { a.pickup.gearLvMin = n; }, ca.pickup.gearLvMin, 1, LOOT_LV_MAX, 1, refresh)),
        h('label', {}, 'เลเวลสูงสุด', numBox(() => a.pickup.gearLvMax, (n) => { a.pickup.gearLvMax = n; }, ca.pickup.gearLvMax, 1, LOOT_LV_MAX, 1, refresh)),
      ),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-28: ใช้กับผู้เล่นที่ยังไม่เคยติ๊กตัวกรองเก็บของเองในหน้าต่างตั้งค่า Auto (มีผลทันที) · ใช้ทั้งตอน Auto เดินเก็บเอง และสัตว์เลี้ยงช่วยเก็บ · ของที่ไม่เก็บอยู่บนพื้นให้คนอื่นเก็บได้ · ทองมีหมวดของตัวเอง (สวิตช์ด้านบน ปิด = ทองเก็บเสมอ) · เกรดอุปกรณ์และขนาดยาตั้งแยกโดยผู้เล่น (ค่าเริ่มต้นเก็บทั้งหมด) · เทียร์: T1 ดีสุด "มี T2 ขึ้นไป" = มีค่าสถานะอย่างน้อย 1 บรรทัดเป็น T1/T2 · เลเวลต่ำสุดมากกว่าสูงสุด = สลับให้เอง'),
      h('h3', {}, 'ฟาร์มต่อหลังหลุด · รอที่จุดกด · ระยะสกิล'),
      h('div', { class: 'row bal-line' },
        h('label', {}, h('input', { type: 'checkbox', checked: a.offline, onchange: (e: Event) => { a.offline = (e.target as HTMLInputElement).checked; refresh(); } }), ` ${AUTO_OFFLINE_NAME}`),
        num('offlineMin', 1),
      ),
      h('div', { class: 'muted' }, 'หลุดการเชื่อมต่อขณะเปิด Auto (ไม่ได้กดออกเกม): ตัวละครอยู่ในโลกต่อ Auto ฟาร์มเหมือนปกติ (EXP 50%) จนครบเวลา, Auto หยุดตามตัวเลือก (ยาหมด/กระเป๋าเต็ม/ม้วน) หรือตาย แล้วเซฟและออกจากโลก · เข้าเกมใหม่ = ได้ตัวที่กำลังฟาร์มคืน Auto ยังเปิด · ไม่รวม Guest และห้องบอส · ปิดสวิตช์ = คนที่ฟาร์มแบบหลุดอยู่ออกจากโลกทันที'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด · ปิด = วิ่งไปรอที่จุดเกิดมอนในวง (แบบเดิม)' },
          h('input', { type: 'checkbox', checked: a.homeWait, onchange: (e: Event) => { a.homeWait = (e.target as HTMLInputElement).checked; refresh(); } }),
          ` ${AUTO_HOME_WAIT_NAME}`),
      ),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด · ปิด = ของพวกนี้เก็บตามลำดับเก็บของของผู้เล่นเหมือนของอื่น' },
          h('input', { type: 'checkbox', checked: a.priorityLoot, onchange: (e: Event) => { a.priorityLoot = (e.target as HTMLInputElement).checked; refresh(); } }),
          ` ${AUTO_PRIORITY_LOOT_NAME}`),
        num('priorityDist', 1),
      ),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-25: กล่องปริศนา หินทุกชนิด กุญแจ ม้วน และการ์ด และของชนิดใหม่ (ข้ามหมวดที่ผู้เล่นติ๊กออกในตัวกรองเก็บของ) Auto เดินไปเก็บก่อนทุกอย่าง แม้มอนกำลังตีและแม้ผู้เล่นตั้ง "ตีก่อน" · ยังอยู่ในวง Auto ต้องมีช่องว่าง และทำตามสวิตช์เก็บของคนอื่น · ทองกับไอเทม/ยาเก็บตามลำดับเดิม · ระยะ 0 = ทั้งวง Auto'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' }, h('input', { type: 'checkbox', checked: a.aoeGuard, onchange: (e: Event) => { a.aoeGuard = (e.target as HTMLInputElement).checked; refresh(); } }), ` ${AUTO_AOE_GUARD_NAME}`),
        num('aoeMargin', 0.1),
      ),
      h('div', { class: 'muted' }, 'ทุกอาชีพ: Auto กดสกิลเมื่อสกิลนั้นถึงจริงเท่านั้น (ระยะสกิลตามที่ปรับ + ขนาดตัวมอน − ระยะเผื่อพลาด: มอนต้องเข้ามาลึกกว่าขอบสกิลเท่านี้ กันวืด ยิ่งมากยิ่งกดช้า) · วงรอบตัว = มีมอนในวง · ยิง/พุ่ง/ฟันด้านหน้า = เป้าอยู่ในระยะสกิล (ยิงระเบิดบวกวงระเบิด) · ตกที่จุด = ระยะร่าย + วงตก · บัฟ/สกิลวงที่ไม่มีดาเมจ กดตามเดิม · ไม่ถึง = ข้ามไปสกิลถัดไปในลำดับ ไม่มีสกิลไหนถึง = ตีธรรมดาต่อ (ไม่เดินเข้าไปเพิ่ม) · ปิดสวิตช์ = แบบเดิม กดทันทีที่ตีธรรมดาถึง'),
      h('h3', {}, 'หน้าสรุปผล Auto'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' }, h('input', { type: 'checkbox', checked: a.summary, onchange: (e: Event) => { a.summary = (e.target as HTMLInputElement).checked; refresh(); } }), ` ${AUTO_SUMMARY_NAME}`),
        num('summaryMin', 1),
        num('summaryGear', 10),
      ),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-27: เปิด Auto แล้วไม่แตะเกม (ไม่กดคีย์ ไม่คลิก ไม่แตะจอ ไม่หมุนล้อ) ครบเวลานี้ = ขึ้นหน้าสรุป EXP เลเวล ทอง มอนที่ล่า ไอเทมแยกความหายาก หิน ยา ตาย ตั้งแต่แตะเกมครั้งล่าสุด · ไอเทมแสดงเป็นรูปทีละชนิด (ยา หิน กุญแจ การ์ด กล่อง นับจำนวน · อุปกรณ์เก็บรูปทีละชิ้นได้ไม่เกินค่าที่ตั้ง เกินแสดงเป็น +N) · ตัวเลขนับต่อเรื่อย ๆ ไม่หยุด จนผู้เล่นกด ✕ หรือดับเบิลคลิก · ใช้ได้ทั้งตอนสลับแท็บและตอนหลุดแล้ว Auto ฟาร์มต่อ · ปิดสวิตช์ = ไม่ขึ้น (server ไม่ส่งตัวเลข)'),
      h('h3', {}, 'เดินต่อเมื่อสลับแท็บ (ไม่ใช่ Auto)'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.walkHidden, onchange: (e: Event) => { draft.walkHidden = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' เดินต่อเมื่อสลับแท็บ'),
      ),
      h('div', { class: 'muted' }, 'เดินต่อเมื่อสลับแท็บ (ไม่ใช่ Auto): คลิกเดินไปจุดไกลแล้วสลับไปแท็บอื่น/พับจอ server พาเดินต่อจนถึงจุดที่คลิก (เดินตรงไป ไถลอ้อมของกลมชิ้นเดียวได้ ไม่หาทางอ้อมกำแพง ติดแทบไม่ขยับ 0.8 วิ = หยุด) · กลับมาที่แท็บ ตัวเลื่อนไปที่จริงแล้วเดินต่อเอง · ตาย/เปลี่ยนแมพ/วาร์ป/เทรด/หลุด = หยุด · ปิด = แบบเดิม สลับแท็บแล้วตัวหยุด'),
      h('h3', {}, 'เดินไปจุดเควส (📍 ในตัวติดตามเควส)'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.questWalk, onchange: (e: Event) => { draft.questWalk = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' เดินไปจุดเควส + แถว "ไปรับเควส"'),
      ),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-29: ปุ่ม 📍 ท้ายแถวในตัวติดตามเควส (มุมซ้ายบน) กดแล้วเดินไปจุดทำเควสเอง ผ่านประตูข้ามแมพในชั้นเดียวกันให้ · ล่ามอน = เดินไปจุดเกิดมอนที่ใกล้ที่สุดของแมพนั้นแล้วหยุด (ไม่เปิด Auto) · ส่ง/รับเควส = ไปยืนข้าง NPC แล้วหยุด (ไม่เปิดหน้าต่างคุย) · ต่างชั้น = พาไปนักเดินเรือในเมือง/ประตูกลับในท่าเรือแล้วหยุด · เดินเอง คลิกขวา แตะพื้น ตาย = ยกเลิก · แถว "ไปรับเควส" บอก NPC ทุกตัวที่มีเควสให้รับตอนนี้ (! บนหัว) · ปิด = ไม่มีปุ่ม 📍 และไม่มีแถวไปรับเควส (กดแถวยังเปิดแผนที่ตามเดิม)'),
      h('h3', {}, 'แผนที่ใหญ่ (กด M): ซูม + ทั้งชั้น'),
      h('div', { class: 'row bal-line' },
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.mapZoom, onchange: (e: Event) => { draft.mapZoom = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' ซูม/เลื่อนแผนที่'),
        h('label', {}, 'ซูมสูงสุด (%, ค่าในโค้ด 400)', numBox(() => draft.mapZoomMax, (n) => { draft.mapZoomMax = n; }, code.mapZoomMax, ...BALANCE_RANGE.mapZoomMax, 10, updateSummary)),
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.mapFloor, onchange: (e: Event) => { draft.mapFloor = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' แท็บทั้งชั้น + กดแมพแล้วเดินไปเอง'),
        h('label', { title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: draft.mapRightWalk, onchange: (e: Event) => { draft.mapRightWalk = (e.target as HTMLInputElement).checked; refresh(); } }),
          ' คลิกขวาเดิน / คลิกซ้ายปักหมุด'),
      ),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-12-01: ใช้กับเมาส์บนแผนที่ใหญ่ คลิกขวา = เดินไปจุดนั้น (แท็บทั้งชั้น = เดินไปแมพนั้น) คลิกซ้าย = ปักหมุดส่วนตัว คลิกซ้ายที่หมุด = ลบ · ปิด = แบบเดิม (ซ้ายเดิน ขวาปักหมุด) · จอสัมผัสเหมือนเดิมเสมอ: แตะ = เดิน กดค้าง = ปักหมุด'),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-29: ซูม = ล้อเมาส์ ปุ่ม +/− หรือสองนิ้ว ลากเพื่อเลื่อน (ลากแล้วไม่นับเป็นคลิกเดิน) ซูมต่ำสุดคือขนาดพอดีหน้าต่าง · แท็บ "ทั้งชั้น" = ภาพทั้งชั้น (ภาพวาด Codex) กดแมพในชั้นเดียวกัน (เมาส์: คลิกขวา ถ้าเปิดสวิตช์ด้านบน) = ตัวละครเดินผ่านประตูไปเองทีละแมพ (ระบบเดียวกับ 📍 เควส) ถึงแล้วเดินไปกลางเมือง/จุดเข้าแมพแล้วหยุด · แมพปิด/เลเวลไม่ถึง/ต้องทำเควส = สีเทา + เหตุผล กดไม่ได้ · กดแมพอีกชั้น = เดินไปนักเดินเรือ/ประตูกลับชั้น 1 แล้วหยุด (ผู้เล่นคุย/เข้าเอง) · เดินเอง คลิกขวาบนพื้นในเกม Auto ตาย ปุ่มยกเลิก = เลิก · ปิด = แผนที่แบบเดิม'),
    );
  };

  // ---------------------------------------------------------- pets pick up loot (src/shared/petLootTuning.ts, docs/systems/pet-loot.md)
  const petCard = h('div', { class: 'card' });
  const drawPet = (): void => {
    const pl = draft.petLoot;
    const cp = code.petLoot;
    const flag = (k: keyof typeof PET_LOOT_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cp[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: pl[k], onchange: (e: Event) => { pl[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${PET_LOOT_FLAG_NAME[k]}`);
    const num = (k: keyof typeof PET_LOOT_RANGE, step: number) =>
      h('label', {}, `${PET_LOOT_NUM_NAME[k]} `, numBox(() => pl[k], (n) => { pl[k] = n; }, cp[k], PET_LOOT_RANGE[k][0], PET_LOOT_RANGE[k][1], step, () => updateSummary()),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cp[k]}`));
    const pet = (id: string) =>
      h('label', { title: 'ค่าในโค้ด: เก็บ' },
        h('input', { type: 'checkbox', checked: pl.pets[id] !== false, onchange: (e: Event) => { pl.pets[id] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${COSMETICS.find((c) => c.id === id)?.name ?? id}`);
    petCard.replaceChildren(
      h('h2', {}, 'สัตว์เลี้ยงช่วยเก็บของ'),
      h('div', { class: 'muted' },
        'สวมสัตว์เลี้ยง (ของแต่งตัว) ที่ติ๊กไว้ = สัตว์เลี้ยงเดินไปเก็บของให้ทีละชิ้น (server ตัดสิน) ถึงของแล้วของบินเข้าตัวผู้เล่น พักตามเวลาที่ตั้งแล้วไปชิ้นที่ใกล้ตัวมันที่สุดต่อ ไม่มีของแล้วเดินกลับมาหาผู้เล่น · ' +
        'เก็บไม่สำเร็จ (ไปไม่ถึงในเวลา/ติดกำแพง/ถึงแล้วเก็บไม่ได้ เช่นกระเป๋าเต็ม สิทธิ์หลุด) ครบจำนวนครั้งที่ตั้ง = ข้ามชิ้นนั้นตามเวลาที่ตั้ง (0 = ถาวร) ของที่คนอื่นเก็บไปก่อนไม่นับ · ' +
        'ห่างเกินระยะวาร์ป (เล่นเอง: จากตัวผู้เล่น · เปิด Auto: เลยขอบวง Auto ออกไป) ผู้เล่นตาย ถอดสัตว์เลี้ยง = กลับข้างผู้เล่นทันที ไม่นับว่าพลาด · ' +
        'เปิด Auto = เก็บได้ทั้งวง Auto ตามกติกาเดียวกับที่ Auto เก็บ (สิทธิ์ 10 วิ ตัวกรองกระเป๋า ตัวเลือกเก็บของคนอื่น ผู้เล่นปิดเก็บของใน Auto = ไม่เก็บ กระเป๋าเต็ม = ข้าม ไม่เก็บในลาวา/ลานบอส) · ' +
        'เล่นเอง = เก็บเฉพาะของจากมอนที่เราได้สิทธิ์เก็บ (ทำดาเมจมากสุด ไม่รวมของเพื่อนในปาร์ตี้) ในระยะรอบตัว ตามตัวกรองกระเป๋า · ติ๊ก "ตัวกรองเก็บของแยกจากผู้เล่น" = สัตว์เลี้ยงใช้ชุดติ๊กของตัวเอง (ปุ่ม "สัตว์เลี้ยงเก็บให้" ในตั้งค่า Auto ยังไม่เคยแตะ = ใช้ของผู้เล่น) + ช่องเปิด/ปิดของผู้เล่น ปิดสวิตช์นี้ = ใช้ของผู้เล่นแบบเดิม · ของที่ผู้เล่นวางลงพื้นไม่เก็บ · มีผลทันที'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('auto'), flag('hand'), flag('own')),
      h('div', { class: 'row bal-line' }, num('speed', 0.5), num('interval', 0.1), num('handRadius', 0.5), num('leash', 1)),
      h('div', { class: 'row bal-line' }, num('tries', 1), num('skipSec', 5)),
      h('h3', {}, 'สัตว์เลี้ยงที่เก็บของ'),
      h('div', { class: 'row bal-line' }, ...petIds().map(pet)),
    );
  };

  // ---------------------------------------------------------- damage meter (src/shared/dmgMeterTuning.ts, docs/systems/dmg-meter.md)
  const meterCard = h('div', { class: 'card' });
  const drawMeter = (): void => {
    const dm = draft.dmgMeter;
    const cd = code.dmgMeter;
    const flag = (k: keyof typeof DMG_METER_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cd[k] ? 'เปิด' : 'ปิด'}`, class: dm[k] !== cd[k] ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: dm[k], onchange: (e: Event) => { dm[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${DMG_METER_FLAG_NAME[k]}`);
    const num = (k: keyof typeof DMG_METER_RANGE, step: number) =>
      h('label', {}, `${DMG_METER_NUM_NAME[k]} `, numBox(() => dm[k], (n) => { dm[k] = n; }, cd[k], DMG_METER_RANGE[k][0], DMG_METER_RANGE[k][1], step, () => updateSummary()),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cd[k]}`));
    meterCard.replaceChildren(
      h('h2', {}, 'มิเตอร์ดาเมจ'),
      h('div', { class: 'muted' },
        'หน้าต่างในเกม (ปุ่ม 📊 "มิเตอร์ดาเมจ" ในเมนูเกม ย้าย/ซ่อนได้ในแท็บจัดเมนูเกม) บอกดาเมจจริงที่ตัวละครของเราทำ แยกตามสกิล: ตีธรรมดา สกิล ทิกไฟ/พิษ (ต่อเนื่อง) ปฏิกิริยาธาตุ สะท้อนดาเมจ · ' +
        'แต่ละแถว ดาเมจรวม % ของทั้งหมด ดาเมจ/วิ จำนวนครั้งที่โดน คริ% · สลับ "ตั้งแต่รีเซ็ต" กับ "การต่อสู้ล่าสุด" + ปุ่มรีเซ็ต · server นับ (HP ที่มอนเสียจริง ไม่นับส่วนที่เกินเลือดที่เหลือ เหมือนส่วนแบ่ง EXP) ส่งให้เจ้าตัวคนเดียวเฉพาะตอนเปิดหน้าต่าง · ' +
        'เวลาต่อสู้นับเฉพาะช่วงที่ตีห่างกันไม่เกินค่าด้านล่าง เกินนั้น = เริ่มการต่อสู้ใหม่ · นับต่อข้ามแมพ หลุด/เข้าเกมใหม่ = เริ่มใหม่ · ' +
        'ใครเปิดได้: ติ๊ก "ผู้เล่นทุกคน" = ทุกคนรวม Guest · ไม่ติ๊ก (ค่าในโค้ด) = เฉพาะ role ที่มีสิทธิ์ "มิเตอร์ดาเมจในเกม" ในแท็บสิทธิ์ (owner+GM) · ปิดทั้งเซิร์ฟ = ปุ่มหาย ไม่นับ · มีผลทันที'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('all')),
      h('div', { class: 'row bal-line' }, num('fightGap', 1), num('sendSec', 0.5)),
    );
  };

  // ---------------------------------------------------------- chat on screen (src/shared/chatFadeTuning.ts, docs/systems/world-and-ui.md)
  const chatFadeCard = h('div', { class: 'card' });
  const drawChatFade = (): void => {
    const cf = draft.chatFade;
    const cc = code.chatFade;
    const flag = (k: keyof typeof CHAT_FADE_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cc[k] ? 'เปิด' : 'ปิด'}`, class: cf[k] !== cc[k] ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: cf[k], onchange: (e: Event) => { cf[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${CHAT_FADE_FLAG_NAME[k]}`);
    const num = (k: keyof typeof CHAT_FADE_RANGE) =>
      h('label', {}, `${CHAT_FADE_NUM_NAME[k]} `, numBox(() => cf[k], (n) => { cf[k] = n; }, cc[k], CHAT_FADE_RANGE[k][0], CHAT_FADE_RANGE[k][1], 1, () => updateSummary()),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cc[k]}`));
    chatFadeCard.replaceChildren(
      h('h2', {}, 'แชทบนจอ'),
      h('div', { class: 'muted' },
        'เวลาที่ข้อความในกล่องแชทมุมซ้ายล่างค้างบนจอก่อนจางหาย · แชทผู้เล่น = แชททั่วไป ปาร์ตี้ กระซิบ · ข้อความระบบ = ได้ของ EXP คนเข้า/ออก ฯลฯ · ' +
        'ข้อความที่มีเวลาของตัวเอง (ประกาศ โทรโข่ง เตือนเรื่องการ์ดจอ) ไม่เปลี่ยน · ผู้เล่นเลือกเวลาแชทของตัวเองได้ในตั้งค่า แท็บทั่วไป (ค่าเริ่มต้นของเซิร์ฟ/30 วิ/1 นาที/3 นาที/ไม่หาย, เฉพาะแชทผู้เล่น) · ' +
        'หน้าต่างแชทที่เปิดอยู่ (กรอบประวัติ แท็บ ช่องพิมพ์) หลังส่งข้อความหรือคลิกออกไปเล่นเกม ยังค้างให้อ่านตามค่า "หน้าต่างแชทค้างหลังส่ง/คลิกออก" แบบช่องพิมพ์ไม่โฟกัส (กดปุ่มเล่นเกมได้) แล้วปิดเอง · กด Enter/คลิกช่องพิมพ์ = พิมพ์ต่อ · Esc หรือปุ่ม ✕ มุมขวาแถวแท็บ = ซ่อนทันที · ' +
        'ผู้เล่นเลือกเองในตั้งค่า แท็บทั่วไป "หน้าต่างแชทหลังส่งข้อความ" = ปิดเองตามวินาที / ค้างไว้จนกดซ่อน (ติ๊กค่าเริ่มต้นด้านล่าง = คนที่ยังไม่เคยเลือกได้แบบค้างไว้) · ' +
        'ชี้เมาส์ที่กล่องแชท = บรรทัดที่จางไปกลับมาให้อ่านที่เดิม ไม่บังการคลิกในเกม จอสัมผัสไม่มี · ปิดสวิตช์แรก = แชท 15 วิ ระบบ 7 วิ 9 บรรทัด และซ่อนแถวในตั้งค่า (แบบเดิม) · มีผลทันที'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('hover'), flag('stay'), flag('openOnEnter')),
      h('div', { class: 'row bal-line' }, num('chatSec'), num('sysSec'), num('lines'), num('lingerSec')),
    );
  };

  // ---------------------------------------------------------- modular character (src/shared/modularCharTuning.ts, docs/systems/modular-char.md)
  const modularCard = h('div', { class: 'card' });
  const drawModular = (): void => {
    const mc = draft.modularChar;
    const cm = code.modularChar;
    const flag = (k: keyof typeof MODULAR_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cm[k] ? 'เปิด' : 'ปิด'}`, class: mc[k] !== cm[k] ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: mc[k], onchange: (e: Event) => { mc[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${MODULAR_FLAG_NAME[k]}`);
    const num = (k: keyof typeof MODULAR_RANGE) =>
      h('label', {}, `${MODULAR_NUM_NAME[k]} `, numBox(() => mc[k], (n) => { mc[k] = n; }, cm[k], MODULAR_RANGE[k][0], MODULAR_RANGE[k][1], 1, () => updateSummary()),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cm[k]}`));
    modularCard.replaceChildren(
      h('h2', {}, 'ตัวละครแยกชิ้น'),
      h('div', { class: 'muted' },
        'ตัวละครแบบประกอบชิ้น (เพศ ผม ตา ปาก สีผิว + ชุดและอาวุธตามอาชีพ) · เปิด = หน้าสร้างตัวละครแบบใหม่ 3 หน้า (เพศ → หน้าตา → อาชีพและชื่อ) ทั้งบัญชีและ Guest · ' +
        'ตัวละครเก่าที่ยังไม่มีหน้าตา: กดเลือกตัวละครแล้วเข้าหน้าแต่งตัวก่อน (เลือกได้ครั้งเดียว) · ในเกมวาดท่ายืน วิ่ง โจมตีจากชิ้นส่วน ท่าอื่น (ตาย ขี่ สกิล แดช) ใช้ภาพเดิม · ' +
        'อาชีพที่ยังไม่มีภาพแบบใหม่ ใส่สกิน หรือยังไม่เลือกหน้าตา = ภาพเดิม · ปิด = หน้าสร้างเดิม ภาพเดิมทุกคน (หน้าตาที่เลือกแล้วยังเก็บไว้) · ' +
        'ตัวเลขขนาด/เลื่อนภาพ ใช้ให้ตัวละครตรงกับเงา ปีก สัตว์ขี่ ป้ายชื่อ · มีผลทันที (ตัวละครที่อยู่บนจอเปลี่ยนเมื่อวาดใหม่ เช่น เปลี่ยนแมพ)'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('sway'), flag('blink')),
      h('div', { class: 'row bal-line' }, num('sizePct'), num('feetY'), num('runPct')),
    );
  };

  // ---------------------------------------------------------- in-game camera zoom (src/shared/cameraTuning.ts, docs/systems/world-and-ui.md)
  const cameraCard = h('div', { class: 'card' });
  const drawCamera = (): void => {
    const cf = draft.camera;
    const cc = code.camera;
    const flag = (k: keyof typeof CAMERA_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cc[k] ? 'เปิด' : 'ปิด'}`, class: cf[k] !== cc[k] ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: cf[k], onchange: (e: Event) => { cf[k] = (e.target as HTMLInputElement).checked; updateSummary(); } }),
        ` ${CAMERA_FLAG_NAME[k]}`);
    const num = (k: keyof typeof CAMERA_RANGE) =>
      h('label', {}, `${CAMERA_NUM_NAME[k]} `, numBox(() => cf[k], (n) => { cf[k] = n; }, cc[k], CAMERA_RANGE[k][0], CAMERA_RANGE[k][1], 0.1, () => updateSummary()),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cc[k]}`));
    cameraCard.replaceChildren(
      h('h2', {}, 'กล้องในเกม'),
      h('div', { class: 'muted' },
        'ซูมมาตรฐานของกล้อง (ค่าในโค้ด 12.2 = ภาพเมืองกลางที่เจ้าของส่งมา 2026-12-10 ตัวละครสูงราว 140 px บนจอสูง 913 px) ภาพพอดีเท่ากันทุกขนาดจอ เพราะคิดตามความสูงหน้าต่าง · ' +
        'ผู้เล่นยังหมุนล้อเมาส์/ถ่างหุบสองนิ้วซูมได้ 10–28 เหมือนเดิม · ซูมออกไกลกว่ามาตรฐาน = หยุดหมุนล้อ (จอสัมผัส: ยกนิ้ว) ครบวินาทีที่ตั้ง แล้วกล้องค่อย ๆ เลื่อนกลับมาตรฐาน · ' +
        'ซูมเข้าใกล้กว่ามาตรฐาน = ค้างไว้ · ปิดสวิตช์ = ซูมค้างตามที่ผู้เล่นตั้งแบบเดิม · เมฆขอบจอ (วาดด้วยโค้ด) เริ่มบาง ๆ ทันทีที่ซูมออกเกินมาตรฐาน หนาขึ้นจนถึง % ที่ตั้งตอนซูมออกสุด ซูมเข้า = จางจนหาย ไม่บังป้ายชื่อ/เลขดาเมจ/HUD · จำนวนก้อนเมฆและฟิลเตอร์ขาวจาง ๆ ทั้งจอ หนาสุดตอนซูมออกสุดเช่นกัน · มีผลทันที (ผู้เล่นที่ยังไม่ได้ซูมเปลี่ยนเป็นค่ามาตรฐานใหม่เอง)'),
      h('div', { class: 'row bal-line' }, flag('snapBack'), flag('cloudOn')),
      h('div', { class: 'row bal-line' }, num('view'), num('delaySec'), num('returnRate'), num('cloudPct'), num('cloudCount'), num('hazePct')),
    );
  };

  // ---------------------------------------------------------- Power (src/shared/powerTuning.ts, docs/systems/power.md)
  const powerCard = h('div', { class: 'card' });
  const drawPower = (): void => {
    const pw = draft.power;
    const cp = code.power;
    const tableBox = h('div', {});
    const drawTable = (): void => {
      const rows = recommendedTable(draft);
      tableBox.replaceChildren(h('table', { class: 'bal-table' },
        h('tr', {}, h('th', {}, 'แมพ / บอส'), h('th', {}, 'Lv.'), h('th', {}, 'ชนิด'), h('th', {}, 'Power แนะนำ'), h('th', {}, '×4 กุญแจ'), h('th', {}, '×10 กุญแจ')),
        ...rows.map((r) => h('tr', {},
          h('td', {}, r.name), h('td', {}, `${r.levels[0]}–${r.levels[1]}`), h('td', {}, r.rec.kind === 'boss' ? 'บอส' : 'ฟาร์ม'),
          h('td', {}, fmtPower(r.rec.power)),
          h('td', {}, r.rec.kind === 'boss' ? fmtPower(withKeys(r.rec.power, 4)) : ''),
          h('td', {}, r.rec.kind === 'boss' ? fmtPower(withKeys(r.rec.power, 10)) : ''))),
      ));
    };
    const refresh = (): void => { updateSummary(); drawTable(); };
    const flag = (k: keyof typeof POWER_FLAG_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${cp[k] ? 'เปิด' : 'ปิด'}` },
        h('input', { type: 'checkbox', checked: pw[k], onchange: (e: Event) => { pw[k] = (e.target as HTMLInputElement).checked; refresh(); } }),
        ` ${POWER_FLAG_NAME[k]}`);
    const num = (k: keyof typeof POWER_NUM_NAME, step: number) =>
      h('label', {}, `${POWER_NUM_NAME[k]} `, numBox(() => pw[k], (n) => { pw[k] = n; }, cp[k], POWER_RANGE[k][0], POWER_RANGE[k][1], step, refresh),
        h('span', { class: 'muted' }, ` ค่าในโค้ด ${cp[k]}`));
    const rarity = (k: keyof typeof POWER_RARITY_NAME) =>
      h('label', { title: `ค่าในโค้ด: ${RARITY_LABEL[cp[k]]}` }, `${POWER_RARITY_NAME[k]} `,
        h('select', { onchange: (e: Event) => { pw[k] = (e.target as HTMLSelectElement).value as Rarity; refresh(); } },
          ...RARITIES.map((r) => h('option', { value: r, selected: r === pw[k] }, RARITY_LABEL[r]))));
    const weight = (k: StatKey) =>
      h('label', {}, `${STAT_LABEL[k]} `, numBox(() => pw.w[k], (n) => { pw.w[k] = n; }, cp.w[k], POWER_RANGE.w[0], POWER_RANGE.w[1], 0.1, refresh));
    const cardW = (f: CardFx) =>
      h('label', {}, `${CARD_FX_NAME[f]} `, numBox(() => pw.card[f], (n) => { pw.card[f] = n; }, cp.card[f], POWER_RANGE.card[0], POWER_RANGE.card[1], 1, refresh));
    powerCard.replaceChildren(
      h('h2', {}, 'Power (พลังอุปกรณ์ ตัวละคร และค่าแนะนำแมพ/บอส)'),
      h('div', { class: 'muted' },
        'Power ของอุปกรณ์ = Σ น้ำหนัก × สเตตัส (รวมตีบวก) + น้ำหนักการ์ด × ผลการ์ดที่เสียบ · ' +
        'Power ตัวละคร = น้ำหนักเดียวกันกับสเตตัสก่อนตัวคูณอาชีพ (อาชีพ+เลเวล+อุปกรณ์+% การ์ด+เซ็ต+อัลบั้ม) + ผลการ์ดอื่น ๆ ไม่นับบัฟชั่วคราว · ' +
        'Power แนะนำ = ค่าเฉลี่ย 3 อาชีพของตัวอ้างอิงที่ใส่ของเฉลี่ยทุกช่อง (ชนิดใหม่สุดที่ถึงเลเวล): แมพฟาร์ม = เลเวลแรกของแมพ ใส่ของแมพก่อนหน้า · บอส = เลเวลบอส ใส่ของแมพนั้น · ห้องบอส × √จำนวนกุญแจ · ' +
        'มอนแรงขึ้น/อ่อนลง (ตัวคูณมอนและบอสในเมนู ปรับ มอน-บอส หรือแก้ในโค้ด) = ค่าแนะนำ × ⁴√(HP×ATK ตอนนี้ ÷ ตอนตั้งค่า 2026-11-30) กฎเดียวกับกุญแจ (HP+ATK ×2 = ×1.41) · ' +
        'สีเทียบกับค่าแนะนำ: เขียว/เหลือง/แดง ตามเกณฑ์ % · ปิดระบบ = ไม่แสดง Power ที่ไหนเลย · มีผลทันที · ตารางด้านล่างตามค่าในการ์ดนี้ แต่ตัวคูณสเตตัสไอเทม/น้ำหนักสุ่มสเตตัสที่ยังไม่บันทึกจะเห็นผลหลังบันทึก'),
      h('div', { class: 'row bal-line' }, flag('on'), flag('showRec'), flag('bossConfirm')),
      h('div', { class: 'row bal-line' }, num('green', 1), num('yellow', 1)),
      h('div', { class: 'row bal-line' }, rarity('farmRarity'), num('farmPlus', 1)),
      h('div', { class: 'row bal-line' }, rarity('bossRarity'), num('bossPlus', 1)),
      h('h3', {}, 'น้ำหนักต่อ 1 หน่วยสเตตัส'),
      h('div', { class: 'row bal-line' }, ...STAT_KEYS.map(weight)),
      h('h3', {}, 'น้ำหนักต่อ 1% ผลการ์ด'),
      h('div', { class: 'row bal-line' }, ...CARD_FX.map(cardW)),
      h('h3', {}, 'Power แนะนำที่ได้ (ตามค่าในหน้านี้)'),
      tableBox,
      h('h3', {}, 'ข้อมูลจากผู้เล่นจริง'),
      h('div', { class: 'muted' },
        'server เก็บเองทุกครั้ง (เปิด/ปิดค่าแนะนำก็เก็บ): ห้องบอสที่จบหลังบอสโผล่ (ชนะ/แพ้ อาชีพ เลเวล Power ตายกี่ครั้ง) และเวลา/การตายในแมพฟาร์ม · ' +
        'ช่วง = Power ของผู้เล่น ÷ ค่าแนะนำตอนนั้น (บอส × √กุญแจ) ทีละ 10% · "ชนะ ≥50% ตั้งแต่" = ช่วงต่ำสุดที่มีอย่างน้อย 5 คน-ไฟต์และชนะครึ่งหนึ่งขึ้นไป · ' +
        'ห้องที่ออกกันหมดก่อนจบไม่นับ · ลบข้อมูล = เจ้าของเท่านั้น'),
      statsBox,
    );
    drawTable();
  };
  // Power data from real play (server/admin-power.ts): loaded on demand, not on every redraw.
  const statsBox = h('div', {});
  const winPct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-');
  const loadStats = async (): Promise<void> => {
    statsBox.replaceChildren(h('div', { class: 'muted' }, 'กำลังโหลด…'));
    try {
      const d = await api<{ fights: FightGroup[]; farm: FarmGroup[] }>('GET', '/admin/power-stats');
      const bossName = (id: string) => MONSTERS[id]?.nameTh ?? id;
      const fights = d.fights.map((g) => {
        const room = Object.values(BOSS_ROOMS).find((r) => r.boss?.monster === g.boss);
        const rec = room ? recommendedFor(room.id) : null;
        const need = rec ? withKeys(rec.power, g.keys) : 0;
        const half = g.half === null ? 'ยังไม่พอ' : `ช่วง ${g.half}% (≈ ${fmtPower((need * g.half) / 100)})`;
        const classes = Object.keys(g.byCls) as (keyof typeof g.byCls)[];
        return h('div', { class: 'bal-line' },
          h('b', {}, `${bossName(g.boss)} ×${g.keys} กุญแจ`), ` · ${g.fights} ไฟต์ · ค่าแนะนำตอนนี้ ${fmtPower(need)} · ชนะ ≥50% ตั้งแต่ ${half}`,
          h('table', { class: 'bal-table' },
            h('tr', {}, h('th', {}, 'ช่วง Power'), h('th', {}, 'ทุกอาชีพ'), ...classes.map((c) => h('th', {}, CLASSES[c!]?.nameTh ?? String(c)))),
            ...g.all.map((b) => h('tr', {}, h('td', {}, `${b.band}%`), h('td', {}, `${b.wins}/${b.n} (${winPct(b.wins, b.n)})`),
              ...classes.map((c) => { const x = g.byCls[c!]?.find((y) => y.band === b.band); return h('td', {}, x ? `${x.wins}/${x.n}` : ''); })))));
      });
      const farm = d.farm.map((g) => h('div', { class: 'bal-line' },
        h('b', {}, ZONES[g.zone]?.nameTh ?? g.zone), ` · ${Math.round(g.minutes / 60)} ชม. · ตาย ${g.deaths} ครั้ง`,
        h('table', { class: 'bal-table' },
          h('tr', {}, h('th', {}, 'ช่วง Power'), h('th', {}, 'ชั่วโมง'), h('th', {}, 'ตาย'), h('th', {}, 'ตาย/ชม.')),
          ...g.bands.map((b) => h('tr', {}, h('td', {}, `${b.band}%`), h('td', {}, (b.minutes / 60).toFixed(1)), h('td', {}, String(b.deaths)), h('td', {}, String(b.perHour)))))));
      statsBox.replaceChildren(
        h('div', { class: 'row' },
          h('button', { onclick: () => void loadStats() }, '↻ โหลดใหม่'),
          h('button', { onclick: async () => {
            if (!confirm('ลบข้อมูลการสู้บอสและการฟาร์มที่เก็บไว้ทั้งหมด? (กู้คืนไม่ได้)')) return;
            try { await api('POST', '/admin/power-stats/reset'); await loadStats(); } catch (e) { alert((e as Error).message); }
          } }, '🗑 ลบข้อมูลทั้งหมด (เจ้าของ)')),
        h('h4', {}, 'ห้องบอส'), ...(fights.length ? fights : [h('div', { class: 'muted' }, 'ยังไม่มีข้อมูล')]),
        h('h4', {}, 'แมพฟาร์ม'), ...(farm.length ? farm : [h('div', { class: 'muted' }, 'ยังไม่มีข้อมูล')]),
      );
    } catch (e) {
      statsBox.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`), h('button', { onclick: () => void loadStats() }, 'ลองใหม่'));
    }
  };
  statsBox.append(h('button', { onclick: () => void loadStats() }, '📊 ดูข้อมูลจากผู้เล่น'));

  // ---------------------------------------------------------- skill effects' extra layer (src/shared/fxLayerTuning.ts)
  const fxCard = h('div', { class: 'card' });
  // level-up effect (owner 2026-11-25, src/client/levelUpFx.ts); its preview canvas stays across redraws
  const luCard = h('div', { class: 'card' });
  // dash effect (owner 2026-11-26, src/client/dashFx.ts): only the on/off switch here, the looks are per piece
  const dashCard = h('div', { class: 'card' });
  // water, wind and light (docs/systems/shaders.md); so far the water and light groups
  const shaderCard = h('div', { class: 'card' });
  const drawFx = (): void => {
    const a = draft.fxLayer;
    const ca = code.fxLayer;
    const refresh = (): void => { updateSummary(); };
    const num = (k: FxLayerNum, step: number) =>
      h('label', {}, FX_LAYER_NAME[k], numBox(() => a[k], (n) => { a[k] = n; }, ca[k], FX_LAYER_RANGE[k][0], FX_LAYER_RANGE[k][1], step, refresh));
    const on = h('input', { type: 'checkbox', checked: a.enabled, onchange: (e: Event) => { a.enabled = (e.target as HTMLInputElement).checked; refresh(); } });
    const deb = h('input', { type: 'checkbox', checked: a.debuffs, onchange: (e: Event) => { a.debuffs = (e.target as HTMLInputElement).checked; refresh(); } });
    const mergeOn = h('input', { type: 'checkbox', checked: a.mergeNums, onchange: (e: Event) => { a.mergeNums = (e.target as HTMLInputElement).checked; refresh(); } });
    const tickOn = h('input', { type: 'checkbox', checked: a.tickMerge, onchange: (e: Event) => { a.tickMerge = (e.target as HTMLInputElement).checked; refresh(); } });
    const ownOnly = h('input', { type: 'checkbox', checked: a.ownNumsOnly, onchange: (e: Event) => { a.ownNumsOnly = (e.target as HTMLInputElement).checked; refresh(); } });
    const smoothOn = h('input', { type: 'checkbox', checked: a.smoothShots, onchange: (e: Event) => { a.smoothShots = (e.target as HTMLInputElement).checked; refresh(); } });
    const droneOn = h('input', { type: 'checkbox', checked: a.droneFollow, onchange: (e: Event) => { a.droneFollow = (e.target as HTMLInputElement).checked; refresh(); } });
    const circlesOn = h('input', { type: 'checkbox', checked: a.circles, onchange: (e: Event) => { a.circles = (e.target as HTMLInputElement).checked; refresh(); } });
    const zoneCirclesOn = h('input', { type: 'checkbox', checked: a.zoneCircles, onchange: (e: Event) => { a.zoneCircles = (e.target as HTMLInputElement).checked; refresh(); } });
    const quarksOn = h('input', { type: 'checkbox', checked: a.quarks, onchange: (e: Event) => { a.quarks = (e.target as HTMLInputElement).checked; refresh(); } });
    const flag = (box: HTMLInputElement, changed: boolean, text: string) => h('label', { class: changed ? 'bal-changed' : '' }, box, text);
    // three.quarks: one switch per skill (QUARKS_SKILLS), grouped by class
    const qkBox = (s: QuarksSkill) => {
      const k = quarksKey(s);
      const box = h('input', { type: 'checkbox', checked: a[k], onchange: (e: Event) => { a[k] = (e.target as HTMLInputElement).checked; refresh(); } });
      return flag(box, a[k] !== ca[k], ` ${QUARKS_SKILLS[s]}`);
    };
    const qkRow = (title: string, ids: QuarksSkill[]) => h('div', { class: 'bal-group' }, h('b', {}, title), h('div', { class: 'row bal-line' }, ...ids.map(qkBox)));
    // the players' graphics window (src/client/gfxPrefs.ts)
    const GFX_LEVELS = ['ปิด', 'ต่ำ', 'กลาง', 'สูง'];
    const gfxPick = (k: 'gfxDefault' | 'gfxMax', label: string) => h('label', { class: a[k] !== ca[k] ? 'bal-changed' : '' }, label + ' ',
      h('select', { onchange: (e: Event) => { a[k] = Number((e.target as HTMLSelectElement).value); refresh(); drawFx(); } },
        ...GFX_LEVELS.map((t, i) => h('option', { value: String(i), selected: a[k] === i }, t)).reverse()));
    const gfxOn = h('input', { type: 'checkbox', checked: a.gfxMenu, onchange: (e: Event) => { a.gfxMenu = (e.target as HTMLInputElement).checked; refresh(); } });
    const tabsOn = h('input', { type: 'checkbox', checked: a.settingsTabs, onchange: (e: Event) => { a.settingsTabs = (e.target as HTMLInputElement).checked; refresh(); } });
    const keyHintOn = h('input', { type: 'checkbox', checked: a.menuKeyHints, onchange: (e: Event) => { a.menuKeyHints = (e.target as HTMLInputElement).checked; refresh(); } });
    const buffNumsOn = h('input', { type: 'checkbox', checked: a.buffTimeNums, onchange: (e: Event) => { a.buffTimeNums = (e.target as HTMLInputElement).checked; refresh(); } });
    const realFadeOn = h('input', { type: 'checkbox', checked: a.realFade, onchange: (e: Event) => { a.realFade = (e.target as HTMLInputElement).checked; refresh(); } });
    const enhSmoothOn =h('input', { type: 'checkbox', checked: a.enhAuraSmooth, onchange: (e: Event) => { a.enhAuraSmooth = (e.target as HTMLInputElement).checked; refresh(); } });
    const enhFrontOn = h('input', { type: 'checkbox', checked: a.enhOrbGlowFront, onchange: (e: Event) => { a.enhOrbGlowFront = (e.target as HTMLInputElement).checked; refresh(); } });
    const nearOn = h('input', { type: 'checkbox', checked: a.orbsNearBar, onchange: (e: Event) => { a.orbsNearBar = (e.target as HTMLInputElement).checked; refresh(); } });
    fxCard.replaceChildren(
      h('h2', {}, 'เอฟเฟกต์สกิล (ชั้นเสริม)'),
      h('div', { class: 'muted' }, 'แสงเรือง แสงบนพื้น และอนุภาคที่เกมวาดทับภาพเอฟเฟกต์ของสกิล ส่วนจอสั่นกับภาพค้างเกิดเฉพาะจอของคนที่ร่าย และเฉพาะตอนที่ท่าโดนมอน · ค่าของแต่ละท่าอยู่ใน src/client/fxLayer.ts (FX_RECIPES) ค่าในการ์ดนี้คูณทุกท่า · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' }, h('label', {}, on, ' เปิดชั้นเสริม'), h('label', {}, deb, ' แสดงดีบัฟบนตัวมอน (ไอคอนเหนือหลอด HP + เอฟเฟกต์บนตัว)')),
      h('div', { class: 'row bal-line' }, num('glow', 0.1), num('ground', 0.1), num('particles', 0.1)),
      h('div', { class: 'row bal-line' }, num('shake', 0.1), num('hitstopMs', 5), num('crit', 0.1)),
      h('div', { class: 'row bal-line' }, flag(circlesOn, a.circles !== ca.circles, ' วงเวทบนพื้น (ใต้มอนติดดีบัฟ ใต้ผู้เล่นติดบัฟ และพื้นที่สกิลวงกว้าง)'), flag(zoneCirclesOn, a.zoneCircles !== ca.zoneCircles, ' สกิลวงกว้างเป็นวงเวทอย่างเดียว (ปิด = ภาพพื้นที่เดิม)'), num('circleGlow', 0.1)),
      h('div', { class: 'row bal-line' }, num('slashLift', 0.05), num('craterBack', 0.05)),
      h('div', { class: 'muted' }, 'ภาพค้างจริง = ค่านี้ × ความหนักของท่า (0–1) และไม่เกิน 120 ms · ตอนนี้เปิดชั้นเสริมให้พายุดาบท่าเดียวก่อน'),
      h('h3', {}, 'เวลาที่เหลือของบัฟ'),
      h('div', { class: 'row bal-line' }, flag(buffNumsOn, a.buffTimeNums !== ca.buffTimeNums, ' ตัวเลขเวลาที่เหลือใต้ไอคอนบัฟ')),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด): ใต้ไอคอนบัฟสกิล (เหนือกรอบสกิล และใต้หลอด HP/MP) กับป้ายบัฟมุมซ้ายบน · ต่ำกว่า 1 นาที = วินาที (45) ต่ำกว่า 1 ชม. = นาที:วินาที (2:30) นานกว่านั้น = ชั่วโมงเต็ม (4h) · ป้ายรวม EXP/ดรอป ใช้เวลาของใบคูณหรือศาลเจ้าอันที่หมดก่อน ป้ายที่มีแค่ VIP ไม่มีตัวเลข · ปิด = แบบเดิม · มีผลทันที'),
      h('h3', {}, 'การจางหาย (มอนล่องหน ศพมอน ปีกตอนตาย)'),
      h('div', { class: 'row bal-line' }, flag(realFadeOn, a.realFade !== ca.realFade, ' จางจริง'), num('ghostAlpha', 0.01)),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด): กะลาสีผีล่องหน กัปตันผีตอนวาร์ป มอนที่ดำดิน/ดำน้ำ จางเหลือตามความทึบ (0.18 = บนพื้นสีเข้มแทบมองไม่เห็น) ศพมอนค่อย ๆ จางหาย และปีกจางตอนผู้เล่นตาย · ปิด: แบบเดิมก่อน 2026-12-01 ตัวยังทึบ หายแค่เงา · เป็นแค่ภาพ การตีโดน/ไม่โดนตัดสินที่ server · ความทึบมีผลทันที ส่วนสวิตช์มีผลกับการจางครั้งถัดไป'),
      h('h3', {}, 'อนุภาค three.quarks (ทดลอง)'),
      h('div', { class: 'row bal-line' }, flag(quarksOn, a.quarks !== ca.quarks, ' ใช้ three.quarks วาดอนุภาคของสกิล')),
      h('div', { class: 'row bal-line' }, num('quarksOthers', 0.05), num('quarksTouch', 0.05), num('quarksCap', 100)),
      h('div', { class: 'muted' }, 'สวิตช์ใหญ่นี้เปิด = ผู้เล่นโหลดไลบรารี three.quarks (~67 KB) แล้วท่าที่ติ๊กด้านล่างใช้อนุภาคใหม่ วาดทับภาพเดิมของท่า (อุกกาบาต ดาวตก ฝนเพลิง: ของที่ตกลงมาใช้อนุภาคแทนของเดิม) · ปิด = แบบเดิมทุกอย่าง ไม่โหลดไลบรารี · มีผลกับทุกคนทันทีหลังบันทึก'),
      ...CLASS_IDS.map((c, i) => qkRow(`${CLASSES[c].nameTh}:`, CLASSES[c].skills.map((s) => s.id).filter((id): id is QuarksSkill => id in QUARKS_SKILLS && (id !== 'dash' || i === 0)))),
      h('div', { class: 'muted' }, 'จำนวนอนุภาคจริง = ในโค้ด × "× อนุภาค" ด้านบน × "ของคนอื่น" (ถ้าไม่ใช่ท่าของเรา) × "จอสัมผัส" (ถ้าเล่นบนมือถือ/แท็บเล็ต) · ท่าของเราไม่ถูกลดด้วย "ของคนอื่น" และไม่ถูกตัด · บนจอเกิน "สูงสุด" = ท่าใหม่ของคนอื่นไม่วาดจนกว่าจะลดลง (0 = ไม่วาดของคนอื่นเลย)'),
      h('h3', {}, 'หน้าต่างตั้งค่าในเกม'),
      h('div', { class: 'row bal-line' }, flag(tabsOn, a.settingsTabs !== ca.settingsTabs, ' หน้าต่างตั้งค่าแบบแท็บ (ทั่วไป กราฟิก เสียง ปุ่ม)')),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด) = เมนู → ตั้งค่า เป็นหน้าแท็บ ทุกค่าอยู่ที่เดียว · ปิด = กลับไปแบบเดิม: ปุ่มเรียงลงมา และหน้าต่างกราฟิก / เสียง / ตั้งค่าปุ่ม แยกกัน · ค่าที่ผู้เล่นตั้งไว้ใช้ร่วมกันทั้งสองแบบ · มีผลตอนผู้เล่นเปิดหน้าตั้งค่าครั้งถัดไป'),
      h('h3', {}, 'ป้ายปุ่มลัดบนปุ่มเมนู'),
      h('div', { class: 'row bal-line' }, flag(keyHintOn, a.menuKeyHints !== ca.menuKeyHints, ' แสดงตัวอักษรปุ่มลัดเล็ก ๆ ที่มุมล่างขวาของปุ่ม (แถวไอคอนมุมขวาบน หน้าต่างเมนู ปุ่มลัดลอย)')),
      h('div', { class: 'muted' }, 'เปลี่ยนตามปุ่มที่ผู้เล่นตั้งเองในเมนู → ตั้งค่า → ปุ่ม · ปุ่มที่ไม่มีปุ่มลัด (หรือผู้เล่นลบปุ่มออก) ไม่มีป้าย · ซ่อนบนจอสัมผัส · มีผลทันที'),
      h('h3', {}, 'เมนูกราฟิกของผู้เล่น'),
      h('div', { class: 'row bal-line' }, flag(gfxOn, a.gfxMenu !== ca.gfxMenu, ' แสดงปุ่ม "กราฟิก" ในเมนูเกม'), gfxPick('gfxDefault', 'คุณภาพเริ่มต้น'), gfxPick('gfxMax', 'สูงสุดที่เลือกได้')),
      h('div', { class: 'row bal-line' }, num('gfxMid', 0.05), num('gfxLow', 0.05)),
      h('div', { class: 'muted' }, 'ผู้เล่นเลือกเองในเมนู → กราฟิก (เก็บในเครื่องผู้เล่น): คุณภาพอนุภาค สูง/กลาง/ต่ำ/ปิด, อนุภาคของคนอื่น เต็ม/ครึ่ง/ปิด, จอสั่น, ภาพค้างตอนโดน, เลขดาเมจเฉพาะของเรา · สูง = ตามค่าในการ์ดนี้ กลาง/ต่ำ = × ค่าด้านบน ปิด = ไม่ใช้ three.quarks และไม่มีอนุภาคชั้นเสริม (ภาพสกิลหลักยังอยู่) · คนที่ยังไม่เคยเลือกใช้ "คุณภาพเริ่มต้น" (เปลี่ยนแล้วมีผลกับเขาด้วย) · เลือกได้ไม่เกิน "สูงสุดที่เลือกได้" · ปิดปุ่ม = ทุกคนใช้ค่าเริ่มต้นและไม่สนค่าที่เคยเลือก · "เห็นเฉพาะเลขดาเมจของตัวเอง" ด้านล่างเปิดอยู่ = ผู้เล่นปิดเองไม่ได้'),
      h('h3', {}, 'ตัวเลขดาเมจ (ลดอาการกระตุกตอนมอนเยอะ)'),
      h('div', { class: 'row bal-line' },
        num('maxNums', 5),
        flag(mergeOn, a.mergeNums !== ca.mergeNums, ' รวมเลขที่โดนพร้อมกัน'),
        num('mergeSec', 0.05),
        flag(ownOnly, a.ownNumsOnly !== ca.ownNumsOnly, ' เห็นเฉพาะเลขดาเมจของตัวเอง'),
      ),
      h('div', { class: 'row bal-line' }, flag(tickOn, a.tickMerge !== ca.tickMerge, ' รวมเลขดาเมจต่อเนื่อง (ไฟ/พิษ) ของเราเป็นก้อนเดียว'), num('tickHold', 0.1)),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด, เจ้าของ 2026-12-02): ทิกไฟ/พิษ/ปฏิกิริยาต่อเนื่องที่เราทำกับเป้าเดียวกัน บวกเข้าเลขก้อนเดียวที่นับขึ้นเรื่อย ๆ ลอยเหนือเลขตีปกติ ไฟ = ส้ม พิษ = เขียว ทิกคริก็บวกเข้าก้อนเดียวกัน · ก้อนค้างรอทิกถัดไปตามเวลาที่ตั้ง (ค่าในโค้ด 1.5 วิ ทิกทุก 1 วิจึงต่อกันจนไฟ/พิษหมด) แล้วค่อยจาง · เลขทิกของคนอื่นยังเป็นเลขเล็กแบบเดิม · แค่หน้าตา ดาเมจไม่เปลี่ยน · ปิด = เลขเล็กทีละทิกแบบเดิม'),
      h('div', { class: 'muted' }, 'ตัวเลขบนจอสูงสุด: เกินแล้วอันเก่าสุดหาย (ค่าในโค้ด 40 เดิม 120) · รวมเลข: ดาเมจบนเป้าเดียวกันในช่วงเวลานี้รวมเป็นเลขเดียว (คริรวมกับคริ ธรรมดารวมกับธรรมดา เลขที่ตัวเองโดนก็รวม) · เห็นเฉพาะของตัวเอง: เห็นแค่ดาเมจที่ตัวเองตีและที่ตัวเองโดน (server ไม่ส่งของคนอื่นมาเลย) ข้อความอื่นยังเห็นเหมือนเดิม'),
      h('h3', {}, 'กระสุน'),
      h('div', { class: 'row bal-line' }, flag(smoothOn, a.smoothShots !== ca.smoothShots, ' กระสุนบินลื่น (ไม่ดึงกลับตาม server)')),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด): เบราว์เซอร์ให้กระสุนบินต่อเอง ตำแหน่งจาก server ดันไปข้างหน้าครึ่งหนึ่งของปิง ห่างนิดหน่อยค่อย ๆ ขยับเข้า ห่างเกิน 3 หน่วยค่อยกระโดด · ปิด: แบบเดิม กระสุนกระโดดไปตำแหน่งของ server ทุกครั้งที่ข้อมูลมา (เห็นกระตุกตอนยิงเยอะ เช่น Bullet Storm) · เป็นแค่ภาพ ดาเมจยังตัดสินที่ server'),
      h('h3', {}, 'โดรนสนับสนุน (มือปืน)'),
      h('div', { class: 'row bal-line' }, flag(droneOn, a.droneFollow !== ca.droneFollow, ' โดรนบินตามลื่น'), num('droneSpeed', 0.5), num('droneDist', 0.1)),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด): โดรนเป็นตัวเดียวตลอดอายุสกิล บินตามหลังไหล่ตัวละครเหมือนสัตว์เลี้ยง ลอยขึ้นลงเบา ๆ หันไปทางมอนตอนยิง หมดเวลา/ตาย/เปลี่ยนแมพแล้วหายไป · ปิด: แบบเดิม วาดภาพโดรนใหม่ที่ไหล่ทุกนัด · ความเร็วตามยิ่งมากยิ่งติดตัว ระยะห่าง 1 = ตำแหน่งที่ server ใช้ปล่อยกระสุน · เป็นแค่ภาพ ดาเมจ/ระยะ/จังหวะยิงตัดสินที่ server'),
    );
    // In-game screen parts (owner 2026-11-24: one card for the item slots, name plates, chat bubbles and HP/MP orbs).
    uiCard.replaceChildren(
      h('h2', {}, 'หน้าตา UI ในเกม'),
      h('div', { class: 'muted' }, 'กรอบและขนาดของส่วนต่าง ๆ บนจอเกม · ย้าย/ย่อขยาย/ซ่อนหน้าต่างและ HUD อยู่ที่แท็บ ', h('a', { href: '#hudLayout' }, 'จัดหน้าจอเกม')),
      h('h3', {}, 'ช่องไอเทม (ทุกหน้าต่าง)'),
      h('div', { class: 'row bal-line' }, num('slotCorner', 0.1), num('slotInset', 0.1), num('slotIcon', 0.05)),
      h('div', { class: 'muted' }, 'ปรับกรอบช่องไอเทมทุกช่องพร้อมกัน (กระเป๋า ช่องสวม คลัง ร้าน ตลาด เทรด ตีบวก แฟชั่น) · 1 = ค่าในโค้ด'),
      h('h3', {}, 'กรอบชื่อและป้ายชื่อ'),
      h('div', { class: 'row bal-line' }, num('paperPlate', 0.05), num('plateMaxW', 10), num('platePadY', 1), num('platePadX', 1)),
      h('div', { class: 'row bal-line' }, num('plateLift', 1)),
      h('div', { class: 'muted' }, 'ยกป้ายชื่อผู้เล่น (ชื่อ เลเวล HP ของคนอื่น และกรอบชื่อของตัวเอง) พร้อมฟองแชทให้สูงขึ้นเป็นพิกเซลบนจอ 0 = ตำแหน่งเดิม ติดลบ = ต่ำลง · ไม่รวมป้ายมอน'),
      h('h3', {}, 'ฟองแชท'),
      h('div', { class: 'row bal-line' }, num('paperBubble', 0.05), num('bubbleMaxW', 10), num('bubblePadY', 1), num('bubblePadX', 1)),
      h('div', { class: 'muted' }, 'กรอบชื่อ/ฟองแชทยืดตามความยาวข้อความเอง (9 ช่อง ซ้ำขอบเรียบ มุมและลายกลางไม่ถูกบีบ) ความกว้างสุดใช้กับชื่อ/ฟองธรรมดาด้วย ขอบในใช้กับกรอบกระดาษ · กรอบชื่อเปลี่ยนเมื่อมีคนสวม/ถอดหรือรีโหลด'),
      h('h3', {}, 'รอยเท้าออร่า (ของแต่งตัว)'),
      h('div', { class: 'row bal-line' }, num('paperFoot', 0.1)),
      h('div', { class: 'muted' }, 'ขนาดออร่า/ความทึบ/ระยะรอยเท้ารายชิ้นอยู่ในแท็บ ', h('a', { href: '#cos' }, 'ของแต่งตัว')),
      h('h3', {}, 'ตำแหน่งลูกแก้ว HP/MP'),
      h('div', { class: 'row bal-line' }, flag(nearOn, a.orbsNearBar !== ca.orbsNearBar, ' ลูกแก้วชิดแถบสกิล (ปิด = มุมล่างซ้าย/ขวาของจอ)')),
      h('div', { class: 'muted' }, 'เปิด (ค่าในโค้ด): บนจอคอมกว้าง ≥ 1000px ลูกแก้ว HP ชิดซ้ายของแถบสกิล MP ชิดขวา ดูเป็นแผงเดียวกัน (จอกว้าง ≥ 1850px แชทกับข้อความระบบลงมาที่มุมซ้ายล่าง) · จอแคบกว่านั้นและมือถือใช้มุมจอเหมือนเดิม (มือถือใช้แถบ HP/MP อยู่แล้ว) · ผู้เล่นที่เลือก "HP/MP: แถบ" ในเกมไม่ได้รับผล · มีผลกับทุกคนทันทีหลังบันทึก'),
    );
    // The enhance aura and orbs' looks sit in the forge card (auraBox), next to the levels they start at.
    auraBox.replaceChildren(
      h('h3', {}, 'ออร่าและลูกแก้วตีบวก: หน้าตา'),
      h('div', { class: 'muted' }, 'ระดับที่ออร่า/ลูกแก้วเริ่มมี ตั้งด้านบน · ค่าด้านล่างเป็นแค่ภาพ'),
      h('div', { class: 'row bal-line' }, flag(enhSmoothOn, a.enhAuraSmooth !== ca.enhAuraSmooth, ' ขอบนุ่ม (ไม่กะพริบ)'), num('enhAuraPulse', 0.01), num('enhAuraBreath', 0.01), num('enhAuraSpeed', 0.5)),
      h('div', { class: 'muted' }, 'ขอบนุ่ม เปิด (ค่าในโค้ด): ภาพแสงกรองแบบนุ่ม ขอบไม่กระโดดตอนหดขยาย · ปิด = ขอบพิกเซลแบบเดิม ซึ่งกะพริบตอนหดขยาย ยิ่ง +13/+15 (ใหญ่และสว่าง) ยิ่งเห็นชัด · หดขยาย 0.08 = ขนาด ±8% (ค่าเดิม) ยิ่งน้อยยิ่งนิ่ง · สว่างหรี่ 0 = ความสว่างคงที่ (ค่าเดิม) ใส่ 0.1–0.2 ให้หายใจด้วยความสว่างแทนขนาดได้ · ความเร็ว 3 = รอบละราว 2 วินาที · ประกายที่ลอยขึ้นจากออร่ายังเหมือนเดิม · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' }, num('enhAuraGlow', 0.05)),
      h('div', { class: 'row bal-line' }, num('enhSparkGlow', 0.05), num('enhSparkRate', 0.1), num('enhSparkFadeIn', 0.05)),
      h('div', { class: 'row bal-line' }, flag(enhFrontOn, a.enhOrbGlowFront !== ca.enhOrbGlowFront, ' แสงลูกแก้วตีบวกอยู่หน้าลูก (ปิด = หลังลูก)'), num('enhOrbBackFade', 0.1)),
      h('div', { class: 'muted' }, 'ประกาย = จุดแสงที่ลอยขึ้นจากออร่า +10 ขึ้นไป (ในโค้ด +10/+13/+15 = 3/6/12 ต่อวิ) เวลาค่อย ๆ สว่าง 0 = สว่างทันทีแบบเดิม · แสงลูกแก้วหน้าลูก (ค่าในโค้ด) = แสงทับตัวลูก ดูสว่าง · หลังลูก = ตัวลูกคมกว่า แสงหรี่ลงเล็กน้อย · ทั้งสองแบบไม่กะพริบ · แสงลูกแก้วที่อยู่หลังตัวจางลง: ตอนวิ่ง ขา/แขนที่ขยับตัดแสงของลูกด้านหลังต่างกันทุกเฟรม ค่านี้ทำให้แสงของลูกด้านหลังจางลง (ค่าในโค้ด 1 = หายหมด, 0 = แบบเดิม)'),
      h('div', { class: 'row bal-line' }, num('paperOrbLight', 0.01), num('paperOrbShade', 0.05)),
      h('div', { class: 'muted' }, 'ภาพลูกแก้วตีบวก (กระดาษ): ส่วนที่ขาวกว่าค่าแรกเป็นสีเน้น ค่าที่สองคือความสว่างส่วนมืดสุด · ลูกแก้วเปลี่ยนทันที'),
    );
    // level-up effect: worn as a cosmetic since 2026-11-25, its looks are set per piece on the cosmetics bench
    const luOn = h('input', { type: 'checkbox', checked: a.luNew, onchange: (e: Event) => { a.luNew = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    luCard.replaceChildren(
      h('h2', {}, 'เอฟเฟกต์เลเวลอัป'),
      h('div', { class: 'row bal-line' }, flag(luOn, a.luNew !== ca.luNew, ' เปิดเอฟเฟกต์เลเวลอัปของแต่งตัว (ปิด = ทุกคนเห็นเสาแสงสีทองแบบเดิม)')),
      h('div', { class: 'muted' }, 'เอฟเฟกต์เลเวลอัปเป็นของแต่งตัวแล้ว 6 แบบ (วงเวทมิติ พายุเพลิง สายฟ้าฟาด พายุใบไม้ ดาวตก เงารัตติกาล) คนที่ไม่ได้สวมเห็นเสาแสงสีทองแบบเดิม · สี ขนาด เวลา สวิตช์รายส่วน และปุ่มดูตัวอย่าง อยู่ที่ /admin แท็บ "ของแต่งตัว" แท็บย่อย "เอฟเฟกต์เลเวลอัป" (ปรับแยกทีละแบบ) · ราคาและซ่อน/แสดงอยู่ที่แท็บ "จัดการของแต่งตัว" · คนอื่นเห็นตามแบบที่คนเลเวลอัปสวม ตามเมนูกราฟิกของแต่ละคน'),
    );
    const SHADER_LEVELS = ['ปิด', 'ต่ำ', 'สูง'];
    const shaderPick = (k: 'shaderDefault' | 'shaderTouchDefault' | 'shaderMax', label: string) => h('label', { class: a[k] !== ca[k] ? 'bal-changed' : '' }, label + ' ',
      h('select', { onchange: (e: Event) => { a[k] = Number((e.target as HTMLSelectElement).value); refresh(); drawFx(); } },
        ...SHADER_LEVELS.map((t, i) => h('option', { value: String(i), selected: a[k] === i }, t)).reverse()));
    const shaderOn = h('input', { type: 'checkbox', checked: a.shader, onchange: (e: Event) => { a.shader = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const waterOn = h('input', { type: 'checkbox', checked: a.shWater, onchange: (e: Event) => { a.shWater = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const fallsOn = h('input', { type: 'checkbox', checked: a.harborFalls, onchange: (e: Event) => { a.harborFalls = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const postOn = h('input', { type: 'checkbox', checked: a.shPost, onchange: (e: Event) => { a.shPost = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const shaftsOn = h('input', { type: 'checkbox', checked: a.shShafts, onchange: (e: Event) => { a.shShafts = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const windOn = h('input', { type: 'checkbox', checked: a.shWind, onchange: (e: Event) => { a.shWind = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    const memFlag = (k: 'memHalf' | 'memLazy' | 'memSlowUpload', label: string) =>
      flag(h('input', { type: 'checkbox', checked: a[k], onchange: (e: Event) => { a[k] = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } }), a[k] !== ca[k], label);
    const moveFlag = (k: 'shLightMove' | 'lmShaft' | 'lmCloud' | 'lmFlicker' | 'lmTone', label: string) =>
      flag(h('input', { type: 'checkbox', checked: a[k], onchange: (e: Event) => { a[k] = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } }), a[k] !== ca[k], label);
    // Each map's tone, mist and shafts (sceneGrade.ts): the draft keeps only what differs from the code.
    const setGrade = <K extends keyof SceneGrade>(id: string, k: K, v: SceneGrade[K]): void => {
      const g: Partial<SceneGrade> = { ...draft.sceneGrade[id], [k]: v };
      if (v === codeSceneGrade(id)[k]) delete g[k];
      if (Object.keys(g).length) draft.sceneGrade[id] = g;
      else delete draft.sceneGrade[id];
    };
    const gradeRow = (id: string, name: string): HTMLElement => {
      const grade = () => sceneGradeOf(id, draft.sceneGrade);
      const codeGrade = codeSceneGrade(id);
      const title = h('td', { class: draft.sceneGrade[id] ? 'bal-changed' : '' }, name);
      const changed = (): void => { title.classList.toggle('bal-changed', !!draft.sceneGrade[id]); refresh(); };
      const tint = h('input', { type: 'color', value: grade().tint, title: `ค่าในโค้ด: ${codeGrade.tint}`, onchange: (e: Event) => { setGrade(id, 'tint', (e.target as HTMLInputElement).value.toLowerCase()); changed(); } });
      const cell = (k: SceneGradeKey, step: number) =>
        h('td', {}, numBox(() => grade()[k], (n) => setGrade(id, k, n), codeGrade[k], ...SCENE_GRADE_RANGE[k], step, changed));
      return h('tr', {}, title, h('td', {}, tint), cell('tintK', 0.01), cell('saturation', 0.01), cell('brightness', 0.01), cell('mist', 0.1), cell('shaft', 0.1), cell('cloud', 0.1), cell('flicker', 0.1),
        h('td', {}, h('button', { type: 'button', onclick: () => { delete draft.sceneGrade[id]; refresh(); drawFx(); } }, 'คืนค่า')));
    };
    const gradeMaps = [...Object.keys(GENERATED_ZONES).map((id) => ({ id, nameTh: ZONES[id].nameTh })), ...customDefs()];
    shaderCard.replaceChildren(
      h('h2', {}, 'น้ำ ลม และแสง (shader)'),
      h('div', { class: 'row bal-line' }, flag(shaderOn, a.shader !== ca.shader, ' เปิดเอฟเฟกต์ shader (ปิด = ทุกคนเห็นภาพแบบเดิม)'), flag(waterOn, a.shWater !== ca.shWater, ' น้ำและทะเลเมฆขยับ')),
      h('div', { class: 'row bal-line' }, shaderPick('shaderDefault', 'เริ่มต้นบนคอม'), shaderPick('shaderTouchDefault', 'เริ่มต้นบนจอสัมผัส'), shaderPick('shaderMax', 'สูงสุดที่เลือกได้')),
      h('div', { class: 'muted' }, 'ผู้เล่นเลือกเองในเมนู → ตั้งค่า → กราฟิก แถว "น้ำ ลม และแสง" (เก็บในเครื่องผู้เล่น) ไม่เกิน "สูงสุดที่เลือกได้" · คนที่ยังไม่เคยเลือกใช้ค่าเริ่มต้นของจอแบบนั้น · แถวนี้อยู่ในแท็บกราฟิก ถ้าซ่อนเมนูกราฟิก ทุกคนใช้ค่าเริ่มต้น · เบราว์เซอร์ที่วาดด้วย CPU ถูกบังคับปิด · มีผลทันที'),
      h('h3', {}, 'โหมดประหยัดแรม (มือถือ)'),
      h('div', { class: 'row bal-line' }, h('label', { class: a.memMode !== ca.memMode ? 'bal-changed' : '' }, 'ใช้กับ ',
        h('select', { onchange: (e: Event) => { a.memMode = Number((e.target as HTMLSelectElement).value); refresh(); drawFx(); } },
          ...['ไม่มีใคร (ปิด)', 'จอสัมผัส (มือถือ แท็บเล็ต)', 'ทุกคน'].map((t, i) => h('option', { value: String(i), selected: a.memMode === i }, t))))),
      h('div', { class: 'row bal-line' }, memFlag('memHalf', ' ภาพครึ่งขนาด'), num('memHalfMin', 64)),
      h('div', { class: 'row bal-line' }, memFlag('memLazy', ' โหลดมอนและคลาสเมื่อเห็นบนจอ คืนแรมเมื่อไม่เห็น'), num('memFreeSec', 5)),
      h('div', { class: 'row bal-line' }, memFlag('memSlowUpload', ' ไม่ส่งภาพทั้งหมดขึ้นการ์ดจอตอนโหลดเสร็จ')),
      h('div', { class: 'muted' }, 'iPhone 11 เด้งออกหลังโหลดถึง 100% เพราะเกมโหลดภาพทุกชั้นรวม ~1.6 GB (ตอนแตกเป็นพิกเซล) แล้วส่งขึ้นการ์ดจอทีเดียว เกินที่ Safari ให้ 1 แท็บใช้ · ภาพครึ่งขนาด: ตัวละคร มอน เอฟเฟกต์สกิล และพื้น ที่ด้านยาวตั้งแต่ค่าที่ตั้ง ใช้ไฟล์ครึ่งกว้างครึ่งสูงที่ build ทำไว้ (กินแรม ¼) · โหลดเมื่อเห็น: มอนและคลาสของคนอื่นโหลดตอนโผล่บนจอครั้งแรก (หายไปครู่หนึ่งก่อนภาพมา) คลาสของตัวเองโหลดก่อนเข้าเกม · มีผลตอนผู้เล่นเปิดหน้าเกมใหม่ (อ่านก่อนล็อกอิน) · ตอน npm run dev ไม่มีไฟล์ครึ่งขนาด จึงไม่ย่อและไม่โหลดเมื่อเห็น'),
      h('h3', {}, 'ทะเลเมฆชั้น 2 และน้ำท่าเรือ'),
      h('div', { class: 'row bal-line' }, num('cloudDrift', 0.1), num('waterSpeed', 0.1), num('waterWave', 0.1), num('waterFoam', 0.1)),
      h('div', { class: 'muted' }, 'ต่ำ: ภาพเมฆเลื่อนเอง น้ำ 2 ชั้นเลื่อนคนละทิศ · สูง: + เมฆมีก้อนลอยซ้อนอีกชั้นและขอบบิดเบา ๆ น้ำมีคลื่น เส้นฟองขาวรอบแพ และประกาย · ปิด: ฟ้าวาดด้วยโค้ดแบบเดิม'),
      h('h3', {}, 'ขอบเมืองท่าเรือ'),
      h('div', { class: 'row bal-line' }, flag(fallsOn, a.harborFalls !== ca.harborFalls, ' น้ำตกขอบเมืองลงทะเลเมฆ (ปิด = ขอบน้ำตัดแบบเดิม)'), num('harborFallDepth', 0.5)),
      h('div', { class: 'muted' }, 'ขอบน้ำโค้งแบบกระดาษฉีกมีฟองขาว ด้านที่หันเข้ากล้องมีม่านน้ำไหลลงหายในเมฆ · เห็นทุกระดับรวม "ปิด" (ระดับปิดเป็นภาพนิ่ง) ไม่ขึ้นกับสวิตช์ shader ด้านบน · มีผลตอนผู้เล่นเข้าแมพครั้งถัดไป · ไม่เปลี่ยนพื้นที่เดิน'),
      h('div', { class: 'row bal-line' }, num('harborDeckHeight', 0.1)),
      h('div', { class: 'muted' }, 'แพไม้ยกสูงเหนือน้ำ: ใต้ขอบด้านที่หันเข้ากล้องมีไม้หนา เสาปักน้ำมีวงฟอง และเงาบนน้ำ · เห็นทุกระดับ · 0 = แบนแบบเดิม · มีผลตอนผู้เล่นเข้าแมพครั้งถัดไป · ไม่เปลี่ยนพื้นที่เดิน'),
      h('h3', {}, 'บ่อน้ำ ลาวา และน้ำวน'),
      h('div', { class: 'row bal-line' }, num('lavaWave', 0.1), num('whirlTwist', 0.1), num('whirlGlow', 0.1)),
      h('div', { class: 'muted' }, 'บ่อน้ำและลาวากระเพื่อมเฉพาะระดับสูง (บ่อน้ำแข็งนิ่งเสมอ แรงคลื่นใช้ค่า "แรงคลื่น" ด้านบน) · น้ำวน: ต่ำ = แถบสว่างหมุนเข้ากลาง สูง = + เกลียวบิดและกลางวนมืดเต้นช้า ๆ · คลื่นฟองรอบน้ำวนในห้องคราเคนโยกเบา ๆ ทั้งต่ำและสูง'),
      h('h3', {}, 'ลม: ต้นไม้ หญ้า และเรือ'),
      h('div', { class: 'row bal-line' }, flag(windOn, a.shWind !== ca.shWind, ' ลม (ปิด = ต้นไม้ หญ้า และเรือนิ่งแบบเดิม)')),
      h('div', { class: 'row bal-line' }, num('windK', 0.1), num('windSpeed', 0.1), num('windDir', 15)),
      h('div', { class: 'row bal-line' }, num('swayTree', 0.1), num('swayGrass', 0.1), num('swayShip', 0.1)),
      h('div', { class: 'muted' }, 'ต่ำ: ต้นไม้ พุ่ม เฟิร์น กก ปาล์ม และสาหร่ายบนหินโยกจากโคน · สูง: + หญ้าและดอกไม้บนพื้นไหว เรือใหญ่ในท่าเรือโคลงทั้งลำ · ธงและใบเรือยังนิ่ง (รอภาพที่แยกผ้ากับเสา) · แรงลมคูณกับทั้ง 3 อย่าง · ภาพแผนที่และเงาใต้ของไม่ไหว · มีผลทันที'),
      h('h3', {}, 'แสงทั้งจอ'),
      h('div', { class: 'row bal-line' }, flag(postOn, a.shPost !== ca.shPost, ' แสงทั้งจอ (ปิด = ไม่มีขอบมืด โทนสี ลำแสง และหมอกไหล)'), flag(shaftsOn, a.shShafts !== ca.shShafts, ' ลำแสงแดด')),
      h('div', { class: 'row bal-line' }, num('vignette', 0.01), num('bossRoomPostK', 0.05), num('mistFlow', 0.1)),
      h('div', { class: 'row bal-line' }, num('shaftK', 0.1), num('shaftSpeed', 0.1), num('shaftAngle', 1)),
      h('div', { class: 'row bal-line' }, num('shaftLen', 0.1), num('shaftPool', 0.1)),
      h('div', { class: 'muted' }, 'แสงอยู่ในแมพ (เจ้าของ 2026-11-29): ลำแสงลอดช่องเมฆชั้นเดียวกับเงาเมฆ ติดพื้น เดินแล้วอยู่ที่เดิม ลอยไปตามลม · "ทิศแสงแดด" = ฝั่งที่แสงมา (ค่าในโค้ด −28 = ซ้ายบน) ลำแสงพุ่งออกจากฝั่งนั้น · ลำแสงมีในทุกระดับ (เงาเมฆเฉพาะสูง) · เงาใต้ตัวละครและของประดับเป็นวงกลม ไม่มีทิศ'),
      h('div', { class: 'muted' }, 'ต่ำ: ขอบมืด + ย้อมสีแมพ + ลำแสง · สูง: + ริ้วในลำแสง ความอิ่มสี ความสว่าง และหมอกไหลเป็นริ้ว · ป้ายชื่อ เลขดาเมจ และ HUD ไม่โดน · ความอิ่มสี/ความสว่างที่ไม่ใช่ 1 ต้องคัดลอกภาพจอทุกเฟรม (กินเครื่องกว่า โดยเฉพาะมือถือ)'),
      h('h3', {}, 'แสงขยับ'),
      h('div', { class: 'row bal-line' }, moveFlag('shLightMove', ' แสงขยับ (ปิด = แสงนิ่งแบบเดิม)')),
      h('div', { class: 'row bal-line' }, moveFlag('lmShaft', ' ลำแสงส่ายและระยิบ'), num('lmShaftK', 0.1), num('lmShaftSpeed', 0.1)),
      h('div', { class: 'row bal-line' }, moveFlag('lmCloud', ' เงาเมฆผ่านพื้น'), num('lmCloudK', 0.1), num('lmCloudSpeed', 0.1)),
      h('div', { class: 'row bal-line' }, moveFlag('lmFlicker', ' แสงไฟกะพริบ'), num('lmFlickerK', 0.1), num('lmFlickerSpeed', 0.1)),
      h('div', { class: 'row bal-line' }, moveFlag('lmTone', ' ลำแสงสว่างขึ้นลงช้า ๆ'), num('lmToneK', 0.1), num('lmToneSpeed', 0.1)),
      h('div', { class: 'muted' }, 'สีพื้นของแมพไม่ขยับ (เจ้าของ 2026-11-29) · ต่ำ: ลำแสงเอียงโยกรอบทิศแสงแดด + ลำแสงสว่างขึ้นลง (±25% รอบละ 40 วิ) + แสงไฟกะพริบ (ย้อมส้มทั้งจอ พื้นจึงกะพริบ ค่าในโค้ดปิด) · สูง: + ริ้วในลำแสงไหล (ระยิบ) และเงาเมฆลอยตามทิศลม (ใช้ "ทิศลมบนจอ" ด้านบน) ติดพื้นเวลาเดิน · ปิด: ไม่ขยับ · แมพไหนมีเงาเมฆ/แสงไฟกะพริบ ตั้งในคอลัมน์ "× เงาเมฆ" และ "× แสงไฟกะพริบ" ของตารางด้านล่าง · ห้องบอส × ตาม "× ขอบมืดและแสงในห้องบอส"'),
      h('h3', {}, 'โทนสี หมอก ลำแสง เงาเมฆ และแสงไฟ ต่อแมพ'),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'แมพ'), ...(Object.keys(SCENE_GRADE_NAME) as (keyof SceneGrade)[]).map((k) => h('th', {}, SCENE_GRADE_NAME[k])), h('th', {}, ''))),
        h('tbody', {}, ...gradeMaps.map((z) => gradeRow(z.id, z.nameTh))))),
      h('div', { class: 'muted' }, `แรงย้อม 0 = ไม่ย้อม · ลำแสง 0 = แมพนั้นไม่มี (สีลำแสงอ่อนตามสีย้อม) · หมอก × มีผลเฉพาะแมพที่มีหมอกลอยอยู่แล้ว (บึง หิมะ ภูเขาไฟ สุสานเรือผี วังวน) ตอนระดับสูง ช่วง ${SCENE_GRADE_RANGE.mist[0]}–${SCENE_GRADE_RANGE.mist[1]} · ห้องบอสไม่ย้อม ไม่มีลำแสง และหมอกไม่หนาขึ้น`),
    );
    const dashOn = h('input', { type: 'checkbox', checked: a.dashNew, onchange: (e: Event) => { a.dashNew = (e.target as HTMLInputElement).checked; refresh(); drawFx(); } });
    dashCard.replaceChildren(
      h('h2', {}, 'เอฟเฟกต์แดช'),
      h('div', { class: 'row bal-line' }, flag(dashOn, a.dashNew !== ca.dashNew, ' เปิดเอฟเฟกต์แดชของแต่งตัว (ปิด = ทุกคนเห็นแดชแบบเดิม)')),
      h('div', { class: 'muted' }, 'เอฟเฟกต์แดชเป็นของแต่งตัว 6 แบบ (ลมฟ้า เพลิง สายฟ้า ใบไม้ ดาว เงา) ใช้กับปุ่มแดชของทุกอาชีพ ไม่รวมสกิลที่พุ่งตัว คนที่ไม่ได้สวมเห็นแดชแบบเดิม · สี ขนาด เวลา สวิตช์รายส่วน และปุ่มดูตัวอย่าง อยู่ที่ /admin แท็บ "ของแต่งตัว" แท็บย่อย "เอฟเฟกต์แดช" (ปรับแยกทีละแบบ) · ราคาและซ่อน/แสดงอยู่ที่แท็บ "จัดการของแต่งตัว" · คนอื่นเห็นตามแบบที่คนแดชสวม ตามเมนูกราฟิกของแต่ละคน'),
    );
  };

  // ---------------------------------------------------------- one magic circle and code effects per skill (owner 2026-11-18)
  const circleCard = h('div', { class: 'card' });
  const drawCircles = (): void => {
    const a = draft.fxLayer;
    const ca = code.fxLayer;
    const refresh = (): void => { updateSummary(); };
    const extrasOn = h('input', { type: 'checkbox', checked: a.extras, onchange: (e: Event) => { a.extras = (e.target as HTMLInputElement).checked; refresh(); } });
    /** One skill's entry, made only once something differs (an empty entry is dropped on save). */
    const ent = (id: string): SkillFxTune => (a.skills[id] ??= {});
    const row = (id: string, name: string): HTMLElement => {
      const d = circleDesign(id);
      const pic = h('span', { class: 'circ-pic' });
      if (d) {
        for (const [part, speed] of [['outer', d.spin], ['inner', d.spin * d.inner]] as const) {
          const c = document.createElement('canvas');
          c.width = c.height = 96;
          const g = c.getContext('2d')!;
          (part === 'outer' ? drawOuter : drawInner)(g, 96, d);
          // Tint the white picture in the skill's colour.
          g.globalCompositeOperation = 'source-in';
          g.fillStyle = part === 'outer' ? d.color : d.color2;
          g.fillRect(0, 0, 96, 96);
          c.style.animation = `circ-spin ${(Math.PI * 2 / Math.max(0.05, Math.abs(speed))).toFixed(1)}s linear infinite ${speed < 0 ? 'reverse' : 'normal'}`;
          pic.append(c);
        }
      }
      const t = a.skills[id] ?? {};
      const box = (k: 'circle' | 'extra', text: string) => {
        const inp = h('input', { type: 'checkbox', checked: t[k] !== false, onchange: (e: Event) => { ent(id)[k] = (e.target as HTMLInputElement).checked; refresh(); } });
        return h('label', { class: t[k] === false ? 'bal-changed' : '' }, inp, text);
      };
      const num = (k: keyof typeof SKILL_FX_RANGE, label: string) =>
        h('label', {}, label, numBox(() => a.skills[id]?.[k] ?? 1, (n) => { ent(id)[k] = n; }, 1, SKILL_FX_RANGE[k][0], SKILL_FX_RANGE[k][1], 0.1, refresh));
      const fx = skillExtras(id);
      return h('div', { class: 'row bal-line circ-row' }, pic, h('b', { style: 'min-width:120px' }, name),
        box('circle', ' วงเวท'), num('size', '×ขนาด'), num('speed', '×หมุน'), num('bright', '×สว่าง'),
        fx.length ? box('extra', ` เอฟเฟกต์ (${fx.join(', ')})`) : h('span', { class: 'muted' }, 'ไม่มีเอฟเฟกต์โค้ด'),
        fx.length ? num('extraK', '×แรง') : h('span'));
    };
    const FALLBACK_NAME: Record<string, string> = {
      buff_attack: 'บัฟโจมตี (ไม่รู้สกิล)', buff_guard: 'บัฟป้องกัน (ไม่รู้สกิล)', buff_speed: 'บัฟความเร็ว (ไม่รู้สกิล)',
      debuff_stun: 'ดีบัฟสตัน', debuff_dot: 'ดีบัฟติดไฟ/พิษ', debuff_slow: 'ดีบัฟช้าลง', debuff_weak: 'ดีบัฟโจมตีลด',
      debuff_armor: 'ดีบัฟเกราะแตก', debuff_mark: 'ดีบัฟมาร์ค', zone: 'พื้นที่ (ไม่รู้สกิล)',
    };
    circleCard.replaceChildren(
      h('style', {}, '@keyframes circ-spin { to { transform: rotate(360deg); } } .circ-pic { position: relative; display: inline-block; width: 48px; height: 48px; flex: none; background: #0c0a14; border-radius: 50%; } .circ-pic canvas { position: absolute; inset: 0; width: 48px; height: 48px; } .circ-row { align-items: center; }'),
      h('h2', {}, 'วงเวทและเอฟเฟกต์โค้ดรายสกิล'),
      h('div', { class: 'muted' }, 'ทุกสกิลมีวงเวทไม่ซ้ำกัน (โชว์ใต้มอนที่โดนดีบัฟของสกิลนั้น ใต้ผู้เล่นที่ได้บัฟของสกิลนั้น และบนพื้นที่สกิลวงกว้าง) ภาพหมุนตัวอย่างอยู่หน้าชื่อ · เอฟเฟกต์โค้ดเล่นทับภาพเดิมตอนร่าย 1 ครั้งต่อจุด · ค่าในโค้ด: เปิด ×1 · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' }, h('label', { class: a.extras !== ca.extras ? 'bal-changed' : '' }, extrasOn, ' เอฟเฟกต์โค้ดของสกิล (ทับภาพเดิม)'),
        h('label', {}, FX_LAYER_NAME.extrasK, numBox(() => a.extrasK, (n) => { a.extrasK = n; }, ca.extrasK, FX_LAYER_RANGE.extrasK[0], FX_LAYER_RANGE.extrasK[1], 0.1, refresh))),
      ...CLASS_IDS.flatMap((cid) => [h('h3', {}, CLASSES[cid].nameTh ?? cid), ...CLASSES[cid].skills.map((s) => row(s.id, s.nameTh))]),
      h('h3', {}, 'วงเวทตอนไม่รู้ว่ามาจากสกิลไหน'),
      ...CIRCLE_FALLBACKS.map((k) => row(k, FALLBACK_NAME[k] ?? k)),
    );
  };

  // ---------------------------------------------------------- stopping on attacks (src/shared/attackRootTuning.ts)
  const rootCard = h('div', { class: 'card' });
  const drawRoot = (): void => {
    const r = draft.attackRoot;
    const cr = code.attackRoot;
    const refresh = (): void => { updateSummary(); };
    const skillName = (id: string): string => {
      for (const c of Object.values(CLASSES)) {
        const sk = c.skills.find((s) => s.id === id);
        if (sk) return sk.nameTh;
      }
      return id;
    };
    rootCard.replaceChildren(
      h('h2', {}, 'หยุดตอนโจมตี'),
      h('div', { class: 'muted' }, 'ตีธรรมดาหรือใช้สกิลแล้วตัวละครยืนนิ่งสั้น ๆ (ยังหันตามเมาส์/เป้าได้) แล้ววิ่งต่อเองถ้ายังกดเดินอยู่ — แก้ภาพ "สไลด์" ตอนวิ่งแล้วตี · server ตัดสิน เบราว์เซอร์หยุดตามทันที · แดชระหว่างหยุดได้และยกเลิกการหยุด · ไม่เปลี่ยนคูลดาวน์ ดาเมจ ความเร็วโจมตี · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' }, ...CLASS_IDS.map((id) => {
        const c = r.classes[id];
        const cc = cr.classes[id];
        const on = h('input', { type: 'checkbox', checked: c.on, onchange: (e: Event) => { c.on = (e.target as HTMLInputElement).checked; refresh(); drawRoot(); } });
        return h('div', {},
          h('label', { class: c.on !== cc.on ? 'bal-changed' : '' }, on, ` ${CLASSES[id].nameTh} หยุดตอนโจมตี`),
          h('label', {}, ' หยุดตอนตีธรรมดา (วิ) ', numBox(() => c.basicSec, (n) => { c.basicSec = n; }, cc.basicSec, ATTACK_ROOT_RANGE.basicSec[0], ATTACK_ROOT_RANGE.basicSec[1], 0.05, refresh)));
      })),
      h('div', { class: 'row bal-line' },
        h('label', {}, '× เวลาหยุดตอนใช้สกิล (เทียบกับตีธรรมดา) ', numBox(() => r.skillMult, (n) => { r.skillMult = n; }, cr.skillMult, ATTACK_ROOT_RANGE.skillMult[0], ATTACK_ROOT_RANGE.skillMult[1], 0.1, refresh))),
      h('div', { class: 'row bal-line' },
        h('label', { class: r.castAsk !== cr.castAsk ? 'bal-changed' : '', title: 'ค่าในโค้ด: เปิด' },
          h('input', { type: 'checkbox', checked: r.castAsk, onchange: (e: Event) => { r.castAsk = (e.target as HTMLInputElement).checked; refresh(); drawRoot(); } }),
          ' เบราว์เซอร์ขอร่ายสกิลเอง (กันตัวกระตุกดึงกลับตอนกดสกิลรัวพร้อมเดิน)'),
        h('label', {}, ' ขอร่ายล่วงหน้าได้ไม่เกิน (วิ) ', numBox(() => r.castEarly, (n) => { r.castEarly = n; }, cr.castEarly, ATTACK_ROOT_RANGE.castEarly[0], ATTACK_ROOT_RANGE.castEarly[1], 0.05, refresh))),
      h('div', { class: 'muted' }, `เปิด (ค่าในโค้ด): เบราว์เซอร์ขอร่ายสกิลครั้งละข้อความ แล้วหยุดตัวพร้อม server ไม่ถูกดึงกลับ · ขอล่วงหน้าก่อนคูลดาวน์หมดได้เท่า ping ของผู้เล่น (+0.05 วิ) แต่ไม่เกินค่านี้ (ค่าในโค้ด ${cr.castEarly} วิ) server เก็บคำขอรอคูลดาวน์หมด (ค่านี้ +0.1 วิ) แล้วร่ายทันที = สกิลออกถี่เท่ากดค้างแบบเดิม · 0 = ขอเมื่อเห็นว่าคูลดาวน์หมดแล้วเท่านั้น (ช้าลงราว 1 ping ต่อครั้ง) · ปิด: ส่งปุ่มที่กดค้างแบบเดิม (ลดคูลดาวน์เยอะแล้วเดินไปด้วยจะกระตุกดึงกลับ) · มีผลกับคนที่เปิดเกมอยู่ทันที`),
      h('div', { class: 'muted' }, 'ตีธรรมดาหยุดไม่นานกว่าท่าโจมตี (ท่ายาว 0.95 ÷ ความเร็วตี ไม่เกิน 0.5 วิ: ดาบ/เวท ~0.5 ปืน ~0.37 ตีเร็วขึ้นท่าก็สั้นลง) · สกิลหยุด = เวลาตีธรรมดาของอาชีพ × ตัวคูณ · 0 = ไม่หยุด'),
      h('div', { class: 'muted' }, `สกิลที่ไม่หยุด (ท่าพุ่ง/กระโดดถอย/หายตัว และบัฟ): ${[...NO_ATTACK_ROOT].map(skillName).join(', ')} · สกิลที่ยืนเล็ง/ชาร์จเองอยู่แล้ว (ยิงหัว ยิงประณีต รางแม่เหล็ก เวทชาร์จ ปลดปล่อยพลัง) ใช้เวลาของสกิลนั้นแทน`),
    );
  };

  // ---------------------------------------------------------- Perfect Dodge (src/shared/dodgeTuning.ts)
  const dodgeCard = h('div', { class: 'card' });
  const drawDodge = (): void => {
    const d = draft.dodge;
    const cd = code.dodge;
    const refresh = (): void => { updateSummary(); };
    const sw = (k: 'on' | 'boss') => h('label', { class: d[k] !== cd[k] ? 'bal-changed' : '', title: 'ค่าในโค้ด: เปิด' },
      h('input', { type: 'checkbox', checked: d[k], onchange: (e: Event) => { d[k] = (e.target as HTMLInputElement).checked; refresh(); drawDodge(); } }), ` ${DODGE_NAME[k]}`);
    const num = (k: keyof typeof DODGE_RANGE, step: number) =>
      h('label', {}, `${DODGE_NAME[k]} `, numBox(() => d[k], (n) => { d[k] = n; }, cd[k], DODGE_RANGE[k][0], DODGE_RANGE[k][1], step, refresh));
    dodgeCard.replaceChildren(
      h('h2', {}, 'Perfect Dodge'),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-27: กดแดชแล้วท่าของมอน/กระสุน/ท่าบอสลงตอนกำลังอมตะจากแดช (ปกติขึ้น MISS) และกดแดชมาไม่เกินเวลาข้างล่าง = Perfect Dodge ได้อมตะเพิ่ม + ดาเมจเพิ่มชั่วคราว ขึ้นป้าย "PERFECT DODGE!" และวงเวทบัฟโจมตี · ดาเมจเพิ่มแยกจากบัฟสกิล (คูณต่อกัน) · ตายแล้วหาย · แดชพ้นระยะไปเลย (ท่าไม่โดนตัว) ไม่นับ · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' }, sw('on'), sw('boss')),
      h('div', { class: 'row bal-line' }, num('window', 0.05), num('invuln', 0.1), num('cooldown', 0.5)),
      h('div', { class: 'row bal-line' }, num('dmgPct', 5), num('dmgSec', 0.5)),
      h('div', { class: 'muted' }, `ค่าในโค้ด: กดแดชก่อนโดนตีไม่เกิน ${cd.window} วิ (แดชอมตะ 0.23 วิ) · อมตะเพิ่ม ${cd.invuln} วิ · ดาเมจ +${cd.dmgPct}% นาน ${cd.dmgSec} วิ · เกิดซ้ำได้ทุก ${cd.cooldown} วิ · ดาเมจ 0% หรือ 0 วิ = ไม่มีบัฟดาเมจ`),
    );
  };

  // ---------------------------------------------------------- sound effect groups (src/shared/audioTuning.ts)
  const audioCard = h('div', { class: 'card' });
  const drawAudio = (): void => {
    const refresh = (): void => { updateSummary(); };
    audioCard.replaceChildren(
      h('h2', {}, 'เสียงเอฟเฟกต์'),
      h('div', { class: 'muted' }, 'เปิด/ปิดและความดังของเสียงแต่ละหมวดทั้งเซิร์ฟ · คูณกับแถบเลื่อนของผู้เล่นในหน้าต่างเสียง · เสียงทุกอันสังเคราะห์ด้วยโค้ด (src/client/audio/sfx.ts) · ค่าในโค้ด: เปิด ×1 · มีผลกับทุกคนทันทีหลังบันทึก'),
      ...SFX_GROUPS.map((g) => {
        const c = draft.audio.groups[g];
        const cc = code.audio.groups[g];
        const on = h('input', { type: 'checkbox', checked: c.on, onchange: (e: Event) => { c.on = (e.target as HTMLInputElement).checked; refresh(); drawAudio(); } });
        return h('div', { class: 'row bal-line' },
          h('label', { class: c.on !== cc.on ? 'bal-changed' : '' }, on, ` เสียง${SFX_GROUP_NAME[g]}`),
          h('label', {}, ' × ความดัง ', numBox(() => c.gain, (n) => { c.gain = n; }, cc.gain, AUDIO_GAIN_RANGE[0], AUDIO_GAIN_RANGE[1], 0.1, refresh)));
      }),
      h('div', { class: 'muted' }, 'สกิลผู้เล่น = ตีธรรมดา พุ่งหลบ ทุกสกิล และเสียงตอนสกิลลง · บอส = ตีธรรมดา ท่าสกิล เข้าเฟส/คลั่ง บอสปรากฏ นับถอยหลังบอสเกิด บอสตาย · มอน = มอนโดนตี คริติคอล มอนตาย มอนเง้าตีเรา มอนเห็นเรา · ตัวละครและไอเทม = เจ็บ ตาย ฟื้น เลเวลอัป วาร์ป ฝีเท้า เก็บของ ของดรอปตามความหายาก ดื่มยา ซื้อขาย ตีบวก แคชช็อป เปิดกล่องสุ่ม · หน้าต่างและการแจ้งเตือน = คลิกปุ่ม เปิด/ปิดหน้าต่าง แชท จดหมาย คำเชิญ เควสสำเร็จ · บรรยากาศแมพ = นก กบ ลม ลาวา เสียงเมือง (สุ่มเป็นระยะ)'),
    );
  };

  // ---------------------------------------------------------- boss room song files (src/shared/audioTuning.ts)
  const bossMusicCard = h('div', { class: 'card' });
  // Built once: redrawing the card must not stop a song being listened to.
  const songRows = BOSS_SONGS.map((s) => {
    const state = h('span', { class: 'muted' }, ` assets/music/${s}.mp3`);
    const player = h('audio', { controls: true, preload: 'metadata', src: `assets/music/${s}.mp3` });
    player.addEventListener('error', () => {
      player.remove();
      state.textContent = ' ยังไม่มีไฟล์ (ห้องที่เลือกเพลงนี้เล่น chiptune เดิม)';
    });
    return h('div', { class: 'row bal-line' }, h('label', {}, BOSS_SONG_NAME[s]), player, state);
  });
  const drawBossMusic = (): void => {
    const m = draft.audio.music;
    const cm = code.audio.music;
    const refresh = (): void => { updateSummary(); };
    const on = h('input', { type: 'checkbox', checked: m.on, onchange: (e: Event) => { m.on = (e.target as HTMLInputElement).checked; refresh(); drawBossMusic(); } });
    const choices: RoomSong[] = [...BOSS_SONGS, 'chip'];
    bossMusicCard.replaceChildren(
      h('h2', {}, 'เพลงห้องบอส'),
      h('div', { class: 'muted' }, 'ในห้องบอสเล่นไฟล์เพลงวนลูปแทนเพลง chiptune ตั้งแต่เข้าห้องจนออก (ค่อย ๆ เฟดเข้าออก) · ใช้แถบ "เพลงประกอบ" ของผู้เล่น · ไม่เร่งตามบอสคลั่ง · ยังไม่มีไฟล์ = เล่น chiptune เดิม · วิธีเจนและวางไฟล์: art_templates/music/BOSS_GOTHIC.md · มีผลกับทุกคนทันทีหลังบันทึก'),
      h('div', { class: 'row bal-line' },
        h('label', { class: m.on !== cm.on ? 'bal-changed' : '' }, on, ' ใช้ไฟล์เพลงในห้องบอส'),
        h('label', {}, ' × ความดังเพลงไฟล์ (เทียบกับ chiptune) ', numBox(() => m.gain, (n) => { m.gain = n; }, cm.gain, AUDIO_GAIN_RANGE[0], AUDIO_GAIN_RANGE[1], 0.1, refresh))),
      h('div', { class: 'row bal-line' }, ...ROOM_BOSSES.map((id) =>
        h('label', { class: m.rooms[id] !== cm.rooms[id] ? 'bal-changed' : '' }, `${ROOM_BOSS_NAME[id]} `,
          h('select', { onchange: (e: Event) => { m.rooms[id] = (e.target as HTMLSelectElement).value as RoomSong; refresh(); drawBossMusic(); } },
            ...choices.map((s) => h('option', { value: s, selected: m.rooms[id] === s }, s === 'chip' ? 'chiptune เดิม' : BOSS_SONG_NAME[s])))))),
      ...songRows,
    );
  };

  // ---------------------------------------------------------- papercraft sword rig pictures (src/shared/rigLookTuning.ts)
  const rigCard = h('div', { class: 'card' });
  const drawRig = (): void => {
    const r = draft.rigLook;
    const cr = code.rigLook;
    const itemName = (id: string): string => {
      const b = ITEM_BASES.find((x) => x.id === id);
      return `${b?.names.sword ?? b?.names.any ?? id} (Lv${b?.minLevel ?? '?'})`;
    };
    const row = <V extends string>(map: Record<string, V>, codeMap: Record<string, V>, id: string, values: readonly V[], names: Record<V, string>) =>
      h('label', { class: map[id] !== codeMap[id] ? 'bal-changed' : '' }, `${itemName(id)} `,
        h('select', { onchange: (e: Event) => { map[id] = (e.target as HTMLSelectElement).value as V; updateSummary(); drawRig(); } },
          ...values.map((v) => h('option', { value: v, selected: map[id] === v }, names[v]))));
    rigCard.replaceChildren(
      h('h2', {}, 'นักดาบกระดาษ: ภาพอาวุธและเกราะ'),
      h('div', { class: 'muted' }, 'ทดลองสไตล์กระดาษตัดแปะ: เลือกว่าไอเทมแต่ละชิ้นของนักดาบใช้ดาบและเกราะกระดาษแบบไหน (มีดาบ 3 แบบ เกราะ 2 แบบ) · ทุกคนเห็นตามที่อีกคนใส่จริง แต่จะเห็นนักดาบกระดาษเฉพาะเบราว์เซอร์ที่เปิดสวิตช์ในแท็บ หน้าตา → นักดาบกระดาษ'),
      h('div', { class: 'row bal-line' }, ...RIG_WEAPON_ITEMS.map((id) => row(r.weapons, cr.weapons, id, RIG_WEAPONS, RIG_WEAPON_NAME))),
      h('div', { class: 'row bal-line' }, ...RIG_ARMOR_ITEMS.map((id) => row(r.armors, cr.armors, id, RIG_ARMORS, RIG_ARMOR_NAME))),
    );
  };

  // ---------------------------------------------------------- tutorial quest rewards (src/shared/tutorial.ts)
  const tutCard = h('div', { class: 'card' });
  /** Every potion and stone a reward may give, as select options (value = JSON of the line without count). */
  type TutLine = { kind: 'potion'; potion: 'hp' | 'mp'; size: PotionSize } | { kind: 'stone'; stone: string };
  const tutKinds: { label: string; line: TutLine }[] = [
    ...(['hp', 'mp'] as const).flatMap((potion) => POTION_SIZES.map((size) => ({ label: potionName(potion, size), line: { kind: 'potion' as const, potion, size } }))),
    ...TUT_STONES.map((stone) => ({ label: STONE_NAME[stone], line: { kind: 'stone' as const, stone } })),
  ];
  const lineKey = (x: TutLine | MailAttachItem): string =>
    x.kind === 'potion' ? `p:${x.potion}:${x.size}` : x.kind === 'stone' ? `s:${x.stone}` : 'e';
  /** The floor-2 quest's reward (ทางขึ้นชั้น 2 card), edited like a tutorial reward. */
  function floorRewardBox(): HTMLElement {
    const r = draft.floorGate.reward;
    const cr = code.floorGate.reward;
    const refresh = (): void => {
      updateSummary();
      drawFloor();
    };
    const lines = r.items.map((it, i) => {
      const sel = h('select', {
        onchange: (e: Event) => {
          const pick = tutKinds[(e.target as HTMLSelectElement).selectedIndex];
          r.items[i] = { ...pick.line, count: it.count } as MailAttachItem;
          refresh();
        },
      }, ...tutKinds.map((o) => h('option', { selected: lineKey(o.line) === lineKey(it) }, o.label)));
      const count = numBox(() => it.count, (n) => { it.count = n; }, it.count, 1, TUT_COUNT_MAX, 1, () => updateSummary());
      const del = h('button', { onclick: () => { r.items.splice(i, 1); refresh(); } }, '✕');
      return h('div', { class: 'row bal-line' }, sel, ' × ', count, del);
    });
    const add = h('button', {
      disabled: r.items.length >= TUT_LINES_MAX,
      onclick: () => { r.items.push({ ...tutKinds[0].line, count: 1 } as MailAttachItem); refresh(); },
    }, '+ เพิ่มของ');
    const changed = JSON.stringify(r) !== JSON.stringify(cr);
    return h('div', { class: changed ? 'bal-changed' : '', style: 'margin:6px 0;padding:6px;border:1px solid #444;border-radius:4px' },
      h('b', {}, 'รางวัลเควสเปิดทาง'),
      h('div', { class: 'muted' }, `ค่าในโค้ด: ${tutRewardText(cr)} · ส่งทางจดหมาย ของทุกชิ้นผูกตัวละคร`),
      h('div', { class: 'row bal-line' }, h('label', {}, 'ทอง (G) ', numBox(() => r.gold, (n) => { r.gold = n; }, cr.gold, 0, TUT_GOLD_MAX, 100, () => updateSummary()))),
      ...lines,
      add,
    );
  }
  const drawTut = (): void => {
    const refresh = (): void => {
      updateSummary();
      drawTut();
    };
    const reward = (k: TutRewardKey) => {
      const r = draft.tutorial[k];
      const changed = JSON.stringify(r) !== JSON.stringify(code.tutorial[k]);
      const lines = r.items.map((it, i) => {
        const sel = h('select', {
          onchange: (e: Event) => {
            const pick = tutKinds[(e.target as HTMLSelectElement).selectedIndex];
            r.items[i] = { ...pick.line, count: it.count } as MailAttachItem;
            refresh();
          },
        }, ...tutKinds.map((o) => h('option', { selected: lineKey(o.line) === lineKey(it) }, o.label)));
        const count = numBox(() => it.count, (n) => { it.count = n; }, it.count, 1, TUT_COUNT_MAX, 1, () => updateSummary());
        const del = h('button', { onclick: () => { r.items.splice(i, 1); refresh(); } }, '✕');
        return h('div', { class: 'row bal-line' }, sel, ' × ', count, del);
      });
      const add = h('button', {
        disabled: r.items.length >= TUT_LINES_MAX,
        onclick: () => { r.items.push({ ...tutKinds[0].line, count: 1 } as MailAttachItem); refresh(); },
      }, '+ เพิ่มของ');
      return h('div', { class: changed ? 'bal-changed' : '', style: 'margin:6px 0;padding:6px;border:1px solid #444;border-radius:4px' },
        h('b', {}, TUT_REWARD_NAME[k]),
        h('div', { class: 'muted' }, `ค่าในโค้ด: ${tutRewardText(code.tutorial[k])}`),
        h('div', { class: 'row bal-line' }, h('label', {}, 'ทอง (G) ', numBox(() => r.gold, (n) => { r.gold = n; }, code.tutorial[k].gold, 0, TUT_GOLD_MAX, 100, () => updateSummary()))),
        ...lines,
        add,
      );
    };
    tutCard.replaceChildren(
      h('h2', {}, 'เควสสอนระบบ: รางวัล'),
      h('div', { class: 'muted' }, `รางวัลส่งทางจดหมายถึงตัวละครที่ส่งภารกิจ ของทุกชิ้นผูกตัวละคร · ขั้นตลาดส่งพร้อมรางวัลจบสาย · มีผลกับการส่งภารกิจหลังบันทึก · ทองตอนรับภารกิจ ${TUT_ACCEPT_GOLD.toLocaleString()} G และหินตอนรับขั้นสุ่มค่าอยู่ในโค้ด`),
      ...TUT_REWARD_KEYS.map(reward),
    );
  };

  // ---------------------------------------------------------- daily and weekly quests (./dailyQuests.ts)
  const questCard = dailyQuestCard(() => draft.dailyQuests, code.dailyQuests, numBox, () => updateSummary());

  // ---------------------------------------------------------- NPC talk window (src/shared/npcTalk.ts)
  const talkCard = h('div', { class: 'card' });
  const drawTalk = (): void => {
    const t = draft.npcTalk;
    const ct = code.npcTalk;
    const flag = (k: 'on' | 'shopPane' | 'forgePane' | 'stashPane' | 'marketPane' | 'paneFit' | 'marketBig' | 'cashPane' | 'seekerPane' | 'paneSort' | 'bubbles', label: string): HTMLElement =>
      h('label', { title: `ค่าในโค้ด: ${ct[k] ? 'เปิด' : 'ปิด'}`, class: t[k] !== ct[k] ? 'bal-changed' : '' },
        h('input', { type: 'checkbox', checked: t[k], onchange: (e: Event) => { t[k] = (e.target as HTMLInputElement).checked; updateSummary(); drawTalk(); } }),
        ` ${label}`);
    const num = (k: TalkNumKey): HTMLElement =>
      h('label', {}, `${TALK_NUMS[k].name} `, numBox(() => t[k], (n) => { t[k] = n; }, ct[k], ...TALK_NUMS[k].range, 1, () => updateSummary()));
    /** One line per row; empty rows are dropped on save. */
    const lines = (part: 'greet' | 'chat', id: NpcId): HTMLElement => {
      const ta = h('textarea', { rows: '3', style: 'width:100%;font:inherit' }) as HTMLTextAreaElement;
      ta.value = t[part][id].join('\n');
      const changed = (): boolean => JSON.stringify(t[part][id]) !== JSON.stringify(ct[part][id]);
      ta.classList.toggle('bal-changed', changed());
      ta.addEventListener('input', () => {
        t[part][id] = ta.value.split('\n').map((x) => x.trim()).filter(Boolean);
        const bad = t[part][id].length > TALK_LINES_MAX || t[part][id].some((x) => x.length > TALK_LINE_LEN);
        ta.classList.toggle('bal-bad', bad);
        ta.classList.toggle('bal-changed', changed());
        updateSummary();
      });
      return ta;
    };
    /** One event's lines in a grown window (the merchant's shop, the blacksmith). */
    const paneLines = (part: PanePart, k: string): HTMLElement => {
      const set = t[part] as Record<string, string[]>;
      const code = ct[part] as Record<string, string[]>;
      const ta = h('textarea', { rows: '2', style: 'width:100%;font:inherit' }) as HTMLTextAreaElement;
      ta.value = set[k].join('\n');
      const changed = (): boolean => JSON.stringify(set[k]) !== JSON.stringify(code[k]);
      ta.classList.toggle('bal-changed', changed());
      ta.addEventListener('input', () => {
        set[k] = ta.value.split('\n').map((x) => x.trim()).filter(Boolean);
        ta.classList.toggle('bal-bad', set[k].length > TALK_LINES_MAX || set[k].some((x) => x.length > TALK_LINE_LEN));
        ta.classList.toggle('bal-changed', changed());
        updateSummary();
      });
      return ta;
    };
    const paneBlock = (part: PanePart, title: string, who: string): HTMLElement => {
      const def = PANE_LINES[part].lines as Record<string, { name: string; args: string }>;
      return h('details', { style: 'margin:4px 0' },
        h('summary', {}, title),
        h('div', { class: 'muted' }, `สุ่มทีละบรรทัดตอนเกิดเหตุการณ์ · {0} {1} = ค่าที่ใส่ให้ตามที่บอกข้างหัวข้อ · ว่างทั้งช่อง = ${who}ไม่พูดตอนนั้น`),
        ...Object.keys(def).flatMap((k) => [
          h('div', {}, `${def[k].name}${def[k].args ? ` (${def[k].args})` : ''}`),
          paneLines(part, k),
        ]));
    };
    talkCard.replaceChildren(
      h('h2', {}, 'หน้าต่างคุย NPC'),
      h('div', { class: 'muted' }, 'คลิก NPC = หน้าต่างคุย (ฉากสถานที่ของ NPC รูปครึ่งตัวซ้าย บทพูดล่าง ปุ่มคำตอบมีไอคอน) กดคำตอบแล้วเปิดหน้าต่างของ NPC (ร้าน เมนูช่างตีเหล็ก คลัง แท็บตลาด/กล่องรับของ แคชช็อป เควสกุญแจ) · ปิด = คลิกแล้วเปิดหน้าต่างของ NPC ทันทีแบบเดิม · คำพูดเหนือหัว: เดินเข้าใกล้ NPC แล้วมีคำพูดสั้น ๆ ลอยเหนือหัว · ฝั่งเบราว์เซอร์เท่านั้น มีผลทันที'),
      h('div', { class: 'row bal-line' }, flag('on', 'ใช้หน้าต่างคุย NPC'), flag('shopPane', 'ร้านพ่อค้าในหน้าต่างคุย (ปิด = หน้าต่างร้านเล็กแบบเดิม)'), flag('forgePane', 'ช่างตีเหล็กในหน้าต่างคุย (ปิด = หน้าต่างช่างตีเหล็กแบบเดิม)'), flag('stashPane', 'คลังในหน้าต่างคุย (ปิด = หน้าต่างคลังแบบเดิม)'), flag('marketPane', 'ตลาดในหน้าต่างคุย (ปิด = หน้าต่างตลาดแบบเดิม)'), flag('paneFit', 'จัดหน้าช่างตีเหล็ก/ตลาดในหน้าต่างคุยให้พอดีแผง ตัวหนังสือเท่าร้านพ่อค้า (ปิด = ย่อหน้าต่างเดิมทั้งก้อน)'), flag('marketBig', 'ตลาดหน้าต่างใหญ่: หน้าต่างกว้าง/สูงตามจอ แท็บซื้อและกล่องรับของเต็มกว้าง ไม่มีกระเป๋า (ปิด = แบบเดิม)'), flag('cashPane', 'แคชช็อปในหน้าต่างคุย รวมไอคอนมุมขวาบน (ปิด = หน้าต่างแคชช็อปแบบเดิม)'), flag('seekerPane', 'เควส The Seeker ในหน้าต่างคุย (ปิด = หน้าต่างเควสแบบเดิม)'), flag('paneSort', 'ปุ่มเรียงในแผงกระเป๋าของหน้าต่างคุย (ร้าน ช่างตีเหล็ก คลัง ตลาด)'), flag('bubbles', 'คำพูดเหนือหัว NPC')),
      h('div', { class: 'row bal-line' }, ...TALK_NUM_KEYS.filter((k) => !k.startsWith('market')).map(num)),
      h('div', { class: 'muted' }, 'ตลาดหน้าต่างใหญ่ (เมื่อเปิดสวิตช์ด้านบน): ขนาดเป็น % ของจอ ไม่เกินค่า px บนจอใหญ่ · ไม่เล็กกว่าหน้าต่างร้านพ่อค้า ไม่เกิน 98% ของจอ · ตัวหนังสือเท่าเดิม ได้พื้นที่เพิ่ม · แท็บลงขายยังมีกระเป๋าขวา'),
      h('div', { class: 'row bal-line' }, ...TALK_NUM_KEYS.filter((k) => k.startsWith('market')).map(num)),
      h('div', { class: 'muted' }, `บทพูด: บรรทัดละ 1 ประโยค (ไม่เกิน ${TALK_LINES_MAX} บรรทัด บรรทัดละ ${TALK_LINE_LEN} ตัวอักษร) สุ่มทีละบรรทัด · ทักทาย = ในหน้าต่างคุย (ปุ่ม "พูดคุย" สุ่มบรรทัดใหม่) · เหนือหัว = ลอยเหนือหัวเมื่อเดินเข้าใกล้ · NPC ท่าเรือใช้บทของงานเดียวกัน`),
      ...TALK_NPCS.map((id) => h('details', { style: 'margin:4px 0' },
        h('summary', {}, NPC_INFO[id].name),
        h('div', {}, 'ทักทาย (หน้าต่างคุย)'), lines('greet', id),
        h('div', {}, 'เหนือหัว'), lines('chat', id))),
      paneBlock('shop', 'บทพูดในร้านพ่อค้า (ร้านในหน้าต่างคุย)', 'พ่อค้า'),
      paneBlock('forge', 'บทพูดช่างตีเหล็ก (ช่างตีเหล็กในหน้าต่างคุย)', 'ช่างตีเหล็ก'),
      paneBlock('stash', 'บทพูดผู้ดูแลคลัง (คลังในหน้าต่างคุย)', 'ผู้ดูแลคลัง'),
      paneBlock('market', 'บทพูดนายหน้าตลาด (ตลาดในหน้าต่างคุย)', 'นายหน้า'),
      paneBlock('cash', 'บทพูดพ่อค้าคริสตัล (แคชช็อปในหน้าต่างคุย)', 'พ่อค้าคริสตัล'),
      paneBlock('seeker', 'บทพูด The Seeker (เควสในหน้าต่างคุย)', 'The Seeker'),
    );
  };

  // The skill system's card is its own tab now (src/admin/skills.ts, owner 2026-11-19): this tab saves with
  // `part: 'rest'`, so the server keeps the skills as they are saved there.

  const draftTuning = (): ReturnType<typeof checkBalance> => checkBalance(draft, true);
  function updateSummary(): void {
    const c = draftTuning();
    drawPreview();
    if (!c.tuning) {
      box.dataset.clean = '';
      summary.textContent = `⚠ ${c.error}`;
      summary.className = 'msg bad';
      return;
    }
    const changes = balanceChanges(saved, takeMobPart(c.tuning, saved));
    summary.className = 'muted';
    summary.textContent = changes ? `ยังไม่บันทึก: ${changes}` : 'ตรงกับที่บันทึกไว้';
    box.dataset.clean = changes ? '' : '1';
    if (!changes) fold.clearDirty();
  }
  const redraw = (): void => {
    drawClass();
    drawRegen();
    drawAffix();
    t1.draw();
    drawCrit();
    drawTiers();
    drawVip();
    drawExp();
    drawPotions();
    drawBag();
    drawForge();
    drawLock();
    drawMainReroll();
    drawSets();
    drawFloor();
    drawWarp();
    drawGear();
    drawLang();
    drawAuto();
    drawPet();
    drawMeter();
    drawChatFade();
    drawModular();
    drawCamera();
    drawPower();
    drawTut();
    questCard.draw();
    drawTalk();
    drawFx();
    drawCircles();
    drawRoot();
    drawDodge();
    drawAudio();
    drawBossMusic();
    drawRig();
    applyFilter(); // redrawn cards keep the chosen category / search
  };
  const save = async (body: { tuning: BalanceTuning; part: 'rest' } | { reset: true; part: 'rest' }, ask: string): Promise<void> => {
    if (!confirm(ask)) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      saved = (await api<BalanceState>('POST', '/admin/balance', body)).tuning;
      draft = mergeBalance(saved);
      onSaved(saved);
      redraw();
      fold.clearDirty();
      msg.className = 'msg good';
      msg.textContent = 'บันทึกแล้ว ผู้เล่นที่ออนไลน์ได้ค่าใหม่ทันที';
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = (e as Error).message;
    }
  };
  const bar = h('div', { class: 'card save-bar' },
    summary,
    h('div', { class: 'row bal-line' },
      h('button', { class: 'primary', onclick: () => {
        // A box with a value out of its range keeps the last good value in the draft: fix it first.
        if (box.querySelector('input.bal-bad')) {
          msg.className = 'msg bad';
          msg.textContent = 'มีช่องที่ใส่ค่าไม่ถูกต้อง (กรอบแดง) แก้ก่อนบันทึก';
          return;
        }
        const c = draftTuning();
        if (!c.tuning) {
          msg.className = 'msg bad';
          msg.textContent = c.error;
          return;
        }
        const changes = balanceChanges(saved, takeMobPart(c.tuning, saved));
        if (!changes) {
          msg.className = 'msg';
          msg.textContent = 'ไม่มีอะไรเปลี่ยน';
          return;
        }
        void save({ tuning: c.tuning, part: 'rest' }, `ใช้ค่าใหม่กับทั้งเซิร์ฟทันทีไหม?\n\n${changes.slice(0, 1200)}`);
      } }, '💾 บันทึกทั้งเซิร์ฟ'),
      h('button', { onclick: () => { draft = mergeBalance(saved); redraw(); fold.clearDirty(); msg.textContent = ''; } }, 'ยกเลิกที่ยังไม่บันทึก'),
      h('button', { onclick: () => void save({ reset: true, part: 'rest' }, 'คืนทุกค่าในแท็บนี้ (ทุกการ์ดทุกหมวด: อาชีพ tier ตัวคูณ EXP VIP ยา กระเป๋า ตีบวก เซ็ตไอเทม Auto Play สัตว์เลี้ยงเก็บของ รางวัลเควสสอนระบบ เควสรายวัน หน้าตา UI เอฟเฟกต์สกิล เสียง และหยุดตอนโจมตี) เป็นค่าในโค้ดทั้งเซิร์ฟเลยไหม?\n(ค่าในแท็บระบบสกิลและเมนู ปรับ มอน-บอส ไม่เปลี่ยน มีปุ่มคืนค่าของตัวเอง · ตาราง T1 สเตตัสไอเทมไม่เปลี่ยน มีปุ่มของตัวเอง)') }, '↺ คืนค่าในโค้ด'),
    ),
    msg,
  );

  // Category buttons + search box (owner 2026-11-22). Cards are only hidden with CSS (`.cat-hide`), never removed.
  const CATS: { name: string; cards: HTMLElement[] }[] = [
    { name: 'อาชีพ-ต่อสู้', cards: [classCard, regenCard, rootCard, dodgeCard, meterCard] },
    { name: 'ไอเทม-ตีบวก', cards: [t1.card, affixCard, critCard, tierCard, previewCard, setCard, potionCard, bagCard, forgeCard, lockCard, mainRerollCard, powerCard] },
    { name: 'Auto Play', cards: [autoCard, petCard] },
    { name: 'หน้าตา-เอฟเฟกต์-เสียง', cards: [uiCard, chatFadeCard, modularCard, cameraCard, fxCard, shaderCard, luCard, dashCard, circleCard, audioCard, bossMusicCard, rigCard] },
    { name: 'ระบบ-รางวัล', cards: [expCard, vipCard, floorCard, warpCard, gearCard, questCard.card, tutCard, talkCard, langCard] },
  ];
  const ALL = 'ทั้งหมด';
  const CAT_KEY = 'adminBalanceCat';
  let curCat = CATS[0].name;
  try {
    const s = localStorage.getItem(CAT_KEY);
    if (s === ALL || CATS.some((c) => c.name === s)) curCat = s as string;
  } catch { /* storage blocked: default */ }
  const search = h('input', { type: 'search', class: 'bal-search', placeholder: '🔍 ค้นหาการ์ดหรือชื่อค่า', autocomplete: 'off' }) as HTMLInputElement;
  const noHit = h('div', { class: 'muted bal-nohit' }, 'ไม่พบ');
  noHit.style.display = 'none';
  const catBar = h('nav', { class: 'cat-bar' });
  function applyFilter(): void {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const cat of CATS) {
      for (const c of cat.cards) {
        const inCat = curCat === ALL || cat.name === curCat;
        const hit = q ? (c.textContent ?? '').toLowerCase().includes(q) : inCat;
        c.classList.toggle('cat-hide', !hit);
        if (hit) shown++;
      }
    }
    noHit.style.display = shown ? 'none' : '';
    catBar.replaceChildren(...[ALL, ...CATS.map((c) => c.name)].map((name) => {
      const b = h('button', { type: 'button', class: !q && name === curCat ? 'chip active' : 'chip', onclick: () => {
        curCat = name;
        search.value = '';
        try { localStorage.setItem(CAT_KEY, name); } catch { /* ignore */ }
        applyFilter();
      } }, name);
      return b;
    }));
    fold.refreshToc();
  }
  search.addEventListener('input', applyFilter);

  fold.head.prepend(h('div', { class: 'cat-top' }, catBar, search));
  box.replaceChildren(fold.head, noHit, ...CATS.flatMap((c) => c.cards), bar);
  redraw();
}
