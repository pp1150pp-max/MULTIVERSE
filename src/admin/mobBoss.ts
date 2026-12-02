// The /admin "ปรับ มอน-บอส" menu (owner 2026-12-01: out of the ปรับสมดุล tab into a menu of its own), three pages:
//   units   pick a floor → map → monster (or search), then only that monster's numbers
//   maps    spawn spots per map and the level band's multipliers
//   server  chasing, boss rooms, boss shouts, the hub, server load
// All three edit one draft of the balance tuning (kept while switching between them) and save only their own part
// (`part: 'mob'`, src/shared/mobPart.ts), so ปรับสมดุล and ระบบสกิล are never written over.
import './mobBoss.css';
import {
  BALANCE_RANGE, balanceChanges, checkBalance, codeBalance, MONSTER_STAT_NAME, MONSTER_STATS, mergeBalance, monsterMults, NO_MONSTER_MULT, PACK_ZONES, packCount,
  type Balance, type BalanceTuning, type MonsterMults, type MonsterStat,
} from '../shared/balance';
import { SHOUT_LEN, SHOUT_MOVES } from '../shared/bossShout';
import { customDefs } from '../shared/customZones';
import { cardArt, type CardId } from '../shared/data/cards';
import { TIER_BAND_NAME, TIER_BANDS } from '../shared/data/items';
import { DROP_GOLD_MULT, MONSTERS, type MonsterDef } from '../shared/data/monsters';
import { FARM_IDS, NO_BOOST, ZONES } from '../shared/data/zones';
import { FX_LAYER_NAME, FX_LAYER_RANGE } from '../shared/fxLayerTuning';
import { bossKeys, homeMapId, mapMonsters, MOB_KIND_NAME, mobKind, moveSections, powerKeys, speedKey, type MobKind } from '../shared/mobCatalog';
import { takeMobPart } from '../shared/mobPart';
import { MOVE_PARAMS } from '../shared/moveTuning';
import { SIM_PERF_FLAG_NAME, SIM_PERF_NUM_NAME, SIM_PERF_RANGE } from '../shared/simPerfTuning';
import { api, h, type Kids } from './core';

export type MobPage = 'units' | 'maps' | 'server';

/** Notes under a boss's helpers: where they come from, and which numbers do nothing on them. */
const HELPER_NOTE: Record<string, string> = {
  yeti_minion: 'โผล่เมื่อเยติกระโดดหนี ไม่ให้ EXP ทอง หรือของ',
  parrot: 'ของกัปตันขาไม้ ค่าท่าชุดเดียวกับในหน้ากัปตัน · HP ใช้ค่า "HP (×จำนวนกุญแจ)" ด้านล่าง ตัวคูณ HP ไม่มีผล',
  barnacle_small: 'แตกจากลูกเรือหอยเกาะผีตอนตาย (จำนวนตั้งในหน้าลูกเรือหอยเกาะผี) ไม่ให้รางวัล',
  kraken_arm: 'หนวดของคราเคนในห้องบอส ค่าท่าชุดเดียวกับในหน้าคราเคน · HP คิดจาก HP บอส ตัวคูณ HP ไม่มีผล',
  shark_knight: 'คราเคนเรียกฉลามตอนเฟส 3 ด้วย (ตัวคูณของฉลามที่ถูกเรียกอยู่ในหน้าคราเคน)',
  cutlass_pirate: 'กัปตันขาไม้เรียกตอนคลั่งด้วย ตัวคูณด้านล่างมีผลกับตัวที่ถูกเรียก',
};
const MOVE_NOTE: Record<string, string> = {
  thief_gull: 'ขโมยทองจริง ตีตกภายในเวลาบินหนีได้คืนคนที่โดนขโมย ไม่ทัน = ทองหาย',
  keg_prisoner: 'ตายแล้วลุกวิ่งมาระเบิด (ตีไม่ได้ ต้องแดชหลบ)',
  ghost_siren: 'เพลงแดชตัดได้',
  kraken: 'ตีได้เฉพาะตอนตัดหนวดครบแล้วหัวโผล่ หนวดในห้องไม่ให้รางวัล',
};

const shortName = (d: MonsterDef): string => d.nameTh.replace(/\s*\(.*\)/, '');
const lvText = (r: readonly number[]): string => (r[0] === r[1] ? `Lv${r[0]}` : `Lv${r[0]}–${r[1]}`);
const art = (d: MonsterDef): string => {
  // Helpers without a card picture borrow their family's.
  const alias: Record<string, string> = { yeti_minion: 'yeti', barnacle_small: 'barnacle_crew', kraken_arm: 'kraken_tentacle' };
  return cardArt(`card_${alias[d.id] ?? d.id}` as CardId);
};
const floorOf = (zoneId: string): number => ZONES[zoneId].floor ?? 1;

/** What the pages remember while the admin page stays open. */
const picked = { map: FARM_IDS[0], mon: null as string | null, zone: FARM_IDS[0] };
const openSecs = new Map<string, boolean>();
/** Edits not saved yet, kept across the three pages; dropped when the saved values change under them. */
let held: { saved: string; draft: Balance } | null = null;

export async function renderMobBoss(view: HTMLElement, onSaved: (t: BalanceTuning) => void, page: MobPage, go: (p: MobPage) => void): Promise<void> {
  const box = h('div', {}, h('div', { class: 'muted' }, 'กำลังโหลด…'));
  view.append(box);
  let saved: BalanceTuning;
  try {
    saved = (await api<{ tuning: BalanceTuning }>('GET', '/admin/balance')).tuning;
  } catch (e) {
    box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    return;
  }
  const code = codeBalance();
  const key = JSON.stringify(saved);
  if (held?.saved !== key) held = { saved: key, draft: mergeBalance(saved) };
  let draft = held.draft;
  const content = h('div');
  const summary = h('div', { class: 'muted' });
  const msg = h('div', { class: 'msg' });
  /** Redrawn after every edit: real values, marks on blocks and tiles. */
  let live: (() => void)[] = [];

  /** The mob part of the draft as the server would store it, over what is saved; or a Thai error. */
  const checked = (): { next: BalanceTuning } | { error: string } => {
    const c = checkBalance(draft, true);
    return c.tuning ? { next: takeMobPart(saved, c.tuning) } : { error: c.error };
  };
  const changes = (next: BalanceTuning): string => balanceChanges(saved, next);
  function refresh(): void {
    for (const f of live) f();
    const c = checked();
    if ('error' in c) {
      summary.textContent = `⚠ ${c.error}`;
      summary.className = 'msg bad';
      return;
    }
    const diff = changes(c.next);
    summary.className = 'muted';
    summary.textContent = diff ? `ยังไม่บันทึก: ${diff}` : 'ตรงกับที่บันทึกไว้';
  }
  const watch = (f: () => void): void => { f(); live.push(f); };

  // ---------------------------------------------------------- boxes
  /** A number box bound to a draft value; marked when it differs from the code. */
  const numBox = (get: () => number, set: (n: number) => void, codeVal: number, lo: number, hi: number, step: number): HTMLInputElement => {
    const inp = h('input', { type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(get()), title: `ค่าในโค้ด: ${codeVal} · ช่วง ${lo}–${hi}`, class: 'bal-num' });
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
  /** A labelled number: the box, its unit, the real value it leads to (when given) and the code's. */
  const field = (label: string, input: HTMLElement, codeText: string, unit = '', real?: () => string): HTMLElement => {
    const out = real ? h('span', { class: 'mb-real' }) : null;
    if (out && real) watch(() => { out.textContent = real(); });
    return h('label', { class: 'mb-field' }, label, h('span', { class: 'mb-in' }, input, unit), out, h('span', { class: 'mb-code' }, `ค่าในโค้ด ${codeText}`));
  };
  const check = (label: string, get: () => boolean, set: (v: boolean) => void, codeVal: boolean): HTMLElement => {
    const inp = h('input', { type: 'checkbox', checked: get(), title: `ค่าในโค้ด: ${codeVal ? 'เปิด' : 'ปิด'}` });
    const row = h('label', { class: 'mb-check' }, inp, label);
    const mark = () => row.classList.toggle('changed', get() !== codeVal);
    mark();
    inp.addEventListener('change', () => { set(inp.checked); mark(); refresh(); });
    return row;
  };
  type NumKey = { [K in keyof Balance]: Balance[K] extends number ? K : never }[keyof Balance] & keyof typeof BALANCE_RANGE;
  type BoolKey = { [K in keyof Balance]: Balance[K] extends boolean ? K : never }[keyof Balance];
  const num = (k: NumKey, label: string, step: number, unit = ''): HTMLElement =>
    field(label, numBox(() => draft[k], (n) => { draft[k] = n; }, code[k], BALANCE_RANGE[k][0], BALANCE_RANGE[k][1], step), String(code[k]), unit);
  const flag = (k: BoolKey, label: string): HTMLElement => check(label, () => draft[k], (v) => { draft[k] = v; }, code[k]);
  const note = (text: string): HTMLElement => h('div', { class: 'muted' }, text);
  const card = (title: string, ...kids: Kids): HTMLElement => h('div', { class: 'card' }, h('h2', {}, title), ...kids);
  const fields = (...kids: Kids): HTMLElement => h('div', { class: 'mb-fields' }, ...kids);
  const chip = (label: string, on: boolean, onclick: () => void): HTMLButtonElement => h('button', { type: 'button', class: on ? 'chip active' : 'chip', onclick }, label);

  // ---------------------------------------------------------- one monster
  /** Its real numbers at its lowest level, worked out like Monster and Sim do (a boss at 1 key). */
  const realOf = (def: MonsterDef, b: Balance): Record<MonsterStat, string> => {
    const zone = ZONES[homeMapId(def) ?? FARM_IDS[0]];
    const boost = zone.spawns.find((s) => s.monster === def.id)?.boost ?? zone.monsterBoost ?? NO_BOOST;
    const boss = def.behavior === 'boss';
    const tough = def.ignoreTough ? 1 : (boost.tough ?? 1) * (boss ? 1 : boost.mobTough ?? 1);
    const power = powerKeys(def);
    const walk = speedKey(def);
    const m: Readonly<MonsterMults> = power
      ? { ...NO_MONSTER_MULT, hp: b.moves[power[0]], atk: b.moves[power[1]], speed: walk ? b.moves[walk] : 1 }
      : monsterMults(def, b);
    const spd = boost.speed * (def.speedMult ?? 1);
    const r1 = (n: number) => (Math.round(n * 10) / 10).toString();
    const gold = (n: number) => Math.round(n * DROP_GOLD_MULT * m.gold);
    // The parrot's and the kegs' HP are the captain's numbers, the arms' a share of the kraken's: their HP multiplier does nothing.
    const fixed = def.id === 'parrot' ? 'captain.parrotHp' : def.id === 'powder_barrel' ? 'captain.barrelHp' : def.id === 'ghost_shade' ? 'ghost.shadeHp' : null;
    const hp = fixed ? b.moves[fixed] : Math.max(1, Math.round(def.hp * boost.stats * tough * m.hp));
    return {
      hp: def.id === 'kraken_arm' ? 'ตาม HP หนวดของคราเคน' : Math.round(hp).toLocaleString(),
      atk: Math.round(def.atk * boost.stats * m.atk).toLocaleString(),
      def: Math.round(def.def * boost.stats * tough * m.def).toLocaleString(),
      speed: r1(def.speed * spd * m.speed),
      atkSpeed: `${(Math.round((def.attackCooldown / (spd * m.atkSpeed)) * 100) / 100).toString()} วิ`,
      exp: Math.round(def.exp * m.exp).toLocaleString(),
      gold: `${gold(def.gold[0])}–${gold(def.gold[1])}`,
      aggro: r1(Math.max(def.aggroRange * m.aggro, boost.aggro ?? 0)),
      range: r1(def.attackRange * m.range) + (def.shot ? ` (ยิง ${r1(b.moves[def.move === 'spread' ? 'spread.range' : `${def.id}.shot.range`] * m.range)})` : ''),
    };
  };
  const realText = (def: MonsterDef, stat: MonsterStat) => (): string => {
    const before = realOf(def, code)[stat];
    const after = realOf(def, draft)[stat];
    return before === after ? `ค่าจริง ${before}` : `ค่าจริง ${before} → ${after}`;
  };

  const moveField = (k: string, label: string): HTMLElement => {
    const q = MOVE_PARAMS[k];
    const get = () => draft.moves[k];
    if (q.choices) {
      const sel = h('select', {}, ...q.choices.map((c, i) => h('option', { value: String(i), selected: get() === i }, c)));
      const mark = () => sel.classList.toggle('bal-changed', get() !== q.code);
      mark();
      sel.addEventListener('change', () => { draft.moves[k] = Number(sel.value); mark(); refresh(); });
      return field(label, sel, q.choices[q.code]);
    }
    return field(label, numBox(get, (n) => { draft.moves[k] = n; }, q.code, q.min, q.max, q.step), String(q.code), q.unit);
  };

  /** A monster's blocks on its panel: its move numbers, plus the few settings that only one boss has. */
  interface Block { title: string; count: number; changed: () => number; body: () => Kids }
  const blocks = (def: MonsterDef): Block[] => {
    const out: Block[] = moveSections(def).map((s) => ({
      title: s.title, count: s.keys.length,
      changed: () => s.keys.filter((k) => draft.moves[k] !== code.moves[k]).length,
      body: () => [fields(...s.keys.map((k, i) => moveField(k, s.labels[i])))],
    }));
    if (def.pattern === 'volcano_heart') {
      const keys = ['heartBlastRandom', 'heartBlastSpots', 'heartBlastMinDist', 'heartBlastReach'] as const;
      out.push({
        title: 'ระเบิดใหญ่: จุดปลอดภัย', count: keys.length, changed: () => keys.filter((k) => draft[k] !== code[k]).length,
        body: () => [
          flag('heartBlastRandom', 'สุ่มจุดปลอดภัยทั่วลาน (ห่างผู้เล่นทุกคน แต่ทุกคนมีจุดที่วิ่งถึงทัน · ปิด = วงรอบบอสแบบเดิม)'),
          fields(num('heartBlastSpots', 'จำนวนจุด', 1), num('heartBlastMinDist', 'ห่างผู้เล่นขั้นต่ำ', 1), num('heartBlastReach', 'ค่าเผื่อวิ่งทัน (ส่วนของความเร็ว × เวลาเตือน)', 0.05)),
        ],
      });
    }
    if (def.brain === 'pegleg_captain') {
      out.push({
        title: 'คำตะโกนเหนือหัว', count: SHOUT_MOVES.length, changed: () => SHOUT_MOVES.filter((m) => draft.bossShout.text[m.id] !== m.code).length,
        body: () => [
          note(`ช่องว่าง = ท่านั้นไม่ตะโกน · ไม่เกิน ${SHOUT_LEN} ตัวอักษร · ข้อความที่แก้เองไม่มีคำแปลภาษาอังกฤษ · สวิตช์เปิด/ปิดอยู่หน้า "ค่าทั้งเซิร์ฟ"`),
          fields(...SHOUT_MOVES.map((m) => {
            const input = h('input', { type: 'text', maxlength: String(SHOUT_LEN), value: draft.bossShout.text[m.id] });
            const mark = () => input.classList.toggle('bal-changed', draft.bossShout.text[m.id] !== m.code);
            mark();
            input.addEventListener('input', () => { draft.bossShout.text[m.id] = input.value; mark(); refresh(); });
            return field(m.label.replace(/^[^:]+:\s*/, ''), input, `"${m.code}"`);
          })),
        ],
      });
    }
    return out;
  };
  /** How many of this monster's own numbers differ from the code. */
  const changedOf = (def: MonsterDef): number => {
    const own = powerKeys(def) ? bossKeys(def).filter((k) => draft.moves[k] !== code.moves[k]).length : Object.keys(draft.monsters.types?.[def.id] ?? {}).length;
    return own + blocks(def).reduce((n, b) => n + b.changed(), 0);
  };
  const resetOne = (def: MonsterDef): void => {
    if (draft.monsters.types) {
      delete draft.monsters.types[def.id];
      if (!Object.keys(draft.monsters.types).length) delete draft.monsters.types;
    }
    for (const k of [...bossKeys(def), ...moveSections(def).flatMap((s) => s.keys)]) draft.moves[k] = code.moves[k];
    if (def.pattern === 'volcano_heart') {
      draft.heartBlastRandom = code.heartBlastRandom;
      draft.heartBlastSpots = code.heartBlastSpots;
      draft.heartBlastMinDist = code.heartBlastMinDist;
      draft.heartBlastReach = code.heartBlastReach;
    }
    if (def.brain === 'pegleg_captain') Object.assign(draft.bossShout.text, code.bossShout.text);
  };

  /** Folding blocks; a long monster starts with only the first open. */
  const sections = (def: MonsterDef, list: Block[]): HTMLElement[] => {
    const many = list.reduce((n, b) => n + b.count, 0) > 14;
    return list.map((b, i) => {
      const id = `${def.id}:${b.title}`;
      const mark = h('em');
      watch(() => { const n = b.changed(); mark.textContent = n ? `● ต่างจากโค้ด ${n}` : ''; });
      const d = h('details', { class: 'mb-sec', open: openSecs.get(id) ?? (!many || i === 0) },
        h('summary', {}, h('b', {}, b.title), h('small', {}, `${b.count} ค่า`), mark),
        h('div', {}, ...b.body()));
      d.addEventListener('toggle', () => openSecs.set(id, d.open));
      return d;
    });
  };

  const monsterPanel = (def: MonsterDef): HTMLElement[] => {
    const zone = homeMapId(def)!;
    const kind = mobKind(def);
    const head = h('div', { class: 'card' }, h('div', { class: 'mb-who' },
      h('img', { src: art(def), alt: '' }),
      h('div', {},
        h('h3', {}, shortName(def)),
        note(`${def.name} · ${def.id}`),
        h('div', {}, ...[MOB_KIND_NAME[kind], lvText(def.levels), `ชั้น ${floorOf(zone)}`, ZONES[zone].nameTh].map((t) => h('span', { class: 'mb-pill' }, t))),
        HELPER_NOTE[def.id] ? note(HELPER_NOTE[def.id]) : null,
        h('div', { class: 'mb-chips', style: 'margin-top:8px' },
          h('button', { type: 'button', class: 'chip', onclick: () => { resetOne(def); draw(); } }, '↺ คืนค่าตัวนี้เป็นค่าในโค้ด (ยังไม่บันทึก)'),
          kind === 'boss' ? null : h('button', { type: 'button', class: 'chip', onclick: () => { picked.zone = zone; go('maps'); } }, 'ไปหน้าแมพและช่วงเลเวลของตัวนี้ →')))));
    const out: HTMLElement[] = [head];
    const power = powerKeys(def);
    if (power) {
      const box1 = (k: string, label: string, stat: MonsterStat) => {
        const q = MOVE_PARAMS[k];
        return field(label, numBox(() => draft.moves[k], (n) => { draft.moves[k] = n; }, q.code, q.min, q.max, q.step), String(q.code), '×', realText(def, stat));
      };
      const now = realOf(def, code);
      const walk = speedKey(def);
      out.push(card('พลังบอส', fields(box1(power[0], 'ตัวคูณ HP บอส', 'hp'), box1(power[1], 'ตัวคูณ ATK บอส', 'atk'), walk ? box1(walk, 'เดินเร็ว ×', 'speed') : null),
        note(`ค่าจริงคิดที่กุญแจ 1 อัน (กุญแจมากขึ้น HP และ ATK คูณตาม) · DEF ${now.def} · EXP ${now.exp} · ทอง ${now.gold} · Power แนะนำของแมพและแท่นบอสคิดตามตัวคูณ HP และ ATK · บันทึกแล้วบอสที่อยู่ในเกมได้ค่าใหม่ทันที (HP คงสัดส่วนเดิม)`),
        note(walk
          ? 'เดินเร็ว: คูณทุกการเดินของบอส (ไล่ผู้เล่น เดินกลับ เดินวน) ซ้อนกับความเร็วตอนคลั่ง การเร่ง และตอนโดนทำให้ช้า · ท่าพุ่ง กระโดด วาร์ป เดินข้าง และดึง ไม่เปลี่ยน · ค่าจริงคือความเร็วเดินปกติ ยังไม่รวมคลั่งหรือเร่ง'
          : 'บอสตัวนี้ไม่เดิน จึงไม่มีช่องเดินเร็ว')));
    } else {
      const mons = draft.monsters;
      const box1 = (k: MonsterStat) => field(MONSTER_STAT_NAME[k], numBox(() => mons.types?.[def.id]?.[k] ?? 1, (n) => {
        const set: Partial<MonsterMults> = ((mons.types ??= {})[def.id] ??= {});
        if (n === 1) delete set[k];
        else set[k] = n;
        if (!Object.keys(set).length) delete mons.types![def.id];
        if (!Object.keys(mons.types!).length) delete mons.types;
      }, 1, BALANCE_RANGE.monsterMult[0], BALANCE_RANGE.monsterMult[1], 0.05), '1', '×', realText(def, k));
      out.push(card('ค่าพลัง (ตัวคูณรายตัว)', h('div', { class: 'mb-fields stats' }, ...MONSTER_STATS.map(box1)),
        note(`ค่าจริง = ค่าในโค้ด → หลังคูณตัวคูณช่วงเลเวล × รายตัว ที่ Lv${def.levels[0]} รวมที่แมพเพิ่มให้แล้ว (ทองรวมตัวคูณดรอปทองของเกม, ตีเร็วแสดงเป็นวินาทีต่อครั้ง) · ใส่ได้ ×${BALANCE_RANGE.monsterMult[0]}–×${BALANCE_RANGE.monsterMult[1]} · ตีเร็ว ×2 = ตีถี่ขึ้น 2 เท่า · ระยะโจมตีคูณระยะกระสุนด้วย · ระยะ aggro ของมอนที่ไม่ตีก่อน (0) ยังเป็น 0 · บันทึกแล้วมอนที่อยู่ในเกมได้ค่าใหม่ทันที`)));
    }
    const list = blocks(def);
    if (list.length) {
      out.push(card(kind === 'boss' ? 'ท่าและสกิล' : 'ท่าของตัวนี้',
        note(`×ATK = คูณพลังโจมตีของมอน (บอสในห้องคูณตามจำนวนกุญแจด้วย) · มีผลทันทีหลังบันทึก${MOVE_NOTE[def.id] ? ` · ${MOVE_NOTE[def.id]}` : ''}`),
        ...sections(def, list)));
    }
    return out;
  };

  // ---------------------------------------------------------- picking
  const tile = (def: MonsterDef, onclick: () => void): HTMLButtonElement => {
    const kind = mobKind(def);
    const mark = h('i', { class: 'mb-mark', title: 'ค่าที่ต่างจากค่าในโค้ด' });
    watch(() => { const n = changedOf(def); mark.hidden = !n; mark.textContent = n ? `แก้ ${n}` : ''; });
    return h('button', { type: 'button', class: `mb-tile ${kind}${picked.mon === def.id ? ' on' : ''}`, onclick },
      mark, h('img', { src: art(def), alt: '', loading: 'lazy' }), h('span', {}, shortName(def)),
      h('small', {}, `${lvText(def.levels)}${kind === 'mob' ? '' : ` · ${kind === 'boss' ? 'บอส' : 'ลูกน้อง'}`}`));
  };
  const mapButton = (id: string, on: boolean, onclick: () => void): HTMLElement => {
    const z = ZONES[id];
    const boss = z.lair ? MONSTERS[z.lair.boss] : undefined;
    return h('button', { type: 'button', class: on ? 'mb-map on' : 'mb-map', onclick },
      boss ? h('img', { src: art(boss), alt: '' }) : null,
      h('div', {}, h('b', {}, z.nameTh), h('span', {}, `${lvText(z.levels)}${boss ? ` · บอส ${shortName(boss)}` : ''}`)));
  };
  const floorChips = (current: number, pickMap: (id: string) => void): HTMLButtonElement[] => [1, 2].map((f) => {
    const maps = FARM_IDS.filter((id) => floorOf(id) === f);
    return chip(`ชั้น ${f} (${lvText([ZONES[maps[0]].levels[0], ZONES[maps[maps.length - 1]].levels[1]])})`, current === f, () => pickMap(maps[0]));
  });
  const pickMonster = (def: MonsterDef): void => {
    picked.mon = def.id;
    picked.map = homeMapId(def)!;
    draw();
  };

  /** The search window (like the item picker): kind, floor and level chips, a name search over everything. */
  const filter = { kind: 'all' as MobKind | 'all', floor: 0, band: '' };
  const openSearch = (): void => {
    const body = h('div', { class: 'ipick-body mb-body' });
    const chips = h('div');
    const search = h('input', { type: 'search', placeholder: 'ค้นหาชื่อมอน บอส หรือแมพ', autocomplete: 'off' });
    const close = (): void => {
      bg.remove();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', close);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    const fill = (): void => {
      const q = search.value.trim().toLowerCase();
      const set = (patch: Partial<typeof filter>): void => { Object.assign(filter, patch); search.value = ''; fill(); };
      chips.replaceChildren(
        h('div', { class: 'mb-chips' }, ...(['all', 'mob', 'boss', 'minion'] as const).map((k) => chip(k === 'all' ? 'ทั้งหมด' : MOB_KIND_NAME[k], !q && filter.kind === k, () => set({ kind: k })))),
        h('div', { class: 'mb-chips' }, ...[0, 1, 2].map((f) => chip(f ? `ชั้น ${f}` : 'ทุกชั้น', !q && filter.floor === f, () => set({ floor: f, band: '' })))),
        h('div', { class: 'mb-chips' }, chip('ทุกเลเวล', !q && !filter.band, () => set({ band: '' })),
          ...FARM_IDS.filter((id) => !filter.floor || floorOf(id) === filter.floor).map((id) => {
            const band = TIER_BANDS.find((b) => b.startsWith(`${ZONES[id].levels[0]}-`))!;
            return chip(`Lv${band}`, !q && filter.band === id, () => set({ band: id }));
          })));
      // A typed search looks through everything, whatever the chips say.
      const match = (d: MonsterDef, zone: string): boolean => (q
        ? `${d.nameTh} ${d.name} ${d.id} ${ZONES[zone].nameTh}`.toLowerCase().includes(q)
        : (filter.kind === 'all' || mobKind(d) === filter.kind) && (!filter.floor || floorOf(zone) === filter.floor) && (!filter.band || filter.band === zone));
      const secs = FARM_IDS.map((id) => ({ id, list: mapMonsters(id).filter((d) => match(d, id)) })).filter((s) => s.list.length);
      body.replaceChildren(...(secs.length ? secs.map((s) => h('section', {},
        h('h4', {}, `ชั้น ${floorOf(s.id)} · ${ZONES[s.id].nameTh} · ${lvText(ZONES[s.id].levels)}`),
        h('div', { class: 'mb-grid' }, ...s.list.map((d) => tile(d, () => { close(); pickMonster(d); })))))
        : [h('div', { class: 'muted' }, 'ไม่พบมอนที่ตรงกับคำค้นหรือตัวกรอง')]));
    };
    search.addEventListener('input', fill);
    const bg: HTMLElement = h('div', { class: 'ipick-bg', onclick: (e: Event) => { if (e.target === bg) close(); } },
      h('div', { class: 'ipick' },
        h('div', { class: 'ipick-head' }, h('b', {}, 'เลือกมอนหรือบอส'), h('button', { type: 'button', class: 'x small', onclick: close }, '✕')),
        h('div', { class: 'row' }, search), chips, body));
    document.body.append(bg);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', close);
    fill();
    // A phone would pop its keyboard over the grid: focus the search on a mouse only.
    if (matchMedia('(pointer: fine)').matches) search.focus();
  };

  // ---------------------------------------------------------- the three pages
  const unitsPage = (): HTMLElement[] => {
    const floor = floorOf(picked.map);
    const pickMap = (id: string): void => { picked.map = id; picked.mon = null; draw(); };
    const nav = h('div', { class: 'card' },
      h('h2', {}, 'เลือกมอนหรือบอส'),
      h('button', { type: 'button', class: 'mb-search', onclick: openSearch }, '🔍 ค้นหามอนหรือบอส', h('small', {}, 'พิมพ์ชื่อแล้วข้ามไปตัวนั้นได้เลย หรือไล่เลือกตามขั้นด้านล่าง')),
      h('div', { class: 'mb-step' }, '1. เลือกชั้น'),
      h('div', { class: 'mb-chips' }, ...floorChips(floor, pickMap)),
      h('div', { class: 'mb-step' }, '2. เลือกแมพ'),
      h('div', { class: 'mb-maps' }, ...FARM_IDS.filter((id) => floorOf(id) === floor).map((id) => mapButton(id, id === picked.map, () => pickMap(id)))),
      h('div', { class: 'mb-step' }, '3. เลือกมอนหรือบอส'),
      h('div', { class: 'mb-grid' }, ...mapMonsters(picked.map).map((d) => tile(d, () => pickMonster(d)))),
      note('กรอบส้ม = บอส · กรอบประ = ลูกน้องบอส · ป้าย "แก้" = จำนวนค่าของตัวนั้นที่ต่างจากค่าในโค้ด'));
    const def = picked.mon ? MONSTERS[picked.mon] : undefined;
    return [nav, ...(def && homeMapId(def) === picked.map ? monsterPanel(def)
      : [h('div', { class: 'mb-empty' }, `กดเลือกมอนใน${ZONES[picked.map].nameTh} แล้วช่องปรับของตัวนั้นจะขึ้นตรงนี้`)])];
  };

  const mapsPage = (): HTMLElement[] => {
    // Farm maps, the other maps with spawn spots (the hub), and editor-made maps (spawn radius only).
    const others = [...PACK_ZONES.filter((z) => !FARM_IDS.includes(z.id)), ...customDefs().map((d) => ({ id: d.id, nameTh: d.nameTh }))];
    if (!FARM_IDS.includes(picked.zone) && !others.some((z) => z.id === picked.zone)) picked.zone = FARM_IDS[0];
    const id = picked.zone;
    const farm = FARM_IDS.includes(id);
    const packs = PACK_ZONES.some((z) => z.id === id);
    const name = ZONES[id]?.nameTh ?? others.find((z) => z.id === id)!.nameTh;
    const pickZone = (z: string): void => { picked.zone = z; draw(); };
    const nav = h('div', { class: 'card' },
      h('h2', {}, 'เลือกแมพ'),
      h('div', { class: 'mb-chips' }, ...floorChips(farm ? floorOf(id) : 0, pickZone), ...others.map((z) => chip(z.nameTh, z.id === id, () => pickZone(z.id)))),
      farm ? h('div', { class: 'mb-maps', style: 'margin-top:10px' }, ...FARM_IDS.filter((x) => floorOf(x) === floorOf(id)).map((x) => mapButton(x, x === id, () => pickZone(x)))) : null);

    const spawns = ZONES[id]?.spawns ?? [];
    /** Monsters on the map per channel, with these settings. */
    const total = (b: Balance): number => spawns.reduce((n, a, i) => n + packCount(id, a.count, i, b, farm && a.radius === 0), 0);
    const spotText = (b: Balance): string => {
      const per = spawns.map((a, i) => packCount(id, a.count, i, b, a.radius === 0));
      return `${per.filter((n) => n > 0).length} จุด / ${per.reduce((t, n) => t + n, 0)} ตัว`;
    };
    const arrow = (a: string, b: string): string => (a === b ? a : `${a} → ${b}`);
    const radii = spawns.map((a) => a.radius);
    const radiusText = (): string => {
      const m = draft.spawnRadius[id] ?? 1;
      if (!radii.length) return m === 1 ? '' : `×${m}`;
      const lo = Math.min(...radii), hi = Math.max(...radii);
      const f = (k: number) => (lo === hi ? `${+(lo * k).toFixed(1)}` : `${+(lo * k).toFixed(1)}–${+(hi * k).toFixed(1)}`);
      return `รัศมีจริง ${arrow(f(1), f(m))} ม.`;
    };
    /** A per-map number: left out of the tuning when it is the code's. */
    const perMap = (map: Record<string, number>, codeVal: number, range: readonly number[], step: number) =>
      numBox(() => map[id] ?? codeVal, (n) => { if (n === codeVal) delete map[id]; else map[id] = n; }, codeVal, range[0], range[1], step);
    const spawnCard = card(`จุดเกิดมอน: ${name}`,
      fields(
        packs ? field('มอนต่อจุดเกิด', perMap(draft.mobPack, 1, BALANCE_RANGE.mobPack, 0.1), '1', '×', () => `มอนทั้งแมพ (ต่อ CH) ${arrow(String(total(code)), String(total(draft)))}`) : null,
        field('รัศมีจุดเกิด', perMap(draft.spawnRadius, 1, BALANCE_RANGE.spawnRadius, 0.1), '1', '×', radiusText),
        farm ? field('จุดเกิดที่เปิดใช้', perMap(draft.farmSpots, 100, BALANCE_RANGE.farmSpots, 5), '100', '%', () => arrow(spotText(code), spotText(draft))) : null),
      note(`มอนต่อจุด: แต่ละจุดเกิดออกมอนเป็นฝูง ×เท่านี้ (×1.5 = ครึ่งหนึ่งของจุดได้เพิ่ม 1 ตัว) ไม่รวมบอส · มีผลทันที: เพิ่ม = ตัวที่เพิ่มทยอยเกิดตามเวลาเกิดใหม่, ลด = ตัวที่เกินตายแล้วไม่เกิดใหม่ · มอน ×3 ที่ 100 คน server ยุ่งราว 1.6 เท่า เน็ตต่อคนราว 1.8 เท่า (load test 2026-11-17)`),
      note('รัศมีจุดเกิด: คูณวงที่มอนเกิดและเดินวนรอบจุดเกิด ให้กระจายไม่กองเป็นก้อน ระยะวิ่งกลับบ้านโตตาม ไม่รวมบอสและห้องบอส · มอนไม่เกิดนอกขอบแมพ ในที่เดินไม่ได้ เขตปลอดภัย ทะเลสาบหรือบ่อลาวา · มีผลกับมอนที่เกิดใหม่'),
      farm ? note('จุดเกิดที่เปิดใช้ (%): จุดที่ปิดกระจายเท่า ๆ กันทั้งแมพและทุกชนิดมอน หนวดคราเคนรอบน้ำวนเปิดเสมอ · ใช้คู่กับ "มอนต่อจุด ×" ได้') : null);
    if (!farm) {
      return [nav, spawnCard, note(packs ? 'แมพนี้ไม่มีช่วงเลเวลของตัวเอง มอนใช้ตัวคูณของแมพบ้านเกิด' : 'แมพที่สร้างเองปรับได้เฉพาะรัศมีจุดเกิด')];
    }
    const band = TIER_BANDS.find((b) => b.startsWith(`${ZONES[id].levels[0]}-`))!;
    const mons = draft.monsters;
    const bandBox = (k: MonsterStat) => field(MONSTER_STAT_NAME[k], numBox(() => mons.bands?.[band]?.[k] ?? 1, (n) => {
      const set: Partial<MonsterMults> = ((mons.bands ??= {})[band] ??= {});
      if (n === 1) delete set[k];
      else set[k] = n;
      if (!Object.keys(set).length) delete mons.bands![band];
      if (!Object.keys(mons.bands!).length) delete mons.bands;
    }, 1, BALANCE_RANGE.monsterMult[0], BALANCE_RANGE.monsterMult[1], 0.05), '1', '×');
    return [nav, spawnCard, card(`ตัวคูณช่วงเลเวล ${TIER_BAND_NAME[band]}`,
      h('div', { class: 'mb-fields stats' }, ...MONSTER_STATS.map(bandBox)),
      note('มีผลกับมอนธรรมดาทุกตัวในช่วงเลเวลนี้ (ดูจากเลเวลต่ำสุดของชนิดมอน) คูณกับตัวคูณรายตัวอีกชั้น ไม่รวมบอสห้องบอส · ลูกน้องที่บอสเรียกโดนตามชนิดของมัน แต่ยังไม่ให้ EXP/ทอง/ของ'))];
  };

  const serverPage = (): HTMLElement[] => {
    const fx = draft.fxLayer;
    const cfx = code.fxLayer;
    const fxNum = (k: 'bossExtrasK' | 'townEdge' | 'townRound', step: number) =>
      field(FX_LAYER_NAME[k], numBox(() => fx[k], (n) => { fx[k] = n; }, cfx[k], FX_LAYER_RANGE[k][0], FX_LAYER_RANGE[k][1], step), String(cfx[k]));
    const sp = draft.simPerf;
    const cs = code.simPerf;
    return [
      card('การไล่เป้าหมาย',
        note('มอนธรรมดา: ใส่เลขมากกว่า 0 = เลิกไล่เมื่อไม่โดนตีครบกี่วินาที แล้วเดินกลับบ้านฟื้น HP · 0 = ไม่เลิกไล่จนกว่าเป้าจะตาย/ออกแมพ/ถูกลากไกลเกินระยะวิ่งกลับ (ระยะนี้ยังทำงานเสมอ)'),
        fields(num('mobGiveUpSec', 'มอนธรรมดาเลิกไล่เมื่อไม่โดนตี (0 = ไม่เลิก)', 1, 'วิ'), num('mobRoamReach', 'ระยะที่จุดเกิดย้ายได้จากจุดเดิม', 1, 'หน่วย')),
        flag('mobReturnIgnoreHits', 'มอนเดินกลับบ้านไม่สนการโจมตี (ถูกตีระหว่างทางก็ไม่หันมาไล่ ยังโดนดาเมจและฟื้น HP ตามปกติ · ปิด = หันกลับมาไล่เหมือนเดิม)'),
        flag('mobDropOnSafe', 'มอนเลิกไล่เมื่อผู้เล่นเข้าเมือง/safe zone (ทิ้งเป้าทันทีแล้วเดินกลับจุดเกิดของตัวเอง ไม่ไล่ซ้ำตราบที่ผู้เล่นอยู่ในเมือง · บอสไม่เกี่ยว · ปิด = พฤติกรรมเดิม)'),
        flag('mobRoam', 'มอนแมพฟาร์ม (ชั้น 1–2) เกิดใหม่สุ่มที่ (จุดที่มอนตายหมดย้ายไปเกิดที่ใหม่ใกล้จุดเดิม กลุ่มยังเกิดด้วยกัน · ปิด = เกิดที่จุดเดิมเสมอ)')),
      card('ห้องบอส',
        note('บอสเปลี่ยนเป้า: อยู่กับเป้าเดิมครบกี่วินาทีแล้วสุ่มเปลี่ยนไปหาผู้เล่นที่เคยตีบอสตัวนี้ (ยังมีชีวิต อยู่ห้องเดียวกัน ไม่ใช่เป้าเดิม) · เปลี่ยนตอนบอสว่างเท่านั้น · ไม่มีคนอื่น = ไม่เปลี่ยน · 0 = ปิด'),
        fields(
          num('bossSwitchSec', 'บอสเปลี่ยนเป้าทุก (0 = ปิด)', 1, 'วิ'),
          num('roomWipeSec', 'เวลาชุบตอนตายหมดทีม', 1, 'วิ'),
          num('roomBossDelay', 'นับถอยหลังก่อนบอสเกิด (0 = เกิดทันที · ห้องที่เปิดใหม่)', 1, 'วิ'),
          num('roomLoadWait', 'รอผู้เล่นโหลดสูงสุด (0 = ไม่รอ · ห้องบอสและมินิเกมระลอกที่เปิดใหม่)', 1, 'วิ')),
        flag('bossWipeKeepHp', 'บอสไม่ฟื้นเลือดตอนทีมตายหมด (ทุกคนล้ม = บอสยืนรอ HP เท่าเดิม ชุบด้วยขนนกทันเวลาแล้วสู้ต่อ · ปิด = บอสเดินกลับ จะฟื้นเลือดเต็มเมื่อปิดสวิตช์ "ไม่ฟื้นเลือดตอนเลิกสู้" ด้วย)'),
        flag('bossRoomHunt', 'บอสรู้ตัวทั้งลาน (ยังมีผู้เล่นมีชีวิตในห้อง = บอสเดินไปหาแม้อยู่ไกลหรือไม่ได้ตีนาน ไม่เดินกลับ · ปิด = เดินกลับเมื่อไม่มีใครสู้ใกล้ตัว)'),
        flag('bossRoomKeepHp', 'บอสในห้องไม่ฟื้นเลือดตอนเลิกสู้ (ยังมีคนอยู่ในห้อง = เดินกลับหรือเริ่มท่าใหม่ก็ HP/โกรธเท่าเดิม · ปิด = ฟื้นเลือดแบบเดิม)'),
        h('h3', {}, 'ของดรอปบอส'),
        flag('bossLootSpread', 'กระจายของดรอปบอส (ของวางกระจายทั่วลาน รัศมี = ฐาน + ตัวคูณ×√จำนวนชิ้น ไม่เกินสูงสุด · สิทธิ์เก็บ/จำนวน/โอกาสดรอปไม่เปลี่ยน · ปิด = วางใกล้ตัวบอส)'),
        fields(num('bossLootBase', 'รัศมีฐาน', 0.5), num('bossLootK', 'ตัวคูณต่อ √จำนวน', 0.1), num('bossLootMax', 'รัศมีสูงสุด', 0.5)),
        h('h3', {}, 'ขนนกฟีนิกซ์'),
        flag('reviveGuard', 'อมตะหลังชุบด้วยขนนกฟีนิกซ์ (ไม่โดนดาเมจ/สตัน/ผลัก/ติดโคลน/ช้า/คางคก ตัวกะพริบ · หายทันทีเมื่อตี ใช้สกิล บัฟ หรือแดช)'),
        fields(num('reviveGuardSec', 'เวลาอมตะ', 1, 'วิ')),
        h('h3', {}, 'เอฟเฟกต์สกิลบอส (หมี แม่มด เยติ หัวใจภูเขาไฟ)'),
        check('ภาพเอฟเฟกต์สกิลบอส (ปิด = ภาพแบบเดิม ท่าตีตอนร่ายยังเล่น)', () => fx.bossFx, (v) => { fx.bossFx = v; }, cfx.bossFx),
        check('เอฟเฟกต์โค้ดทับภาพ', () => fx.bossExtras, (v) => { fx.bossExtras = v; }, cfx.bossExtras),
        fields(fxNum('bossExtrasK', 0.1))),
      card('บอสตะโกน',
        note('บอสพูดเป็นข้อความลอยตัวใหญ่เหนือหัวตอนออกท่า ทุกคนที่อยู่ใกล้เห็น · ข้อความของกัปตันขาไม้แก้ในหน้าของกัปตัน (หน้า "มอนและบอสรายตัว") · มีผลทันทีหลังบันทึก'),
        check('ให้บอสตะโกนเป็นข้อความ', () => draft.bossShout.on, (v) => { draft.bossShout.on = v; }, code.bossShout.on)),
      card('เมืองกลาง',
        flag('hubChannels', 'แบ่งห้องเมืองกลาง (CH 1–10 เหมือนแมพฟาร์ม: ห้องละ 20 คน ลูกตี้ตามหัวตี้ 22 · ปิด = ห้องเดียว (CH 1) ไม่ย้ายใคร · เปิดอีกครั้ง = ใช้ตอนคนเข้าเมืองครั้งถัดไป)'),
        fields(fxNum('townEdge', 0.1), fxNum('townRound', 0.5)),
        note('ขอบพื้นอิฐเมืองกลาง: มีผลตอนโหลดแมพเมืองครั้งถัดไป')),
      card('ภาระ server (ลดปิงตอนเปิดหลายห้อง)',
        note('เช็คชนแบบตาราง: มอน/ผู้เล่นเช็คชนเฉพาะสิ่งกีดขวางและมอนที่อยู่ใกล้ ผลเหมือนเดิมทุกอย่าง ใช้ CPU น้อยลงมาก · ปิด = ไล่ทั้งแมพ · มอนไกลผู้เล่นคิดช้าลง: มอนธรรมดาที่ว่างและไม่มีผู้เล่นในระยะที่ตั้ง คิดทุก N tick ผู้เล่นไม่เห็นเพราะเกินระยะที่ส่งให้จอ (34 ม.) โดนตี/มีคนเข้าใกล้ = คิดทุก tick ทันที ไม่รวมบอส มอนที่บอสเรียก มินิเกม นกแก้ว ถังดินปืน หนวดคราเคน · มีผลทันที'),
        ...(Object.keys(SIM_PERF_FLAG_NAME) as (keyof typeof SIM_PERF_FLAG_NAME)[]).map((k) => check(SIM_PERF_FLAG_NAME[k], () => sp[k], (v) => { sp[k] = v; }, cs[k])),
        fields(...(Object.keys(SIM_PERF_RANGE) as (keyof typeof SIM_PERF_RANGE)[]).map((k) =>
          field(SIM_PERF_NUM_NAME[k], numBox(() => sp[k], (n) => { sp[k] = n; }, cs[k], SIM_PERF_RANGE[k][0], SIM_PERF_RANGE[k][1], 1), String(cs[k]))))),
    ];
  };

  const PAGE: Record<MobPage, () => HTMLElement[]> = { units: unitsPage, maps: mapsPage, server: serverPage };
  function draw(): void {
    live = [];
    content.replaceChildren(...PAGE[page]());
    refresh();
  }

  // ---------------------------------------------------------- save bar (shared by the three pages)
  const save = async (body: { tuning: BalanceTuning; part: 'mob' } | { reset: true; part: 'mob' }, ask: string): Promise<void> => {
    if (!confirm(ask)) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      saved = (await api<{ tuning: BalanceTuning }>('POST', '/admin/balance', body)).tuning;
      draft = mergeBalance(saved);
      held = { saved: JSON.stringify(saved), draft };
      onSaved(saved);
      draw();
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
        if (content.querySelector('input.bal-bad')) {
          msg.className = 'msg bad';
          msg.textContent = 'มีช่องที่ใส่ค่าไม่ถูกต้อง (กรอบแดง) แก้ก่อนบันทึก';
          return;
        }
        const c = checked();
        if ('error' in c) {
          msg.className = 'msg bad';
          msg.textContent = c.error;
          return;
        }
        const diff = changes(c.next);
        if (!diff) {
          msg.className = 'msg';
          msg.textContent = 'ไม่มีอะไรเปลี่ยน';
          return;
        }
        // Only this menu's part goes: the server keeps the rest of the balance as it is saved there now.
        void save({ tuning: takeMobPart({}, c.next), part: 'mob' }, `ใช้ค่าใหม่กับทั้งเซิร์ฟทันทีไหม? (รวมค่าที่แก้ค้างไว้ทุกหน้าของ ปรับ มอน-บอส)\n\n${diff.slice(0, 1200)}`);
      } }, '💾 บันทึกทั้งเซิร์ฟ'),
      h('button', { onclick: () => { draft = mergeBalance(saved); held = { saved: JSON.stringify(saved), draft }; msg.textContent = ''; draw(); } }, 'ยกเลิกที่ยังไม่บันทึก'),
      h('button', { onclick: () => void save({ reset: true, part: 'mob' }, 'คืนทุกค่าของเมนู "ปรับ มอน-บอส" ทั้ง 3 หน้า (ตัวคูณมอนและบอส ท่า จุดเกิด การไล่เป้า ห้องบอส คำตะโกน เมืองกลาง ภาระ server) เป็นค่าในโค้ดทั้งเซิร์ฟเลยไหม?\n(ค่าในปรับสมดุลและระบบสกิลไม่เปลี่ยน)') }, '↺ คืนค่าในโค้ดทั้งเมนู'),
    ),
    msg,
  );

  box.replaceChildren(content, bar);
  draw();
}
