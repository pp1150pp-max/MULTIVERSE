// "ไปมิติอื่น" (owner 2026-11-30): The Seeker in nexus_city takes players to the other floors, one row per floor above
// (floor 2 now; a floor added to FLOOR_HUBS gets its row). Until then a navigator NPC by the fountain did it.
// Floor 2's rule is src/shared/floorGate.ts: the first trip is the quest (the way opens and the reward is mailed), then
// straight up. The server decides everything (Sim.floorTurnIn / floorTravel, server/world.ts).
import type { Game } from './Game';
import { currentBalance } from '../shared/balance';
import { navState } from '../shared/floorGate';
import { tutRewardText } from '../shared/tutorial';
import { FLOOR_HUBS, ZONES } from '../shared/data/zones';
import { imgUrl } from './img';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export class NavigatorUI {
  private readonly win: HTMLElement;
  private readonly body: HTMLElement;
  private drawn = '';

  constructor(private readonly g: Game) {
    this.win = el('div', 'panel hidden');
    this.win.id = 'nav-win';
    const head = el('div', 'panel-head');
    const close = el('button', '', '✕');
    close.onclick = () => this.close();
    head.append(el('span', '', 'ไปมิติอื่น'), close);
    this.body = el('div', 'quest-body');
    this.win.append(head, this.body);
    document.getElementById('hud')!.append(this.win);
  }

  get open(): boolean {
    return !this.win.classList.contains('hidden');
  }

  show(): void {
    this.drawn = '';
    this.win.classList.remove('hidden');
    this.update();
  }

  close(): void {
    this.win.classList.add('hidden');
  }

  update(): void {
    if (!this.open) return;
    // Walked away from The Seeker (or no longer in floor 1's town): the window closes.
    const n = this.g.backend.terrain.npcPos.seeker;
    if (!n || this.g.backend.zone.id !== FLOOR_HUBS[1] || Math.hypot(this.g.player.x - n.x, this.g.player.z - n.z) > 6) return this.close();
    const p = this.g.player;
    const b = currentBalance();
    const state = navState(p, b);
    const sig = JSON.stringify([state, this.g.backend.guest, b.floorGate]);
    if (sig === this.drawn) return;
    this.drawn = sig;
    const face = el('img', 'nav-portrait');
    face.src = imgUrl('/assets/sprites/paper/ui/npc/seeker.png');
    face.alt = '';
    face.style.cssText = 'width:64px;height:64px;border-radius:6px;float:left;margin:0 10px 6px 0';
    this.body.replaceChildren(face, el('div', 'quest-intro', 'เหนือเกาะแห่งนี้ยังมีมิติอื่นอีก… เลือกได้เลยว่าจะไปที่ไหน'));
    for (const [floor, hub] of Object.entries(FLOOR_HUBS)) {
      const f = Number(floor);
      if (f <= 1) continue;
      const row = el('div', 'nav-floor');
      row.style.cssText = 'clear:both;border-top:1px solid rgba(255,255,255,.12);padding-top:8px;margin-top:8px';
      row.append(el('div', 'quest-head', `ชั้น ${f} — ${ZONES[hub]?.nameTh ?? hub}`));
      // Only floor 2 has a way up so far; a later floor's rule goes here.
      if (f === 2) this.floor2(row, state);
      else row.append(el('div', 'quest-sub', 'ยังไม่เปิด'));
      this.body.append(row);
    }
  }

  private floor2(row: HTMLElement, state: ReturnType<typeof navState>): void {
    const b = currentBalance();
    if (state === 'locked') {
      const c = b.floorGate;
      row.append(el('div', 'quest-sub', `ยังไปไม่ได้ — ต้อง Lv.${c.minLevel}${c.needBoss && b.floorGateQuest ? ' และปราบหัวใจภูเขาไฟ' : ''}`));
      return;
    }
    if (state === 'closed') {
      row.append(el('div', 'quest-sub', 'คลื่นลมบนทะเลเมฆแรงเกินไป ทางขึ้นชั้น 2 ปิดอยู่ชั่วคราว ไว้ค่อยกลับมาใหม่'));
      return;
    }
    if (state === 'offer') {
      row.append(
        el('div', 'quest-intro', 'ภารกิจ: ทางสู่ทะเลเมฆ — เจ้าปราบหัวใจภูเขาไฟได้แล้ว ข้าจะเปิดทางให้เจ้าขึ้นไปยังท่าเรือมิติ'),
        el('div', 'quest-sub', `ไปครั้งแรกได้รางวัล (ส่งทางจดหมาย ของผูกตัวละคร): ${tutRewardText(b.floorGate.reward)}`),
      );
      if (this.g.backend.guest) {
        row.append(el('div', 'quest-sub tut-warn', 'Guest ไม่มีกล่องจดหมาย — สมัครสมาชิกก่อนจึงจะไปครั้งแรกได้ (ตัวละครนี้จะย้ายไปอยู่ในบัญชีใหม่)'));
        return;
      }
      const btn = el('button', 'primary', 'ไปท่าเรือมิติ');
      btn.onclick = () => {
        this.close();
        this.g.backend.floorTurnIn(); // the server opens the way, mails the reward, then takes them up
      };
      row.append(btn);
      return;
    }
    row.append(el('div', 'quest-sub', 'เรือพร้อมออกแล้ว กลับลงมาได้ทางประตูข้างประภาคาร'));
    const go = el('button', 'primary', 'ไปท่าเรือมิติ');
    go.onclick = () => {
      this.close();
      this.g.backend.floorTravel();
    };
    row.append(go);
  }
}
