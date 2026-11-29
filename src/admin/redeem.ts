// The "โค้ดแจกของ" tab (owner 2026-11-29, docs/systems/redeem-codes.md): the system switch and wrong-code
// limits, making a code (typed or 🎲) or many random codes at once (each for one person, copied as a list),
// every code with its reward / limits / uses, edit, switch off, delete, and who used it. GMs only look
// (`redeem`); changing anything is `redeemEdit`. The server checks everything again (server/admin-redeem.ts).
import { describeAttach } from '../shared/mail';
import {
  randomCode, REDEEM_BATCH_MAX, REDEEM_CODE_MAX, REDEEM_CRYSTALS_MAX, REDEEM_FAILS_RANGE, REDEEM_GOLD_MAX, REDEEM_NOTE_MAX, rewardText,
  type AdminRedeem, type RedeemCodeRow, type RedeemSettings, type RedeemUseRow,
} from '../shared/redeem';
import { ItemPicker } from './itemPicker';
import { h, api, fmt, time, meta, view } from './core';

const BKK = 7 * 60 * 60 * 1000;
/** datetime-local text (Thai time) ↔ ms. */
const toInput = (ms: number | null): string => (ms === null ? '' : new Date(ms + BKK).toISOString().slice(0, 16));
const fromInput = (v: string): number | null => (v ? Date.parse(`${v}:00+07:00`) : null);

/** One line of the list: a code made alone, or a whole batch. */
interface Group { key: string; rows: RedeemCodeRow[]; batch: string | null }

const rewardOf = (s: RedeemSettings): string => rewardText(s.reward, describeAttach({ gold: s.reward.gold, items: s.reward.items })) || '-';

function limitsOf(s: RedeemSettings): string {
  return [
    s.perAccount ? 'บัญชีละ 1 ครั้ง' : 'ตัวละครละ 1 ครั้ง',
    ...(s.minLevel ? [`Lv.${s.minLevel}+`] : []),
    ...(s.createdBefore !== null ? [`บัญชีสร้างก่อน ${time(s.createdBefore)}`] : []),
  ].join(' · ');
}

function periodOf(s: RedeemSettings): string {
  if (s.startAt === null && s.endAt === null) return 'ตลอด';
  return `${s.startAt !== null ? time(s.startAt) : 'ตอนนี้'} → ${s.endAt !== null ? time(s.endAt) : 'ไม่หมดอายุ'}`;
}

function statusOf(s: RedeemCodeRow[], now: number): string {
  const r = s[0];
  if (!r.enabled) return 'ปิดอยู่';
  if (r.endAt !== null && now >= r.endAt) return 'หมดอายุ';
  if (r.startAt !== null && now < r.startAt) return 'ยังไม่เริ่ม';
  const full = s.every((x) => x.maxUses !== null && x.used >= x.maxUses);
  return full ? 'ใช้ครบแล้ว' : 'ใช้ได้';
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The form's last values, kept while the tab redraws. */
let editing: { id?: number; batch?: string } | null = null;
let made: { batch: string; codes: string[] } | null = null;

export async function renderRedeem(): Promise<void> {
  if (!meta) return;
  const m = meta;
  const box = h('div', {}, h('div', { class: 'muted' }, 'กำลังโหลด…'));
  view.append(box);
  let st: AdminRedeem;
  try {
    st = await api<AdminRedeem>('GET', '/admin/redeem');
  } catch (e) {
    box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
    return;
  }
  const msg = h('div', { class: 'msg' });
  const say = (text: string, ok: boolean) => {
    msg.className = ok ? 'msg ok' : 'msg bad';
    msg.textContent = text;
  };
  const ro = !st.canEdit;

  // ---------------------------------------------------------- system settings
  const on = h('input', { type: 'checkbox', disabled: ro }) as HTMLInputElement;
  const perAcc = h('input', { type: 'number', min: String(REDEEM_FAILS_RANGE[0]), max: String(REDEEM_FAILS_RANGE[1]), style: 'width:70px', disabled: ro }) as HTMLInputElement;
  const perIp = h('input', { type: 'number', min: String(REDEEM_FAILS_RANGE[0]), max: String(REDEEM_FAILS_RANGE[1]), style: 'width:70px', disabled: ro }) as HTMLInputElement;
  const fillCfg = () => {
    on.checked = st.cfg.on;
    perAcc.value = String(st.cfg.failsPerAccount);
    perIp.value = String(st.cfg.failsPerIp);
  };
  fillCfg();
  const saveCfg = h('button', { class: 'primary', disabled: ro }, 'บันทึก');
  saveCfg.onclick = async () => {
    try {
      st = await api<AdminRedeem>('POST', '/admin/redeem/settings', { cfg: { on: on.checked, failsPerAccount: Math.trunc(Number(perAcc.value)), failsPerIp: Math.trunc(Number(perIp.value)) } });
      fillCfg();
      drawList();
      say('บันทึกการตั้งค่าแล้ว (มีผลทันที)', true);
    } catch (e) {
      say((e as Error).message, false);
    }
  };
  const cfgCard = h('div', { class: 'card' },
    h('h3', {}, 'ตั้งค่าระบบ'),
    h('div', { class: 'row' }, h('label', {}, on, ' เปิดระบบใส่โค้ด (ปิด = ปุ่มในแคชช็อปและแถวในหน้าตั้งค่าหายไป ใช้โค้ดไม่ได้)')),
    h('div', { class: 'row' }, h('label', {}, 'ลองโค้ดผิดได้ ', perAcc, ' ครั้ง/นาที/บัญชี')),
    h('div', { class: 'row' }, h('label', {}, 'ลองโค้ดผิดได้ ', perIp, ' ครั้ง/นาที/IP')),
    h('div', { class: 'muted' }, 'นับเฉพาะโค้ดที่ไม่มีอยู่จริง เกินแล้วต้องรอให้ครบ 1 นาที'),
    h('div', { class: 'row' }, saveCfg),
  );

  // ---------------------------------------------------------- the form (make / edit)
  const mode = h('select', { disabled: ro },
    h('option', { value: 'one' }, 'โค้ดเดียว (พิมพ์เองหรือสุ่ม)'),
    h('option', { value: 'many' }, 'สร้างหลายโค้ด (สุ่ม แต่ละโค้ดใช้ได้ 1 คน)'),
  ) as HTMLSelectElement;
  const code = h('input', { placeholder: `เช่น CLOSEBETA2026 (A–Z 0–9 สูงสุด ${REDEEM_CODE_MAX} ตัว)`, maxLength: REDEEM_CODE_MAX, style: 'width:260px;text-transform:uppercase', autocapitalize: 'characters', disabled: ro }) as HTMLInputElement;
  const dice = h('button', { type: 'button', class: 'small', title: 'สุ่มโค้ด', disabled: ro }, '🎲 สุ่ม');
  dice.onclick = () => (code.value = randomCode());
  const count = h('input', { type: 'number', min: '1', max: String(REDEEM_BATCH_MAX), value: '10', style: 'width:80px', disabled: ro }) as HTMLInputElement;
  const note = h('input', { placeholder: 'เช่น close beta / กิจกรรมวันเกิด', maxLength: REDEEM_NOTE_MAX, style: 'width:260px', disabled: ro }) as HTMLInputElement;
  const crystals = h('input', { type: 'number', min: '0', max: String(REDEEM_CRYSTALS_MAX), placeholder: '0', style: 'width:110px', disabled: ro }) as HTMLInputElement;
  const gold = h('input', { type: 'number', min: '0', max: String(REDEEM_GOLD_MAX), placeholder: '0', style: 'width:130px', disabled: ro }) as HTMLInputElement;
  type Line = { pick: ItemPicker; count: HTMLInputElement; el: HTMLElement };
  const lines: Line[] = [];
  const linesBox = h('div');
  const addLine = (value?: string, n = 1) => {
    const pick = new ItemPicker({ bases: m.bases, noGear: true });
    if (value) pick.value = value;
    const cnt = h('input', { type: 'number', min: '1', max: String(m.itemsMax), value: String(n), style: 'width:60px', disabled: ro }) as HTMLInputElement;
    const del = h('button', { class: 'small', type: 'button', title: 'เอาออก', disabled: ro }, '✕');
    const row = h('div', { class: 'row', style: 'margin-top:6px' }, pick.el, h('label', {}, 'จำนวน ', cnt), del);
    const line: Line = { pick, count: cnt, el: row };
    del.onclick = () => { lines.splice(lines.indexOf(line), 1); row.remove(); };
    lines.push(line);
    linesBox.append(row);
  };
  const addBtn = h('button', { class: 'small', type: 'button', disabled: ro }, '+ เพิ่มไอเทม');
  addBtn.onclick = () => (lines.length < m.itemsMax ? addLine() : say(`ใส่ไอเทมได้ไม่เกิน ${m.itemsMax} รายการ`, false));
  const startAt = h('input', { type: 'datetime-local', disabled: ro }) as HTMLInputElement;
  const endAt = h('input', { type: 'datetime-local', disabled: ro }) as HTMLInputElement;
  const once = h('select', { disabled: ro },
    h('option', { value: 'acc' }, 'บัญชีละ 1 ครั้ง'),
    h('option', { value: 'char' }, 'ตัวละครละ 1 ครั้ง'),
  ) as HTMLSelectElement;
  const maxUses = h('input', { type: 'number', min: '1', placeholder: 'ไม่จำกัด', style: 'width:110px', disabled: ro }) as HTMLInputElement;
  const minLevel = h('input', { type: 'number', min: '0', max: String(m.maxLevel), placeholder: '0', style: 'width:70px', disabled: ro }) as HTMLInputElement;
  const createdBefore = h('input', { type: 'datetime-local', disabled: ro }) as HTMLInputElement;
  const enabled = h('input', { type: 'checkbox', disabled: ro }) as HTMLInputElement;
  enabled.checked = true;

  const settings = (): RedeemSettings => ({
    note: note.value,
    reward: {
      crystals: Math.trunc(Number(crystals.value) || 0),
      gold: Math.trunc(Number(gold.value) || 0),
      items: lines.map((l) => {
        const n = Math.trunc(Number(l.count.value));
        const [kind, a, b] = l.pick.value.split(':');
        return kind === 'potion' ? { kind: 'potion', potion: a as 'hp' | 'mp', size: b as 's' | 'm' | 'l', count: n } : { kind: 'stone', stone: a, count: n };
      }),
    },
    startAt: fromInput(startAt.value),
    endAt: fromInput(endAt.value),
    perAccount: once.value === 'acc',
    maxUses: mode.value === 'many' ? 1 : maxUses.value ? Math.trunc(Number(maxUses.value)) : null,
    minLevel: Math.trunc(Number(minLevel.value) || 0),
    createdBefore: fromInput(createdBefore.value),
    enabled: enabled.checked,
  });

  const fillForm = (r: RedeemCodeRow | null) => {
    code.value = r && !r.batch ? r.code : '';
    note.value = r?.note ?? '';
    crystals.value = r?.reward.crystals ? String(r.reward.crystals) : '';
    gold.value = r?.reward.gold ? String(r.reward.gold) : '';
    lines.length = 0;
    linesBox.replaceChildren();
    for (const x of r?.reward.items ?? []) {
      if (x.kind === 'potion') addLine(`potion:${x.potion}:${x.size}`, x.count);
      else if (x.kind === 'stone') addLine(`stone:${x.stone}`, x.count);
    }
    startAt.value = toInput(r?.startAt ?? null);
    endAt.value = toInput(r?.endAt ?? null);
    once.value = r && !r.perAccount ? 'char' : 'acc';
    maxUses.value = r?.maxUses !== null && r?.maxUses !== undefined ? String(r.maxUses) : '';
    minLevel.value = r?.minLevel ? String(r.minLevel) : '';
    createdBefore.value = toInput(r?.createdBefore ?? null);
    enabled.checked = r ? r.enabled : true;
    mode.value = r?.batch ? 'many' : 'one';
  };

  const formTitle = h('h3', {}, 'สร้างโค้ด');
  const submit = h('button', { class: 'primary', disabled: ro }, 'สร้างโค้ด');
  const cancelEdit = h('button', { type: 'button' }, 'ยกเลิกการแก้');
  const madeBox = h('div');
  const oneRow = h('div', { class: 'row' }, h('label', {}, 'โค้ด ', code), dice);
  const manyRow = h('div', { class: 'row' }, h('label', {}, 'จำนวนโค้ด ', count), h('span', { class: 'muted' }, `(1–${REDEEM_BATCH_MAX} สุ่ม 10 ตัวอักษร ไม่มี 0/O/1/I/L)`));
  const maxRow = h('div', { class: 'row' }, h('label', {}, 'จำนวนคนใช้สูงสุด ', maxUses), h('span', { class: 'muted' }, 'เว้นว่าง = ไม่จำกัด'));
  const syncMode = () => {
    const many = mode.value === 'many';
    oneRow.style.display = many || (editing && editing.batch) ? 'none' : '';
    manyRow.style.display = many && !editing ? '' : 'none';
    maxRow.style.display = many ? 'none' : '';
    mode.disabled = ro || !!editing;
    formTitle.textContent = editing ? (editing.batch ? `แก้กลุ่ม ${editing.batch} (ทุกโค้ดในกลุ่ม)` : 'แก้โค้ด') : 'สร้างโค้ด';
    submit.textContent = editing ? 'บันทึกการแก้' : many ? 'สร้างหลายโค้ด' : 'สร้างโค้ด';
    cancelEdit.style.display = editing ? '' : 'none';
  };
  mode.onchange = syncMode;
  cancelEdit.onclick = () => {
    editing = null;
    fillForm(null);
    syncMode();
  };

  const drawMade = () => {
    madeBox.replaceChildren();
    if (!made) return;
    const list = made.codes.join('\n');
    const ta = h('textarea', { rows: Math.min(10, made.codes.length), readOnly: true, style: 'width:100%;box-sizing:border-box;font-family:monospace' }) as HTMLTextAreaElement;
    ta.value = list;
    const cp = h('button', { class: 'small' }, 'คัดลอกทั้งหมด');
    cp.onclick = async () => say((await copy(list)) ? `คัดลอก ${made!.codes.length} โค้ดแล้ว` : 'คัดลอกไม่ได้ เลือกข้อความในกล่องแล้วกด Ctrl+C', true);
    madeBox.append(h('div', { class: 'card', style: 'margin-top:8px' }, h('b', {}, `สร้างกลุ่ม ${made.batch} แล้ว ${made.codes.length} โค้ด`), ta, h('div', { class: 'row' }, cp)));
  };

  submit.onclick = async () => {
    const s = settings();
    try {
      if (editing) {
        const target = editing.batch ? { batch: editing.batch } : { id: editing.id };
        st = await api<AdminRedeem>('POST', '/admin/redeem/edit', { ...target, settings: s, ...(editing.batch ? {} : { code: code.value }) });
        say('บันทึกการแก้แล้ว', true);
        editing = null;
        fillForm(null);
      } else if (mode.value === 'many') {
        const n = Math.trunc(Number(count.value));
        if (!confirm(`สร้างโค้ดสุ่ม ${n} โค้ด (แต่ละโค้ดใช้ได้ 1 คน)?\nรางวัล: ${rewardOf(s)}`)) return;
        const r = await api<AdminRedeem & { batch: string; made: string[] }>('POST', '/admin/redeem/batch', { count: n, settings: s });
        st = r;
        made = { batch: r.batch, codes: r.made };
        say(`สร้าง ${r.made.length} โค้ดแล้ว`, true);
      } else {
        if (!confirm(`สร้างโค้ด ${code.value.trim().toUpperCase()}?\nรางวัล: ${rewardOf(s)}`)) return;
        st = await api<AdminRedeem>('POST', '/admin/redeem/create', { code: code.value, settings: s });
        say(`สร้างโค้ด ${code.value.trim().toUpperCase()} แล้ว`, true);
        fillForm(null);
      }
      syncMode();
      drawMade();
      drawList();
    } catch (e) {
      say((e as Error).message, false);
    }
  };

  const formCard = h('div', { class: 'card' },
    formTitle,
    h('div', { class: 'row' }, h('label', {}, 'แบบ ', mode)),
    oneRow, manyRow,
    h('div', { class: 'row' }, h('label', {}, 'ชื่อกิจกรรม/โน้ต ', note)),
    h('h4', {}, 'รางวัล (ต่อการใช้ 1 ครั้ง)'),
    h('div', { class: 'row' }, h('label', {}, 'คริสตัลมิติ ', crystals), h('span', { class: 'muted' }, 'เข้าบัญชีทันที')),
    h('div', { class: 'row' }, h('label', {}, 'ทอง ', gold), h('span', { class: 'muted' }, 'ส่งทางจดหมาย')),
    linesBox,
    h('div', { class: 'row' }, addBtn, h('span', { class: 'muted' }, `ไอเทมส่งทางจดหมาย รวมไม่เกิน ${m.itemsMax} ชิ้น (ไม่มีอุปกรณ์สวมใส่)`)),
    h('h4', {}, 'ข้อจำกัด'),
    h('div', { class: 'row' }, h('label', {}, 'ใช้ได้ ', once), h('span', { class: 'muted' }, 'ตัวละครละ 1 ครั้ง = บัญชีที่มีหลายตัวได้คริสตัลหลายครั้ง')),
    maxRow,
    h('div', { class: 'row' }, h('label', {}, 'เลเวลขั้นต่ำ ', minLevel), h('span', { class: 'muted' }, 'ของตัวละครที่ใช้ (0 = ไม่จำกัด)')),
    h('div', { class: 'row' }, h('label', {}, 'เริ่มใช้ได้ ', startAt), h('label', {}, ' หมดอายุ ', endAt), h('span', { class: 'muted' }, 'เวลาไทย เว้นว่าง = ไม่จำกัด')),
    h('div', { class: 'row' }, h('label', {}, 'บัญชีต้องสร้างก่อน ', createdBefore), h('span', { class: 'muted' }, 'กันสมัครใหม่มาเก็บซ้ำ เว้นว่าง = ไม่จำกัด')),
    h('div', { class: 'row' }, h('label', {}, enabled, ' เปิดใช้โค้ดนี้')),
    h('div', { class: 'row' }, submit, cancelEdit),
    madeBox,
  );

  // ---------------------------------------------------------- the list
  const listCard = h('div', { class: 'card' });
  const usesBox = h('div');
  const showUses = async (g: Group) => {
    try {
      const rows = await api<RedeemUseRow[]>('GET', `/admin/redeem/uses?${g.batch ? `batch=${encodeURIComponent(g.batch)}` : `id=${g.rows[0].id}`}`);
      usesBox.replaceChildren(h('div', { class: 'card' },
        h('h3', {}, `คนที่ใช้ ${g.batch ? `กลุ่ม ${g.batch}` : g.rows[0].code} (${fmt(rows.length)} คน${rows.length >= 1000 ? ' แรก' : ''})`),
        rows.length
          ? h('table', {}, h('tr', {}, h('th', {}, 'เวลา'), h('th', {}, 'โค้ด'), h('th', {}, 'บัญชี'), h('th', {}, 'ตัวละคร')),
            ...rows.map((u) => h('tr', {}, h('td', {}, time(u.at)), h('td', {}, u.code), h('td', {}, u.username), h('td', {}, u.charName))))
          : h('div', { class: 'muted' }, 'ยังไม่มีใครใช้'),
      ));
      usesBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      say((e as Error).message, false);
    }
  };
  const target = (g: Group) => (g.batch ? { batch: g.batch } : { id: g.rows[0].id });
  const toggle = async (g: Group) => {
    const r = g.rows[0];
    try {
      st = await api<AdminRedeem>('POST', '/admin/redeem/edit', { ...target(g), settings: { ...r, enabled: !r.enabled } });
      say(r.enabled ? 'ปิดโค้ดแล้ว' : 'เปิดโค้ดแล้ว', true);
      drawList();
    } catch (e) {
      say((e as Error).message, false);
    }
  };
  const remove = async (g: Group) => {
    const used = g.rows.reduce((n, r) => n + r.used, 0);
    const what = g.batch ? `กลุ่ม ${g.batch} (${g.rows.length} โค้ด)` : `โค้ด ${g.rows[0].code}`;
    if (!confirm(`ลบ${what}?\n\nมีคนใช้ไปแล้ว ${used} ครั้ง รายชื่อคนที่ใช้จะหายไปด้วย (ประวัติ audit ยังอยู่)\nถ้าอยากเก็บรายชื่อ ใช้ "ปิด" แทน`)) return;
    try {
      st = await api<AdminRedeem>('POST', '/admin/redeem/delete', target(g));
      say(`ลบ${what}แล้ว`, true);
      drawList();
    } catch (e) {
      say((e as Error).message, false);
    }
  };
  const edit = (g: Group) => {
    editing = g.batch ? { batch: g.batch } : { id: g.rows[0].id };
    fillForm(g.rows[0]);
    syncMode();
    formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  function drawList(): void {
    const groups: Group[] = [];
    const byBatch = new Map<string, Group>();
    for (const r of st.codes) {
      if (!r.batch) groups.push({ key: `#${r.id}`, rows: [r], batch: null });
      else {
        let g = byBatch.get(r.batch);
        if (!g) {
          g = { key: r.batch, rows: [], batch: r.batch };
          byBatch.set(r.batch, g);
          groups.push(g);
        }
        g.rows.push(r);
      }
    }
    const now = Date.now();
    const rows = groups.map((g) => {
      const r = g.rows[0];
      const used = g.rows.reduce((n, x) => n + x.used, 0);
      const usedText = g.batch ? `${fmt(g.rows.filter((x) => x.used > 0).length)} / ${fmt(g.rows.length)} โค้ด` : `${fmt(used)} / ${r.maxUses === null ? 'ไม่จำกัด' : fmt(r.maxUses)}`;
      const acts = h('div', { class: 'row' });
      acts.append(h('button', { class: 'small', onclick: () => void showUses(g) }, 'ดูคนที่ใช้'));
      if (g.batch) {
        const unused = g.rows.filter((x) => x.used === 0).map((x) => x.code);
        acts.append(h('button', { class: 'small', onclick: async () => say((await copy(unused.join('\n'))) ? `คัดลอก ${unused.length} โค้ดที่ยังไม่ถูกใช้แล้ว` : 'คัดลอกไม่ได้', true) }, `คัดลอกที่ยังไม่ใช้ (${unused.length})`));
        acts.append(h('button', { class: 'small', onclick: async () => say((await copy(g.rows.map((x) => x.code).join('\n'))) ? `คัดลอก ${g.rows.length} โค้ดแล้ว` : 'คัดลอกไม่ได้', true) }, 'คัดลอกทั้งหมด'));
      } else acts.append(h('button', { class: 'small', onclick: async () => say((await copy(r.code)) ? `คัดลอก ${r.code} แล้ว` : 'คัดลอกไม่ได้', true) }, 'คัดลอก'));
      if (!ro) {
        acts.append(
          h('button', { class: 'small', onclick: () => edit(g) }, 'แก้'),
          h('button', { class: 'small', onclick: () => void toggle(g) }, r.enabled ? 'ปิด' : 'เปิด'),
          h('button', { class: 'small danger', onclick: () => void remove(g) }, 'ลบ'),
        );
      }
      return h('tr', {},
        h('td', {}, g.batch ? h('span', {}, h('b', {}, `กลุ่ม ${g.batch}`), h('div', { class: 'muted' }, `${g.rows.length} โค้ด สุ่ม · ใช้ได้โค้ดละ 1 คน`)) : h('b', { style: 'font-family:monospace' }, r.code)),
        h('td', {}, r.note || '-', h('div', { class: 'muted' }, `${r.createdBy} · ${time(r.createdAt)}`)),
        h('td', {}, rewardOf(r)),
        h('td', {}, usedText),
        h('td', {}, periodOf(r)),
        h('td', {}, limitsOf(r)),
        h('td', {}, statusOf(g.rows, now)),
        h('td', {}, acts),
      );
    });
    listCard.replaceChildren(
      h('h3', {}, `โค้ดทั้งหมด (${fmt(st.codes.length)} โค้ด)`),
      groups.length
        ? h('div', { style: 'overflow-x:auto' }, h('table', {},
          h('tr', {}, ...['โค้ด', 'ชื่อกิจกรรม', 'รางวัล', 'ใช้แล้ว', 'ช่วงเวลา', 'เงื่อนไข', 'สถานะ', ''].map((t) => h('th', {}, t))),
          ...rows))
        : h('div', { class: 'muted' }, 'ยังไม่มีโค้ด'),
    );
  }

  if (editing) {
    const e = editing;
    const r = st.codes.find((x) => (e.batch ? x.batch === e.batch : x.id === e.id)) ?? null;
    if (r) fillForm(r);
    else editing = null;
  }
  syncMode();
  drawMade();
  drawList();
  box.replaceChildren(
    msg,
    ro ? h('div', { class: 'msg' }, 'ดูได้อย่างเดียว (สร้าง/แก้/ลบได้เฉพาะคนที่มีสิทธิ์ "แก้โค้ดแจกของ")') : '',
    cfgCard, ro ? '' : formCard, listCard, usesBox,
  );
}
