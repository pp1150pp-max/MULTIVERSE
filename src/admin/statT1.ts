// The /admin "ปรับสมดุล" card "ตาราง T1 สูงสุดของสเตตัสบนไอเทม" (owner 2026-11-30, src/shared/statT1Tuning.ts), laid out like
// the mockup the owner agreed: rarity %, a tab per table, an input per stat × level band (gold = changed from the code),
// × / ± / ↺ per row (on the bands shown), bands that can be hidden (remembered in this browser), a T1–T5 × rarity
// preview of the picked cell, and its own save: it backs the database up and brings every item to the table at once.
import {
  CODE_T1, CODE_T1_RARITY, codeStatT1, roundT1, statT1Changes, statT1Tuning, t1Decimal, t1Rows, t1RowStat,
  T1_BANDS, T1_GROUP_NAME, T1_GROUPS, T1_RANGE, T1_RARITY_NAME, T1_ROW_NAME,
  type StatT1Config, type T1Group, type T1Row,
} from '../shared/statT1Tuning';
import { mergeBalance, statTierTable, type BalanceTuning } from '../shared/balance';
import { tierRanges } from '../shared/data/items';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

const HIDDEN_KEY = 't1-hidden-bands';
const BAND_NAME = (b: number) => `${b * 10 + 1}–${b * 10 + 10}`;

export interface StatT1Card {
  card: HTMLElement;
  draw: () => void;
  /** The table being edited (unsaved edits included), for the "ตัวอย่างค่าจริง" card. */
  draft: () => StatT1Config;
}

/**
 * `saved()` = the tuning saved on the server; `onSaved(t)` after this card saved; `changed()` after any edit (the real
 * values preview follows the draft).
 */
export function statT1Card(h: H, api: Api, saved: () => BalanceTuning, onSaved: (t: BalanceTuning) => void, changed: () => void): StatT1Card {
  const card = h('div', { class: 'card' });
  const msg = h('div', { class: 'msg' });
  const code = codeStatT1();
  let draft: StatT1Config = structuredClone(mergeBalance(saved()).statT1);
  let tab: T1Group = 'extra';
  let sel: { row: T1Row; band: number } = { row: 'crit', band: 3 };
  let hidden = new Set<number>();
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    if (Array.isArray(v)) hidden = new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < T1_BANDS));
  } catch { /* storage blocked: every band shown */ }
  const keepHidden = () => { try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])); } catch { /* ignore */ } };
  const shown = () => [...Array(T1_BANDS).keys()].filter((b) => !hidden.has(b));
  const fmt = (row: T1Row, v: number) => (t1Decimal(row) ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v)));
  const cell = (row: T1Row, b: number) => draft.table[tab][row]![b];
  const codeCell = (row: T1Row, b: number) => CODE_T1[tab][row]![b];
  const setCell = (row: T1Row, b: number, v: number) => {
    draft.table[tab][row]![b] = Math.min(T1_RANGE.cell[1], Math.max(T1_RANGE.cell[0], roundT1(row, v)));
  };
  const edited = () => Object.keys(statT1Tuning(draft)?.cells ?? {}).length;
  const unsaved = () => statT1Changes(mergeBalance(saved()).statT1, draft);

  const pvOut = h('div');
  const status = h('div', { class: 'muted' });
  const drawPreview = (): void => {
    const rows = t1Rows(tab);
    if (!rows.includes(sel.row)) sel = { row: rows[0], band: shown()[0] ?? 0 };
    const { row, band } = sel;
    const stat = t1RowStat(row);
    const lv = band * 10 + 10;
    // The tier table in use for this stat and band (saved), and today's item stat multiplier.
    const b = mergeBalance(saved());
    const floor = statTierTable(b, stat, band).floor / 100;
    const mult = b.itemStatMult[stat];
    const top = cell(row, band);
    const span = (x: { min: number; max: number }) => (x.min === x.max ? String(x.min) : `${x.min}–${x.max}`);
    pvOut.replaceChildren(
      h('div', { class: 'muted' }, `พรีวิว: ${T1_ROW_NAME(row)} · ${T1_GROUP_NAME[tab]} · Lv${BAND_NAME(band)} · T1 ตำนาน ${fmt(row, top)}${mult !== 1 ? ` × ตัวคูณสเตตัสบนไอเทม ${mult}` : ''} · ต่ำสุด ${Math.round(floor * 100)}% ของ T1`),
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'ความหายาก'), ...[1, 2, 3, 4, 5].map((n) => h('th', { class: 'bal-out' }, `T${n}`)))),
        h('tbody', {}, ...T1_RARITY_NAME.map((name, i) => {
          const hi = top * (draft.rarity[i] / 100) * mult;
          const t = tierRanges(stat, lv, hi * floor, hi);
          return h('tr', {}, h('td', {}, `${name} (${draft.rarity[i]}%)`), ...t.map((x) => h('td', { class: 'bal-out' }, span(x))));
        })))),
    );
    const n = edited();
    const u = unsaved();
    status.textContent = `ต่างจากค่าในโค้ด ${n} ช่อง${draft.rarity.some((v, i) => v !== CODE_T1_RARITY[i]) ? ' + % ความหายาก' : ''} · ${u.length ? `ยังไม่บันทึก: ${u.join(', ').slice(0, 600)}` : 'ตรงกับที่บันทึกไว้'}`;
  };

  const numIn = (value: string, step: string, title: string, extra: Record<string, unknown> = {}) => {
    const inp = h('input', { type: 'number', value, step, title, ...extra });
    inp.className = 'bal-num';
    return inp;
  };

  function draw(): void {
    const rows = t1Rows(tab);
    if (!rows.includes(sel.row)) sel = { row: rows[0], band: sel.band };
    const refresh = () => { drawPreview(); changed(); };

    const rar = h('div', { class: 'row bal-line' }, h('span', {}, '% ของ T1 ตามความหายาก (ใช้ร่วมทุกสเตตัส):'),
      ...T1_RARITY_NAME.map((name, i) => {
        const inp = numIn(String(draft.rarity[i]), '1', `ค่าในโค้ด ${CODE_T1_RARITY[i]} · ช่วง ${T1_RANGE.rarity[0]}–${T1_RANGE.rarity[1]}`, { min: String(T1_RANGE.rarity[0]), max: String(T1_RANGE.rarity[1]) });
        inp.classList.toggle('bal-changed', draft.rarity[i] !== CODE_T1_RARITY[i]);
        inp.addEventListener('input', () => {
          const n = Number(inp.value);
          const ok = inp.value !== '' && Number.isFinite(n) && n >= T1_RANGE.rarity[0] && n <= T1_RANGE.rarity[1];
          inp.classList.toggle('bal-bad', !ok);
          if (!ok) return;
          draft.rarity[i] = Math.round(n * 10) / 10;
          inp.classList.toggle('bal-changed', draft.rarity[i] !== CODE_T1_RARITY[i]);
          refresh();
        });
        return h('label', {}, `${name} `, inp, '%');
      }));

    const tabs = h('div', { class: 'subtabs' }, ...T1_GROUPS.map((g) =>
      h('button', { class: g === tab ? 'on' : '', onclick: () => { tab = g; sel = { row: t1Rows(g)[0], band: sel.band }; draw(); } }, T1_GROUP_NAME[g])));

    const bands = h('div', { class: 'subtabs' }, h('span', { class: 'muted' }, 'ช่วงเลเวลที่แสดง:'),
      ...[...Array(T1_BANDS).keys()].map((b) => h('button', {
        class: hidden.has(b) ? '' : 'on', title: hidden.has(b) ? 'กดเพื่อแสดง' : 'กดเพื่อซ่อน', 'aria-pressed': String(!hidden.has(b)),
        style: hidden.has(b) ? 'text-decoration:line-through;opacity:.6' : '',
        onclick: () => {
          if (hidden.has(b)) hidden.delete(b);
          else if (shown().length > 1) hidden.add(b);
          keepHidden();
          draw();
        },
      }, `Lv${BAND_NAME(b)}`)),
      h('button', { onclick: () => { hidden.clear(); keepHidden(); draw(); } }, 'แสดงทั้งหมด'));

    const vis = shown();
    const head = h('tr', {}, h('th', {}, 'สเตตัส \\ Lv'), ...vis.map((b) => h('th', {}, BAND_NAME(b))), h('th', {}, 'ทั้งแถว (เฉพาะช่วงที่แสดง)'));
    const inputs: HTMLInputElement[] = [];
    const body = rows.map((row) => {
      const tds = vis.map((b) => {
        const inp = numIn(fmt(row, cell(row, b)), t1Decimal(row) ? '0.1' : '1', `ค่าในโค้ด ${fmt(row, codeCell(row, b))}`, { min: String(T1_RANGE.cell[0]), max: String(T1_RANGE.cell[1]) });
        inp.dataset.row = row;
        inp.dataset.band = String(b);
        inp.classList.toggle('bal-changed', cell(row, b) !== codeCell(row, b));
        if (sel.row === row && sel.band === b) inp.style.outline = '2px solid var(--gold)';
        inp.addEventListener('focus', () => {
          sel = { row, band: b };
          for (const x of inputs) x.style.outline = x === inp ? '2px solid var(--gold)' : '';
          drawPreview();
        });
        inp.addEventListener('input', () => {
          const n = Number(inp.value);
          const ok = inp.value !== '' && Number.isFinite(n) && n >= T1_RANGE.cell[0] && n <= T1_RANGE.cell[1];
          inp.classList.toggle('bal-bad', !ok);
          if (!ok) return;
          setCell(row, b, n);
          inp.classList.toggle('bal-changed', cell(row, b) !== codeCell(row, b));
          refresh();
        });
        inp.addEventListener('change', () => { if (!inp.classList.contains('bal-bad')) inp.value = fmt(row, cell(row, b)); });
        inputs.push(inp);
        return h('td', {}, inp);
      });
      const mulIn = numIn('1', '0.05', 'ตัวคูณทั้งแถว', { min: '0', style: 'width:56px' });
      const addIn = numIn('0', t1Decimal(row) ? '0.1' : '1', 'จำนวนที่บวก (ติดลบ = ลด)', { style: 'width:56px' });
      const tools = h('td', {}, h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' },
        mulIn,
        h('button', { title: 'คูณทุกช่องในแถวด้วยตัวเลขทางซ้าย (เฉพาะช่วงเลเวลที่แสดง)', onclick: () => {
          const m = Number(mulIn.value);
          if (!(m > 0)) return;
          for (const b of shown()) setCell(row, b, cell(row, b) * m);
          draw();
          changed();
        } }, '×'),
        addIn,
        h('button', { title: 'บวก/ลบทุกช่องในแถวด้วยตัวเลขทางซ้าย (ติดลบ = ลด) เฉพาะช่วงเลเวลที่แสดง', onclick: () => {
          const a = Number(addIn.value);
          if (!a || !Number.isFinite(a)) return;
          for (const b of shown()) setCell(row, b, cell(row, b) + a);
          draw();
          changed();
        } }, '±'),
        h('button', { title: 'คืนค่าในโค้ดทั้งแถว (ทุกช่วงเลเวล)', onclick: () => {
          draft.table[tab][row] = [...CODE_T1[tab][row]!];
          draw();
          changed();
        } }, '↺')));
      return h('tr', {}, h('td', {}, T1_ROW_NAME(row)), ...tds, tools);
    });

    card.replaceChildren(
      h('h2', {}, 'ตาราง T1 สูงสุดของสเตตัสบนไอเทม'),
      h('div', { class: 'muted' }, 'เจ้าของ 2026-11-30: ช่วงค่าทุกสเตตัสบนอุปกรณ์มาจากตารางนี้ · ตัวเลข = ค่าสูงสุดของ T1 ระดับตำนาน ต่อสเตตัส × ช่วงเลเวลไอเทม ทั้งช่วงใช้ค่าเดียวกัน (ทุกชนิดในช่องเดียวกันด้วย) · ความหายากอื่น = × % ข้างล่าง · ต่ำสุด = T1 สูงสุด × "ค่าต่ำสุดของช่วง" ในตาราง tier · เทียร์ล่างแบ่งตามความกว้าง tier เดิม โอกาส T เดิม · ตัวคูณสเตตัสบนไอเทมยังคูณต่อ · ค่าเสริมใช้ร่วมทุกช่อง ค่าหลักแยกช่อง (มือรองแยกตามอาชีพ)'),
      h('div', { class: 'muted' }, 'บันทึก = ใช้ทั้งเซิร์ฟทันที + สำรอง DB ให้ก่อน แล้วปรับของทุกชิ้นที่ใช้ช่องที่เปลี่ยน (ใส่อยู่ กระเป๋า คลัง ตลาด ของบนพื้น): แต่ละบรรทัดคงเทียร์เดิมและตำแหน่งเดิมในช่วงเทียร์ ย้ายไปช่วงใหม่ · ปิดสวิตช์ = กลับไปสูตรเดิม (ค่าหลักโตต่อเลเวล × ความหายาก + การ์ด "ช่วงคริบนไอเทม" และ "ค่าหลักความเร็วเคลื่อนที่ (รองเท้า) โตต่อเลเวล") ของทุกชิ้นย้ายกลับแบบเดียวกัน'),
      h('div', { class: 'row bal-line' },
        h('label', { class: draft.on !== code.on ? 'bal-changed' : '', title: `ค่าในโค้ด: ${code.on ? 'เปิด' : 'ปิด'}` },
          h('input', { type: 'checkbox', checked: draft.on, onchange: (e: Event) => { draft.on = (e.target as HTMLInputElement).checked; draw(); changed(); } }),
          ' ใช้ตาราง T1 (ปิด = สูตรเดิม)')),
      rar,
      tabs,
      h('div', { class: 'muted' }, tab === 'extra' ? 'ค่าเสริม: ใช้กับทุกช่องที่สุ่มได้สเตตัสนั้น' : `ค่าหลักของ ${T1_GROUP_NAME[tab]} (ช่องนี้ได้แน่นอนทุกชิ้น)`),
      bands,
      h('div', { class: 'bal-scroll' }, h('table', { class: 'bal-table' }, h('thead', {}, head), h('tbody', {}, ...body))),
      h('div', { class: 'muted' }, 'ช่องสีทอง = ต่างจากค่าในโค้ด (เก็บเฉพาะที่ต่าง) · ชี้ช่องดูค่าในโค้ด · คลิกช่องเพื่อดูพรีวิว · × / ± มีผลเฉพาะช่วงเลเวลที่แสดง · ↺ = คืนทั้งแถว · ซ่อนช่วงเลเวลจำไว้ในเบราว์เซอร์นี้'),
      pvOut,
      status,
      h('div', { class: 'row bal-line' },
        h('button', { class: 'primary', onclick: () => void save() }, '💾 บันทึกตาราง T1 ทั้งเซิร์ฟ'),
        h('button', { onclick: () => { draft = structuredClone(mergeBalance(saved()).statT1); draw(); changed(); msg.textContent = ''; } }, 'ยกเลิกที่ยังไม่บันทึก'),
        h('button', { onclick: () => { draft = codeStatT1(); draw(); changed(); msg.className = 'msg'; msg.textContent = 'คืนค่าในโค้ดทั้งหมดในร่างแล้ว กดบันทึกเพื่อใช้'; } }, '↺ คืนค่าในโค้ดทั้งหมด')),
      msg,
    );
    drawPreview();
  }

  async function save(): Promise<void> {
    if (card.querySelector('input.bal-bad')) {
      msg.className = 'msg bad';
      msg.textContent = 'มีช่องที่ใส่ค่าไม่ถูกต้อง (กรอบแดง) แก้ก่อนบันทึก';
      return;
    }
    const list = unsaved();
    if (!list.length) {
      msg.className = 'msg';
      msg.textContent = 'ไม่มีอะไรเปลี่ยน';
      return;
    }
    if (!confirm(`ใช้ตาราง T1 ใหม่กับทั้งเซิร์ฟเลยไหม?\n\n${list.join('\n').slice(0, 1200)}\n\n`
      + '• สำรอง DB ให้อัตโนมัติก่อน\n'
      + '• ของทุกชิ้นที่ใช้ช่องที่เปลี่ยน (ใส่อยู่ กระเป๋า คลัง ตลาด ของบนพื้น) ปรับค่าตามตารางใหม่: คงเทียร์และตำแหน่งในช่วงเทียร์\n'
      + '• แก้กลับทีหลัง ค่าอาจไม่กลับมาเท่าเดิมเป๊ะ (ปัดเศษ)\n'
      + '• ระหว่างปรับ เกมอาจกระตุกแวบเดียว')) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึกและปรับของ…';
    try {
      const r = await api<{ tuning: BalanceTuning; scaled?: { characters: number; stashes: number; listings: number }; backup?: string; ms?: number }>(
        'POST', '/admin/balance/stat-t1', { t1: statT1Tuning(draft) ?? {} });
      onSaved(r.tuning);
      draft = structuredClone(mergeBalance(r.tuning).statT1);
      draw();
      changed();
      msg.className = 'msg good';
      msg.textContent = r.scaled
        ? `บันทึกแล้วทั้งเซิร์ฟ · ปรับของที่บันทึกไว้: ตัวละคร ${r.scaled.characters} คลัง ${r.scaled.stashes} ตลาด ${r.scaled.listings} · ใช้เวลา ${r.ms ?? 0} ms · สำรองไว้ที่ ${r.backup ?? '-'}`
        : 'ไม่มีอะไรเปลี่ยน';
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = (e as Error).message;
    }
  }

  return { card, draw, draft: () => draft };
}
