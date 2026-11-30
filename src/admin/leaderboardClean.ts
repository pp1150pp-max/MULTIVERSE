// The cleaning half of the "อันดับ" tab (`leaderboardClean`, docs/systems/leaderboard.md): the boss records with a
// filter and delete buttons, the trash, and test accounts (with the level, card and gold boards to find them on).
// The server checks every value again (server/admin-leaderboard.ts).
import {
  lbBosses, lbTime, LB_ADMIN_ROWS, LB_BOARD_NAME, LB_MODES, LB_MODE_NAME, LB_QUERY_MAX, LB_TRASH_DAYS, type LbMode, type LbRecordFilter,
} from '../shared/leaderboard';
import { MONSTERS } from '../shared/data/monsters';
import { bossShortName } from '../shared/bossRoom';

type Kids = (Node | string | null | undefined | false)[];
type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown>, ...kids: Kids) => HTMLElementTagNameMap[K];
type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

interface Member { c: number; a: number; name: string; username: string; test: boolean }
interface Record_ { id: number; boss: string; mode: string; week: string; ms: number; at: number; members: Member[]; hidden: boolean }
interface Trashed extends Record_ { deletedAt: number; deletedBy: string; expiresAt: number }
interface Person { rank: number; accountId: number; username: string; name: string; value: number }
interface Account { accountId: number; username: string; characters: string[]; test: boolean }
interface TestAccount { accountId: number; username: string; at: number; by: string }

const PEOPLE = ['level', 'cards', 'gold'] as const;

const bossName = (id: string): string => (MONSTERS[id] ? bossShortName(MONSTERS[id].nameTh) : id);
const modeName = (m: string): string => LB_MODE_NAME[m as LbMode] ?? m;
const when = (ms: number): string => new Date(ms).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
const namesOf = (r: Record_): string => r.members.map((m) => m.name).join(', ');

export function renderLeaderboardClean(view: HTMLElement, h: H, api: Api): void {
  const message = (): [HTMLElement, (text: string, ok: boolean) => void] => {
    const el = h('div', { class: 'msg' });
    return [el, (text, ok) => {
      el.className = ok ? 'msg ok' : 'msg bad';
      el.textContent = text;
    }];
  };
  const table = (head: string[], rows: HTMLElement[]): HTMLElement =>
    h('div', { style: 'overflow-x:auto' }, h('table', {}, h('tr', {}, ...head.map((t) => h('th', {}, t))), ...rows));
  const muted = (text: string): HTMLElement => h('div', { class: 'muted' }, text);
  const failed = (box: HTMLElement, e: unknown): void => box.replaceChildren(h('div', { class: 'msg bad' }, `โหลดไม่สำเร็จ: ${(e as Error).message}`));
  const field = (label: string, input: HTMLElement): HTMLElement => h('label', {}, label, input);
  const small = (text: string, onclick: () => void, cls = 'small'): HTMLButtonElement => h('button', { type: 'button', class: cls, onclick }, text);

  // ------------------------------------------------------------ boss records

  const boss = h('select', {}, h('option', { value: '' }, 'ทุกบอส'), ...lbBosses().map((id) => h('option', { value: id }, bossName(id))));
  const mode = h('select', {}, h('option', { value: '' }, 'เดี่ยว + ปาร์ตี้'), ...LB_MODES.map((m) => h('option', { value: m }, LB_MODE_NAME[m])));
  const search = h('input', { type: 'search', maxLength: LB_QUERY_MAX, placeholder: 'บางส่วนของชื่อ' });
  const from = h('input', { type: 'date' });
  const to = h('input', { type: 'date' });
  /** One exact account or character, picked from a row. */
  let person: { key: 'account' | 'char'; id: number; label: string } | null = null;
  const chip = h('div');
  const records = h('div');
  const [recMsg, saySaved] = message();
  /** The filter of the list on screen: "delete all" deletes exactly what is shown, not what was typed since. */
  let shown: { filter: LbRecordFilter; total: number } | null = null;
  let asked = 0;
  const ticked = new Map<number, Record_>();
  const tickedButton = h('button', { type: 'button', class: 'danger', onclick: () => void removeTicked() });
  const allButton = h('button', { type: 'button', class: 'danger', onclick: () => void removeAll() });
  const buttons = (): void => {
    tickedButton.textContent = `ลบที่ติ๊ก (${ticked.size})`;
    tickedButton.disabled = !ticked.size;
    allButton.textContent = `ลบทั้งหมดตามตัวกรอง (${shown?.total ?? 0} แถว)`;
    allButton.disabled = !shown?.total;
  };

  const filter = (): LbRecordFilter => ({
    ...(boss.value ? { boss: boss.value } : {}),
    ...(mode.value ? { mode: mode.value as LbMode } : {}),
    ...(search.value.trim() ? { q: search.value.trim() } : {}),
    ...(person ? { [person.key]: person.id } : {}),
    ...(from.value ? { from: from.value } : {}),
    ...(to.value ? { to: to.value } : {}),
  });
  const inWords = (f: LbRecordFilter): string => [
    f.boss ? bossName(f.boss) : 'ทุกบอส',
    f.mode ? LB_MODE_NAME[f.mode] : 'เดี่ยว+ปาร์ตี้',
    f.q ? `ค้น "${f.q}"` : null,
    person && (f.account || f.char) ? person.label : null,
    f.from || f.to ? `วันที่ ${f.from ?? '…'} ถึง ${f.to ?? '…'}` : null,
  ].filter(Boolean).join(' · ');

  const pick = (p: typeof person): void => {
    person = p;
    chip.replaceChildren(p ? h('div', { style: 'margin:6px 0' }, `เฉพาะ${p.label} `, small('✕ เลิกกรอง', () => pick(null))) : '');
    void load();
  };

  const load = async (): Promise<void> => {
    const f = filter();
    const mine = ++asked;
    shown = null;
    ticked.clear();
    buttons();
    try {
      const query = new URLSearchParams(Object.entries(f).map(([k, v]) => [k, String(v)])).toString();
      const { rows, total } = await api<{ rows: Record_[]; total: number }>('GET', `/admin/leaderboard/records?${query}`);
      // An older answer that arrives late must not replace a newer list.
      if (mine !== asked) return;
      shown = { filter: f, total };
      buttons();
      if (!rows.length) return records.replaceChildren(muted('ไม่มีสถิติที่ตรงกับตัวกรอง'));
      const boxes: HTMLInputElement[] = [];
      const all = h('input', { type: 'checkbox', title: 'ติ๊กทุกแถวที่เห็น' });
      all.onchange = () => boxes.forEach((b) => {
        b.checked = all.checked;
        b.onchange?.(new Event('change'));
      });
      const list = table(['', 'เวลา', 'บอส', 'ผู้เล่น (บัญชี)', 'สัปดาห์', 'ทำเมื่อ', ''], rows.map((r) => {
        const tick = h('input', { type: 'checkbox' });
        tick.onchange = () => {
          if (tick.checked) ticked.set(r.id, r);
          else ticked.delete(r.id);
          buttons();
        };
        boxes.push(tick);
        const players = r.members.map((m) => h('div', {},
          `${m.name} (${m.username || 'ไม่มีบัญชีแล้ว'})${m.test ? ' · บัญชีทดสอบ' : ''} `,
          small('เฉพาะตัวนี้', () => pick({ key: 'char', id: m.c, label: `ตัวละคร ${m.name}` })), ' ',
          small('เฉพาะบัญชีนี้', () => pick({ key: 'account', id: m.a, label: `บัญชี ${m.username || m.name}` }))));
        return h('tr', {},
          h('td', {}, tick),
          h('td', { style: 'white-space:nowrap' }, lbTime(r.ms)),
          h('td', {}, `${bossName(r.boss)} · ${modeName(r.mode)}`),
          h('td', {}, ...players, r.hidden ? muted('ผู้เล่นไม่เห็นแถวนี้') : null),
          h('td', {}, r.week),
          h('td', { class: 'muted' }, when(r.at)),
          h('td', {}, small('ลบ', () => void remove([r]), 'small danger')));
      }));
      list.querySelector('th')!.append(all);
      records.replaceChildren(
        muted(total > rows.length ? `ตรงตัวกรอง ${total} แถว แสดง ${rows.length} แถวใหม่สุด (ปุ่ม "ลบทั้งหมดตามตัวกรอง" ลบครบทุกแถว)` : `ตรงตัวกรอง ${total} แถว`),
        list);
    } catch (e) {
      if (mine === asked) failed(records, e);
    }
  };

  const warning = `ย้ายไปถังขยะ กู้คืนได้ ${LB_TRASH_DAYS} วัน\nทีมที่ถูกลบจะไม่มีสถิติของสัปดาห์นั้นจนกว่าจะทำใหม่ · รางวัลที่ส่งไปแล้วไม่ถูกดึงกลับ`;
  const send = async (body: unknown): Promise<void> => {
    try {
      const { deleted } = await api<{ deleted: number }>('POST', '/admin/leaderboard/records/delete', body);
      saySaved(`ลบแล้ว ${deleted} แถว`, true);
    } catch (e) {
      saySaved((e as Error).message, false);
    }
    await Promise.all([load(), loadTrash()]);
  };
  const remove = async (list: Record_[]): Promise<void> => {
    if (!list.length) return;
    const names = list.slice(0, 8).map((r) => `${bossName(r.boss)} ${modeName(r.mode)} ${lbTime(r.ms)} — ${namesOf(r)}`);
    if (list.length > names.length) names.push(`และอีก ${list.length - names.length} แถว`);
    if (!confirm(`ลบสถิติบอส ${list.length} แถว?\n\n${names.join('\n')}\n\n${warning}`)) return;
    await send({ refs: list.map((r) => ({ id: r.id, at: r.at })) });
  };
  const removeTicked = (): Promise<void> => remove([...ticked.values()]);
  const removeAll = async (): Promise<void> => {
    if (!shown?.total) return;
    const { filter: f, total } = shown;
    if (!confirm(`ลบสถิติบอสทั้งหมด ${total} แถวที่ตรงกับ:\n${inWords(f)}\n\n${warning}`)) return;
    await send({ filter: f, expect: total });
  };
  const refresh = (): void => {
    recMsg.textContent = '';
    void load();
  };
  boss.onchange = mode.onchange = from.onchange = to.onchange = search.onchange = refresh;

  // ------------------------------------------------------------ the trash

  const trash = h('div');
  const [trashMsg, sayTrash] = message();
  const restore = async (ids: number[]): Promise<void> => {
    try {
      const { restored, blocked } = await api<{ restored: number; blocked: number }>('POST', '/admin/leaderboard/trash/restore', { ids });
      sayTrash(`กู้คืนแล้ว ${restored} แถว${blocked ? ` · ไม่กู้ ${blocked} แถว เพราะทีมนั้นมีสถิติที่เร็วกว่าหรือเท่ากันในสัปดาห์เดียวกันแล้ว` : ''}`, restored > 0);
    } catch (e) {
      sayTrash((e as Error).message, false);
    }
    await Promise.all([load(), loadTrash()]);
  };
  const loadTrash = async (): Promise<void> => {
    try {
      const { rows, total } = await api<{ rows: Trashed[]; total: number }>('GET', '/admin/leaderboard/trash');
      if (!rows.length) return trash.replaceChildren(muted('ถังขยะว่าง'));
      const chosen = new Set<number>();
      const some = h('button', { type: 'button', disabled: true, onclick: () => void restore([...chosen]) }, 'กู้ที่ติ๊ก (0)');
      trash.replaceChildren(
        muted(total > rows.length ? `ในถังขยะ ${total} แถว แสดง ${rows.length} แถวที่ลบล่าสุด` : `ในถังขยะ ${total} แถว`),
        table(['', 'เวลา', 'บอส', 'ผู้เล่น', 'สัปดาห์', 'ลบโดย', 'หายถาวร', ''], rows.map((r) => {
          const tick = h('input', { type: 'checkbox' });
          tick.onchange = () => {
            if (tick.checked) chosen.add(r.id);
            else chosen.delete(r.id);
            some.disabled = !chosen.size;
            some.textContent = `กู้ที่ติ๊ก (${chosen.size})`;
          };
          return h('tr', {},
            h('td', {}, tick),
            h('td', { style: 'white-space:nowrap' }, lbTime(r.ms)),
            h('td', {}, `${bossName(r.boss)} · ${modeName(r.mode)}`),
            h('td', {}, namesOf(r)),
            h('td', {}, r.week),
            h('td', { class: 'muted' }, `${r.deletedBy} · ${when(r.deletedAt)}`),
            h('td', { class: 'muted' }, when(r.expiresAt)),
            h('td', {}, small('กู้คืน', () => void restore([r.id]))));
        })),
        some);
    } catch (e) {
      failed(trash, e);
    }
  };

  // ------------------------------------------------------------ test accounts

  const tests = h('div');
  const found = h('div');
  const people = h('div');
  const [testMsg, sayTest] = message();
  const who = h('input', { type: 'search', maxLength: LB_QUERY_MAX, placeholder: 'ชื่อบัญชีหรือตัวละคร' });
  const board = h('select', {}, h('option', { value: '' }, '— เลือกกระดาน —'), ...PEOPLE.map((b) => h('option', { value: b }, `กระดาน${LB_BOARD_NAME[b]}`)));
  const setTest = async (accountId: number, username: string, on: boolean): Promise<void> => {
    if (on && !confirm(`ติ๊ก "${username}" เป็นบัญชีทดสอบ?\n\nทั้งบัญชีจะหายจากทุกกระดาน (ปาร์ตี้ที่มีบัญชีนี้หายทั้งแถว) และไม่ได้รางวัลอันดับ · เลิกติ๊กได้ทุกเมื่อ`)) return;
    try {
      await api('POST', '/admin/leaderboard/tests', { accountId, on });
      sayTest(on ? `ซ่อน ${username} จากอันดับแล้ว` : `${username} กลับมาขึ้นอันดับแล้ว`, true);
    } catch (e) {
      sayTest((e as Error).message, false);
    }
    await Promise.all([loadTests(), findAccounts(), loadPeople(), load()]);
  };
  const loadTests = async (): Promise<void> => {
    try {
      const { rows } = await api<{ rows: TestAccount[] }>('GET', '/admin/leaderboard/tests');
      if (!rows.length) return tests.replaceChildren(muted('ยังไม่มีบัญชีทดสอบ'));
      tests.replaceChildren(table(['บัญชี', 'ติ๊กโดย', ''], rows.map((r) => h('tr', {},
        h('td', {}, r.username),
        h('td', { class: 'muted' }, `${r.by} · ${when(r.at)}`),
        h('td', {}, small('เลิกติ๊ก', () => void setTest(r.accountId, r.username, false)))))));
    } catch (e) {
      failed(tests, e);
    }
  };
  const findAccounts = async (): Promise<void> => {
    const q = who.value.trim();
    if (!q) return found.replaceChildren();
    try {
      const { rows } = await api<{ rows: Account[] }>('GET', `/admin/leaderboard/accounts?q=${encodeURIComponent(q)}`);
      if (!rows.length) return found.replaceChildren(muted('ไม่พบบัญชี (Guest ไม่ขึ้นอันดับอยู่แล้ว)'));
      found.replaceChildren(table(['บัญชี', 'ตัวละคร', ''], rows.map((r) => h('tr', {},
        h('td', {}, r.username),
        h('td', {}, r.characters.join(', ') || '-'),
        h('td', {}, r.test
          ? small('เลิกติ๊ก', () => void setTest(r.accountId, r.username, false))
          : small('ติ๊กเป็นบัญชีทดสอบ', () => void setTest(r.accountId, r.username, true)))))));
    } catch (e) {
      failed(found, e);
    }
  };
  const loadPeople = async (): Promise<void> => {
    if (!board.value) return people.replaceChildren();
    try {
      const { rows } = await api<{ rows: Person[] }>('GET', `/admin/leaderboard/people?board=${board.value}`);
      if (!rows.length) return people.replaceChildren(muted('กระดานนี้ยังว่าง'));
      people.replaceChildren(table(['อันดับ', 'ตัวละคร', 'บัญชี', 'ค่า', ''], rows.map((r) => h('tr', {},
        h('td', {}, String(r.rank)),
        h('td', {}, r.name),
        h('td', {}, r.username),
        h('td', {}, r.value.toLocaleString()),
        h('td', {}, small('ติ๊กเป็นบัญชีทดสอบ', () => void setTest(r.accountId, r.username, true)))))));
    } catch (e) {
      failed(people, e);
    }
  };
  who.onchange = () => void findAccounts();
  board.onchange = () => void loadPeople();

  view.append(
    h('div', { class: 'card' },
      h('h2', {}, 'สถิติเวลาฆ่าบอส'),
      muted(`สถิติที่ดีที่สุดของแต่ละทีมต่อสัปดาห์ · กรองแล้วลบที่ติ๊กหรือลบทั้งหมดที่ตรง (ไม่กรองเลย = รีเซ็ตทุกกระดานบอส) · ที่ลบไปอยู่ในถังขยะ ${LB_TRASH_DAYS} วัน · การลบไม่ดึงรางวัลที่ส่งไปแล้วกลับ (ดึงได้ในแท็บ "จดหมาย") · แสดงครั้งละไม่เกิน ${LB_ADMIN_ROWS} แถว`),
      h('div', { class: 'row', style: 'margin:8px 0' },
        field('บอส', boss), field('โหมด', mode), field('ชื่อตัวละคร/บัญชี', search), field('ตั้งแต่วันที่ (เวลาไทย)', from), field('ถึงวันที่', to),
        h('button', { type: 'button', onclick: refresh }, 'ค้นหา')),
      chip, records,
      h('div', { class: 'row', style: 'margin-top:8px' }, tickedButton, allButton),
      recMsg),
    h('div', { class: 'card' }, h('h2', {}, 'ถังขยะสถิติบอส'),
      muted(`กู้คืนได้ ${LB_TRASH_DAYS} วันหลังลบ แล้วหายถาวร · กู้หลังสัปดาห์นั้นจบแล้วไม่แจกรางวัลย้อนหลัง`), trash, trashMsg),
    h('div', { class: 'card' }, h('h2', {}, 'บัญชีทดสอบ'),
      muted('บัญชีที่ติ๊กไม่ขึ้นกระดานใดเลย (เลเวล บอส การ์ด ทอง) และไม่ได้รางวัล สถิติเดิมยังเก็บไว้ เลิกติ๊กแล้วกลับมา · บัญชีแอดมินซ่อนด้วยสวิตช์ในการตั้งค่าอยู่แล้ว'),
      tests,
      h('h3', {}, 'ค้นหาบัญชีเพื่อติ๊ก'),
      h('div', { class: 'row' }, field('ชื่อบัญชีหรือตัวละคร', who), h('button', { type: 'button', onclick: () => void findAccounts() }, 'ค้นหา')),
      found,
      h('h3', {}, 'ดูกระดานเลเวล การ์ด ทอง'),
      h('div', { class: 'row' }, board),
      people,
      testMsg));
  buttons();
  void load();
  void loadTrash();
  void loadTests();
}
