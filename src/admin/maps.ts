// The /admin "แมพ" tab (docs/plans/map-editor.md): the map editor (permission mapEdit, src/admin/mapEditor/) and the switch
// "ใช้แมพจาก DB". The switch is stored with the balance settings (BalanceTuning.mapFromDb), so it uses the same permission,
// audit and "only what differs from the code" storage as the balance tab.
import { mountMapEditor } from './mapEditor/mount';
import { CODE_MAP_FROM_DB, mergeBalance, type BalanceTuning } from '../shared/balance';
import { codeWaves, WAVE_NUMS, type WaveNumKey, type WaveTuning } from '../shared/waveGame';
import { chestOdds, codeTreasure, TREASURE_NUMS, type ChestRowTuning, type TreasureConfig, type TreasureTuning } from '../shared/treasure';
import { fmtPct } from '../shared/mysteryBox';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** What the signed-in role may do here: the switch needs balance, the editor needs mapEdit. */
export interface MapsPerms { balance: boolean; mapEdit: boolean; mapRollback?: boolean; mapExport?: boolean; mapCreate?: boolean; mapDelete?: boolean }

/** Stops the editor's key listeners and saves its last edits when the tab is left (the page calls the old one before drawing a new tab). */
let stopEditor: (() => void) | null = null;

export async function renderMaps(view: HTMLElement, h: H, api: Api, onSaved: (tuning: BalanceTuning) => void, perms: MapsPerms): Promise<void> {
  stopEditor?.();
  stopEditor = null;
  const editorBox = h('div', { class: 'card me-card' });
  const switchBox = h('div', { class: 'card' });
  const wavesBox = h('div', { class: 'card' });
  const treasureBox = h('div', { class: 'card' });
  view.replaceChildren(
    h('h2', {}, 'แมพ'),
    ...(perms.mapEdit ? [editorBox] : []),
    ...(perms.balance ? [switchBox, treasureBox, wavesBox] : []),
    ...(!perms.mapEdit && !perms.balance ? [h('div', { class: 'msg bad' }, 'ไม่มีสิทธิ์ในหน้านี้')] : []),
  );
  if (perms.mapEdit) stopEditor = mountMapEditor(editorBox, h, api, { rollback: !!perms.mapRollback, export: !!perms.mapExport, create: !!perms.mapCreate, del: !!perms.mapDelete });
  if (perms.balance) {
    await renderSwitch(switchBox, h, api, onSaved);
    await renderTreasure(treasureBox, h, api, onSaved);
    await renderWaves(wavesBox, h, api, onSaved);
  }
}

/**
 * The card "หีบสมบัติ + ศาลเจ้า" (owner 2026-11-27, docs/systems/chests-shrines.md): the switches, every number and the chest
 * table, server-wide. Which chests and shrines a map has is edited in the map editor above (📍 tool). Stored with the balance settings
 * (BalanceTuning.treasure, only what differs from the code), so it uses the balance permission and its audit.
 */
async function renderTreasure(view: HTMLElement, h: H, api: Api, onSaved: (tuning: BalanceTuning) => void): Promise<void> {
  view.replaceChildren(h('div', { class: 'muted' }, 'กำลังโหลด…'));
  let saved: BalanceTuning;
  try {
    saved = (await api<{ tuning: BalanceTuning }>('GET', '/admin/balance')).tuning;
  } catch (e) {
    view.replaceChildren(h('div', { class: 'msg bad' }, e instanceof Error ? e.message : String(e)));
    return;
  }
  const code = codeTreasure();
  const cur = mergeBalance(saved).treasure;
  const msg = h('div', { class: 'msg' });
  const chestsOn = h('input', { type: 'checkbox', checked: cur.chests });
  const randomOn = h('input', { type: 'checkbox', checked: cur.randomSpots });
  const keepOn = h('input', { type: 'checkbox', checked: cur.keepOnRestart });
  const shrinesOn = h('input', { type: 'checkbox', checked: cur.shrines });
  const auraOn = h('input', { type: 'checkbox', checked: cur.aura });
  const keys = Object.keys(TREASURE_NUMS) as (keyof typeof TREASURE_NUMS)[];
  const inputs = Object.fromEntries(keys.map((k) => {
    const d = TREASURE_NUMS[k];
    return [k, h('input', { type: 'number', step: String(d.step), min: String(d.range[0]), max: String(d.range[1]), value: String(cur[k]) })];
  })) as Record<string, HTMLInputElement>;
  // The chest table: on/off, % (empty = shares what is left) and how many, per row; the real odds update as you type.
  const rowInputs = cur.rows.map((r) => ({
    id: r.id,
    on: h('input', { type: 'checkbox', checked: r.on }),
    pct: h('input', { type: 'number', step: '0.01', min: '0', max: '100', value: r.pct === null ? '' : String(r.pct), placeholder: 'แบ่งที่เหลือ', style: 'width:7em' }),
    count: h('input', { type: 'number', step: '1', min: '1', max: r.prize.kind === 'gear' ? '1' : '10', value: String(r.count), style: 'width:4em', disabled: r.prize.kind === 'gear' }),
    real: h('span', { class: 'muted' }),
  }));
  /** The table as typed (bad numbers fall back to the code's). */
  const typedRows = (): TreasureConfig['rows'] => code.rows.map((d, i) => {
    const x = rowInputs[i];
    const p = x.pct.value.trim() === '' ? null : Number(x.pct.value);
    const n = Number(x.count.value);
    return { ...d, on: x.on.checked, pct: p === null || Number.isFinite(p) ? p : d.pct, count: Number.isInteger(n) && n >= 1 ? n : d.count };
  });
  const sumNote = h('div', { class: 'muted' });
  const showOdds = (): void => {
    const rows = typedRows();
    const odds = chestOdds({ ...code, rows }, true);
    rowInputs.forEach((x) => {
      const o = odds.find((y) => y.row.id === x.id);
      x.real.textContent = o ? `จริง ${fmtPct(o.pct)}` : 'ไม่ออก';
    });
    const fixed = rows.filter((r) => r.on && r.pct !== null).reduce((a, r) => a + (r.pct ?? 0), 0);
    sumNote.textContent = `โอกาสที่ตั้งไว้รวม ${+fixed.toFixed(4)}%${fixed > 100 ? ' — เกิน 100% บันทึกไม่ได้' : ''} · แถวที่เว้นว่างแบ่งส่วนที่เหลือเท่า ๆ กัน · "จริง" = โอกาสบนแมพที่มีกุญแจบอส (แมพไม่มีบอส แถวกุญแจไม่ออก ส่วนของมันไปแถวที่แบ่งส่วนที่เหลือ)`;
  };
  for (const x of rowInputs) for (const el of [x.on, x.pct, x.count]) el.addEventListener('input', showOdds);
  showOdds();
  const send = async (t: TreasureTuning | undefined, text: string): Promise<void> => {
    if (!confirm(text)) return;
    const tuning: BalanceTuning = { ...saved };
    if (t && Object.keys(t).length) tuning.treasure = t;
    else delete tuning.treasure;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      saved = (await api<{ tuning: BalanceTuning }>('POST', '/admin/balance', { tuning, part: 'rest' })).tuning;
      onSaved(saved);
      await renderTreasure(view, h, api, onSaved);
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = e instanceof Error ? e.message : String(e);
    }
  };
  const save = h('button', { class: 'primary', onclick: () => {
    const t: TreasureTuning = {};
    if (chestsOn.checked !== code.chests) t.chests = chestsOn.checked;
    if (randomOn.checked !== code.randomSpots) t.randomSpots = randomOn.checked;
    if (keepOn.checked !== code.keepOnRestart) t.keepOnRestart = keepOn.checked;
    if (shrinesOn.checked !== code.shrines) t.shrines = shrinesOn.checked;
    if (auraOn.checked !== code.aura) t.aura = auraOn.checked;
    for (const k of keys) {
      const n = Number(inputs[k].value);
      if (Number.isFinite(n) && n !== code[k]) t[k] = n;
    }
    const rows: Record<string, ChestRowTuning> = {};
    typedRows().forEach((r, i) => {
      const d = code.rows[i];
      const o: ChestRowTuning = {};
      if (r.on !== d.on) o.on = r.on;
      if (r.pct !== d.pct) o.pct = r.pct;
      if (r.count !== d.count) o.count = r.count;
      if (Object.keys(o).length) rows[d.id] = o;
    });
    if (Object.keys(rows).length) t.rows = rows;
    void send(t, 'บันทึกค่า "หีบสมบัติ + ศาลเจ้า" ทั้งเซิร์ฟเลยไหม?\n\nมีผลทันที (หีบที่ถูกเปิดไปแล้วนับเวลาเกิดใหม่ตามค่าเดิมจนกลับมา บัฟที่ได้ไปแล้วใช้ค่าเดิมจนหมด)');
  } }, '💾 บันทึก');
  const reset = h('button', { onclick: () => void send(undefined, 'คืนค่า "หีบสมบัติ + ศาลเจ้า" เป็นค่าในโค้ดทั้งหมด?') }, '↺ คืนค่าในโค้ด');
  const codeRow = (i: number) => {
    const d = code.rows[i];
    return `${d.pct === null ? 'แบ่งที่เหลือ' : `${d.pct}%`}${d.prize.kind === 'gear' ? '' : ` ×${d.count}`}`;
  };
  view.replaceChildren(
    h('h3', {}, 'หีบสมบัติ + ศาลเจ้า'),
    h('div', { class: 'muted me-hint' }, 'เพิ่ม/ลบหีบและศาลในตัวแก้แมพด้านบน (เครื่องมือ 📍 NPC / ประตู → "＋ เพิ่มหีบสมบัติ" แมพฟาร์มชั้น 1–2 / "＋ เพิ่มศาลเจ้า" เฉพาะชั้น 1) · สุ่มจุด: ไม่เกิดในน้ำ น้ำวน ลาวา ของกีดขวาง เขตปลอดภัย หรือที่เดินไปไม่ถึง ระยะห่างตั้งได้ด้านล่าง (แมพแคบไป = ลดระยะเอง) · หีบ: คนแรกที่เปิดได้ทอง + ของตามจำนวน "ของต่อหีบ" ตกรอบหีบ (ม่วงแน่นอนตามที่ตั้ง ที่เหลือสุ่มจากตาราง ออกซ้ำได้) แล้วหีบหายไป ใบใหม่เกิดตามเวลาที่ตั้ง · แมพหนึ่ง (ต่อ CH) มีหีบพร้อมกันไม่เกิน "หีบสูงสุดต่อแมพ" และไม่เกินจำนวนหมุดหีบของแมพ · ศาล: แตะแล้วได้บัฟ 1 อย่าง (ตามที่ตั้งในศาล หรือสุ่ม) ใช้ศาลเดิมซ้ำได้ตามคูลดาวน์ต่อคน · Auto Play ไม่เปิดหีบ/ไม่ใช้ศาล · Guest ใช้ได้ · ค่าในวงเล็บ = ค่าในโค้ด'),
    h('div', { class: 'row bal-line' },
      h('label', { title: `ค่าในโค้ด: ${code.chests ? 'เปิด' : 'ปิด'}` }, chestsOn, ' เปิดหีบสมบัติ (ปิด = หีบไม่แสดง เปิดไม่ได้)'),
      h('label', { title: `ค่าในโค้ด: ${code.randomSpots ? 'เปิด' : 'ปิด'}` }, randomOn, ' หีบเกิดจุดสุ่มใหม่ทุกครั้ง ทั่วแมพ (ปิด = อยู่ที่หมุดในตัวแก้แมพ สุ่มเลือกหมุดใหม่ทุกครั้ง)'),
      h('label', { title: `ค่าในโค้ด: ${code.keepOnRestart ? 'เปิด' : 'ปิด'}` }, keepOn, ' จำหีบข้ามการรีสตาร์ท server (หีบอยู่ที่เดิม ที่เปิดแล้วนับเวลาต่อ · ปิด = รีสตาร์ทแล้วหีบเกิดใหม่ทันที สุ่มจุดใหม่)'),
      h('label', { title: `ค่าในโค้ด: ${code.shrines ? 'เปิด' : 'ปิด'}` }, shrinesOn, ' เปิดศาลเจ้า (ปิด = ใช้ไม่ได้ บัฟที่ได้ไปแล้วอยู่จนหมดเวลา)'),
      h('label', { title: `ค่าในโค้ด: ${code.aura ? 'เปิด' : 'ปิด'}` }, auraOn, ' ออร่ารอบหีบ/ศาล (แสงบนพื้น วงหมุน ประกายลอยขึ้น สีตามบัฟ หีบสีทอง)')),
    h('div', { class: 'me-grid2' }, ...keys.map((k) => h('label', { title: `${TREASURE_NUMS[k].range[0]}–${TREASURE_NUMS[k].range[1]}` }, `${TREASURE_NUMS[k].name} (${code[k]}) `, inputs[k]))),
    h('h4', {}, 'ของในหีบ (ได้ทองทุกหีบ + ของแต่ละชิ้นที่ไม่ใช่ม่วงแน่นอนสุ่ม 1 แถว ออกซ้ำได้)'),
    h('table', { class: 'tbl' },
      h('tr', {}, h('th', {}, 'เปิด'), h('th', {}, 'ของ'), h('th', {}, 'โอกาส %'), h('th', {}, 'จำนวน'), h('th', {}, ''), h('th', {}, 'ค่าในโค้ด')),
      ...rowInputs.map((x, i) => h('tr', {}, h('td', {}, x.on), h('td', {}, code.rows[i].name), h('td', {}, x.pct), h('td', {}, x.count), h('td', {}, x.real), h('td', { class: 'muted' }, codeRow(i))))),
    sumNote,
    h('div', { class: 'muted' }, 'อุปกรณ์สุ่มตามเลเวลของคนเปิด (ไม่เกินช่วงเลเวลของแมพ) และอาชีพของคนเปิด · กุญแจ = กุญแจบอสของแมพนั้น · ของทุกชิ้นตกพื้นรอบหีบ เก็บได้เฉพาะคนเปิด (30 วิ แล้วหายแบบของดรอปทั่วไป) · ทองเข้ากระเป๋าเลย'),
    h('div', { class: 'row' }, save, reset, msg),
  );
}


/**
 * The card "มินิเกม: รอดมอนเป็นระลอก" (owner 2026-11-21): the switch and every number of the minigame, server-wide. Stored with the
 * balance settings (BalanceTuning.waves, only what differs from the code), so it uses the balance permission and its audit.
 * Laid out in groups (owner 2026-11-29): a row per value with its unit and code value, edited rows marked with a ↺ back to the
 * code value, a live line of what the numbers come to under each group, warnings when values clash, and a save that counts edits.
 */
async function renderWaves(view: HTMLElement, h: H, api: Api, onSaved: (tuning: BalanceTuning) => void): Promise<void> {
  view.replaceChildren(h('div', { class: 'muted' }, 'กำลังโหลด…'));
  let saved: BalanceTuning;
  try {
    saved = (await api<{ tuning: BalanceTuning }>('GET', '/admin/balance')).tuning;
  } catch (e) {
    view.replaceChildren(h('div', { class: 'msg bad' }, e instanceof Error ? e.message : String(e)));
    return;
  }
  const code = codeWaves();
  const cur = mergeBalance(saved).waves;
  const msg = h('div', { class: 'msg' });
  const keys = Object.keys(WAVE_NUMS) as WaveNumKey[];
  const inputs = Object.fromEntries(keys.map((k) => [k, h('input', { type: 'number', step: String(WAVE_NUMS[k].step ?? 1), min: String(WAVE_NUMS[k].range[0]), max: String(WAVE_NUMS[k].range[1]), value: String(cur[k]) })])) as Record<WaveNumKey, HTMLInputElement>;
  const on = h('input', { type: 'checkbox', checked: cur.on });
  const side = h('input', { type: 'checkbox', checked: cur.sideStep });
  const num = (k: WaveNumKey): number => {
    const n = Number(inputs[k].value);
    return inputs[k].value.trim() !== '' && Number.isFinite(n) ? n : cur[k];
  };
  const fmt = (n: number): string => n.toLocaleString();
  const yesNo = (b: boolean): string => (b ? 'เปิด' : 'ปิด');

  // ---- rows
  const rowEls: { el: HTMLElement; dirty: () => boolean }[] = [];
  const back = (onclick: () => void): HTMLButtonElement => h('button', { class: 'small wv-back', title: 'คืนค่าในโค้ด', onclick }, '↺');
  const numRow = (k: WaveNumKey, label: string, unit: string, hint = ''): HTMLElement => {
    const [lo, hi] = WAVE_NUMS[k].range;
    const el = h('div', { class: 'wv-row' },
      h('span', { class: 'wv-name', title: hint }, label),
      h('span', { class: 'wv-in' }, inputs[k], h('span', { class: 'muted' }, unit)),
      h('span', { class: 'muted small' }, `โค้ด ${fmt(code[k])} · ${fmt(lo)}–${fmt(hi)}`),
      back(() => { inputs[k].value = String(code[k]); refresh(); }));
    rowEls.push({ el, dirty: () => num(k) !== code[k] });
    return el;
  };
  const boolRow = (box: HTMLInputElement, label: string, codeOn: boolean, hint: string): HTMLElement => {
    const el = h('div', { class: 'wv-row wv-bool' },
      h('label', { class: 'wv-name' }, box, ' ', label),
      h('span', { class: 'muted small' }, hint),
      h('span', { class: 'muted small' }, `โค้ด ${yesNo(codeOn)}`),
      back(() => { box.checked = codeOn; refresh(); }));
    rowEls.push({ el, dirty: () => box.checked !== codeOn });
    return el;
  };
  const out = (): HTMLDivElement => h('div', { class: 'wv-out' });
  const warn = (): HTMLDivElement => h('div', { class: 'msg bad wv-warn' });
  const group = (title: string, ...kids: Kids): HTMLElement => h('fieldset', { class: 'wv-group' }, h('legend', {}, title), ...kids);

  const outWaves = out(), outTime = out(), outGold = out(), outAi = out(), outLoad = out();
  const warnAi = warn(), warnLoad = warn();

  const save = h('button', { class: 'primary' }, '💾 บันทึก');
  const refresh = (): void => {
    const N = num('waves');
    const first = num('base');
    const last = first + num('grow') * (N - 1);
    const total = first * N + (num('grow') * (N - 1) * N) / 2;
    const strong = 1 + (num('statUp') / 100) * (N - 1);
    outWaves.textContent = `→ ระลอก 1 = ${fmt(first)} ตัว · ระลอกสุดท้าย (${N}) = ${fmt(last)} ตัว แรง ×${strong.toFixed(1)} · ทั้งรอบ ${fmt(total)} ตัว`;
    const runSec = num('countdown') + num('rest') * Math.max(0, N - 1);
    outTime.textContent = `→ ไม่นับเวลาฆ่ามอน: นับถอยหลัง + พักรวม ${fmt(runSec)} วิ · ชนะแล้วรอ ${fmt(num('endSec'))} วิก่อนส่งออก`;
    const waveGold = (num('goldPerWave') * N * (N + 1)) / 2;
    const limit = num('dailyLimit');
    outGold.textContent = `→ ผ่านครบได้ทองรวม ${fmt(waveGold + num('bonusGold'))} G (ทองระลอก ${fmt(waveGold)} + โบนัส ${fmt(num('bonusGold'))}) + ${fmt(num('bonusExp'))} EXP ต่อคน · ${limit ? `เล่นได้ ${limit} รอบ/วัน/ตัวละคร` : 'เล่นได้ไม่จำกัด'}`;
    const cut = Math.min(100, num('cutPct'));
    const ring = Math.min(num('ringPct'), 100 - cut);
    const sample = Math.max(1, last);
    const nCut = Math.min(sample, Math.round((sample * cut) / 100));
    const nRing = Math.min(sample - nCut, Math.round((sample * num('ringPct')) / 100));
    outAi.textContent = `→ ดักหน้า ${cut}% · ล้อมวง ${ring}% · ไล่ตาม ${100 - cut - ring}% (ระลอกสุดท้าย ${fmt(sample)} ตัว ≈ ดักหน้า ${nCut} ล้อมวง ${nRing} ไล่ตาม ${sample - nCut - nRing})`;
    warnAi.textContent = cut + num('ringPct') > 100 ? `⚠ ดักหน้า + ล้อมวง = ${cut + num('ringPct')}% เกิน 100% ระบบจะลดล้อมวงเหลือ ${ring}%` : '';
    inputs.sideSec.disabled = !side.checked;
    const alive = num('maxAlive');
    const rooms = num('maxRooms');
    outLoad.textContent = `→ ต่อห้องมอนยืนไม่เกิน ${fmt(Math.min(alive, last))} ตัว · ${rooms ? `ทั้งเซิร์ฟไม่เกิน ~${fmt(alive * rooms)} ตัว (${rooms} ห้อง)` : 'ไม่จำกัดห้อง: ทั้งเซิร์ฟไม่มีเพดาน'}`;
    warnLoad.textContent = !rooms
      ? '⚠ ห้องพร้อมกัน 0 = ไม่จำกัด ถ้ามีคนเล่นพร้อมกันเยอะ server จะหนักขึ้นตามจำนวนห้อง'
      : alive > 100 ? '⚠ มอนยืนต่อห้องเกิน 100 ตัว: server และเครื่องผู้เล่นจะหนักขึ้น' : '';
    let n = 0;
    for (const r of rowEls) {
      const d = r.dirty();
      r.el.classList.toggle('wv-dirty', d);
      if (d) n++;
    }
    save.textContent = n ? `💾 บันทึก (ต่างจากโค้ด ${n} ค่า)` : '💾 บันทึก (ค่าในโค้ดทั้งหมด)';
  };

  const send = async (waves: WaveTuning | undefined, text: string): Promise<void> => {
    if (!confirm(text)) return;
    const tuning: BalanceTuning = { ...saved };
    if (waves && Object.keys(waves).length) tuning.waves = waves;
    else delete tuning.waves;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      saved = (await api<{ tuning: BalanceTuning }>('POST', '/admin/balance', { tuning, part: 'rest' })).tuning;
      onSaved(saved);
      await renderWaves(view, h, api, onSaved);
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = e instanceof Error ? e.message : String(e);
    }
  };
  save.addEventListener('click', () => {
    const w: WaveTuning = {};
    if (on.checked !== code.on) w.on = on.checked;
    if (side.checked !== code.sideStep) w.sideStep = side.checked;
    for (const k of keys) if (num(k) !== code[k]) w[k] = num(k);
    // What changes from what is saved now, in plain words, for the confirm.
    const lines: string[] = [];
    const nowOn = w.on ?? code.on;
    const nowSide = w.sideStep ?? code.sideStep;
    if (nowOn !== cur.on) lines.push(`มินิเกม: ${yesNo(cur.on)} → ${yesNo(nowOn)}`);
    if (nowSide !== cur.sideStep) lines.push(`มอนติดของเดินเลียบ: ${yesNo(cur.sideStep)} → ${yesNo(nowSide)}`);
    for (const k of keys) if (num(k) !== cur[k]) lines.push(`${WAVE_NUMS[k].name}: ${fmt(cur[k])} → ${fmt(num(k))}`);
    if (!lines.length) {
      msg.className = 'msg';
      msg.textContent = 'ไม่มีค่าที่เปลี่ยนจากที่บันทึกไว้';
      return;
    }
    void send(w, `บันทึกค่ามินิเกม "รอดมอนเป็นระลอก" ทั้งเซิร์ฟเลยไหม?\n\n${lines.join('\n')}\n\nห้องที่เริ่มใหม่ใช้ค่าใหม่ ห้องที่กำลังเล่นอยู่ใช้ค่าเดิมจนจบ`);
  });
  const reset = h('button', { onclick: () => void send(undefined, 'คืนค่ามินิเกม "รอดมอนเป็นระลอก" เป็นค่าในโค้ดทั้งหมด (บันทึกทันที)?') }, '↺ คืนค่าในโค้ดทั้งหมด');

  const body = h('div', { class: 'wv-card' },
    boolRow(on, 'เปิดมินิเกมนี้', code.on, 'ปิด = ประตูเข้าแมพมินิเกมบอกว่าปิดอยู่'),
    group('ระลอกและมอน',
      numRow('waves', 'จำนวนระลอก', 'ระลอก'),
      numRow('base', 'มอนระลอกแรก', 'ตัว'),
      numRow('grow', 'มอนเพิ่มต่อระลอก', 'ตัว'),
      numRow('statUp', 'มอนแรงขึ้นต่อระลอก', '%', 'HP และพลังโจมตี เพิ่มทุกระลอกหลังระลอกแรก'),
      outWaves),
    group('เวลา',
      numRow('countdown', 'นับถอยหลังก่อนระลอกแรก', 'วิ', 'เริ่มนับเมื่อทุกคนโหลดแมพเสร็จ'),
      numRow('rest', 'พักระหว่างระลอก', 'วิ'),
      numRow('endSec', 'ชนะแล้วรอก่อนส่งออก', 'วิ'),
      outTime),
    group('รางวัล',
      numRow('goldPerWave', 'ทองต่อระลอก', 'G × เลขระลอก', 'ผ่านระลอก n ได้ ทองต่อระลอก × n ทุกคนในห้อง'),
      numRow('bonusGold', 'โบนัสทองเมื่อผ่านครบ', 'G'),
      numRow('bonusExp', 'โบนัส EXP เมื่อผ่านครบ', 'EXP'),
      numRow('dailyLimit', 'เล่นได้ต่อวันต่อตัวละคร', 'รอบ (0 = ไม่จำกัด)'),
      outGold),
    group('AI มอน',
      numRow('cutPct', 'มอนดักหน้า', '% ของระลอก', 'วิ่งไปจุดที่ผู้เล่นกำลังจะไป'),
      numRow('ringPct', 'มอนล้อมวง', '% ของระลอก', 'อ้อมไปฝั่งของตัวเองรอบผู้เล่นก่อนเข้าตี'),
      numRow('lead', 'ดักหน้า: คาดล่วงหน้า', 'วิ', 'ไปดักจุดที่ผู้เล่นจะอยู่อีกกี่วินาที'),
      numRow('ringRadius', 'ล้อมวง: รัศมีวง', 'ม.'),
      boolRow(side, 'มอนติดของเดินเลียบ', code.sideStep, 'ไล่ตรงแล้วขยับไม่ถึง 0.5 ม. ใน 1 วิ = เดินด้านข้างแล้วลองใหม่ · ปิด = ดันอยู่ที่เดิม'),
      numRow('sideSec', 'เดินเลียบนาน', 'วิ'),
      outAi, warnAi),
    group('ภาระ server',
      numRow('maxAlive', 'มอนยืนพร้อมกันสูงสุดต่อห้อง', 'ตัว', 'เกินนี้รอคิว ทยอยออกเมื่อมีตัวตาย ทั้งระลอกยังครบ'),
      numRow('spawnPerSec', 'ทยอยออกจากคิว', 'ตัว/วิ'),
      numRow('maxRooms', 'ห้องมินิเกมพร้อมกันทั้งเซิร์ฟ', 'ห้อง (0 = ไม่จำกัด)', 'เต็ม = ประตูบอกให้รอ ปาร์ตี้ที่เล่นอยู่ยังเข้าห้องตัวเองได้'),
      outLoad, warnLoad),
  );
  body.addEventListener('input', refresh);
  body.addEventListener('change', refresh);
  view.replaceChildren(
    h('h3', {}, 'มินิเกม: รอดมอนเป็นระลอก'),
    h('div', { class: 'muted me-hint' }, 'แมพที่สร้างเองซึ่งตั้งค่าแมพเป็นมินิเกมนี้ เข้าทางประตูแล้วได้ห้องของกลุ่มตัวเอง มอนออกจากจุดเกิดระลอก ให้ EXP ไม่ดรอปของ · ตายหมดทีมชุบได้ตาม "เวลาชุบตอนตายหมดทีม" ในเมนู ปรับ มอน-บอส → ค่าทั้งเซิร์ฟ · แถวที่ต่างจากค่าในโค้ดขึ้นสีทอง กด ↺ คืนค่าในโค้ดรายแถว (ยังไม่บันทึกจนกดบันทึก) · ชี้ชื่อค่าที่ขีดเส้นใต้เพื่อดูคำอธิบาย'),
    body,
    h('div', { class: 'row' }, save, reset, msg),
  );
  refresh();
}

async function renderSwitch(view: HTMLElement, h: H, api: Api, onSaved: (tuning: BalanceTuning) => void): Promise<void> {
  view.replaceChildren(h('div', { class: 'muted' }, 'กำลังโหลด…'));
  let saved: BalanceTuning;
  try {
    saved = (await api<{ tuning: BalanceTuning }>('GET', '/admin/balance')).tuning;
  } catch (e) {
    view.replaceChildren(h('div', { class: 'msg bad' }, e instanceof Error ? e.message : String(e)));
    return;
  }
  const msg = h('div', { class: 'msg' });
  const box = h('input', { type: 'checkbox', checked: mergeBalance(saved).mapFromDb });
  const save = h('button', { class: 'primary', onclick: async () => {
    const on = box.checked;
    // The whole tuning is sent back with only this value changed (the server stores only what differs from the code).
    const tuning: BalanceTuning = { ...saved };
    if (on === CODE_MAP_FROM_DB) delete tuning.mapFromDb;
    else tuning.mapFromDb = on;
    if (!confirm(`ใช้แมพจาก DB ${on ? 'เปิด' : 'ปิด'} ทั้งเซิร์ฟเลยไหม?`)) return;
    msg.className = 'msg';
    msg.textContent = 'กำลังบันทึก…';
    try {
      saved = (await api<{ tuning: BalanceTuning }>('POST', '/admin/balance', { tuning, part: 'rest' })).tuning;
      onSaved(saved);
      msg.className = 'msg good';
      msg.textContent = 'บันทึกแล้ว';
    } catch (e) {
      msg.className = 'msg bad';
      msg.textContent = e instanceof Error ? e.message : String(e);
    }
  } }, '💾 บันทึก');
  view.replaceChildren(
    h('h3', {}, 'ที่มาของแมพ'),
    h('div', { class: 'row bal-line' },
      h('label', { title: 'ค่าในโค้ด: เปิด' }, box,
        ' ใช้แมพจาก DB (เมื่อมีตัวแก้แมพ แมพที่เจ้าของเผยแพร่แล้วจะแทนที่ไฟล์ JSON ที่มากับเกม · ปิด = ใช้ไฟล์ JSON ในเกมเสมอ ทางหนีฉุกเฉินถ้าแมพที่เผยแพร่พัง · มีผลกับห้องที่เปิดใหม่ ห้องที่มีคนอยู่ใช้ตอนผู้เล่นเข้าแมพครั้งถัดไป)')),
    h('div', { class: 'row' }, save, msg),
  );
}
