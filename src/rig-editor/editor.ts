// The rig editor (docs/systems/rig-editor.md, docs/plans/RIG_EDITOR_PLAN.md): a program on the owner's own computer
// (`npm run rig-editor`, tools/rig-editor.config.ts), moved out of /admin on 2026-12-08. The papercraft rig's bones are
// dragged on screen instead of typed into rig.json. A 2D canvas draws the pieces with the game's own maths (solveView /
// partCenter / samplePose), so what is seen here is what the game draws. 💾 writes rig.json straight into the repo
// through the local file API (the game gets it by a PR). Two modes: "กระดูก" moves the bones (views), "ท่าทาง" edits
// the keys of rig.json's animations on a timeline (dope sheet / value graph), with two-bone IK (src/shared/rig/rigIk.ts)
// written as plain angle keys so the game still plays FK.
import { h } from './dom';
import { imgUrl } from '../client/img';
import { rigPartPath, RIG_DIR } from '../client/rig/rigLook';
import { RIG_ARMOR_NAME, RIG_ARMORS, RIG_WEAPON_NAME, RIG_WEAPONS, type RigArmor, type RigWeapon } from '../shared/rigLookTuning';
import { angleDelta, parseRig, partCenter, partOf, sampleKeys, samplePose, solveView, type BonePose, type Ease, type MoveKey, type Pose, type RigAnim, type RigBoneDef, type RigDef, type RigViewDef, type RigViewName, type RotKey, type Vec } from '../shared/rig/rigMath';
import { checkRigAnims, checkRigViews, rigFileText, rigParts, sameAnim, withViews, RIG_DUR_MAX, RIG_DUR_MIN, RIG_FRAC_MAX, RIG_FRAC_MIN, RIG_KEY_ROT_MAX, RIG_MOVE_MAX, type RigViews } from '../shared/rig/rigEdit';
import { solveTwoBone } from '../shared/rig/rigIk';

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
.rige { display: flex; flex-direction: column; height: 100vh; background: #10131a; color: #e8e4d8; font: 13px/1.4 system-ui, sans-serif; overflow: hidden; }
.rige .rtop { display: flex; gap: 5px; align-items: center; flex-wrap: wrap; padding: 5px 8px; border-bottom: 1px solid #3a4152; background: #1a1f2b; }
.rige .rstatline { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 2px 8px; border-bottom: 1px solid #262c3a; min-height: 20px; }
.rige .rmid { flex: 1; display: grid; grid-template-columns: 230px minmax(0, 1fr) 300px; min-height: 0; }
.rige .rleft, .rige .rright { overflow: auto; padding: 8px; box-sizing: border-box; }
.rige .rleft { border-right: 1px solid #3a4152; }
.rige .rright { border-left: 1px solid #3a4152; }
.rige .rstage { position: relative; overflow: hidden; background: #2b3a2a; touch-action: none; min-height: 160px; }
.rige .rstage canvas { display: block; width: 100%; height: 100%; cursor: default; }
.rige .rtl { border-top: 1px solid #3a4152; background: #151a24; }
.rige .rtlbar { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; padding: 4px 6px; border-bottom: 1px solid #262c3a; }
.rige .sep { width: 1px; height: 18px; background: #3a4152; margin: 0 3px; }
.rige .rtlscroll { height: 190px; overflow: auto; }
.rige .rtl canvas { display: block; width: 100%; touch-action: none; }
.rige .rtlbar select { width: auto; }
.rige .rtlbar label.rr { margin: 0 4px; }
.rige button.on { background: #6a5a28; border-color: #f2d58a; }
.rige .kbox { border: 1px solid #3a4152; border-radius: 4px; padding: 4px 6px; margin: 4px 0; background: #161b26; }
.rige h1 { font-size: 14px; margin: 0 8px 0 0; }
.rige h2 { font-size: 12px; margin: 10px 0 4px; color: #f2d58a; }
.rige .rr { display: flex; align-items: center; gap: 6px; margin: 4px 0; flex-wrap: wrap; }
.rige .rr > .lbl { min-width: 92px; color: #cfd6e6; }
.rige select, .rige input[type=number], .rige input[type=text] { background: #1d2230; color: inherit; border: 1px solid #3a4152; border-radius: 3px; padding: 2px 4px; font: inherit; }
.rige input[type=number] { width: 72px; }
.rige button { background: #2a3245; color: inherit; border: 1px solid #4a5570; border-radius: 3px; padding: 3px 8px; cursor: pointer; font: inherit; min-height: 0; box-shadow: none; width: auto; }
.rige select, .rige input { font-size: 13px; }
.rige label.rr { cursor: pointer; }
.rige button:disabled { opacity: .45; cursor: default; }
.rige button.warn { background: #5a3530; border-color: #a0605a; }
.rige .note { color: #9aa3b8; font-size: 11px; }
.rige .rstatus { font-size: 12px; color: #cfd6e6; }
.rige .rstatus.dirty { color: #f2d58a; }
.rige .err { color: #ff9a8a; font-size: 12px; white-space: pre-wrap; }
.rige .ok { color: #9be39b; font-size: 12px; }
.rige .tree div.node, .rige .layers div.node { display: flex; align-items: center; gap: 4px; padding: 1px 4px; border-radius: 3px; cursor: pointer; white-space: nowrap; }
.rige .tree div.node.on, .rige .layers div.node.on { background: #6a5a28; }
.rige .tree .nm, .rige .layers .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.rige .tree .tw { width: 14px; display: inline-block; text-align: center; color: #9aa3b8; }
.rige .tree button, .rige .layers button { background: none; border: 0; padding: 0 2px; opacity: .85; }
.rige .tree button.off { opacity: .3; }
.rige .layers div.node.over { outline: 1px dashed #f2d58a; }
.rige .menu { position: relative; }
.rige .menu > .pop { position: absolute; left: 0; top: calc(100% + 2px); z-index: 30; background: #1d2230; border: 1px solid #4a5570; border-radius: 4px; padding: 6px; min-width: 230px; display: none; }
.rige .menu.open > .pop { display: block; }
.rige .menu .pop > button { display: block; width: 100%; text-align: left; margin: 2px 0; }
.rige .rhud { position: absolute; left: 8px; bottom: 8px; font-size: 11px; color: #e8e4d8; background: rgba(0,0,0,.5); padding: 3px 6px; border-radius: 3px; pointer-events: none; }
.rige .rkeys { position: absolute; inset: 0; z-index: 50; background: rgba(0,0,0,.6); display: none; align-items: center; justify-content: center; }
.rige .rkeys.open { display: flex; }
.rige .rkeys > div { background: #1d2230; border: 1px solid #4a5570; border-radius: 6px; padding: 14px 18px; max-height: 90vh; overflow: auto; max-width: 560px; }
.rige .rkeys td { padding: 2px 10px 2px 0; vertical-align: top; }
`;

/** One picture, with its pixels kept for clicking only on the painted part. */
interface Pic { img: HTMLImageElement; ok: boolean; alpha?: Uint8ClampedArray }

/** Where the editor reads and writes its files (the local file API of tools/rig-editor.config.ts). */
export interface RigFiles {
  /** The rig.json text as it is on disk now. */
  load(): Promise<string>;
  /** Writes the rig.json text to disk. */
  save(text: string): Promise<void>;
}

/** How the bone names are shown on the picture. */
type Labels = 'off' | 'sel' | 'all';
const LABEL_NAME: Record<Labels, string> = { off: 'ไม่แสดง', sel: 'เฉพาะที่เลือก', all: 'ทุกกระดูก' };
/** The bone overlay's colours (orange bones with joint rings, as in the owner's reference reel). */
const BONE_COL = 'rgba(255,150,40,.9)';
const BONE_SEL = '#ffd257';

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
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------------- animation keys (timeline)
/** The body's move track in the timeline (the bones' tracks are their ids). */
const ROOT_TRACK = '#root';
const T_EPS = 0.0005;
const EASE_NAME: Record<Ease, string> = { smooth: 'นุ่ม (ค่าเริ่ม)', linear: 'เส้นตรง', in: 'ค่อย ๆ เร่ง', out: 'ค่อย ๆ ผ่อน' };
type AnyKey = RotKey | MoveKey;
const keysOf = (a: RigAnim, track: string): AnyKey[] | undefined => (track === ROOT_TRACK ? a.root : a.tracks[track]);
/** A key's time, kept to 3 decimals so exports give clean diffs. */
const tKey = (u: number) => round(clamp(u, 0, 1), 3);
const keyAt = <K extends AnyKey>(keys: K[] | undefined, u: number): K | undefined => keys?.find((k) => Math.abs(k.t - u) < T_EPS);
/** A bone's extra angle in an animation at `u` (0 without keys). */
const rotAt = (a: RigAnim, bone: string, u: number) => {
  const ks = a.tracks[bone];
  return ks?.length ? sampleKeys(ks, u, a.loop, (k) => k.r) : 0;
};
const moveAt = (a: RigAnim, u: number): Vec => samplePose(a, u).move;
/** Sets (or adds) a bone's angle key at `u`. */
const putRot = (a: RigAnim, bone: string, u: number, r: number): RotKey => {
  const ks = (a.tracks[bone] ??= []);
  const t = tKey(u);
  const v = round(clamp(r, -RIG_KEY_ROT_MAX, RIG_KEY_ROT_MAX), 1);
  const k = keyAt(ks, t);
  if (k) {
    k.r = v;
    return k;
  }
  const nk: RotKey = { t, r: v };
  ks.push(nk);
  ks.sort((x, y) => x.t - y.t);
  return nk;
};
/** Sets (or adds) the body's move key at `u`. */
const putMove = (a: RigAnim, u: number, x: number, y: number): MoveKey => {
  const ks = (a.root ??= []);
  const t = tKey(u);
  const vx = round(clamp(x, -RIG_MOVE_MAX, RIG_MOVE_MAX), 1);
  const vy = round(clamp(y, -RIG_MOVE_MAX, RIG_MOVE_MAX), 1);
  const k = keyAt(ks, t);
  if (k) {
    k.x = vx;
    k.y = vy;
    return k;
  }
  const nk: MoveKey = { t, x: vx, y: vy };
  ks.push(nk);
  ks.sort((p, q) => p.t - q.t);
  return nk;
};
/** Removes tracks left without keys. */
const dropEmpty = (a: RigAnim) => {
  for (const [id, ks] of Object.entries(a.tracks)) if (!ks.length) delete a.tracks[id];
  if (a.root && !a.root.length) delete a.root;
};
/** Every time that has a key in some track, in order. */
const keyTimes = (a: RigAnim): number[] => {
  const ts = new Set<number>();
  for (const ks of Object.values(a.tracks)) for (const k of ks) ts.add(k.t);
  for (const k of a.root ?? []) ts.add(k.t);
  return [...ts].sort((x, y) => x - y);
};

export async function mountRigEditor(root: HTMLElement, files: RigFiles): Promise<() => void> {
  if (!document.getElementById('rige-css')) document.head.append(h('style', { id: 'rige-css' }, CSS));
  /** rig.json as it is on disk (after the last save): what ● and "ซ้อนโครงจากไฟล์" compare with. */
  let base: RigDef = parseRig(JSON.parse(await files.load()));
  const parts = [...rigParts(base)].sort();

  // ------------------------------------------------------------------ state
  let views: RigViews = clone(base.views);
  /** Every animation as being edited. */
  let anims: Record<string, RigAnim> = clone(base.anims);
  const snap = () => JSON.stringify({ views, anims });
  let savedText = snap();
  const undo: string[] = [];
  const redo: string[] = [];
  const st = {
    view: 'front' as RigViewName, bone: 'torso', armor: 'dark' as RigArmor, weapon: 'katana' as RigWeapon,
    anim: '', playing: false, u: 0, speed: 1,
    zoom: 1.4, camX: 0, camY: 180,
    bones: true, frames: false, ghost: false, keepPic: true,
    labels: 'sel' as Labels,
    /** Animation mode: dragging a hand / foot bends the limb (two-bone IK) instead of turning that one bone. */
    ik: true,
    /** What a drag on a piece does: bones mode 'move' = joint, 'rotate' = rest angle; animation mode 'rotate' = turn the bone, 'move' = move the body. */
    tool: 'move' as 'pan' | 'rotate' | 'move',
    /** Playback starts again at the end (else stops there). */
    loop: true,
    /** 'bones' = move the bones (views), 'anim' = keys of an animation (timeline). */
    mode: 'bones' as 'bones' | 'anim',
    /** The timeline row being worked on: a bone id, or ROOT_TRACK (the body's move). */
    track: 'torso',
    onion: false, graph: false,
    /** Play only this part of the animation, again and again (fractions); null = all of it. */
    range: null as [number, number] | null,
  };
  /** Editor-only: pieces hidden / locked in this window (never written to the file). */
  const hidden = new Set<string>();
  const locked = new Set<string>();
  const collapsed = new Set<string>();
  /** Keys picked on the timeline (objects inside `anims`; cleared whenever `anims` is replaced). */
  let selKeys: { track: string; k: AnyKey }[] = [];
  /** A whole pose copied at one time, to paste at another time or into another animation. */
  let clip: { pose: Pose; move: Vec; root: boolean } | null = null;
  const curAnim = (): RigAnim | undefined => (st.anim ? anims[st.anim] : undefined);
  const editedAnims = () => Object.keys(anims).filter((n) => base.anims[n] && !sameAnim(anims[n], base.anims[n]));
  const cur = () => views[st.view];
  const boneOf = (id: string) => cur().bones.find((b) => b.id === id);
  const dirty = () => snap() !== savedText;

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
  const topBar = h('div', { class: 'rtop' });
  const statLine = h('div', { class: 'rstatline' });
  const left = h('div', { class: 'rleft' });
  const right = h('div', { class: 'rright' });
  const stage = h('div', { class: 'rstage' });
  const canvas = h('canvas');
  const hud = h('div', { class: 'rhud' });
  stage.append(canvas, hud);
  const tlBar = h('div', { class: 'rtlbar' });
  const tlCanvas = h('canvas');
  const tlNote = h('div', { class: 'note', style: 'padding:8px' }, 'เลือกท่าด้านบนเพื่อดูคีย์ · กด "ทำท่า" เพื่อแก้');
  const tlScroll = h('div', { class: 'rtlscroll' }, tlNote, tlCanvas);
  const tl = h('div', { class: 'rtl' }, tlBar, tlScroll);
  const keysWin = h('div', { class: 'rkeys', onclick: (e: Event) => { if (e.target === keysWin) keysWin.classList.remove('open'); } });
  root.append(topBar, statLine, h('div', { class: 'rmid' }, left, stage, right), tl, keysWin);
  root.style.position = 'relative';
  const ctx = canvas.getContext('2d')!;

  // ------------------------------------------------------------------ undo
  const restore = (text: string) => {
    const x = JSON.parse(text) as { views: RigViews; anims: Record<string, RigAnim> };
    views = x.views;
    anims = x.anims;
    selKeys = [];
  };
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
    restore(prev);
    refreshPanel();
  };
  const doRedo = () => {
    const next = redo.pop();
    if (next === undefined) return;
    undo.push(snap());
    restore(next);
    refreshPanel();
  };
  /** Replaces everything being edited (load / import); can be undone. `a` = the animation overrides (none = the file's). */
  const replaceAll = (v: RigViews, a: Record<string, RigAnim> = {}) => edit(() => {
    views = clone(v);
    anims = { ...clone(base.anims), ...clone(a) };
    selKeys = [];
  });

  // ------------------------------------------------------------------ the panel
  const statusEl = h('div', { class: 'rstatus' });
  const msgEl = h('div');
  const say = (text: string, bad = false) => {
    msgEl.className = bad ? 'err' : 'ok';
    msgEl.textContent = text;
  };
  const refreshStatus = () => {
    statusEl.textContent = `กำลังแก้: public/assets/sprites/${RIG_DIR}/rig.json${dirty() ? ' · ● มีการแก้ที่ยังไม่บันทึกลงไฟล์' : ' · ตรงกับไฟล์'}`;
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

  const labelSel = sel(['off', 'sel', 'all'] as Labels[], (v) => LABEL_NAME[v], () => st.labels, (v) => { st.labels = v; });
  const helpEl = h('div', { class: 'note' });
  const propHead = h('h2');
  const toolBtns: ['pan' | 'rotate' | 'move', HTMLElement][] = ([
    ['pan', '✋', 'เลื่อนมุมมอง (V) · คลิกขวาลากก็ได้'],
    ['rotate', '↻', 'หมุนกระดูก (R)'],
    ['move', '✥', 'ย้าย (M): จัดโครง = ย้ายจุดต่อ · ทำท่า = เลื่อนตัวทั้งตัว'],
  ] as const).map(([t, icon, title]) => [t, h('button', { title, onclick: () => setTool(t) }, icon)]);
  const setTool = (t: 'pan' | 'rotate' | 'move') => {
    st.tool = t;
    for (const [x, btn] of toolBtns) btn.classList.toggle('on', st.tool === x);
  };
  const HELP = {
    bones: 'คลิกชิ้นบนภาพหรือในรายการเพื่อเลือก · ลากชิ้น = ย้ายจุดต่อบนชิ้นแม่ (ชิ้นขยับตาม) · ลากวงกลมเหลือง = ย้ายจุดหมุน ภาพอยู่ที่เดิม (กด Alt ค้าง = ภาพเลื่อนตามจุดหมุน) · ลากจุดฟ้าปลายก้าน = หมุนท่าพัก (Shift = ทีละ 15°) · ล้อเมาส์ = ซูม · ลากที่ว่าง/คลิกขวาลาก = เลื่อนมุมมอง · Ctrl+Z / Ctrl+Y',
    anim: 'เลื่อนเวลาบนไทม์ไลน์ แล้วลากชิ้นบนภาพ = หมุนกระดูกนั้น (ใส่/แก้คีย์ที่เวลานั้นเอง Shift = ทีละ 15°) · เปิด IK: ลากมือ/เท้า/ปลายโซ่ = งอแขนขาให้ถึงจุดที่ลาก (เขียนเป็นคีย์มุมของ 2 กระดูกเหนือมัน) กด Ctrl ค้าง = หมุนชิ้นเดียวแบบเดิม · ลากสะโพก = เลื่อนตัวทั้งตัว · ไทม์ไลน์: คลิกคีย์ = เลือก ลากคีย์ = เลื่อนเวลา ดับเบิลคลิกแถว = ใส่คีย์ Delete = ลบ · Ctrl+C / Ctrl+V = คัดลอก/วางท่าทั้งตัว · Ctrl+Z / Ctrl+Y',
  };
  const treeBox = h('div', { class: 'tree' });
  const layersBox = h('div', { class: 'layers' });
  const pickBone = (id: string) => { st.bone = id; if (st.track !== ROOT_TRACK) st.track = id; refreshPanel(); };
  const flag = (set: Set<string>, id: string, on: string, off: string, title: string) =>
    h('button', {
      title, class: set.has(id) ? '' : 'off',
      onclick: (e: Event) => { e.stopPropagation(); if (set.has(id)) set.delete(id); else set.add(id); refreshTree(); },
    }, set.has(id) ? on : off);
  /** The bone hierarchy (parent → children), collapsible, with hide / lock per piece. */
  const refreshTree = () => {
    const bones = cur().bones;
    const rows: HTMLElement[] = [];
    const walk = (b: RigBoneDef, depth: number) => {
      const kids = bones.filter((c) => c.parent === b.id);
      rows.push(h('div', {
        class: `node${b.id === st.bone ? ' on' : ''}`, style: `padding-left:${4 + depth * 12}px`, title: boneLabel(b.id),
        onclick: () => pickBone(b.id),
      },
      h('span', { class: 'tw', title: kids.length ? 'ย่อ/ขยาย' : '', onclick: (e: Event) => { if (!kids.length) return; e.stopPropagation(); if (collapsed.has(b.id)) collapsed.delete(b.id); else collapsed.add(b.id); refreshTree(); } }, kids.length ? (collapsed.has(b.id) ? '▸' : '▾') : '·'),
      h('span', { class: 'nm', style: hidden.has(b.id) ? 'opacity:.4' : '' }, BONE_NAME[b.id] ?? b.id),
      // The eye shows what is hidden: lit when hidden.
      flag(hidden, b.id, '🚫', '👁', 'ซ่อน/แสดงชิ้นนี้ (เฉพาะในหน้านี้)'),
      flag(locked, b.id, '🔒', '🔓', 'ล็อกไม่ให้ลากโดน (เฉพาะในหน้านี้)')));
      if (!collapsed.has(b.id)) for (const k of kids) walk(k, depth + 1);
    };
    for (const b of bones) if (!b.parent) walk(b, 0);
    treeBox.replaceChildren(...rows);
  };
  /** Draw order, front at the top; drag a row to move that piece (bone mode). */
  const refreshLayers = () => {
    const order = [...cur().order].reverse();
    const canDrag = st.mode === 'bones';
    layersBox.replaceChildren(...order.map((id) => {
      const row = h('div', { class: `node${id === st.bone ? ' on' : ''}`, draggable: canDrag, title: canDrag ? 'ลากขึ้น = มาข้างหน้า · ลากลง = ไปข้างหลัง' : 'เรียงลำดับได้ในโหมดจัดโครง', onclick: () => pickBone(id) },
        h('span', { class: 'tw' }, canDrag ? '≡' : '·'), h('span', { class: 'nm' }, BONE_NAME[id] ?? id));
      row.addEventListener('dragstart', (e) => { (e as DragEvent).dataTransfer?.setData('text/plain', id); });
      row.addEventListener('dragover', (e) => { if (canDrag) { e.preventDefault(); row.classList.add('over'); } });
      row.addEventListener('dragleave', () => row.classList.remove('over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = (e as DragEvent).dataTransfer?.getData('text/plain');
        if (!canDrag || !from || from === id || !cur().order.includes(from)) return;
        edit(() => {
          const o = [...cur().order].reverse().filter((x) => x !== from);
          o.splice(o.indexOf(id), 0, from);
          cur().order = o.reverse();
        });
        refreshPanel();
      });
      return row;
    }));
  };
  /** Switches between moving the bones and editing an animation's keys. */
  const setMode = (m: 'bones' | 'anim') => {
    st.mode = m;
    st.playing = false;
    selKeys = [];
    if (m === 'anim' && !st.anim) {
      st.anim = 'idle' in base.anims ? 'idle' : Object.keys(base.anims)[0];
      setU(0);
    }
    st.tool = m === 'anim' ? 'rotate' : 'move';
    tlResize();
    syncAnim();
    refreshPanel();
  };
  const modeBtns: ['bones' | 'anim', HTMLElement][] = [
    ['bones', h('button', { title: 'จัดโครง: ย้ายจุดหมุน จุดต่อ มุมท่าพัก ชิ้นภาพ ลำดับวาด', onclick: () => setMode('bones') }, '🦴 จัดโครง')],
    ['anim', h('button', { title: 'ทำท่า: ใส่และแก้คีย์บนไทม์ไลน์', onclick: () => setMode('anim') }, '🎞 ทำท่า')],
  ];
  const fieldsBox = h('div');
  const animSel = h('select', {
    onchange: (e: Event) => {
      st.anim = (e.target as HTMLSelectElement).value;
      st.u = 0;
      st.range = null;
      selKeys = [];
      if (!st.anim && st.mode === 'anim') setMode('bones');
      st.playing = !!st.anim && st.mode === 'bones';
      syncAnim();
      refreshPanel();
    },
  });
  /** The animation list, with ● on those that differ from the file. */
  const fillAnimSel = () => {
    const ed = new Set(editedAnims());
    animSel.replaceChildren(
      h('option', { value: '', selected: !st.anim }, st.mode === 'anim' ? '(กลับไปแก้กระดูก)' : 'ท่าพัก (ไม่ขยับ)'),
      ...Object.keys(base.anims).map((n) => h('option', { value: n, selected: st.anim === n }, `${ed.has(n) ? '● ' : ''}${ANIM_NAME[n] ?? n} (${n})`)));
  };
  const togglePlay = () => {
    if (st.anim && !st.playing && st.u >= 1) st.u = 0;
    if (st.anim) st.playing = !st.playing;
    syncAnim();
  };
  const tlPlay = h('button', { title: 'เล่น/หยุด (Space)', onclick: togglePlay });
  const loopBtn = h('button', { class: 'on', title: 'เล่นวนซ้ำ (ปิด = จบแล้วหยุด) · มีผลเฉพาะตอนดูในหน้านี้', onclick: () => { st.loop = !st.loop; loopBtn.classList.toggle('on', st.loop); } }, '🔁');
  const setU = (u: number) => {
    st.u = clamp(u, 0, 1);
    timeIn.value = String(st.u);
  };
  const timeIn = h('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0', style: 'flex:1', oninput: (e: Event) => { st.u = Number((e.target as HTMLInputElement).value); st.playing = false; syncAnim(); syncFields(); } });
  const speedSel = h('select', { title: 'ความเร็วตอนเล่น', onchange: (e: Event) => setSpeed(Number((e.target as HTMLSelectElement).value)) },
    ...[0.1, 0.25, 0.5, 1].map((v) => h('option', { value: String(v), selected: v === 1 }, `×${v}`)));
  const setSpeed = (v: number) => {
    st.speed = v;
    speedSel.value = [0.1, 0.25, 0.5, 1].includes(v) ? String(v) : '';
  };
  const syncAnim = () => {
    tlPlay.textContent = st.playing ? '⏸' : '▶';
    tlPlay.disabled = !st.anim;
    timeIn.disabled = !st.anim;
    tlNote.style.display = st.anim ? 'none' : '';
    tlCanvas.style.display = st.anim ? '' : 'none';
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

  /** A slider for one angle; one drag = one undo step. */
  const angleSlider = (get: () => number, set: (v: number) => void) => {
    const input = h('input', { type: 'range', min: '-180', max: '180', step: '1', style: 'flex:1', title: 'หมุนกระดูก' });
    let before: string | null = null;
    input.addEventListener('input', () => {
      before ??= snap();
      st.playing = false;
      syncAnim();
      set(Number(input.value));
      syncFields();
    });
    input.addEventListener('change', () => {
      if (before !== null) pushUndo(before);
      before = null;
      refreshPanel();
    });
    const show = () => { if (before === null) input.value = String(Math.round(wrapDeg(get()))); };
    fieldSync.push(show);
    show();
    return h('div', { class: 'rr' }, input);
  };

  const moveOrder = (d: -1 | 1) => edit(() => {
    const o = cur().order;
    const i = o.indexOf(st.bone);
    const j = i + d;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
  });

  // ---- animation mode: keys of the selected bone, the picked keys, copy / paste a pose
  const deleteKeys = () => {
    const a = curAnim();
    if (!a || !selKeys.length) return;
    edit(() => {
      for (const s of selKeys) {
        const ks = keysOf(a, s.track);
        const i = ks ? ks.indexOf(s.k) : -1;
        if (ks && i >= 0) ks.splice(i, 1);
      }
      dropEmpty(a);
      selKeys = [];
    });
    refreshPanel();
  };
  const copyPose = () => {
    const a = curAnim();
    if (!a) return;
    const pose: Pose = {};
    for (const b of cur().bones) pose[b.id] = round(rotAt(a, b.id, st.u), 1);
    clip = { pose, move: moveAt(a, st.u).map((n) => round(n, 1)) as Vec, root: !!a.root };
    say(`คัดลอกท่าทั้งตัวที่ ${Math.round(st.u * 100)}% ของ ${st.anim} แล้ว (วางที่เวลาอื่นหรือท่าอื่นได้)`);
    refreshPanel();
  };
  const pastePose = () => {
    const a = curAnim();
    const c = clip;
    if (!a || !c) return;
    edit(() => {
      // Bones without keys stay without (a 0° bone needs none), so a paste does not fill the timeline with empty tracks.
      for (const [bone, r] of Object.entries(c.pose)) if (a.tracks[bone] || Math.abs(r) > 0.05) putRot(a, bone, st.u, r);
      if (c.root || a.root || c.move[0] || c.move[1]) putMove(a, st.u, c.move[0], c.move[1]);
      selKeys = [];
    });
    refreshPanel();
    say(`วางท่าที่ ${Math.round(st.u * 100)}% แล้ว`);
  };
  /** Moves the playhead to the key before / after now. */
  const jumpKey = (d: -1 | 1) => {
    const a = curAnim();
    if (!a) return;
    const ts = keyTimes(a);
    const t = d < 0 ? [...ts].reverse().find((x) => x < st.u - T_EPS) : ts.find((x) => x > st.u + T_EPS);
    if (t === undefined) return;
    st.playing = false;
    setU(t);
    syncAnim();
    refreshPanel();
  };
  const rootBone = () => cur().bones.find((b) => !b.parent)!;
  const animFields = (a: RigAnim, b: RigBoneDef): (HTMLElement | null)[] => {
    const name = st.anim;
    const edited = !sameAnim(a, base.anims[name]);
    const isMove = st.track === ROOT_TRACK;
    const track = isMove ? ROOT_TRACK : b.id;
    const here = keyAt(keysOf(a, track), tKey(st.u));
    const count = keysOf(a, track)?.length ?? 0;
    const one = selKeys.length === 1 ? selKeys[0] : undefined;
    const easeOf = (k: AnyKey) => k.e ?? 'smooth';
    const sameEase = selKeys.length && selKeys.every((s) => easeOf(s.k) === easeOf(selKeys[0].k)) ? easeOf(selKeys[0].k) : '';
    const setKeyT = (k: AnyKey, trackId: string, pct: number) => {
      const t = tKey(pct / 100);
      const ks = keysOf(a, trackId);
      if (ks?.some((o) => o !== k && Math.abs(o.t - t) < T_EPS)) {
        say('กระดูกนี้มีคีย์ที่เวลานั้นอยู่แล้ว', true);
        return;
      }
      k.t = t;
      ks?.sort((x, y) => x.t - y.t);
      setU(t);
    };
    return [
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ท่า'), `${ANIM_NAME[name] ?? name} (${name})`,
        edited ? h('b', { style: 'color:#f2d58a' }, '● แก้แล้ว') : h('span', { class: 'note' }, 'เหมือนไฟล์')),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ความยาว (วิ)'),
        num('', 0.01, () => a.duration, (n) => { a.duration = round(clamp(n, RIG_DUR_MIN, RIG_DUR_MAX), 3); }, 3)),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'วน'), a.loop ? 'วนซ้ำ' : 'เล่นครั้งเดียว', h('span', { class: 'note' }, '(ล็อก: เกมกำหนดตามชนิดท่า)')),
      name.startsWith('attack') ? h('div', { class: 'note' }, 'ท่าฟัน: ในเกมความยาวจริงตามความเร็วโจมตี ความยาวตรงนี้ใช้ตอนเล่นดูในหน้านี้ (คีย์นับเป็น % ของท่า)') : null,
      edited ? h('div', { class: 'rr' }, h('button', {
        class: 'warn', onclick: () => {
          if (!confirm(`ทิ้งที่แก้ในท่า ${name} แล้วใช้ท่าจากไฟล์ในเกม? (กดย้อนได้)`)) return;
          edit(() => { anims[name] = clone(base.anims[name]); selKeys = []; });
          refreshPanel();
        },
      }, '↺ ใช้ท่านี้จากไฟล์')) : null,
      h('h2', {}, isMove ? 'เลื่อนตัวทั้งตัว ตอนนี้' : `${boneLabel(b.id)} ตอนนี้`),
      isMove
        ? h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เลื่อน (px)'),
          num('x', 1, () => moveAt(a, st.u)[0], (n) => { putMove(a, st.u, n, moveAt(a, st.u)[1]); }, 1),
          num('y', 1, () => moveAt(a, st.u)[1], (n) => { putMove(a, st.u, moveAt(a, st.u)[0], n); }, 1))
        : h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'มุมบนท่าพัก (°)'),
          num('', 1, () => rotAt(a, b.id, st.u), (n) => { putRot(a, b.id, st.u, n); }, 1)),
      isMove ? null : angleSlider(() => rotAt(a, b.id, st.u), (v) => { putRot(a, b.id, st.u, v); }),
      h('div', { class: 'rr' },
        h('button', {
          title: 'ใส่คีย์ที่เวลานี้ด้วยค่าตอนนี้ (ท่าไม่กระโดด)',
          onclick: () => {
            edit(() => {
              const k = isMove ? putMove(a, st.u, ...moveAt(a, st.u)) : putRot(a, b.id, st.u, rotAt(a, b.id, st.u));
              selKeys = [{ track, k }];
            });
            refreshPanel();
          },
        }, '◆ ใส่คีย์ตรงนี้'),
        h('button', {
          disabled: !here,
          onclick: () => {
            edit(() => {
              const ks = keysOf(a, track);
              if (ks && here) ks.splice(ks.indexOf(here), 1);
              dropEmpty(a);
              selKeys = selKeys.filter((s) => s.k !== here);
            });
            refreshPanel();
          },
        }, '◇ ลบคีย์ตรงนี้')),
      h('div', { class: 'note' }, `${here ? 'เวลานี้มีคีย์' : 'เวลานี้ไม่มีคีย์ (แก้ค่า/หมุนบนภาพ = ใส่คีย์ใหม่)'} · คีย์ของแถวนี้ ${count} อัน · คีย์ของกระดูกใช้ทั้งมุมหน้าและมุมหลัง`),
      h('h2', {}, `คีย์ที่เลือก (${selKeys.length})`),
      ...(one ? [h('div', { class: 'kbox' },
        h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'แถว'), one.track === ROOT_TRACK ? 'เลื่อนตัว (ราก)' : boneLabel(one.track)),
        h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เวลา (% ของท่า)'), num('', 1, () => one.k.t * 100, (n) => setKeyT(one.k, one.track, n), 1)),
        'r' in one.k
          ? h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'มุม (°)'), num('', 1, () => (one.k as RotKey).r, (n) => { (one.k as RotKey).r = round(clamp(n, -RIG_KEY_ROT_MAX, RIG_KEY_ROT_MAX), 1); }, 1))
          : h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เลื่อน (px)'),
            num('x', 1, () => (one.k as MoveKey).x, (n) => { (one.k as MoveKey).x = round(clamp(n, -RIG_MOVE_MAX, RIG_MOVE_MAX), 1); }, 1),
            num('y', 1, () => (one.k as MoveKey).y, (n) => { (one.k as MoveKey).y = round(clamp(n, -RIG_MOVE_MAX, RIG_MOVE_MAX), 1); }, 1)))] : []),
      selKeys.length
        ? h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ไปคีย์ถัดไปแบบ'),
          h('select', {
            onchange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value as Ease;
              edit(() => {
                for (const s of selKeys) {
                  if (v === 'smooth') delete s.k.e;
                  else s.k.e = v;
                }
              });
            },
          }, ...(sameEase ? [] : [h('option', { value: '', selected: true, disabled: true }, '(ต่างกัน)')]),
          ...(Object.keys(EASE_NAME) as Ease[]).map((v) => h('option', { value: v, selected: sameEase === v }, EASE_NAME[v]))))
        : h('div', { class: 'note' }, 'คลิกคีย์บนไทม์ไลน์เพื่อเลือก · Shift+คลิก = เลือกหลายอัน · ดับเบิลคลิกแถว = ใส่คีย์'),
      selKeys.length ? h('div', { class: 'rr' }, h('button', { class: 'warn', title: 'Delete', onclick: deleteKeys }, `🗑 ลบคีย์ที่เลือก (${selKeys.length})`)) : null,
      h('h2', {}, 'คัดลอกท่าทั้งตัว'),
      h('div', { class: 'rr' },
        h('button', { title: 'Ctrl+C', onclick: copyPose }, '⧉ คัดลอกท่าตอนนี้'),
        h('button', { title: 'Ctrl+V', disabled: !clip, onclick: pastePose }, '📋 วางที่เวลานี้')),
      h('div', { class: 'note' }, clip ? 'มีท่าที่คัดลอกไว้ วางที่เวลาอื่นหรือเปลี่ยนท่าแล้ววางได้' : 'คัดลอกมุมทุกกระดูก + การเลื่อนตัว ณ เวลานี้'),
    ];
  };

  const refreshPanel = () => {
    const v = cur();
    if (!boneOf(st.bone)) st.bone = v.bones[0].id;
    if (st.track !== ROOT_TRACK) st.track = st.bone;
    const b = boneOf(st.bone)!;
    refreshTree();
    refreshLayers();
    for (const [t, btn] of toolBtns) btn.classList.toggle('on', st.tool === t);
    propHead.textContent = `คุณสมบัติ · ${boneLabel(b.id)}`;
    fieldSync = [];
    fillAnimSel();
    for (const [m, btn] of modeBtns) btn.classList.toggle('on', st.mode === m);
    helpEl.textContent = HELP[st.mode];
    const a = st.mode === 'anim' ? curAnim() : undefined;
    if (a) {
      fieldsBox.replaceChildren(...animFields(a, b).filter((x): x is HTMLElement => !!x));
      refreshStatus();
      return;
    }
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
      angleSlider(() => b.rot ?? 0, (n) => { if (n) b.rot = n; else delete b.rot; }),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ลำดับวาด'),
        orderIdx < 0 ? 'ไม่วาด' : `${orderIdx + 1} / ${v.order.length}`,
        h('button', { title: 'ไปข้างหลัง (วาดก่อน)', disabled: orderIdx <= 0, onclick: () => { moveOrder(-1); refreshPanel(); } }, '▼ ไปหลัง'),
        h('button', { title: 'มาข้างหน้า (วาดทีหลัง)', disabled: orderIdx < 0 || orderIdx >= v.order.length - 1, onclick: () => { moveOrder(1); refreshPanel(); } }, '▲ มาหน้า')),
    );
    refreshStatus();
  };

  // ---- loading / saving (rig.json on disk, through the local file API)
  /** The rig with the edits, as rig.json would hold it. Bones must stay the file's set (adding bones comes later, plan E2). */
  const localCheck = (): string | null => {
    const r = checkRigViews(views, base);
    if ('error' in r) return r.error;
    const ra = checkRigAnims(anims, base);
    return 'error' in ra ? ra.error : null;
  };
  const fileText = () => rigFileText(withViews(base, views, anims));
  const saveFile = async (): Promise<boolean> => {
    const err = localCheck();
    if (err) {
      say(`บันทึกไม่ได้: ${err}`, true);
      return false;
    }
    try {
      const text = fileText();
      await files.save(text);
      base = parseRig(JSON.parse(text));
      savedText = snap();
      say(`บันทึกลง public/assets/sprites/${RIG_DIR}/rig.json แล้ว (เข้าเกมเมื่อ commit + PR) · ท่าที่เคยเผยแพร่จาก /admin ใน DB ยังทับไฟล์ในเกมจริง`);
      refreshPanel();
      return true;
    } catch (e) {
      say(`บันทึกไม่สำเร็จ: ${(e as Error).message}`, true);
      return false;
    }
  };
  /** Reads rig.json from disk again (throws away what is not saved; can be undone). */
  const reloadFile = async () => {
    if (dirty() && !confirm('โหลด rig.json จากไฟล์ใหม่? ที่แก้แต่ยังไม่บันทึกจะถูกแทน (กดย้อนได้)')) return;
    try {
      const fresh = parseRig(JSON.parse(await files.load()));
      const r = checkRigViews(fresh.views, base);
      if ('error' in r) throw new Error(`กระดูกในไฟล์ไม่ตรงกับที่เปิดอยู่ (${r.error}) รีเฟรชหน้าแทน`);
      edit(() => {
        views = clone(fresh.views);
        anims = clone(fresh.anims);
        selKeys = [];
      });
      base = fresh;
      savedText = snap();
      refreshPanel();
      say('โหลดจากไฟล์แล้ว');
    } catch (e) {
      say(`โหลดไม่ได้: ${(e as Error).message}`, true);
    }
  };
  const exportJson = () => {
    const err = localCheck();
    if (err) {
      say(`ส่งออกไม่ได้: ${err}`, true);
      return;
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([fileText()], { type: 'application/json' })), download: 'rig.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say('ส่งออกสำเนา rig.json แล้ว (ไฟล์ใน repo ยังไม่เปลี่ยน จนกด 💾 บันทึก)');
  };
  const fileIn = h('input', {
    type: 'file', accept: '.json,application/json', style: 'display:none',
    onchange: async () => {
      const f = fileIn.files?.[0];
      fileIn.value = '';
      if (!f) return;
      try {
        const x = JSON.parse(await f.text()) as { views?: unknown; anims?: unknown };
        const r = checkRigViews(x.views ?? x, base);
        if ('error' in r) throw new Error(r.error);
        // Only the animations the file has (a rig.json from elsewhere may carry more).
        const inA = x.anims && typeof x.anims === 'object' ? Object.fromEntries(Object.entries(x.anims).filter(([n]) => base.anims[n])) : {};
        const ra = checkRigAnims(inA, base);
        if ('error' in ra) throw new Error(ra.error);
        replaceAll(r.views, ra.anims);
        refreshPanel();
        say(`นำเข้าแล้ว (กระดูก${x.anims ? ' + ท่าทาง' : ' ท่าทางเป็นของไฟล์'}) กด 💾 บันทึกเพื่อเขียนลงไฟล์`);
      } catch (e) {
        say(`นำเข้าไม่ได้: ${(e as Error).message}`, true);
      }
    },
  });

  /** A drop-down menu in the top bar. Buttons inside close it; selects and checkboxes keep it open. */
  const menus: HTMLElement[] = [];
  const menu = (label: string, title: string, ...items: (HTMLElement | null)[]) => {
    const pop = h('div', { class: 'pop', onclick: (e: Event) => { if ((e.target as HTMLElement).tagName === 'BUTTON') box.classList.remove('open'); } }, ...items);
    const box = h('div', { class: 'menu' },
      h('button', { title, onclick: () => { const open = !box.classList.contains('open'); for (const m of menus) m.classList.remove('open'); box.classList.toggle('open', open); } }, `${label} ▾`),
      pop);
    menus.push(box);
    return box;
  };
  const closeMenus = (e: PointerEvent) => { if (!menus.some((m) => m.contains(e.target as Node))) for (const m of menus) m.classList.remove('open'); };
  window.addEventListener('pointerdown', closeMenus);
  const item = (label: string, title: string, fn: () => void) => h('button', { title, onclick: fn }, label);
  const sepEl = () => h('span', { class: 'sep' });
  const bonesBtn = h('button', { class: 'on', title: 'เส้นกระดูกและข้อต่อ (H)', onclick: () => setBones(!st.bones) }, '🦴');
  const bonesCheck = h('input', { type: 'checkbox', checked: true, onchange: (e: Event) => setBones((e.target as HTMLInputElement).checked) });
  const setBones = (v: boolean) => { st.bones = v; bonesBtn.classList.toggle('on', v); bonesCheck.checked = v; };
  const labelBtn = h('button', { title: 'ชื่อกระดูก (L): ไม่แสดง → เฉพาะที่เลือก → ทุกกระดูก', onclick: () => cycleLabels() }, 'Aa');
  const cycleLabels = () => { st.labels = st.labels === 'off' ? 'sel' : st.labels === 'sel' ? 'all' : 'off'; labelSel.value = st.labels; };
  const ikBtn = h('button', { class: 'on', title: 'IK (I): ลากมือ/เท้า = งอแขนขา · Ctrl ค้าง = หมุนชิ้นเดียว', onclick: () => setIk(!st.ik) }, 'IK');
  const setIk = (v: boolean) => { st.ik = v; ikBtn.classList.toggle('on', v); };

  topBar.append(
    h('h1', {}, 'ตัวแก้กระดูก'),
    menu('ไฟล์', 'บันทึก โหลด นำเข้า ส่งออก',
      item('💾 บันทึกลงไฟล์ (Ctrl+S)', 'เขียนทับ rig.json ใน repo', () => void saveFile()),
      item('⟳ โหลดจากไฟล์', 'อ่าน rig.json จากเครื่องใหม่', () => void reloadFile()),
      item('⬇ ส่งออกสำเนา', 'ดาวน์โหลด rig.json (ไม่แตะไฟล์ใน repo)', exportJson),
      item('⬆ นำเข้า JSON', 'โหลดจากไฟล์ที่เลือก', () => fileIn.click()),
      h('div', { class: 'note' }, '💾 เขียนทับ rig.json ใน repo แล้วเข้าเกมด้วย commit + PR · ท่าที่เคยเผยแพร่จากแท็บ /admin เดิมยังเก็บใน DB และทับไฟล์ในเกมจริง')),
    menu('แก้ไข', 'ย้อน ทำซ้ำ คัดลอกท่า',
      item('↶ ย้อน (Ctrl+Z)', 'ย้อนการแก้ล่าสุด', doUndo),
      item('↷ ทำซ้ำ (Ctrl+Y)', 'ทำซ้ำ', doRedo),
      item('⧉ คัดลอกท่าตอนนี้ (Ctrl+C)', 'คัดลอกมุมทุกกระดูก ณ เวลานี้', copyPose),
      item('📋 วางท่าที่เวลานี้ (Ctrl+V)', 'วางท่าที่คัดลอกไว้', pastePose)),
    menu('มุมมอง', 'มุม ชุด อาวุธ การแสดงผล',
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'มุม'), sel(['front', 'back'] as RigViewName[], (v) => VIEW_NAME[v], () => st.view, (v) => { st.view = v; refreshPanel(); })),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'เกราะ'), sel(RIG_ARMORS, (v) => RIG_ARMOR_NAME[v], () => st.armor, (v) => { st.armor = v; })),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ดาบ'), sel(RIG_WEAPONS, (v) => RIG_WEAPON_NAME[v], () => st.weapon, (v) => { st.weapon = v; })),
      h('label', { class: 'rr' }, bonesCheck, 'เส้นกระดูกและข้อต่อ (H)'),
      h('div', { class: 'rr' }, h('span', { class: 'lbl' }, 'ชื่อกระดูก (L)'), labelSel),
      check('กรอบชิ้นภาพ', () => st.frames, (v) => { st.frames = v; }),
      check('ซ้อนโครงจากไฟล์แบบจาง', () => st.ghost, (v) => { st.ghost = v; })),
    sepEl(),
    h('button', { title: 'บันทึกลงไฟล์ (Ctrl+S)', onclick: () => void saveFile() }, '💾'),
    undoBtn, redoBtn,
    sepEl(), ...modeBtns.map(([, b]) => b),
    sepEl(), ...toolBtns.map(([, b]) => b), ikBtn,
    sepEl(), bonesBtn, labelBtn,
    h('button', { title: 'ซูมเข้า', onclick: () => zoomBy(1.25) }, '＋'),
    h('button', { title: 'ซูมออก', onclick: () => zoomBy(0.8) }, '－'),
    h('button', { title: 'จัดให้เห็นทั้งตัว (F)', onclick: () => fit() }, '⤢'),
    h('button', { title: 'ปุ่มลัดทั้งหมด (?)', onclick: () => keysWin.classList.toggle('open') }, '?'),
    fileIn,
  );
  statLine.append(statusEl, msgEl);
  left.append(h('h2', {}, 'โครงกระดูก'), treeBox, h('h2', {}, 'ลำดับชั้นภาพ (บนสุด = หน้าสุด)'), layersBox);
  right.append(propHead, fieldsBox, h('h2', {}, 'วิธีใช้โหมดนี้'), helpEl);
  keysWin.append(h('div', {},
    h('h2', {}, 'ปุ่มลัด'),
    h('table', {}, ...([
      ['Ctrl+S', 'บันทึกลงไฟล์'], ['Ctrl+Z / Ctrl+Y', 'ย้อน / ทำซ้ำ'], ['Ctrl+C / Ctrl+V', 'คัดลอก / วางท่าทั้งตัว (โหมดทำท่า)'],
      ['Delete', 'ลบคีย์ที่เลือก'], ['Space', 'เล่น / หยุด'], ['V / R / M', 'เลื่อนมุมมอง / หมุน / ย้าย'],
      ['I', 'เปิด/ปิด IK'], ['H', 'เส้นกระดูก'], ['L', 'ชื่อกระดูก'], ['F', 'เห็นทั้งตัว'], ['?', 'หน้าต่างนี้'], ['Esc', 'ปิดหน้าต่าง/เมนู'],
      ['ล้อเมาส์', 'ซูม'], ['คลิกขวาลาก', 'เลื่อนมุมมอง'], ['Shift', 'หมุนทีละ 15°'],
    ] as const).map(([k, d]) => h('tr', {}, h('td', {}, h('b', {}, k)), h('td', {}, d)))),
    h('button', { onclick: () => keysWin.classList.remove('open') }, 'ปิด')));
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
    const a = curAnim();
    return a ? samplePose(a, st.u) : { pose: {}, move: [0, 0] as Vec };
  };
  type PoseNow = ReturnType<typeof poseNow>;
  const solve = (v: RigViewDef, vn: RigViewName, p: PoseNow = poseNow()) => {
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

  const drawView = (v: RigViewDef, vn: RigViewName, alpha: number, p?: PoseNow, filter = 'none') => {
    const solved = solve(v, vn, p);
    ctx.filter = filter;
    const sizes = sizesOf(vn);
    ctx.globalAlpha = alpha;
    for (const id of v.order) {
      const b = v.bones.find((x) => x.id === id);
      const part = b && partOf(b);
      const bp = solved.get(id);
      if (!b || !part || !bp || hidden.has(id)) continue;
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
    ctx.filter = 'none';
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
    const [ox, gy] = toScreen(0, 0);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.fillRect(0, gy, cw, ch - gy);
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(cw, gy);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    ctx.arc(ox, gy, 3, 0, Math.PI * 2);
    ctx.fill();

    // The file's bones (and, while editing an animation, the file's version of it) faintly behind, to compare.
    if (st.ghost) {
      const fa = st.anim ? base.anims[st.anim] : undefined;
      drawView(base.views[st.view], st.view, 0.3, fa ? samplePose(fa, st.u) : { pose: {}, move: [0, 0] });
    }
    // Onion skin: the poses at the keys just before and after now (red = before, green = after).
    const oa = st.mode === 'anim' && st.onion ? curAnim() : undefined;
    if (oa) {
      const ts = keyTimes(oa);
      const prev = [...ts].reverse().find((t) => t < st.u - T_EPS);
      const next = ts.find((t) => t > st.u + T_EPS);
      if (prev !== undefined) drawView(cur(), st.view, 0.28, samplePose(oa, prev), 'sepia(1) saturate(4) hue-rotate(-40deg)');
      if (next !== undefined) drawView(cur(), st.view, 0.28, samplePose(oa, next), 'sepia(1) saturate(4) hue-rotate(70deg)');
    }
    const v = cur();
    lastSolved = drawView(v, st.view, 1);

    if (st.bones) {
      // Bones as orange tapered segments from the parent's joint to this joint, joints as rings (like the reference reel).
      for (const b of v.bones) {
        const bp = lastSolved.get(b.id);
        const pp = b.parent ? lastSolved.get(b.parent) : undefined;
        if (!bp || !pp) continue;
        const [x, y] = toScreen(bp.x, bp.y);
        const [px, py] = toScreen(pp.x, pp.y);
        const len = Math.hypot(x - px, y - py);
        if (len < 1) continue;
        const nx = -(y - py) / len;
        const ny = (x - px) / len;
        const w = Math.min(5, Math.max(2, len * 0.12));
        ctx.fillStyle = b.id === st.bone ? BONE_SEL : BONE_COL;
        ctx.beginPath();
        ctx.moveTo(px + nx * w, py + ny * w);
        ctx.lineTo(x, y);
        ctx.lineTo(px - nx * w, py - ny * w);
        ctx.closePath();
        ctx.fill();
      }
      ctx.lineWidth = 2;
      for (const b of v.bones) {
        const bp = lastSolved.get(b.id);
        if (!bp) continue;
        const [x, y] = toScreen(bp.x, bp.y);
        ctx.strokeStyle = b.id === st.bone ? BONE_SEL : BONE_COL;
        ctx.fillStyle = 'rgba(20,16,10,.55)';
        ctx.beginPath();
        ctx.arc(x, y, b.id === st.bone ? 5 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (st.labels !== 'off') {
      ctx.font = '11px ui-monospace, Consolas, monospace';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      for (const b of v.bones) {
        if (st.labels === 'sel' && b.id !== st.bone) continue;
        const bp = lastSolved.get(b.id);
        if (!bp) continue;
        const [x, y] = toScreen(bp.x, bp.y);
        ctx.fillStyle = b.id === st.bone ? BONE_SEL : '#f4eee0';
        ctx.strokeText(b.id, x + 7, y - 7);
        ctx.fillText(b.id, x + 7, y - 7);
      }
    }
    const b = boneOf(st.bone);
    const bp = b && lastSolved.get(b.id);
    if (b && bp) {
      // pivot handle
      const [x, y] = toScreen(bp.x, bp.y);
      ctx.strokeStyle = st.mode === 'anim' ? 'rgba(255,210,87,.4)' : '#ffd257';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, st.mode === 'anim' ? 5 : 8, 0, Math.PI * 2);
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
    hud.textContent = `${st.mode === 'anim' ? 'แก้ท่าทาง' : 'แก้กระดูก'} · ${VIEW_NAME[st.view]} · ${b ? boneLabel(b.id) : ''} · ซูม ×${round(st.zoom, 2)}${st.anim ? ` · ท่า ${st.anim} ${Math.round(st.u * 100)}%` : ''}`;
  };

  // ------------------------------------------------------------------ mouse
  type Drag =
    | { kind: 'pan'; sx: number; sy: number; camX: number; camY: number }
    | { kind: 'pivot' | 'body' | 'rot'; before: string; b: RigBoneDef; bp: BonePose; size: { w: number; h: number }; parent?: { b: RigBoneDef; bp: BonePose; size: { w: number; h: number } }; start: Vec; pivot0: Vec; at0?: Vec; root0: Vec; rot0: number }
    /** Animation mode: turning a bone sets its key at the current time; dragging the root bone sets the body's move key. */
    | { kind: 'krot'; before: string; a: RigAnim; bone: string; bp: BonePose; last: number; acc: number; r0: number }
    | { kind: 'kmove'; before: string; a: RigAnim; start: Vec; m0: Vec }
    /**
     * Animation mode, IK on: bones A and B turn so the point grabbed reaches the mouse. `keep` = the dragged bone E is
     * below the chain and keeps its angle on screen (a hand / foot), `grab` then is the mouse's offset from E's joint;
     * otherwise E is B itself and `grab` is the grabbed point on E's picture (E's own frame, rig px).
     */
    | { kind: 'ik'; before: string; a: RigAnim; A: string; B: string; E: string; keep: boolean; grab: Vec };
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
      if (!b || !part || !bp || hidden.has(b.id) || locked.has(b.id)) continue;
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
  /**
   * The two bones IK turns when bone `id` is dragged:
   * - a hand / foot (its grandparent is not the root, and nothing hangs two levels below it): the two bones above it
   *   (upper arm + forearm, thigh + shin), the dragged bone keeping its angle on screen;
   * - else a last piece under a bone that is not the root (the paper knight's shin with its foot): its parent and itself.
   * Anything else turns on its own (no IK).
   */
  const ikChain = (id: string): { A: string; B: string; keep: boolean } | undefined => {
    const bones = cur().bones;
    const e = boneOf(id);
    const p = e?.parent ? boneOf(e.parent) : undefined;
    if (!e || !p?.parent) return undefined;
    const g = boneOf(p.parent);
    const kids = bones.filter((c) => c.parent === id);
    const grandKids = kids.some((c) => bones.some((x) => x.parent === c.id));
    if (g?.parent && !grandKids) return { A: g.id, B: p.id, keep: true };
    if (!kids.length) return { A: p.id, B: e.id, keep: false };
    return undefined;
  };
  const startIk = (a: RigAnim, id: string, at: Vec): Drag | null => {
    const c = ikChain(id);
    const pe = lastSolved.get(id);
    if (!c || !pe || locked.has(c.A) || locked.has(c.B)) return null;
    st.playing = false;
    syncAnim();
    st.track = id;
    const dx = at[0] - pe.x;
    const dy = at[1] - pe.y;
    const cs = Math.cos(-pe.rot * RAD);
    const sn = Math.sin(-pe.rot * RAD);
    const grab: Vec = c.keep ? [dx, dy] : [dx * cs - dy * sn, dx * sn + dy * cs];
    return { kind: 'ik', before: snap(), a, A: c.A, B: c.B, E: id, keep: c.keep, grab };
  };
  /** One IK step toward the mouse at rig point (x, y): keys of A and B (and E when it keeps its angle) at now. */
  const ikTo = (d: Extract<Drag, { kind: 'ik' }>, x: number, y: number) => {
    const s = solve(cur(), st.view);
    const pa = s.get(d.A);
    const pb = s.get(d.B);
    const pe = s.get(d.E);
    if (!pa || !pb || !pe) return;
    let end: Vec;
    let target: Vec;
    if (d.keep) {
      end = [pe.x, pe.y];
      target = [x - d.grab[0], y - d.grab[1]];
    } else {
      const cs = Math.cos(pe.rot * RAD);
      const sn = Math.sin(pe.rot * RAD);
      end = [pe.x + d.grab[0] * cs - d.grab[1] * sn, pe.y + d.grab[0] * sn + d.grab[1] * cs];
      target = [x, y];
    }
    const r = solveTwoBone([pa.x, pa.y], [pb.x, pb.y], end, target);
    if (!r) return;
    const u = st.u;
    putRot(d.a, d.A, u, rotAt(d.a, d.A, u) + r.a);
    putRot(d.a, d.B, u, rotAt(d.a, d.B, u) + r.b);
    if (d.keep) putRot(d.a, d.E, u, rotAt(d.a, d.E, u) - r.a - r.b);
  };
  canvas.addEventListener('pointerdown', (e) => {
    const [sx, sy] = local(e);
    const at = toRig(sx, sy);
    canvas.setPointerCapture(e.pointerId);
    if (e.button !== 0 || st.tool === 'pan') {
      drag = { kind: 'pan', sx, sy, camX: st.camX, camY: st.camY };
      return;
    }
    const b = locked.has(st.bone) ? undefined : boneOf(st.bone);
    const bp = b && lastSolved.get(b.id);
    const a = st.mode === 'anim' ? curAnim() : undefined;
    if (a) {
      // Animation mode: the rotate handle or any piece turns that bone (the root bone moves the body).
      const startKey = (bone: RigBoneDef, turn = false): Drag | null => {
        const p = lastSolved.get(bone.id);
        if (!p) return null;
        st.playing = false;
        syncAnim();
        st.track = !bone.parent && !turn ? ROOT_TRACK : bone.id;
        if (!bone.parent && !turn) return { kind: 'kmove', before: snap(), a, start: at, m0: moveAt(a, st.u) };
        const ang = Math.atan2(at[1] - p.y, at[0] - p.x) / RAD;
        return { kind: 'krot', before: snap(), a, bone: bone.id, bp: p, last: ang, acc: 0, r0: rotAt(a, bone.id, st.u) };
      };
      if (b && bp) {
        const [rx, ry] = toScreen(...rotHandle(b, bp));
        if (Math.hypot(sx - rx, sy - ry) <= 9) {
          drag = startKey(b, true);
          refreshPanel();
          return;
        }
      }
      const hit = pickAt(at[0], at[1]);
      if (hit) {
        if (hit !== st.bone) {
          st.bone = hit;
          refreshPanel();
        }
        // The move tool drags the whole body by any piece; the rotate tool bends / turns.
        drag = st.tool === 'move' ? startKey(rootBone()) : (st.ik && !e.ctrlKey && startIk(a, hit, at)) || startKey(boneOf(hit)!);
        refreshPanel();
        if (drag) return;
      }
      drag = { kind: 'pan', sx, sy, camX: st.camX, camY: st.camY };
      return;
    }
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
        st.track = hit;
        refreshPanel();
      }
      drag = startEdit(st.tool === 'rotate' ? 'rot' : 'body', boneOf(hit)!, at);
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
    const [x, y] = toRig(sx, sy);
    if (drag.kind === 'krot') {
      const ang = Math.atan2(y - drag.bp.y, x - drag.bp.x) / RAD;
      drag.acc += angleDelta(drag.last, ang);
      drag.last = ang;
      const turn = e.shiftKey ? Math.round(drag.acc / 15) * 15 : drag.acc;
      putRot(drag.a, drag.bone, st.u, drag.r0 + turn);
      syncFields();
      return;
    }
    if (drag.kind === 'kmove') {
      putMove(drag.a, st.u, drag.m0[0] + (x - drag.start[0]), drag.m0[1] + (y - drag.start[1]));
      syncFields();
      return;
    }
    if (drag.kind === 'ik') {
      ikTo(drag, x, y);
      syncFields();
      return;
    }
    const d = drag;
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
    const wasKey = drag && (drag.kind === 'krot' || drag.kind === 'kmove' || drag.kind === 'ik');
    if (drag && drag.kind !== 'pan') pushUndo(drag.before);
    drag = null;
    if (wasKey) refreshPanel();
    else syncFields();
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
    const anim = st.mode === 'anim';
    if (anim && (e.key === 'Delete' || e.key === 'Backspace') && selKeys.length) {
      deleteKeys();
      e.preventDefault();
      return;
    }
    if (!(e.ctrlKey || e.metaKey || e.altKey)) {
      const key = e.key.toLowerCase();
      if (key === 'h') setBones(!st.bones);
      else if (key === 'l') cycleLabels();
      else if (key === 'i') setIk(!st.ik);
      else if (key === 'f') fit();
      else if (key === 'v') setTool('pan');
      else if (key === 'r') setTool('rotate');
      else if (key === 'm') setTool('move');
      else if (key === '?' || (key === '/' && e.shiftKey)) keysWin.classList.toggle('open');
      else if (key === 'escape') { keysWin.classList.remove('open'); for (const m of menus) m.classList.remove('open'); }
      else if (key === ' ' && st.anim) togglePlay();
      else return;
      e.preventDefault();
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') void saveFile();
    else if (k === 'z' && !e.shiftKey) doUndo();
    else if (k === 'y' || (k === 'z' && e.shiftKey)) doRedo();
    else if (anim && k === 'c' && !window.getSelection()?.toString()) copyPose();
    else if (anim && k === 'v' && clip) pastePose();
    else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  const onLeave = (e: BeforeUnloadEvent) => {
    if (dirty()) e.preventDefault();
  };
  window.addEventListener('beforeunload', onLeave);


  // ------------------------------------------------------------------ timeline (animation mode)
  const LABEL_W = 140;
  const RULER_H = 20;
  const ROW_H = 14;
  const tctx = tlCanvas.getContext('2d')!;
  let tw = 1;
  let th = 1;
  const tlTracks = () => [ROOT_TRACK, ...cur().bones.map((b) => b.id)];
  function tlResize(): void {
    tw = Math.max(1, tlScroll.clientWidth);
    th = RULER_H + tlTracks().length * ROW_H + 4;
    tlCanvas.width = Math.round(tw * dpr);
    tlCanvas.height = Math.round(th * dpr);
    tlCanvas.style.height = `${th}px`;
    tlScroll.style.height = `${Math.min(th, 190)}px`;
  }
  const tlRo = new ResizeObserver(tlResize);
  tlRo.observe(tlScroll);
  const xw = () => Math.max(10, tw - LABEL_W - 24);
  const tlX = (u: number) => LABEL_W + 12 + u * xw();
  const tlU = (x: number) => clamp((x - LABEL_W - 12) / xw(), 0, 1);
  const trackLabel = (t: string) => (t === ROOT_TRACK ? 'เลื่อนตัว (ราก)' : BONE_NAME[t] ?? t);
  const isSel = (k: AnyKey) => selKeys.some((s) => s.k === k);
  /** The value graph's mapping (set when drawn, used by the mouse). */
  let gmap = { min: 0, max: 1, y0: 0, y1: 1 };
  const graphY = (v: number) => gmap.y1 - ((v - gmap.min) / (gmap.max - gmap.min)) * (gmap.y1 - gmap.y0);
  const graphV = (y: number) => gmap.min + ((gmap.y1 - y) / (gmap.y1 - gmap.y0)) * (gmap.max - gmap.min);
  type Comp = 'r' | 'x' | 'y';
  const SERIES: Record<Comp, string> = { r: '#7fd0ff', x: '#ffaa5a', y: '#8ee08e' };
  const compsOf = (track: string): Comp[] => (track === ROOT_TRACK ? ['x', 'y'] : ['r']);
  const getC = (c: Comp) => (k: AnyKey) => (k as unknown as Record<Comp, number>)[c];

  const timeLabel = h('span', { class: 'note', style: 'min-width:150px' });
  const rangeBtn = (label: string, title: string, fn: () => void) => h('button', { title, onclick: fn }, label);
  tlBar.append(
    h('span', {}, 'ท่า'), animSel,
    h('span', { class: 'sep' }),
    h('button', { title: 'ไปคีย์ก่อนหน้า', onclick: () => jumpKey(-1) }, '⏮'),
    tlPlay,
    h('button', { title: 'ไปคีย์ถัดไป', onclick: () => jumpKey(1) }, '⏭'),
    loopBtn,
    timeIn,
    timeLabel,
    speedSel,
    h('span', { class: 'sep' }),
    rangeBtn('⟦ เริ่มวน', 'ตั้งจุดเริ่มช่วงวนเล่นที่เวลานี้', () => { st.range = [Math.min(st.u, st.range?.[1] ?? 1), st.range?.[1] ?? 1]; }),
    rangeBtn('จบวน ⟧', 'ตั้งจุดจบช่วงวนเล่นที่เวลานี้', () => { st.range = [st.range?.[0] ?? 0, Math.max(st.u, st.range?.[0] ?? 0)]; }),
    rangeBtn('✕ ช่วง', 'เล่นทั้งท่า', () => { st.range = null; }),
    h('span', { class: 'sep' }),
    check('ภาพซ้อนก่อน/หลัง', () => st.onion, (v) => { st.onion = v; }),
    check('เส้นกราฟค่า', () => st.graph, (v) => { st.graph = v; }),
  );

  function drawTimeline(): void {
    const a = curAnim();
    if (!a) return;
    const g = tctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#151a24';
    g.fillRect(0, 0, tw, th);
    g.font = '11px system-ui, sans-serif';
    g.textBaseline = 'middle';
    if (st.range && st.range[1] > st.range[0]) {
      g.fillStyle = 'rgba(242,213,138,.12)';
      g.fillRect(tlX(st.range[0]), 0, tlX(st.range[1]) - tlX(st.range[0]), th);
    }
    // ruler: seconds
    g.strokeStyle = 'rgba(255,255,255,.3)';
    g.fillStyle = '#9aa3b8';
    g.beginPath();
    for (let i = 0; i <= 20; i++) {
      const x = tlX(i / 20);
      g.moveTo(x, RULER_H);
      g.lineTo(x, RULER_H - (i % 2 ? 4 : 8));
    }
    g.stroke();
    for (let i = 0; i <= 20; i += 2) g.fillText(`${round((i / 20) * a.duration, 2)}`, tlX(i / 20) + 2, 7);
    g.fillText('วินาที', 6, 7);
    const tracks = tlTracks();
    if (!st.graph) {
      tracks.forEach((t, i) => {
        const y = RULER_H + i * ROW_H;
        if (t === st.track) {
          g.fillStyle = 'rgba(255,210,87,.16)';
          g.fillRect(0, y, tw, ROW_H);
        } else if (i % 2) {
          g.fillStyle = 'rgba(255,255,255,.03)';
          g.fillRect(0, y, tw, ROW_H);
        }
        const ks = keysOf(a, t);
        g.fillStyle = ks?.length ? '#e8e4d8' : '#6d7588';
        g.fillText(trackLabel(t), 6, y + ROW_H / 2, LABEL_W - 10);
        if (!ks?.length) return;
        const cy = y + ROW_H / 2;
        g.strokeStyle = 'rgba(127,208,255,.35)';
        g.beginPath();
        g.moveTo(tlX(ks[0].t), cy);
        g.lineTo(tlX(ks[ks.length - 1].t), cy);
        g.stroke();
        for (const k of ks) {
          const x = tlX(k.t);
          g.fillStyle = isSel(k) ? '#ffd257' : k.e && k.e !== 'smooth' ? '#c9a0ff' : '#7fd0ff';
          g.beginPath();
          g.moveTo(x, cy - 5);
          g.lineTo(x + 5, cy);
          g.lineTo(x, cy + 5);
          g.lineTo(x - 5, cy);
          g.closePath();
          g.fill();
        }
      });
    } else {
      const t = st.track;
      const ks = keysOf(a, t) ?? [];
      const comps = compsOf(t);
      const samples = comps.map((c) => Array.from({ length: 121 }, (_, i) => (ks.length ? sampleKeys(ks, i / 120, a.loop, getC(c)) : 0)));
      let min = Math.min(0, ...samples.flat());
      let max = Math.max(0, ...samples.flat());
      if (max - min < 20) {
        const mid = (max + min) / 2;
        min = mid - 10;
        max = mid + 10;
      }
      const pad = (max - min) * 0.12;
      gmap = { min: min - pad, max: max + pad, y0: RULER_H + 6, y1: th - 6 };
      g.fillStyle = '#e8e4d8';
      g.fillText(trackLabel(t), 6, RULER_H + 10, LABEL_W - 10);
      g.fillStyle = '#9aa3b8';
      g.fillText(t === ROOT_TRACK ? 'x ส้ม · y เขียว (px)' : 'มุม (°)', 6, RULER_H + 26, LABEL_W - 10);
      g.fillText(`${round(gmap.max, 1)}`, LABEL_W - 40, gmap.y0 + 4);
      g.fillText(`${round(gmap.min, 1)}`, LABEL_W - 40, gmap.y1 - 4);
      // zero line
      g.strokeStyle = 'rgba(255,255,255,.18)';
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(tlX(0), graphY(0));
      g.lineTo(tlX(1), graphY(0));
      g.stroke();
      g.setLineDash([]);
      comps.forEach((c, ci) => {
        g.strokeStyle = SERIES[c];
        g.lineWidth = 1.5;
        g.beginPath();
        samples[ci].forEach((v, i) => (i ? g.lineTo(tlX(i / 120), graphY(v)) : g.moveTo(tlX(0), graphY(v))));
        g.stroke();
        g.lineWidth = 1;
        for (const k of ks) {
          g.fillStyle = isSel(k) ? '#ffd257' : SERIES[c];
          g.beginPath();
          g.arc(tlX(k.t), graphY(getC(c)(k)), 4.5, 0, Math.PI * 2);
          g.fill();
        }
      });
      if (!ks.length) {
        g.fillStyle = '#9aa3b8';
        g.fillText('แถวนี้ยังไม่มีคีย์ (ดับเบิลคลิกในกราฟ = ใส่คีย์)', tlX(0) + 8, (gmap.y0 + gmap.y1) / 2);
      }
    }
    // playhead
    const px = tlX(st.u);
    g.strokeStyle = '#ff6a5a';
    g.beginPath();
    g.moveTo(px, 0);
    g.lineTo(px, th);
    g.stroke();
    g.fillStyle = '#ff6a5a';
    g.beginPath();
    g.moveTo(px - 5, 0);
    g.lineTo(px + 5, 0);
    g.lineTo(px, 7);
    g.fill();
    timeLabel.textContent = `${round(st.u * a.duration, 3)} / ${a.duration} วิ (${round(st.u * 100, 1)}%)`;
  }

  type TlDrag =
    | { kind: 'scrub' }
    | { kind: 'time'; before: string; x0: number; t0: number[]; moved: boolean }
    | { kind: 'gkey'; before: string; track: string; k: AnyKey; c: Comp; lo: number; hi: number };
  let tlDrag: TlDrag | null = null;
  const tlLocal = (e: MouseEvent): Vec => {
    const r = tlCanvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const pickTrack = (t: string) => {
    st.track = t;
    st.bone = t === ROOT_TRACK ? rootBone().id : t;
  };
  const scrubTo = (x: number) => {
    st.playing = false;
    setU(tlU(x));
    syncAnim();
    for (const f of fieldSync) f();
  };
  tlCanvas.addEventListener('pointerdown', (e) => {
    const a = curAnim();
    if (!a || e.button !== 0) return;
    const [x, y] = tlLocal(e);
    tlCanvas.setPointerCapture(e.pointerId);
    if (st.mode !== 'anim' || y < RULER_H || (x < LABEL_W && st.graph)) {
      tlDrag = { kind: 'scrub' };
      scrubTo(x);
      return;
    }
    if (!st.graph) {
      const t = tlTracks()[Math.floor((y - RULER_H) / ROW_H)];
      if (!t) return;
      if (x < LABEL_W) {
        pickTrack(t);
        refreshPanel();
        return;
      }
      const ks = keysOf(a, t) ?? [];
      let hit: AnyKey | undefined;
      let best = 6;
      for (const k of ks) {
        const d = Math.abs(tlX(k.t) - x);
        if (d <= best) {
          best = d;
          hit = k;
        }
      }
      pickTrack(t);
      if (hit) {
        const k = hit;
        if (e.shiftKey) selKeys = isSel(k) ? selKeys.filter((s) => s.k !== k) : [...selKeys, { track: t, k }];
        else if (!isSel(k)) selKeys = [{ track: t, k }];
        st.playing = false;
        setU(k.t);
        syncAnim();
        tlDrag = { kind: 'time', before: snap(), x0: x, t0: selKeys.map((s) => s.k.t), moved: false };
        refreshPanel();
        return;
      }
      if (!e.shiftKey) selKeys = [];
      tlDrag = { kind: 'scrub' };
      scrubTo(x);
      refreshPanel();
      return;
    }
    // value graph: grab the nearest key point
    const t = st.track;
    const ks = keysOf(a, t) ?? [];
    let got: { k: AnyKey; c: Comp; i: number } | undefined;
    let best = 8;
    for (const c of compsOf(t)) ks.forEach((k, i) => {
      const d = Math.hypot(tlX(k.t) - x, graphY(getC(c)(k)) - y);
      if (d <= best) {
        best = d;
        got = { k, c, i };
      }
    });
    if (got) {
      const { k, c, i } = got;
      selKeys = [{ track: t, k }];
      st.playing = false;
      setU(k.t);
      syncAnim();
      tlDrag = { kind: 'gkey', before: snap(), track: t, k, c, lo: i > 0 ? ks[i - 1].t : 0, hi: i < ks.length - 1 ? ks[i + 1].t : 1 };
      refreshPanel();
      return;
    }
    tlDrag = { kind: 'scrub' };
    scrubTo(x);
  });
  tlCanvas.addEventListener('pointermove', (e) => {
    const a = curAnim();
    const d = tlDrag;
    if (!a || !d) return;
    const [x, y] = tlLocal(e);
    if (d.kind === 'scrub') {
      scrubTo(x);
      return;
    }
    if (d.kind === 'time') {
      if (!d.moved && Math.abs(x - d.x0) < 3) return;
      d.moved = true;
      let du = (x - d.x0) / xw();
      du = clamp(du, -Math.min(...d.t0), 1 - Math.max(...d.t0));
      selKeys.forEach((s, i) => { s.k.t = tKey(d.t0[i] + du); });
      for (const t of new Set(selKeys.map((s) => s.track))) keysOf(a, t)?.sort((p, q) => p.t - q.t);
      if (selKeys.length) setU(selKeys[0].k.t);
      for (const f of fieldSync) f();
      return;
    }
    // gkey: time between its neighbours, value up / down
    d.k.t = tKey(clamp(tlU(x), d.lo, d.hi));
    const v = graphV(y);
    const k = d.k as unknown as Record<Comp, number>;
    k[d.c] = round(d.c === 'r' ? clamp(v, -RIG_KEY_ROT_MAX, RIG_KEY_ROT_MAX) : clamp(v, -RIG_MOVE_MAX, RIG_MOVE_MAX), 1);
    setU(d.k.t);
    for (const f of fieldSync) f();
  });
  const tlEnd = () => {
    const d = tlDrag;
    tlDrag = null;
    if (d && d.kind !== 'scrub') {
      pushUndo(d.before);
      refreshPanel();
    }
  };
  tlCanvas.addEventListener('pointerup', tlEnd);
  tlCanvas.addEventListener('pointercancel', tlEnd);
  tlCanvas.addEventListener('dblclick', (e) => {
    const a = curAnim();
    if (!a || st.mode !== 'anim') return;
    const [x, y] = tlLocal(e);
    if (x < LABEL_W || y < RULER_H) return;
    const t = st.graph ? st.track : tlTracks()[Math.floor((y - RULER_H) / ROW_H)];
    if (!t) return;
    const u = tlU(x);
    pickTrack(t);
    edit(() => {
      // A new key takes the value the animation already has there, so the pose does not jump.
      const k = t === ROOT_TRACK ? putMove(a, u, ...moveAt(a, u)) : putRot(a, t, u, rotAt(a, t, u));
      selKeys = [{ track: t, k }];
      setU(k.t);
    });
    st.playing = false;
    syncAnim();
    refreshPanel();
  });

  // ------------------------------------------------------------------ loop
  let stopped = false;
  let last = performance.now();
  const frame = (now: number) => {
    if (stopped) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const a = curAnim();
    if (a && st.playing && !drag && !tlDrag) {
      st.u += (dt * st.speed) / a.duration;
      if (st.range) {
        if (st.u >= st.range[1] || st.u < st.range[0]) st.u = st.range[0];
      } else if (st.u >= 1) {
        if (st.loop) st.u = a.loop ? st.u % 1 : 0;
        else { st.u = 1; st.playing = false; syncAnim(); }
      }
      timeIn.value = String(st.u);
      if (st.mode === 'anim') for (const f of fieldSync) f();
    }
    draw();
    drawTimeline();
  };
  requestAnimationFrame(frame);

  refreshPanel();

  return () => {
    stopped = true;
    ro.disconnect();
    tlRo.disconnect();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', closeMenus);
    window.removeEventListener('beforeunload', onLeave);
  };
}
