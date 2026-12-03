// /admin → หน้าตา → แก้กระดูก (docs/systems/rig-editor.md): the papercraft sword knight's bones dragged on screen instead of
// typed into rig.json. A 2D canvas draws the pieces with the game's own maths (solveView / partCenter / samplePose), so
// what is seen here is what the game draws. Saves a draft / publishes / goes back through server/admin-rigs.ts, which
// checks everything again. Only the bones' places change here; the animations stay rig.json's (PR 2 edits those).
import { h, api, tab, view, can } from '../core';
import { imgUrl } from '../../client/img';
import { rigPartPath, RIG_DIR } from '../../client/rig/rigLook';
import { RIG_ARMOR_NAME, RIG_ARMORS, RIG_WEAPON_NAME, RIG_WEAPONS, type RigArmor, type RigWeapon } from '../../shared/rigLookTuning';
import { parseRig, partCenter, partOf, samplePose, solveView, type BonePose, type RigBoneDef, type RigViewDef, type RigViewName, type Vec } from '../../shared/rig/rigMath';
import { checkRigViews, rigFileText, rigParts, withViews, RIG_FRAC_MAX, RIG_FRAC_MIN, type RigViews } from '../../shared/rig/rigEdit';

const RAD = Math.PI / 180;
const UNDO_MAX = 200;
const VIEW_NAME: Record<RigViewName, string> = { front: 'มุมหน้า', back: 'มุมหลัง' };
const ANIM_NAME: Record<string, string> = { idle: 'ยืน', run: 'วิ่ง', attack: 'ฟัน 1', attack_2: 'ฟัน 2', attack_3: 'ฟัน 3', run_attack: 'วิ่งฟัน' };
/** Thai names of the bones (the ids stay as they are in rig.json). */
const BONE_NAME: Record<string, string> = {
  hips: 'สะโพก', torso: 'ลำตัว', head: 'หัว', cape_1: 'ผ้าคลุม 1', cape_2: 'ผ้าคลุม 2', cape_3: 'ผ้าคลุม 3',
  upper_arm_f: 'ต้นแขนหน้า', forearm_f: 'แขนล่างหน้า', hand_f: 'มือหน้า', sword: 'ดาบ',
  upper_arm_b: 'ต้นแขนหลัง', forearm_b: 'แขนล่างหลัง', hand_b: 'มือหลัง',
  thigh_f: 'ต้นขาหน้า', shin_f: 'แข้งหน้า', thigh_b: 'ต้นขาหลัง', shin_b: 'แข้งหลัง',
};
const boneLabel = (id: string) => (BONE_NAME[id] ? `${BONE_NAME[id]} (${id})` : id);

const CSS = `
.rige { display: grid; grid-template-columns: 340px 1fr; gap: 0; height: min(82vh, 820px); background: #10131a; color: #e8e4d8;
  font: 13px/1.4 system-ui, sans-serif; border: 1px solid #3a4152; border-radius: 6px; overflow: hidden; }
.rige .rside { overflow: auto; padding: 10px; border-right: 1px solid #3a4152; box-sizing: border-box; }
.rige .rstage { position: relative; overflow: hidden; background: #2b3a2a; touch-action: none; }
.rige .rstage canvas { display: block; width: 100%; height: 100%; cursor: default; }
.rige h1 { font-size: 15px; margin: 0 0 4px; }
.rige h2 { font-size: 12px; margin: 12px 0 4px; color: #f2d58a; }
.rige .rr { display: flex; align-items: center; gap: 6px; margin: 4px 0; flex-wrap: wrap; }
.rige .rr > .lbl { min-width: 92px; color: #cfd6e6; }
.rige select, .rige input[type=number], .rige input[type=text] { background: #1d2230; color: inherit; border: 1px solid #3a4152; border-radius: 3px; padding: 2px 4px; font: inherit; }
.rige input[type=number] { width: 72px; }
.rige button { background: #2a3245; color: inherit; border: 1px solid #4a5570; border-radius: 3px; padding: 3px 8px; cursor: pointer; font: inherit; min-height: 0; box-shadow: none; width: auto; }
.rige select, .rige input { font-size: 13px; }
.rige label.rr { cursor: pointer; }
.rige button:disabled { opacity: .45; cursor: default; }
.rige button.main { background: #4a5a80; border-color: #8fa8e0; }
.rige button.warn { background: #5a3530; border-color: #a0605a; }
.rige .note { color: #9aa3b8; font-size: 11px; }
.rige .rstatus { font-size: 12px; padding: 4px 6px; background: #1a1f2b; border-radius: 4px; margin: 6px 0; }
.rige .rstatus.dirty { background: #3d3420; }
.rige .err { color: #ff9a8a; font-size: 12px; white-space: pre-wrap; }
.rige .ok { color: #9be39b; font-size: 12px; }
.rige .bones { width: 100%; }
.rige .revs { max-height: 180px; overflow: auto; border: 1px solid #3a4152; border-radius: 4px; }
.rige .revs div { padding: 3px 5px; border-bottom: 1px solid #262c3a; display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.rige .rhud { position: absolute; left: 8px; bottom: 8px; font-size: 11px; color: #e8e4d8; background: rgba(0,0,0,.5); padding: 3px 6px; border-radius: 3px; pointer-events: none; }
.rige .rtools { position: absolute; right: 8px; top: 8px; display: flex; gap: 4px; }
`;

interface DraftRes { views: RigViews; source: 'draft' | 'published' | 'bundled'; baseRev: number; publishedRev: number | null; draft: { author: string; note: string; updatedAt: number; broken: boolean } | null }
interface RevRow { rev: number; author: string; note: string; updatedAt: number }

/** One picture, with its pixels kept for clicking only on the painted part. */
interface Pic { img: HTMLImageElement; ok: boolean; alpha?: Uint8ClampedArray }

/** Stops the open editor (renderer loop and listeners); setTab calls it whenever another tab opens. */
let stopEditor: (() => void) | null = null;
export function stopRigEditor(): void {
  stopEditor?.();
  stopEditor = null;
}

export async function renderRigEdit(): Promise<void> {
  const box = h('div', {}, 'กำลังโหลด…');
  view.append(box);
  try {
    const stop = await mountRigEditor(box);
    if (tab !== 'rigEdit' || !box.isConnected) stop();
    else stopEditor = stop;
  } catch (e) {
    box.textContent = `โหลดไม่สำเร็จ: ${(e as Error).message}`;
  }
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
/** Angle in (-180, 180]. */
const wrapDeg = (a: number) => {
  let d = a % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
};
const clampFrac = (v: number) => round(Math.min(RIG_FRAC_MAX, Math.max(RIG_FRAC_MIN, v)), 3);

async function mountRigEditor(root: HTMLElement): Promise<() => void> {
  if (!document.getElementById('rige-css')) document.head.append(h('style', { id: 'rige-css' }, CSS));
  const fileRes = await fetch(`assets/sprites/${RIG_DIR}/rig.json`, { cache: 'no-store' });
  if (!fileRes.ok) throw new Error(`rig.json: ${fileRes.status}`);
  const base = parseRig(await fileRes.json());
  const parts = [...rigParts(base)].sort();
  const mayRollback = can('rigRollback');

  // ------------------------------------------------------------------ state
  let views: RigViews = clone(base.views);
  let source: DraftRes['source'] = 'bundled';
  let baseRev = 0;
  let publishedRev: number | null = null;
  let savedText = JSON.stringify(views);
  const undo: string[] = [];
  const redo: string[] = [];
  const st = {
    view: 'front' as RigViewName, bone: 'torso', armor: 'dark' as RigArmor, weapon: 'katana' as RigWeapon,
    anim: '', playing: false, u: 0, speed: 1,
    zoom: 1.4, camX: 0, camY: 180,
    bones: true, frames: false, ghost: false, keepPic: true,
  };
  const cur = () => views[st.view];
  const boneOf = (id: string) => cur().bones.find((b) => b.id === id);
  const dirty = () => JSON.stringify(views) !== savedText;

  // ------------------------------------------------------------------ pictures
  const pics = new Map<string, Pic>();
  const pic = (path: string): Pic => {
    let p = pics.get(path);
    if (!p) {
      const img = new Image();
      p = { img, ok: false };
      const pp = p;
      img.onload = () => { pp.ok = true; };
      img.src = imgUrl(`assets/sprites/${RIG_DIR}/${path}.png`);
      pics.set(path, p);
    }
    return p;
  };
  /** The picture a part shows in a view with the chosen armour / sword, else the dark set's (as the game does). */
  const picOf = (v: RigViewName, part: string): Pic | undefined => {
    const a = pic(rigPartPath(v, part, st.armor, st.weapon));
    if (a.ok) return a;
    const b = pic(rigPartPath(v, part, 'dark', st.weapon));
    return b.ok ? b : undefined;
  };
  const sizesOf = (v: RigViewName) => (part: string) => {
    const p = picOf(v, part);
    return p ? { w: p.img.naturalWidth, h: p.img.naturalHeight } : undefined;
  };
  const alphaAt = (p: Pic, fx: number, fy: number): number => {
    if (!p.alpha) {
      const c = document.createElement('canvas');
      c.width = p.img.naturalWidth;
      c.height = p.img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(p.img, 0, 0);
      p.alpha = g.getImageData(0, 0, c.width, c.height).data;
    }
    const w = p.img.naturalWidth;
    const x = Math.floor(fx * w);
    const y = Math.floor(fy * p.img.naturalHeight);
    return p.alpha[(y * w + x) * 4 + 3];
  };
  // Load every picture up front (both views, every armour and sword) so switching never shows a gap.
  for (const v of ['front', 'back'] as RigViewName[]) for (const part of parts) for (const a of RIG_ARMORS) for (const w of RIG_WEAPONS) pic(rigPartPath(v, part, a, w));

  // ------------------------------------------------------------------ layout
  root.replaceChildren();
  root.classList.add('rige');
  const side = h('div', { class: 'rside' });
  const stage = h('div', { class: 'rstage' });
  const canvas = h('canvas');
  const hud = h('div', { class: 'rhud' });
  const tools = h('div', { class: 'rtools' },
    h('button', { title: 'ซูมเข้า', onclick: () => zoomBy(1.25) }, '＋'),
    h('button', { title: 'ซูมออก', onclick: () => zoomBy(0.8) }, '－'),
    h('button', { title: 'จัดให้เห็นทั้งตัว', onclick: () => fit() }, '⤢'),
  );
  stage.append(canvas, hud, tools);
  root.append(side, stage);
  const ctx = canvas.getContext('2d')!;

  // ------------------------------------------------------------------ undo
  const snap = () => JSON.stringify(views);
  const pushUndo = (before: string) => {
    if (before === snap()) return;
    undo.push(before);
    if (undo.length > UNDO_MAX) undo.shift();
    redo.length = 0;
    refreshStatus();
  };
  /** One change: `fn` edits `views`; it can be undone in one step. */
  const edit = (fn: () => void) => {
    const before = snap();
    fn();
    pushUndo(before);
    syncFields();
  };
  const doUndo = () => {
    const prev = undo.pop();
    if (prev === undefined) return;
    redo.push(snap());
    views = JSON.parse(prev) as RigViews;
    refreshPanel();
  };
  const doRedo = () => {
    const next = redo.pop();
    if (next === undefined) return;
    undo.push(snap());
    views = JSON.parse(next) as RigViews;
    refreshPanel();
  };
  /** Replaces everything being edited (load / import); can be undone. */
  const replaceViews = (v: RigViews) => edit(() => { views = clone(v); });

  // ------------------------------------------------------------------ the panel
  const statusEl = h('div', { class: 'rstatus' });
  const msgEl = h('div');
  const say = (text: string, bad = false) => {
    msgEl.className = bad ? 'err' : 'ok';
    msgEl.textContent = text;
  };
  const refreshStatus = () => {
    const from = source === 'draft' ? `ร่าง (เริ่มจาก ${baseRev ? `rev ${baseRev}` : 'ไฟล์ในเกม'})` : source === 'published' ? `ฉบับเผยแพร่ rev ${baseRev}` : 'ไฟล์ที่มากับเกม (rig.json)';
    statusEl.textContent = `กำลังแก้: ${from} · ในเกมตอนนี้: ${publishedRev ? `rev ${publishedRev}` : 'ไฟล์ในเกม'}${dirty() ? ' · ● มีการแก้ที่ยังไม่บันทึก' : ''}`;
    statusEl.classList.toggle('dirty', dirty());
    undoBtn.disabled = !undo.length;
    redoBtn.disabled = !redo.length;
  };
  const undoBtn = h('button', { title: 'Ctrl+Z', onclick: doUndo }, '↶ ย้อน');
  const redoBtn = h('button', { title: 'Ctrl+Y', onclick: doRedo }, '↷ ทำซ้ำ');

  const sel = <V extends string>(values: readonly V[], name: (v: V) => string, get: () => V, set: (v: V) => void) =>
    h('select', { onchange: (e: Event) => set((e.target as HTMLSelectElement).value as V) },
      ...values.map((v) => h('option', { value: v, selected: get() === v }, name(v))));
  const check = (label: string, get: () => boolean, set: (v: boolean) => void) =>
    h('label', { class: 'rr' }, h('input', { type: 'checkbox', checked: get(), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);

  const boneList = h('select', { class: 'bones', size: 9, onchange: (e: Event) => { st.bone = (e.target as HTMLSelectElement).value; refreshPanel(); } });
  const fieldsBox = h('div');
  const animSel = h('select', { onchange: (e: Event) => { st.anim = (e.target as HTMLSelectElement).value; st.u = 0; st.playing = !!st.anim; syncAnim(); } },
    h('option', { value: '' }, 'ท่าพัก (ไม่ขยับ)'),
    ...Object.keys(base.anims).map((n) => h('option', { value: n }, `${ANIM_NAME[n] ?? n} (${n})`)));
  const playBtn = h('button', { onclick: () => { if (st.anim) st.playing = !st.playing; syncAnim(); } });
  const timeIn = h('input', { type: 'range', min: '0', max: '1', step: '0.005', value: '0', style: 'flex:1', oninput: (e: Event) => { st.u = Number((e.target as HTMLInputElement).value); st.playing = false; syncAnim(); } });
  const syncAnim = () => {
    playBtn.textContent = st.playing ? '⏸ หยุด' : '▶ เล่น';
    playBtn.disabled = !st.anim;
    timeIn.disabled = !st.anim;
  };

  /** Numeric fields of the selected bone, kept so a drag can update them without rebuilding the panel. */
  let fieldSync: (() => void)[] = [];
  const num = (label: string, step: number, get: () => number | undefined, set: (v: number) => void, digits = 3) => {
    const input = h('input', { type: 'number', step: String(step) });
    const show = () => {
      if (document.activeElement === input) return;
      const v = get();
      input.value = v === undefined ? '' : String(round(v, digits));
    };
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (input.value.trim() === '' || !Number.isFinite(v)) {
        show();
        return;
      }
      edit(() => set(v));
    });
    fieldSync.push(show);
    show();
    return h('span', {}, label, ' ', input);
  };
  const syncFields = () => {
    for (const f of fieldSync) f();
    refreshStatus();
  };

  const moveOrder = (d: -1 | 1) => edit(() => {
    const o = cur().order;
    const i = o.indexOf(st.bone);
    const j = i + d;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
  });

  const refreshPanel = () => {
    const v = cur();
    if (!boneOf(st.bone)) st.bone = v.bones[0].id;
    boneList.replaceChildren(...v.bones.map((b) => h('option', { value: b.id, selected: b.id === st.bone }, boneLabel(b.id))));
    const b = boneOf(st.bone)!;
    fieldSync = [];
    const orderIdx = v.order.indexOf(b.id);
    const partSel = h('select', {
      onchange: (e: Event) => {
        const p = (e.target as HTMLSelectElement).value;
        edit(() => {
          if (p === b.id) delete b.part;
          else b.part = p === '__none' ? '' : p;
        });
      },
    },
    h('option', { value: '__none', selected: b.part === '' }, '(ไม่มีภาพ)'),
    ...parts.map((p) => h('option', { value: p, selected: partOf(b) === p }, p === b.id ? `${p} (ชื่อเดียวกับกระดูก)` : p)));
    fieldsBox.replaceChildren(
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ต่อกับ'), b.parent ? boneLabel(b.parent) : '— (กระดูกราก)'),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ชิ้นภาพ'), partSel),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'จุดหมุนบนชิ้น'),
        num('x', 0.01, () => b.pivot[0], (n) => { b.pivot[0] = clampFrac(n); }),
        num('y', 0.01, () => b.pivot[1], (n) => { b.pivot[1] = clampFrac(n); })),
      b.at
        ? h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'จุดต่อบนชิ้นแม่'),
          num('x', 0.01, () => b.at?.[0], (n) => { b.at![0] = clampFrac(n); }),
          num('y', 0.01, () => b.at?.[1], (n) => { b.at![1] = clampFrac(n); }))
        : h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ตำแหน่งราก (px)'),
          num('x', 1, () => cur().root[0], (n) => { cur().root[0] = round(Math.max(-1000, Math.min(1000, n)), 1); }, 1),
          num('y', 1, () => cur().root[1], (n) => { cur().root[1] = round(Math.max(-1000, Math.min(1000, n)), 1); }, 1)),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'มุมท่าพัก (°)'),
        num('', 1, () => b.rot ?? 0, (n) => { const r = round(wrapDeg(n), 1); if (r) b.rot = r; else delete b.rot; }, 1)),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ลำดับวาด'),
        orderIdx < 0 ? 'ไม่วาด' : `${orderIdx + 1} / ${v.order.length}`,
        h('button', { title: 'ไปข้างหลัง (วาดก่อน)', disabled: orderIdx <= 0, onclick: () => { moveOrder(-1); refreshPanel(); } }, '▼ ไปหลัง'),
        h('button', { title: 'มาข้างหน้า (วาดทีหลัง)', disabled: orderIdx < 0 || orderIdx >= v.order.length - 1, onclick: () => { moveOrder(1); refreshPanel(); } }, '▲ มาหน้า')),
    );
    refreshStatus();
  };

  // ---- loading / saving
  const load = async () => {
    const r = await api<DraftRes>('GET', '/admin/rigs/sword/draft');
    views = clone(r.views);
    source = r.source;
    baseRev = r.baseRev;
    publishedRev = r.publishedRev;
    savedText = JSON.stringify(views);
    undo.length = 0;
    redo.length = 0;
    if (r.draft?.broken) say('ร่างที่บันทึกไว้ใช้กับ rig.json ปัจจุบันไม่ได้ (กระดูกในไฟล์เปลี่ยน) จึงเปิดฉบับเผยแพร่/ไฟล์แทน', true);
    refreshPanel();
    void loadRevs();
  };
  const localCheck = (): string | null => {
    const r = checkRigViews(views, base);
    return 'error' in r ? r.error : null;
  };
  const saveDraft = async (): Promise<boolean> => {
    const err = localCheck();
    if (err) {
      say(`บันทึกไม่ได้: ${err}`, true);
      return false;
    }
    try {
      await api('PUT', '/admin/rigs/sword/draft', { views, baseRev });
      savedText = JSON.stringify(views);
      source = 'draft';
      say('บันทึกร่างแล้ว (ยังไม่อยู่ในเกม จนกว่าจะกดเผยแพร่)');
      refreshStatus();
      return true;
    } catch (e) {
      say(`บันทึกไม่สำเร็จ: ${(e as Error).message}`, true);
      return false;
    }
  };
  const publish = async () => {
    if (!confirm('เผยแพร่กระดูกชุดนี้ให้ทุกคนที่เปิดนักดาบกระดาษ? (เห็นตอนเข้าเกมครั้งถัดไป)')) return;
    if ((dirty() || source !== 'draft') && !(await saveDraft())) return;
    try {
      const r = await api<{ rev: number }>('POST', '/admin/rigs/sword/publish', {});
      await load();
      say(`เผยแพร่แล้ว rev ${r.rev}`);
    } catch (e) {
      say(`เผยแพร่ไม่สำเร็จ: ${(e as Error).message}`, true);
    }
  };
  const dropDraft = async () => {
    if (!confirm('ทิ้งร่างและการแก้ทั้งหมดที่ยังไม่เผยแพร่? กลับไปเริ่มจากฉบับที่อยู่ในเกม')) return;
    try {
      await api('DELETE', '/admin/rigs/sword/draft');
      await load();
      say('ทิ้งร่างแล้ว');
    } catch (e) {
      say(`ทิ้งร่างไม่สำเร็จ: ${(e as Error).message}`, true);
    }
  };
  const exportJson = () => {
    const err = localCheck();
    if (err) {
      say(`ส่งออกไม่ได้: ${err}`, true);
      return;
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([rigFileText(withViews(base, views))], { type: 'application/json' })), download: 'rig.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`ส่งออกแล้ว: วางทับ public/assets/sprites/${RIG_DIR}/rig.json ใน repo (ท่าทางเป็นของไฟล์เดิม)`);
  };
  const fileIn = h('input', {
    type: 'file', accept: '.json,application/json', style: 'display:none',
    onchange: async () => {
      const f = fileIn.files?.[0];
      fileIn.value = '';
      if (!f) return;
      try {
        const x = JSON.parse(await f.text()) as { views?: unknown };
        const r = checkRigViews(x.views ?? x, base);
        if ('error' in r) throw new Error(r.error);
        replaceViews(r.views);
        refreshPanel();
        say('นำเข้าแล้ว (เฉพาะกระดูก ท่าทางยังเป็นของไฟล์ในเกม) กดบันทึกร่างเพื่อเก็บ');
      } catch (e) {
        say(`นำเข้าไม่ได้: ${(e as Error).message}`, true);
      }
    },
  });
  const loadBundled = () => {
    replaceViews(base.views);
    refreshPanel();
    say('โหลดกระดูกจากไฟล์ที่มากับเกมแล้ว (ยังไม่บันทึก กดย้อนได้)');
  };

  // ---- revisions
  const revBox = h('div', { class: 'revs' }, h('div', { class: 'note' }, 'ยังไม่เคยเผยแพร่'));
  const loadRevs = async () => {
    try {
      const r = await api<{ revisions: RevRow[] }>('GET', '/admin/rigs/sword/revisions');
      if (!r.revisions.length) {
        revBox.replaceChildren(h('div', { class: 'note' }, 'ยังไม่เคยเผยแพร่ (เกมใช้ไฟล์ rig.json)'));
        return;
      }
      revBox.replaceChildren(...r.revisions.map((x) => h('div', {},
        h('b', {}, `rev ${x.rev}`), x.rev === publishedRev ? ' (ในเกม)' : '',
        h('span', { class: 'note' }, `${x.author} · ${new Date(x.updatedAt).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${x.note ? ` · ${x.note}` : ''}`),
        h('button', { onclick: () => void openRev(x.rev) }, 'โหลดมาแก้'),
        mayRollback && x.rev !== publishedRev ? h('button', { class: 'warn', onclick: () => void rollback(x.rev) }, 'ย้อนไปใช้') : null,
      )));
    } catch (e) {
      revBox.replaceChildren(h('div', { class: 'err' }, (e as Error).message));
    }
  };
  const openRev = async (rev: number) => {
    try {
      const r = await api<{ views: RigViews | null }>('GET', `/admin/rigs/sword/revisions/${rev}`);
      if (!r.views) throw new Error('revision นี้ใช้กับ rig.json ปัจจุบันไม่ได้แล้ว');
      replaceViews(r.views);
      refreshPanel();
      say(`โหลด rev ${rev} มาแก้แล้ว (ยังไม่บันทึก)`);
    } catch (e) {
      say((e as Error).message, true);
    }
  };
  const rollback = async (rev: number) => {
    if (!confirm(`ย้อนเกมไปใช้กระดูก rev ${rev}? (เผยแพร่เป็น revision ใหม่ทันที)`)) return;
    try {
      const r = await api<{ rev: number }>('POST', '/admin/rigs/sword/rollback', { rev });
      if (!dirty()) await load();
      else {
        publishedRev = r.rev;
        void loadRevs();
        refreshStatus();
      }
      say(`ย้อนแล้ว: เกมใช้ rev ${rev} (เป็น rev ${r.rev})`);
    } catch (e) {
      say(`ย้อนไม่สำเร็จ: ${(e as Error).message}`, true);
    }
  };

  side.append(
    h('h1', {}, 'แก้กระดูก · นักดาบกระดาษ'),
    h('div', { class: 'note' }, 'คลิกชิ้นบนภาพหรือในรายการเพื่อเลือก · ลากชิ้น = ย้ายจุดต่อบนชิ้นแม่ (ชิ้นขยับตาม) · ลากวงกลมเหลือง = ย้ายจุดหมุน ภาพอยู่ที่เดิม (กด Alt ค้าง = ภาพเลื่อนตามจุดหมุน) · ลากจุดฟ้าปลายก้าน = หมุนท่าพัก (Shift = ทีละ 15°) · ล้อเมาส์ = ซูม · ลากที่ว่าง/คลิกขวาลาก = เลื่อนมุมมอง · Ctrl+Z / Ctrl+Y'),
    statusEl,
    h('div', { class: 'rr' }, undoBtn, redoBtn),
    h('div', { class: 'rr' },
      h('button', { class: 'main', onclick: () => void saveDraft() }, '💾 บันทึกร่าง'),
      h('button', { class: 'main', onclick: () => void publish() }, '🚀 เผยแพร่'),
      h('button', { class: 'warn', onclick: () => void dropDraft() }, 'ทิ้งร่าง')),
    msgEl,
    h('h2', {}, 'มุมและชุด'),
    h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'มุม'), sel(['front', 'back'] as RigViewName[], (v) => VIEW_NAME[v], () => st.view, (v) => { st.view = v; refreshPanel(); })),
    h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เกราะ'), sel(RIG_ARMORS, (v) => RIG_ARMOR_NAME[v], () => st.armor, (v) => { st.armor = v; })),
    h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ดาบ'), sel(RIG_WEAPONS, (v) => RIG_WEAPON_NAME[v], () => st.weapon, (v) => { st.weapon = v; })),
    h('h2', {}, 'กระดูก'),
    boneList,
    fieldsBox,
    h('h2', {}, 'ดูท่าทับโครงที่แก้'),
    h('div', { class: 'rr' }, animSel, playBtn),
    h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เวลาในท่า'), timeIn),
    h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ความเร็ว'), h('input', {
      type: 'range', min: '0.1', max: '1.5', step: '0.05', value: '1', style: 'flex:1',
      oninput: (e: Event) => { st.speed = Number((e.target as HTMLInputElement).value); },
    })),
    h('h2', {}, 'การแสดงผล'),
    check('แสดงเส้นกระดูกและข้อต่อ', () => st.bones, (v) => { st.bones = v; }),
    check('แสดงกรอบชิ้นภาพ', () => st.frames, (v) => { st.frames = v; }),
    check('ซ้อนโครงจากไฟล์ในเกมแบบจาง (เทียบของเดิม)', () => st.ghost, (v) => { st.ghost = v; }),
    h('h2', {}, 'ไฟล์'),
    h('div', { class: 'rr' },
      h('button', { onclick: exportJson }, '⬇ ส่งออก rig.json'),
      h('button', { onclick: () => fileIn.click() }, '⬆ นำเข้า JSON'),
      h('button', { onclick: loadBundled }, 'โหลดไฟล์ที่มากับเกม'), fileIn),
    h('div', { class: 'note' }, 'ส่งออก = ไฟล์ rig.json ทั้งไฟล์ (กระดูกที่แก้ + ท่าทางของไฟล์เดิม) ไว้ใส่ repo'),
    h('h2', {}, 'ฉบับที่เผยแพร่ (เก็บ 20 ฉบับล่าสุด)'),
    revBox,
    ...(mayRollback ? [] : [h('div', { class: 'note' }, 'ย้อนฉบับเก่าได้เฉพาะ owner (สิทธิ์ "ย้อนกระดูกกลับ revision เก่า")')]),
  );
  syncAnim();

  // ------------------------------------------------------------------ drawing
  let cw = 1;
  let ch = 1;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    cw = Math.max(1, stage.clientWidth);
    ch = Math.max(1, stage.clientHeight);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  resize();
  const toScreen = (x: number, y: number): Vec => [cw / 2 + (x - st.camX) * st.zoom, ch / 2 - (y - st.camY) * st.zoom];
  const toRig = (sx: number, sy: number): Vec => [(sx - cw / 2) / st.zoom + st.camX, -(sy - ch / 2) / st.zoom + st.camY];
  const fit = () => {
    st.zoom = Math.max(0.3, Math.min(6, (ch * 0.8) / 420));
    st.camX = 0;
    st.camY = 190;
  };
  const zoomBy = (k: number, at?: Vec) => {
    const [sx, sy] = at ?? [cw / 2, ch / 2];
    const before = toRig(sx, sy);
    st.zoom = Math.max(0.2, Math.min(12, st.zoom * k));
    const after = toRig(sx, sy);
    st.camX += before[0] - after[0];
    st.camY += before[1] - after[1];
  };
  fit();

  /** The shown pose (animation at its time, or none) of a view's bones. */
  const poseNow = () => {
    const a = st.anim ? base.anims[st.anim] : undefined;
    return a ? samplePose(a, st.u) : { pose: {}, move: [0, 0] as Vec };
  };
  const solve = (v: RigViewDef, vn: RigViewName) => {
    const p = poseNow();
    try {
      return solveView(v, sizesOf(vn), p.pose, p.move);
    } catch {
      return new Map<string, BonePose>();
    }
  };

  /** Picture fractions (0..1, y down) of a rig point on a bone's picture placed at `bp`. */
  const fracOn = (b: RigBoneDef, bp: BonePose, size: { w: number; h: number }, x: number, y: number): Vec => {
    const dx = x - bp.x;
    const dy = y - bp.y;
    const c = Math.cos(bp.rot * RAD);
    const s = Math.sin(bp.rot * RAD);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    return [b.pivot[0] + (size.w ? lx / size.w : 0), b.pivot[1] - (size.h ? ly / size.h : 0)];
  };

  const drawView = (v: RigViewDef, vn: RigViewName, alpha: number) => {
    const solved = solve(v, vn);
    const sizes = sizesOf(vn);
    ctx.globalAlpha = alpha;
    for (const id of v.order) {
      const b = v.bones.find((x) => x.id === id);
      const part = b && partOf(b);
      const bp = solved.get(id);
      if (!b || !part || !bp) continue;
      const p = picOf(vn, part);
      const size = sizes(part);
      if (!p || !size) continue;
      const [cx, cy] = partCenter(b, bp, size);
      const [sx, sy] = toScreen(cx, cy);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-bp.rot * RAD);
      ctx.scale(st.zoom, st.zoom);
      ctx.drawImage(p.img, -size.w / 2, -size.h / 2, size.w, size.h);
      if (st.frames && alpha === 1) {
        ctx.lineWidth = 1 / st.zoom;
        ctx.strokeStyle = id === st.bone ? '#ffd257' : 'rgba(255,255,255,.35)';
        ctx.strokeRect(-size.w / 2, -size.h / 2, size.w, size.h);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    return solved;
  };

  /** The rotation handle of the selected bone: from the pivot toward the picture's centre (or down). */
  const rotHandle = (b: RigBoneDef, bp: BonePose): Vec => {
    const size = sizesOf(st.view)(partOf(b) ?? '') ?? { w: 0, h: 0 };
    let dx = (0.5 - b.pivot[0]) * size.w;
    let dy = -(0.5 - b.pivot[1]) * size.h;
    const len = Math.hypot(dx, dy);
    if (len < 1) {
      dx = 0;
      dy = -1;
    } else {
      dx /= len;
      dy /= len;
    }
    const c = Math.cos(bp.rot * RAD);
    const s = Math.sin(bp.rot * RAD);
    const L = 46 / st.zoom;
    return [bp.x + (dx * c - dy * s) * L, bp.y + (dx * s + dy * c) * L];
  };

  let lastSolved = new Map<string, BonePose>();
  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2b3a2a';
    ctx.fillRect(0, 0, cw, ch);
    // ground line and the origin
    const [, gy] = toScreen(0, 0);
    const [ox] = toScreen(0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(cw, gy);
    ctx.moveTo(ox, gy - 8);
    ctx.lineTo(ox, gy + 8);
    ctx.stroke();

    if (st.ghost) drawView(base.views[st.view], st.view, 0.3);
    const v = cur();
    lastSolved = drawView(v, st.view, 1);

    if (st.bones) {
      ctx.lineWidth = 2;
      for (const b of v.bones) {
        const bp = lastSolved.get(b.id);
        const pp = b.parent ? lastSolved.get(b.parent) : undefined;
        if (!bp) continue;
        const [x, y] = toScreen(bp.x, bp.y);
        if (pp) {
          const [px, py] = toScreen(pp.x, pp.y);
          ctx.strokeStyle = b.id === st.bone ? '#ffd257' : 'rgba(120,200,255,.75)';
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        ctx.fillStyle = b.id === st.bone ? '#ffd257' : 'rgba(120,200,255,.9)';
        ctx.beginPath();
        ctx.arc(x, y, b.id === st.bone ? 3 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const b = boneOf(st.bone);
    const bp = b && lastSolved.get(b.id);
    if (b && bp) {
      // pivot handle
      const [x, y] = toScreen(bp.x, bp.y);
      ctx.strokeStyle = '#ffd257';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
      // rotation handle
      const [rx, ry] = toScreen(...rotHandle(b, bp));
      ctx.strokeStyle = '#7fd0ff';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(rx, ry);
      ctx.stroke();
      ctx.fillStyle = '#7fd0ff';
      ctx.beginPath();
      ctx.arc(rx, ry, 6, 0, Math.PI * 2);
      ctx.fill();
      // Where the handles are (canvas px), for checking the page from a script.
      canvas.dataset.handles = `${Math.round(x)},${Math.round(y)},${Math.round(rx)},${Math.round(ry)}`;
    }
    hud.textContent = `${VIEW_NAME[st.view]} · ${b ? boneLabel(b.id) : ''} · ซูม ×${round(st.zoom, 2)}${st.anim ? ` · ท่า ${st.anim} ${Math.round(st.u * 100)}%` : ''}`;
  };

  // ------------------------------------------------------------------ mouse
  type Drag =
    | { kind: 'pan'; sx: number; sy: number; camX: number; camY: number }
    | { kind: 'pivot' | 'body' | 'rot'; before: string; b: RigBoneDef; bp: BonePose; size: { w: number; h: number }; parent?: { b: RigBoneDef; bp: BonePose; size: { w: number; h: number } }; start: Vec; pivot0: Vec; at0?: Vec; root0: Vec; rot0: number };
  let drag: Drag | null = null;
  const local = (e: PointerEvent | WheelEvent): Vec => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** The topmost painted piece under a rig point. */
  const pickAt = (x: number, y: number): string | undefined => {
    const v = cur();
    for (let i = v.order.length - 1; i >= 0; i--) {
      const b = v.bones.find((z) => z.id === v.order[i]);
      const part = b && partOf(b);
      const bp = b && lastSolved.get(b.id);
      if (!b || !part || !bp) continue;
      const p = picOf(st.view, part);
      if (!p) continue;
      const size = { w: p.img.naturalWidth, h: p.img.naturalHeight };
      const [fx, fy] = fracOn(b, bp, size, x, y);
      if (fx >= 0 && fx < 1 && fy >= 0 && fy < 1 && alphaAt(p, fx, fy) > 40) return b.id;
    }
    return undefined;
  };
  const startEdit = (kind: 'pivot' | 'body' | 'rot', b: RigBoneDef, at: Vec): Drag | null => {
    const bp = lastSolved.get(b.id);
    if (!bp) return null;
    const sizes = sizesOf(st.view);
    const size = sizes(partOf(b) ?? '') ?? { w: 0, h: 0 };
    const pb = b.parent ? boneOf(b.parent) : undefined;
    const pbp = pb && lastSolved.get(pb.id);
    st.playing = false;
    syncAnim();
    return {
      kind, before: snap(), b, bp, size, start: at,
      parent: pb && pbp ? { b: pb, bp: pbp, size: sizes(partOf(pb) ?? '') ?? { w: 0, h: 0 } } : undefined,
      pivot0: [...b.pivot] as Vec, at0: b.at ? ([...b.at] as Vec) : undefined, root0: [...cur().root] as Vec, rot0: b.rot ?? 0,
    };
  };
  canvas.addEventListener('pointerdown', (e) => {
    const [sx, sy] = local(e);
    const at = toRig(sx, sy);
    canvas.setPointerCapture(e.pointerId);
    if (e.button !== 0) {
      drag = { kind: 'pan', sx, sy, camX: st.camX, camY: st.camY };
      return;
    }
    const b = boneOf(st.bone);
    const bp = b && lastSolved.get(b.id);
    if (b && bp) {
      const [px, py] = toScreen(bp.x, bp.y);
      const [rx, ry] = toScreen(...rotHandle(b, bp));
      if (Math.hypot(sx - rx, sy - ry) <= 9) {
        drag = startEdit('rot', b, at);
        return;
      }
      if (Math.hypot(sx - px, sy - py) <= 10) {
        drag = startEdit('pivot', b, at);
        return;
      }
    }
    const hit = pickAt(at[0], at[1]);
    if (hit) {
      if (hit !== st.bone) {
        st.bone = hit;
        refreshPanel();
      }
      drag = startEdit('body', boneOf(hit)!, at);
      return;
    }
    drag = { kind: 'pan', sx, sy, camX: st.camX, camY: st.camY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [sx, sy] = local(e);
    if (drag.kind === 'pan') {
      st.camX = drag.camX - (sx - drag.sx) / st.zoom;
      st.camY = drag.camY + (sy - drag.sy) / st.zoom;
      return;
    }
    const d = drag;
    const [x, y] = toRig(sx, sy);
    const v = cur();
    const b = d.b;
    if (d.kind === 'rot') {
      const a0 = Math.atan2(d.start[1] - d.bp.y, d.start[0] - d.bp.x);
      const a1 = Math.atan2(y - d.bp.y, x - d.bp.x);
      let r = d.rot0 + (a1 - a0) / RAD;
      r = e.shiftKey ? Math.round(r / 15) * 15 : round(r, 1);
      r = wrapDeg(r);
      if (r) b.rot = r;
      else delete b.rot;
    } else if (d.kind === 'body') {
      // The joint (and the picture with it) moves by the drag; on the parent's picture for a child, the root for the root.
      const jx = d.bp.x + (x - d.start[0]);
      const jy = d.bp.y + (y - d.start[1]);
      if (d.parent && b.at) {
        const f = fracOn(d.parent.b, d.parent.bp, d.parent.size, jx, jy);
        b.at = [clampFrac(f[0]), clampFrac(f[1])];
      } else if (!b.parent) {
        v.root = [round(d.root0[0] + (x - d.start[0]), 1), round(d.root0[1] + (y - d.start[1]), 1)];
      }
    } else {
      // pivot: the point under the mouse on the bone's own picture (as it was when the drag began).
      const f = fracOn({ ...b, pivot: d.pivot0 }, d.bp, d.size, x, y);
      b.pivot = [clampFrac(f[0]), clampFrac(f[1])];
      if (!e.altKey) {
        // Keep the picture where it is: the joint moves to the same point.
        if (d.parent && b.at) {
          const g = fracOn(d.parent.b, d.parent.bp, d.parent.size, x, y);
          b.at = [clampFrac(g[0]), clampFrac(g[1])];
        } else if (!b.parent) {
          v.root = [round(d.root0[0] + (x - d.bp.x), 1), round(d.root0[1] + (y - d.bp.y), 1)];
        }
      } else if (d.at0) b.at = [...d.at0] as Vec;
      else if (!b.parent) v.root = [...d.root0] as Vec;
    }
    syncFields();
  });
  const endDrag = () => {
    if (drag && drag.kind !== 'pan') pushUndo(drag.before);
    drag = null;
    syncFields();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, local(e));
  }, { passive: false });

  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) doUndo();
    else if (k === 'y' || (k === 'z' && e.shiftKey)) doRedo();
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  const onLeave = (e: BeforeUnloadEvent) => {
    if (dirty()) e.preventDefault();
  };
  window.addEventListener('beforeunload', onLeave);

  // ------------------------------------------------------------------ loop
  let stopped = false;
  let last = performance.now();
  const frame = (now: number) => {
    if (stopped) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const a = st.anim ? base.anims[st.anim] : undefined;
    if (a && st.playing && !drag) {
      st.u += (dt * st.speed) / a.duration;
      if (st.u >= 1) st.u = a.loop ? st.u % 1 : 0;
      timeIn.value = String(st.u);
    }
    draw();
  };
  requestAnimationFrame(frame);

  try {
    await load();
  } catch (e) {
    say(`โหลดร่าง/ฉบับเผยแพร่ไม่สำเร็จ (แสดงไฟล์ในเกม): ${(e as Error).message}`, true);
    refreshPanel();
  }

  return () => {
    stopped = true;
    ro.disconnect();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onLeave);
  };
}
