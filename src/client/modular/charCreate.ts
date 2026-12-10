// The modular character's creation page (owner 2026-12-10, docs/systems/modular-char.md), ported from the mock
// raw/final_swordsman/select_mock/create_mock_v3.html: 3 pages, gender → looks (hair, skin, eyes, mouth) → class and name.
// The dressing page is pages 1–2 only: a character made before the modular look picks one before it plays (once).
// A full-screen layer over the title menu; the caller does the server call in `submit` (errors are shown here).
import { checkCharacterName } from '../../shared/api';
import type { ClassId } from '../../shared/types';
import {
  defaultLook, EYE_COLORS, EYES, HAIR_COLORS, HAIRS, isMaleHair, MOUTHS, TONES, type CharGender, type CharLook,
} from '../../shared/data/charLook';
import { imgUrl } from '../img';
import { facePortrait } from '../menu';
import { bodySheets, drawFrame, headParts, MOD_DIR, modImage, modManifest, TOP, type BodySheets, type HeadParts, type ModAct } from './compose';

export interface WizardResult { look: CharLook; name: string; classId: ClassId }
export interface WizardOpts {
  /** 'create' = all 3 pages; 'dress' = gender and looks only (an old character: its name and class stay). */
  mode: 'create' | 'dress';
  /** The dressed character's name and class (shown on page 2), or what to start with. */
  name?: string;
  classId?: ClassId;
  /** Does the server call; throw to show the error and stay on the page. */
  submit: (r: WizardResult) => Promise<void>;
  /** Closed without finishing. */
  onCancel?: () => void;
}

const CLASS_IDS: ClassId[] = ['sword', 'mage', 'gunslinger'];
const CLASS_NOTE: Record<ClassId, string> = { sword: 'ประชิดตัว HP สูง ฟันกวาดรอบตัว', mage: 'ร่ายเวทไกล ดาเมจวงกว้าง', gunslinger: 'ยิงไกล ยิงแล้ววิ่ง' };
const CLASS_TH: Record<ClassId, string> = { sword: 'นักดาบ', mage: 'นักเวท', gunslinger: 'มือปืน' };
const NAMES = ['ดาบอำพัน', 'กระดาษทอง', 'ลมใบไม้', 'ฟ้าครึ้ม', 'เงาจันทร์', 'หมอกเช้า'];
/** Head layer space (compose.ts) and the creation page's numbers: the feet, the collar. */
const LW = 420, LH = 480, FEET = 470, NECK = 240, PAD = 220;

let styled = false;
function addStyle(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.append(st);
}

export function openCharWizard(o: WizardOpts): void {
  addStyle();
  new Wizard(o);
}

class Wizard {
  private readonly root = document.createElement('div');
  private page = 1;
  private readonly look: CharLook;
  private hairPicked = false;
  private cls: ClassId;
  private open: 'hairM' | 'hairW' | 'skin' | 'eyes' | 'mouth' = 'hairM';
  private act: ModAct = 'walk';
  private flip = false;
  private busy = false;
  private raf = 0;
  private closed = false;
  /** Page 2's finished pictures for the current look (eyes open / closed). */
  private bust: { key: string; open: Bust | null; shut: Bust | null } = { key: '', open: null, shut: null };
  /** Page 1 / 3 bodies and heads. */
  private body: Partial<Record<ClassId, BodySheets | null>> = {};
  private heads = new Map<string, HeadParts | null>();
  /** When page 2 started building its picture (a note shows if it never arrives). */
  private bustAt = 0;

  constructor(private readonly o: WizardOpts) {
    this.look = defaultLook('m');
    this.cls = o.classId ?? 'sword';
    this.root.className = 'ccw';
    this.root.innerHTML = HTML;
    document.body.append(this.root);
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.q<HTMLInputElement>('.ccw-name').addEventListener('input', () => this.draw());
    this.q<HTMLInputElement>('.ccw-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') void this.next(); });
    if (o.name) this.q<HTMLInputElement>('.ccw-name').value = o.name;
    void modManifest().then(() => this.loadBodies());
    for (const bg of ['bg_dressing', 'bg_journey2']) {
      const img = new Image();
      img.onload = () => this.root.classList.add(`ccw-${bg}`);
      img.src = imgUrl(`${MOD_DIR}ui/${bg}.webp`);
    }
    this.draw();
    const loop = (t: number): void => {
      if (this.closed) return;
      this.paint(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private q<T extends HTMLElement>(sel: string): T {
    return this.root.querySelector(sel) as T;
  }

  private get last(): number {
    return this.o.mode === 'dress' ? 2 : 3;
  }

  private async loadBodies(): Promise<void> {
    for (const c of CLASS_IDS) this.body[c] = await bodySheets(c, this.look.tone);
  }

  private headFor(look: CharLook, cls: ClassId): HeadParts | null | undefined {
    const key = JSON.stringify([look, cls]);
    if (!this.heads.has(key)) {
      this.heads.set(key, null);
      void headParts(look, cls).then((h) => this.heads.set(key, h));
      return undefined;
    }
    return this.heads.get(key);
  }

  private close(): void {
    this.closed = true;
    cancelAnimationFrame(this.raf);
    this.root.remove();
  }

  private onClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-g],[data-h],[data-hc],[data-t],[data-e],[data-ec],[data-m],[data-c],[data-acc],[data-go],[data-act]');
    if (!t) return;
    const d = t.dataset, L = this.look;
    if (d.g) {
      L.g = d.g as CharGender;
      if (!this.hairPicked) L.hair = L.g === 'm' ? 'm0' : 'w0';
      this.open = L.g === 'm' ? 'hairM' : 'hairW';
    }
    if (d.h) { L.hair = d.h; this.hairPicked = true; }
    if (d.hc) L.hc = Number(d.hc);
    if (d.t) { L.tone = d.t; void this.loadBodies(); }
    if (d.e) L.eyes = d.e;
    if (d.ec) L.ec = Number(d.ec);
    if (d.m) L.mouth = d.m;
    if (d.c) this.cls = d.c as ClassId;
    if (d.acc) this.open = d.acc as typeof this.open;
    if (d.go) this.page = Math.min(this.last, Number(d.go));
    if (d.act === 'pose') this.act = this.act === 'walk' ? 'attack' : 'walk';
    if (d.act === 'flip') this.flip = !this.flip;
    if (d.act === 'back') {
      if (this.page === 1) {
        this.close();
        this.o.onCancel?.();
        return;
      }
      this.page--;
    }
    if (d.act === 'next') return void this.next();
    if (d.act === 'rand') this.q<HTMLInputElement>('.ccw-name').value = NAMES[Math.floor(Math.random() * NAMES.length)];
    this.draw();
  }

  private async next(): Promise<void> {
    if (this.page < this.last) {
      this.page++;
      return this.draw();
    }
    if (this.busy) return;
    const name = this.o.mode === 'dress' ? this.o.name ?? '' : this.q<HTMLInputElement>('.ccw-name').value.trim();
    const err = this.q('.ccw-err');
    if (this.o.mode === 'create') {
      const bad = checkCharacterName(name);
      if (bad) return void (err.textContent = bad);
    }
    this.busy = true;
    err.textContent = this.o.mode === 'dress' ? 'กำลังบันทึก…' : 'กำลังสร้างตัวละคร…';
    try {
      await this.o.submit({ look: { ...this.look }, name, classId: this.cls });
      this.close();
    } catch (e) {
      err.textContent = (e as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private draw(): void {
    const L = this.look, r = this.root;
    r.querySelectorAll<HTMLElement>('.ccw-page').forEach((p) => p.classList.toggle('on', p.dataset.page === String(this.page)));
    r.querySelectorAll<HTMLElement>('.ccw-step').forEach((s) => {
      const n = Number(s.dataset.go);
      s.classList.toggle('on', n === this.page);
      s.classList.toggle('done', n < this.page);
      s.classList.toggle('hidden', n > this.last);
    });
    r.querySelectorAll<HTMLElement>('.ccw-line').forEach((s, i) => s.classList.toggle('hidden', i + 2 > this.last));
    r.querySelectorAll<HTMLElement>('.ccw-half').forEach((h) => h.classList.toggle('on', h.dataset.g === L.g));
    // page 2
    const sw = (list: readonly (readonly [string, string])[], cur: number, attr: string) =>
      list.map(([c, n], i) => `<i class="ccw-hc${cur === i ? ' on' : ''}" data-${attr}="${i}" title="${n}" style="background:${c}"></i>`).join('');
    const hairTile = ([k, n]: readonly [string, string]) =>
      `<div class="ccw-tile${L.hair === k ? ' on' : ''}" data-h="${k}"><img src="${imgUrl(`${MOD_DIR}ui/head_${k}.png`)}" alt=""><div class="lbl">${n}</div></div>`;
    const faceTile = (k: string, n: string, attr: string, on: boolean) => {
      const f = /^[em][0-9]$/.test(k) ? k : `${L.g}_${k}`;
      return `<div class="ccw-tile${on ? ' on' : ''}" data-${attr}="${k}"><img src="${imgUrl(`${MOD_DIR}ui/${f}.png`)}" alt=""><div class="lbl">${n}</div></div>`;
    };
    const name = (list: readonly (readonly [string, string])[], id: string) => list.find((x) => x[0] === id)?.[1] ?? '';
    const hn = `${name(HAIRS, L.hair)} · ${HAIR_COLORS[L.hc][1]}`;
    const sec: Record<typeof this.open, [string, string, string]> = {
      hairM: ['ทรงผมชาย', isMaleHair(L.hair) ? hn : '', `<div class="ccw-sw">${sw(HAIR_COLORS, L.hc, 'hc')}</div><div class="ccw-grid g5">${HAIRS.filter(([k]) => isMaleHair(k)).map(hairTile).join('')}</div>`],
      hairW: ['ทรงผมหญิง', isMaleHair(L.hair) ? '' : hn, `<div class="ccw-sw">${sw(HAIR_COLORS, L.hc, 'hc')}</div><div class="ccw-grid g5">${HAIRS.filter(([k]) => !isMaleHair(k)).map(hairTile).join('')}</div>`],
      skin: ['สีผิว', name(TONES.map(([k, n]) => [k, n] as const), L.tone), `<div class="ccw-sw">${TONES.map(([k, n, c]) => `<div class="ccw-skt${L.tone === k ? ' on' : ''}" data-t="${k}" title="${n}"><i style="background:${c}"></i><b>${n}</b></div>`).join('')}</div>`],
      eyes: ['ตาและคิ้ว', `${name(EYES, L.eyes)} · ${EYE_COLORS[L.ec][1]}`, `<div class="ccw-sw">${sw(EYE_COLORS, L.ec, 'ec')}</div><div class="ccw-grid">${EYES.map(([k, n]) => faceTile(k, n, 'e', L.eyes === k)).join('')}</div>`],
      mouth: ['ปาก', name(MOUTHS, L.mouth), `<div class="ccw-grid">${MOUTHS.map(([k, n]) => faceTile(k, n, 'm', L.mouth === k)).join('')}</div>`],
    };
    this.q('.ccw-opts').innerHTML = (Object.keys(sec) as (keyof typeof sec)[]).map((k) =>
      `<div class="ccw-acc${this.open === k ? ' open' : ''}"><h2 data-acc="${k}">${sec[k][0]}<small>${sec[k][1] ? '· ' + sec[k][1] : ''}</small><span class="arr">▾</span></h2><div class="body">${this.open === k ? sec[k][2] : ''}</div></div>`).join('');
    this.q('.ccw-badge2').textContent = `${this.o.mode === 'dress' && this.o.name ? this.o.name + ' · ' : ''}ผม: ${name(HAIRS, L.hair)} · ตา: ${name(EYES, L.eyes)} · ปาก: ${name(MOUTHS, L.mouth)}`;
    // page 3
    this.q('.ccw-classes').innerHTML = CLASS_IDS.map((c) => `<div class="ccw-ccard${this.cls === c ? ' on' : ''}" data-c="${c}"><span class="pic"></span><div><b>${CLASS_TH[c]}</b><span>${CLASS_NOTE[c]}</span></div><i class="tick">✔</i></div>`).join('');
    this.q('.ccw-chips').innerHTML = [['เพศ', L.g === 'm' ? 'ชาย' : 'หญิง'], ['ผิว', name(TONES.map(([k, n]) => [k, n] as const), L.tone)], ['ทรงผม', name(HAIRS, L.hair)], ['สีผม', HAIR_COLORS[L.hc][1], HAIR_COLORS[L.hc][0]], ['ตา', name(EYES, L.eyes)], ['สีตา', EYE_COLORS[L.ec][1], EYE_COLORS[L.ec][0]], ['ปาก', name(MOUTHS, L.mouth)]]
      .map(([k, v, c]) => `<span class="ccw-chip">${c ? `<i style="background:${c}"></i>` : ''}<small>${k}</small>${v}</span>`).join('');
    this.root.querySelectorAll<HTMLElement>('.ccw-ccard .pic').forEach((el, i) => el.append(facePortrait(CLASS_IDS[i], 88)));
    const nm = this.q<HTMLInputElement>('.ccw-name').value.trim();
    this.q('.ccw-count').textContent = `${nm.length} / 16`;
    this.q('.ccw-badge3').textContent = `${nm || 'ยังไม่ตั้งชื่อ'} · ${L.g === 'm' ? 'ชาย' : 'หญิง'} · ${CLASS_TH[this.cls]}`;
    this.q('.ccw-pose').textContent = `▶ ท่า: ${this.act === 'walk' ? 'เดิน' : this.cls === 'mage' ? 'ร่ายเวท' : this.cls === 'gunslinger' ? 'ยิง' : 'ฟัน'}`;
    this.q('.ccw-hero').style.transform = this.flip ? 'scaleX(-1)' : '';
    // nav
    this.q('.ccw-back').textContent = this.page === 1 ? '✕ ยกเลิก' : '◀ ย้อนกลับ';
    const end = this.page === this.last;
    this.q('.ccw-next').textContent = end ? (this.o.mode === 'dress' ? 'บันทึกหน้าตา ▶' : 'เริ่มผจญภัย ▶') : 'ถัดไป ▶';
    this.q('.ccw-tip').textContent = this.page === 1 ? 'เลือกเพศแล้วเปลี่ยนทีหลังไม่ได้'
      : this.page === 2 ? (this.o.mode === 'dress' ? 'ตัวละครนี้ยังไม่มีหน้าตาแบบใหม่ เลือกได้ครั้งเดียว' : 'ทรงผมทุกแบบใส่ได้ทั้งชายและหญิง')
        : 'ตั้งชื่อ 2–16 ตัวอักษร';
    this.q('.ccw-err').textContent = '';
  }

  // ------------------------------------------------------------ pictures

  /** Page 2's two pictures for the current look (eyes as chosen, eyes closed for the blink). */
  private bustNow(): { open: Bust | null; shut: Bust | null } {
    const L = this.look, key = JSON.stringify(L);
    if (this.bust.key !== key) {
      this.bust = { key, open: null, shut: null };
      this.bustAt = performance.now();
      const b = this.bust;
      void makeBust(L, L.eyes).then((x) => (b.open = x));
      if (L.eyes === 'open') void makeBust(L, 'closed').then((x) => (b.shut = x));
    }
    return this.bust;
  }

  private paint(t: number): void {
    const amp = 3 * Math.sin(t / 520) + 1.2 * Math.sin(t / 233);
    if (this.page === 1) {
      this.root.querySelectorAll<HTMLCanvasElement>('.ccw-half canvas').forEach((cv) => {
        const g = cv.dataset.g as CharGender;
        this.drawBody(cv, { ...defaultLook(g), tone: this.look.tone }, 'sword', 'idle', t, amp);
      });
    } else if (this.page === 2) {
      const cv = this.q<HTMLCanvasElement>('.ccw-look'), x = cv.getContext('2d')!;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, cv.width, cv.height);
      const b = this.bustNow();
      const blink = t % 3400 < 140 && this.look.eyes === 'open' && b.shut;
      const c = blink ? b.shut : b.open;
      this.q('.ccw-fail').style.display = !c && performance.now() - this.bustAt > 6000 ? 'block' : 'none';
      if (!c) return;
      const k = 1 + 0.009 * Math.sin(t / 380); // breath: stretch up from the feet
      x.setTransform(1, 0, 0, k, 0, (FEET + PAD) * (1 - k));
      swayLayer(x, c.back, amp);
      x.drawImage(c.base, 0, 0);
      swayLayer(x, c.front, amp);
    } else {
      this.drawBody(this.q<HTMLCanvasElement>('.ccw-hero'), this.look, this.cls, this.act, t, amp);
    }
  }

  /** A class's body with a look, animated (page 1 and 3); the class's portrait when it has no modular art. */
  private drawBody(cv: HTMLCanvasElement, look: CharLook, cls: ClassId, act: ModAct, t: number, amp: number): void {
    const body = this.body[cls];
    const note = cv.parentElement?.querySelector<HTMLElement>('.ccw-note');
    if (note) note.textContent = body === null ? `ยังไม่มีภาพชุด${CLASS_TH[cls]}แบบใหม่ ในเกมจะใช้ภาพเดิมไปก่อน` : '';
    if (note) note.style.display = body === null ? 'block' : 'none';
    if (!body) {
      cv.getContext('2d')!.clearRect(0, 0, cv.width, cv.height);
      return;
    }
    const head = this.headFor(look, cls);
    if (!head) return;
    const c = body.cls, [cw, ch] = c.cell[act], k = 2;
    const W = cw * k, H = (ch + TOP) * k;
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const x = cv.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    const fps = act === 'walk' ? 12 : act === 'attack' ? 10 : 5;
    const n = c.frames[act];
    // an attack, then a short rest before the next
    const i = act === 'attack' ? Math.min(n - 1, Math.floor(((t / 1000) % ((n + 8) / fps)) * fps)) : Math.floor((t / 1000) * fps) % n;
    drawFrame(x, body, head, act, i, 0, 0, k, amp);
  }
}

interface Bust { back: HTMLCanvasElement; base: HTMLCanvasElement; front: HTMLCanvasElement }

/** Page 2's look: the bare body with the face, the hair behind and in front (layer space, PAD on top). */
async function makeBust(L: CharLook, eyes: string): Promise<Bust | null> {
  const [head, bodyI] = await Promise.all([headParts(L, 'sword', eyes), modImage(`head/body_${L.g}_${L.tone}.png`)]);
  if (!head || !bodyI) return null;
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = Object.assign(document.createElement('canvas'), { width: LW, height: LH + PAD });
    return [c, c.getContext('2d')!];
  };
  // the starting look's head parts here are the sword's: no hat (headParts adds headwear only for classes with one)
  const [base, b] = mk();
  b.drawImage(bodyI, 0, PAD);
  b.drawImage(head.face, 0, 0);
  let front = head.front;
  if (!head.hasFront) {
    // hair behind the clothes below the collar (owner 2026-12-08)
    const [f, x] = mk();
    x.drawImage(head.back, 0, 0);
    x.globalCompositeOperation = 'destination-out';
    x.beginPath();
    x.rect(0, PAD + NECK, LW, LH);
    x.clip();
    x.drawImage(bodyI, 0, PAD);
    front = f;
  }
  return { back: head.back, base, front };
}

const ROOT = 228;
let bent: HTMLCanvasElement | null = null;
function swayLayer(x: CanvasRenderingContext2D, img: HTMLCanvasElement, amp: number): void {
  bent ??= Object.assign(document.createElement('canvas'), { width: LW, height: LH + PAD });
  const b = bent.getContext('2d')!;
  b.clearRect(0, 0, LW, LH + PAD);
  const root = ROOT + PAD;
  b.drawImage(img, 0, 0, LW, root, 0, 0, LW, root);
  for (let y = root; y < LH + PAD; y += 3) b.drawImage(img, 0, y, LW, 3, amp * Math.pow((y - root) / 110, 1.5), y, LW, 3);
  x.drawImage(bent, 0, 0);
}

const HTML = `
<div class="ccw-app">
  <div class="ccw-steps ccw-card">
    <div class="ccw-step" data-go="1"><span class="n">1</span>เพศ</div><div class="ccw-line"></div>
    <div class="ccw-step" data-go="2"><span class="n">2</span>หน้าตา</div><div class="ccw-line"></div>
    <div class="ccw-step" data-go="3"><span class="n">3</span>อาชีพและชื่อ</div>
  </div>
  <section class="ccw-page" data-page="1">
    <div class="ccw-halves">
      <div class="ccw-half ccw-stage" data-g="m"><div class="hname">ชาย</div><canvas data-g="m"></canvas><div class="pick">✔ เลือกแล้ว</div></div>
      <div class="ccw-half ccw-stage" data-g="w"><div class="hname">หญิง</div><canvas data-g="w"></canvas><div class="pick">✔ เลือกแล้ว</div></div>
    </div>
  </section>
  <section class="ccw-page ccw-two" data-page="2">
    <div class="ccw-stage ccw-room"><div class="ccw-badge ccw-badge2"></div><canvas class="ccw-look" width="${LW}" height="${LH + PAD}"></canvas><div class="ccw-note ccw-fail">โหลดภาพตัวละครไม่ได้ ลองรีเฟรชหน้า (Ctrl+F5) หรือเช็กว่า server ยังเปิดอยู่</div></div>
    <div class="ccw-card ccw-opts"></div>
  </section>
  <section class="ccw-page ccw-two" data-page="3">
    <div class="ccw-stage ccw-journey"><div class="ccw-badge ccw-badge3"></div><canvas class="ccw-hero"></canvas><div class="ccw-note"></div>
      <div class="ccw-ctrl"><button class="ccw-btn" data-act="flip">⇄ หัน</button><button class="ccw-btn ccw-pose" data-act="pose"></button></div></div>
    <div class="ccw-card ccw-side">
      <div class="ccw-sec"><h2><span class="ccw-ico">⚔</span>เลือกอาชีพ</h2><div class="ccw-classes"></div></div>
      <div class="ccw-sec"><h2><span class="ccw-ico">✎</span>ชื่อตัวละคร</h2>
        <div class="ccw-namebox"><input class="ccw-name" maxlength="16" placeholder="ตั้งชื่อตัวละคร…" translate="no"><button class="ccw-btn" data-act="rand" title="สุ่มชื่อ">🎲</button></div>
        <div class="ccw-count"></div></div>
      <div class="ccw-sec ccw-sum"><h2><span class="ccw-ico">★</span>หน้าตาที่เลือก</h2><div class="ccw-chips"></div></div>
    </div>
  </section>
  <div class="ccw-card ccw-nav">
    <button class="ccw-btn ccw-back" data-act="back"></button>
    <span class="ccw-tip"></span><span class="ccw-err form-error"></span>
    <button class="ccw-btn ccw-gold ccw-next" data-act="next"></button>
  </div>
</div>`;

const CSS = `
.ccw { position: fixed; inset: 0; z-index: 60; overflow: auto; color: #3b2212; font-family: "Noto Sans Thai", Tahoma, "Leelawadee UI", sans-serif;
  background: #0f0c26 radial-gradient(ellipse at 50% -10%, #e9c36a55 0%, transparent 38%), linear-gradient(#17123a, #0b0919); }
.ccw .hidden { display: none !important; }
.ccw-app { max-width: 1200px; margin: 0 auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; min-height: 100%; box-sizing: border-box; }
.ccw-card { background: #f6ead0; border: 3px solid #3b2212; border-radius: 16px; box-shadow: 0 5px 0 #0007, inset 0 0 0 2px #fff7; }
.ccw-steps { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 10px; }
.ccw-step { display: flex; align-items: center; gap: 8px; font-weight: 700; color: #8a7254; cursor: pointer; }
.ccw-step .n { width: 30px; height: 30px; border-radius: 50%; border: 3px solid #8a7254; display: grid; place-items: center; background: #ecdcb8; }
.ccw-step.on { color: #3b2212; } .ccw-step.on .n { border-color: #3b2212; background: #f2a93b; }
.ccw-step.done .n { border-color: #3b2212; background: #cfe6a8; }
.ccw-line { width: 60px; height: 3px; background: #8a7254; border-radius: 2px; }
.ccw-page { display: none; flex: 1; gap: 12px; } .ccw-page.on { display: grid; }
.ccw-two { grid-template-columns: 1.2fr 1fr; }
.ccw-stage { position: relative; border: 3px solid #3b2212; border-radius: 18px; overflow: hidden; background: #26223a; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 460px; }
.ccw-bg_dressing .ccw-room { background: #26223a url('${MOD_DIR}ui/bg_dressing.webp') center / cover no-repeat; }
.ccw-bg_journey2 .ccw-journey { background: #26223a url('${MOD_DIR}ui/bg_journey2.webp') center bottom / cover no-repeat; }
.ccw-badge { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); background: #f6ead0; border: 2px solid #3b2212; border-radius: 20px; padding: 4px 14px; font-size: 14px; font-weight: 700; white-space: nowrap; z-index: 1; }
.ccw-look { height: min(72vh, 640px); max-width: 100%; }
.ccw-hero { height: min(66vh, 560px); max-width: 100%; }
.ccw-note { position: absolute; bottom: 70px; left: 50%; transform: translateX(-50%); background: #3b2212e6; color: #f6ead0; border-radius: 10px; padding: 6px 12px; font-size: 13px; display: none; }
.ccw-ctrl { position: absolute; bottom: 10px; display: flex; gap: 8px; }
.ccw-btn { border: 3px solid #3b2212; border-radius: 12px; background: #f6ead0; padding: 8px 16px; font: inherit; font-weight: 700; cursor: pointer; box-shadow: 0 3px 0 #0007; color: #3b2212; }
.ccw-btn:active { transform: translateY(2px); box-shadow: 0 1px 0 #0007; }
.ccw-gold { background: linear-gradient(#ffd77a, #f2a93b 55%, #c9761c); color: #3b1d05; font-size: 17px; padding: 10px 26px; }
.ccw-nav { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; }
.ccw-tip { font-size: 12px; color: #8a7254; } .ccw-err { flex: 1; text-align: center; }
.ccw h2 { margin: 0 0 10px; font-size: 18px; } .ccw h2 small { font-weight: 400; color: #8a7254; font-size: 13px; margin-left: 6px; flex: 1; }
.ccw-halves { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; min-height: 560px; }
.ccw-half { cursor: pointer; filter: brightness(.55) saturate(.7); transition: filter .15s; } .ccw-half:hover { filter: brightness(.8); }
.ccw-half.on { filter: none; box-shadow: 0 0 0 5px #f2a93b; }
.ccw-half canvas { height: min(62vh, 520px); max-width: 100%; }
.ccw-half .hname { position: absolute; top: 14px; font-size: 30px; font-weight: 800; color: #f6ead0; text-shadow: 0 3px 0 #000a; }
.ccw-half .pick { position: absolute; bottom: 14px; background: #f2a93b; border: 3px solid #3b2212; border-radius: 20px; padding: 4px 16px; font-weight: 800; display: none; }
.ccw-half.on .pick { display: block; }
.ccw-opts { padding: 14px; display: flex; flex-direction: column; gap: 8px; max-height: 76vh; overflow: hidden; }
.ccw-acc { border: 2px solid #3b2212; border-radius: 12px; background: #ecdcb8; display: flex; flex-direction: column; min-height: 0; }
.ccw-acc h2 { margin: 0; padding: 8px 12px; cursor: pointer; display: flex; align-items: baseline; user-select: none; }
.ccw-acc .arr { transform: rotate(-90deg); } .ccw-acc.open .arr { transform: none; }
.ccw-acc .body { display: none; overflow-y: auto; padding: 4px 12px 12px; min-height: 0; }
.ccw-acc.open { flex: 1 1 0; background: #f6ead0; box-shadow: 0 0 0 3px #f2a93b; } .ccw-acc.open .body { display: block; }
.ccw-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; } .ccw-grid.g5 { grid-template-columns: repeat(5, 1fr); }
.ccw-tile { aspect-ratio: 1; border: 2px solid #3b2212; border-radius: 10px; background: #fde3c0; cursor: pointer; overflow: hidden; position: relative; }
.ccw-tile img { width: 100%; height: 100%; object-fit: contain; padding: 4px 4px 16px; box-sizing: border-box; display: block; }
.ccw-tile .lbl { position: absolute; left: 0; right: 0; bottom: 0; background: #f6ead0ee; font-size: 11px; text-align: center; font-weight: 700; }
.ccw-tile.on { background: #ffe3a3; box-shadow: 0 0 0 4px #f2a93b; }
.ccw-ccard.on { background: #ffe3a3; box-shadow: 0 0 0 4px #f2a93b, 0 3px 0 #0005; }
.ccw-sw { display: flex; flex-wrap: wrap; gap: 7px; margin: 2px 0 10px; }
.ccw-hc { width: 30px; height: 30px; border-radius: 50%; border: 2px solid #3b2212; cursor: pointer; } .ccw-hc.on { box-shadow: 0 0 0 3px #f2a93b; }
.ccw-skt { width: 72px; cursor: pointer; text-align: center; border: 2px solid #3b2212; border-radius: 10px; background: #fde3c0; padding: 4px 2px 2px; }
.ccw-skt.on { background: #ffe3a3; box-shadow: 0 0 0 3px #f2a93b; }
.ccw-skt i { display: block; width: 34px; height: 34px; border-radius: 50%; border: 2px solid #3b2212; margin: 10px auto; } .ccw-skt b { display: block; font-size: 11px; }
.ccw-side { padding: 18px 18px 16px; display: flex; flex-direction: column; gap: 16px; }
.ccw-sec h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 2px dashed #c9b384; font-size: 19px; }
.ccw-ico { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: #f2a93b; border: 2px solid #3b2212; font-size: 14px; color: #3b1d05; }
.ccw-classes { display: grid; gap: 12px; }
.ccw-ccard { position: relative; border: 3px solid #3b2212; border-radius: 16px; background: #ecdcb8; cursor: pointer; display: grid; grid-template-columns: 96px 1fr; align-items: center; overflow: hidden; box-shadow: 0 3px 0 #0005; transition: transform .12s; }
.ccw-ccard:hover { transform: translateY(-2px); }
.ccw-ccard .pic { display: grid; place-items: center; background: radial-gradient(circle at 50% 35%, #4a3f78, #26223a); height: 96px; border-right: 3px solid #3b2212; }
.ccw-ccard .pic img { width: 88px; height: 88px; }
.ccw-ccard div { padding: 10px 14px; } .ccw-ccard b { font-size: 21px; display: block; margin-bottom: 2px; } .ccw-ccard div span { font-size: 13px; color: #6b5538; line-height: 1.35; display: block; }
.ccw-ccard .tick { position: absolute; top: 8px; right: 10px; width: 26px; height: 26px; border-radius: 50%; background: #f2a93b; border: 2px solid #3b2212; display: none; place-items: center; font-style: normal; font-size: 14px; font-weight: 800; color: #3b1d05; }
.ccw-ccard.on .tick { display: grid; }
.ccw-chips { display: flex; flex-wrap: wrap; gap: 7px; }
.ccw-chip { display: inline-flex; align-items: center; gap: 6px; background: #fffaf0; border: 2px solid #3b2212; border-radius: 999px; padding: 3px 12px 3px 8px; font-size: 13px; font-weight: 700; }
.ccw-chip small { font-weight: 400; color: #8a7254; font-size: 11px; } .ccw-chip i { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid #3b2212; }
.ccw-sum { margin-top: auto; padding-top: 4px; }
.ccw-namebox { display: flex; gap: 8px; } .ccw .ccw-namebox input { flex: 1; font: inherit; font-size: 16px; padding: 10px 12px; border: 3px solid #3b2212; border-radius: 12px; background: #fffaf0 !important; color: #3b2212 !important; -webkit-text-fill-color: #3b2212; text-shadow: none; box-shadow: none; }
.ccw .ccw-namebox input::placeholder { color: #8a7254 !important; -webkit-text-fill-color: #8a7254; opacity: 1; }
.ccw-count { font-size: 12px; color: #8a7254; text-align: right; }
@media (max-width: 900px) { .ccw-two { grid-template-columns: 1fr; } .ccw-halves { min-height: 360px; } .ccw-half canvas { height: 300px; } .ccw-stage { min-height: min(72vh, 560px); } .ccw-look, .ccw-hero { height: min(56vh, 460px); } .ccw-opts { max-height: none; } }
`;
