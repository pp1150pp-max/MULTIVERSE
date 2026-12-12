import { DmgMeterUI } from './dmgMeterUI';
import { AdminPanel } from './adminPanel';
import * as THREE from 'three';
import { SHRINE_BUFF_NAME, shrinePct } from '../shared/treasure';
import type { ShrineKind } from '../shared/mapSchema';

/** "9:58" or "45 วิ". */
const fmtSecs = (sec: number): string => {
  const t = Math.max(0, Math.ceil(sec));
  return t >= 60 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} นาที` : `${t} วิ`;
};
import { HazardViews } from './hazards';
import { floorOf, inBossArena, islandAt, WARP_RANGE, warpPadNear, zoneById } from '../shared/data/zones';
import { POWER_CSS, POWER_ICON, fmtPower, powerColor, recShown, recommendedFor } from '../shared/power';
import { myPower } from './ui/powerHtml';

/** How near (world units) a portal must be for its Power badge to show. */
const PORTAL_BADGE_RANGE = 16;
import { autoBlocked } from '../shared/sim/autoplay';
import type { Vec2 } from '../shared/types';
import type { ZoneDef } from '../shared/data/zones';
import { NPC_IDS, NPC_TALK_RANGE, npcLook, type NpcId } from '../shared/data/npcs';
import { currentBalance } from '../shared/balance';
import { CAMERA_MAX_VIEW, CAMERA_MIN_VIEW, codeCamera } from '../shared/cameraTuning';
import { CloudEdge } from './cloudEdge';
import type { Player } from '../shared/sim/Player';
import type { Monster } from '../shared/sim/Monster';
import type { Loot } from '../shared/sim/Loot';
import { IDLE_INTENT, type Intent, type SimEvent } from '../shared/sim/types';
import type { Backend, ProjectileLike } from './backend';
import { CAM_UP, ISO_DIR, World } from './world';
import { restSpotNear, SUMMONER_HEIGHT, SUMMONER_RANGE } from '../shared/sim/terrain';
import { Input } from './input';
import { AimGuide, Effects } from './effects';
import { setTexShareRenderer } from './texShare';
import { Floating, countdown } from './floating';
import { MONSTERS } from '../shared/data/monsters';
import { Hud } from './hud';
import { initDraggableWindows } from './dragwindow';
import { AutoRing } from './autoRing';
import { AUTO_PX_PER_UNIT } from '../shared/sim/Player';
import { SpriteActor } from './SpriteActor';
import { sheets, uploadAllTextures } from './assets';
import { scanLazy, slowUpload } from './lowMem';
import { GameAudio } from './audio/gameAudio';
import { findPath } from './pathfind';
import { NpcWalk } from './walkTo';
import { PartyUI } from './party';
import { TradeUI } from './trade';
import { FriendsUI } from './friends';
import { CosmeticsUI } from './cosmetics';
import { shownCos } from './cosLook';
import { CashShopUI } from './cashShop';
import { ChannelUI } from './channels';
import { RoomUI } from './bossRoom';
import { QuestUI } from './quests';
import { QuestTracker } from './questTracker';
import { QuestWalker } from './questWalk';
import { TutorialUI } from './tutorial';
import { NpcDialog } from './npcDialog';
import { WarpGateWin } from './warpGateWin';
import { WARP_GATE_REACH } from '../shared/warpGate';
import { bossShortName } from '../shared/bossRoom';
import { MailUI } from './mail';
import { ReportUI } from './report';
import { MegaphoneUI } from './megaphone';
import { DailyUI } from './daily';
import { DailyQuestsUI } from './dailyQuests';
import { LeaderboardUI } from './leaderboard';
import { AlbumUI } from './cardAlbum';
import { NewsUI } from './news';
import { SkillWindow } from './skillWindow';
import { SystemMenu } from './sysmenu';
import { endEntryLoading, flashZoneLoading, preloadLoadingArt } from './loadingScreen';
import { LootView, MonsterView, PlayerView, ProjectileView, ViewSet } from './views';
import { isSoftwareRenderer } from '../shared/net/protocol';
import { isTouchMode } from './touch/device';
import { TouchControls, TOUCH_ATTACK } from './touch/controls';
import { TouchGestures } from './touch/gestures';
import { gfxOwnNumsOnly, gfxShakeOn, setSoftwareRender, setTouchProbe } from './gfxPrefs';
import { updateHudLayout } from './hudLayout';
import { PostFx } from './postFx';
import { keyHint } from './keybinds';
import { Hoshi } from './hoshi';
import { SCREEN_RIGHT, TO_CAMERA } from '../shared/isoProjection';

// Screen-space right / up projected onto the ground plane (they follow the camera's turn: at 45° exactly ±√½ as before).
const RIGHT = { x: SCREEN_RIGHT[0], z: SCREEN_RIGHT[1] };
const UP = { x: -TO_CAMERA[0], z: -TO_CAMERA[1] };
/** Touch drag-to-aim: dragging this far (px) off the button puts a ground-target skill (Meteor) at full range. */
const AIM_FULL_DRAG = 90;
/** Touch: with no monster tapped, skills and attacks aim at the nearest living monster this close (owner 2026-11-11). */
const AUTO_LOCK_RANGE = 10;
/** Touch: things are this much easier to hit with a finger than with the mouse (owner 2026-11-11). */
const TAP_SCALE = 1.5;

export type { Intent };

/** Something the player clicked to walk to and use. */
type ClickGoal =
  | { kind: 'loot'; id: number; x: number; z: number }
  | { kind: 'npc'; id: NpcId; x: number; z: number }
  | { kind: 'rest'; x: number; z: number }
  | { kind: 'gate'; x: number; z: number }
  | { kind: 'summoner'; x: number; z: number }
  | { kind: 'warp'; x: number; z: number }
  | { kind: 'chest'; id: string; x: number; z: number }
  | { kind: 'shrine'; id: string; x: number; z: number };

export interface Npc { id: NpcId; name: string; action: string; icon: string; role: string; portrait?: string; x: number; z: number; actor: SpriteActor }

/**
 * Draws the world and handles input, camera and HUD. The world itself comes from the server
 * through a Backend; all game rules live in src/shared and run there.
 */
export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  /** The zone currently drawn. Rebuilt when the backend moves us through a portal. */
  zone: ZoneDef;
  /** The backend's zoneSeq when this zone (or channel) was drawn. */
  private zoneSeq = 0;
  world: World;
  readonly input: Input;
  readonly fx: Effects;
  readonly floating: Floating;
  readonly hud: Hud;
  /** Hoshi the mascot: tutor, reactions, announcements (hoshi.ts). */
  readonly hoshi: Hoshi;
  readonly sysMenu: SystemMenu;
  readonly party: PartyUI;
  readonly trade: TradeUI;
  readonly friends: FriendsUI;
  readonly cosmetics: CosmeticsUI;
  readonly cashShop: CashShopUI;
  readonly channels: ChannelUI;
  readonly rooms: RoomUI;
  readonly quests: QuestUI;
  readonly questTracker: QuestTracker;
  /** The quest tracker's 📍: walking to where a quest is done, map after map. */
  readonly questWalk = new QuestWalker(this);
  readonly tutorial: TutorialUI;
  readonly npcDialog: NpcDialog;
  /** The warp gate's floor-select window (src/client/warpGateWin.ts). */
  readonly warpWin = new WarpGateWin((floor) => this.backend.warpTravel(floor));
  readonly mailUI: MailUI;
  readonly report: ReportUI;
  readonly megaphone: MegaphoneUI;
  readonly daily: DailyUI;
  readonly dailyQuests: DailyQuestsUI;
  readonly leaderboard: LeaderboardUI;
  readonly album: AlbumUI;
  readonly news: NewsUI;
  readonly dmgMeter: DmgMeterUI;
  /** Owner / GM: the admin mode panel (F10). */
  readonly adminPanel: AdminPanel;
  readonly skillWin: SkillWindow;
  /** Another player under the mouse (when no monster or usable thing is): a left click offers a party invite. */
  private hoveredPlayer: Player | null = null;
  /** The left button went down on a player: no basic attack until it is let go. */
  private playerClick = false;
  npcs: Npc[] = [];
  /** The Seeker's intro is shown only when you talk to him. */
  metSeeker = true;
  autoPlay = false;
  /** The "พักหน้าจอ" rest screen is up (src/client/ui/autoSummary.ts): the loop skips drawing. */
  restScreen = false;
  private readonly hazardViews: HazardViews;
  /** Waypoints left from a click on the full map (empty = not walking anywhere). */
  mapRoute: Vec2[] = [];
  /** Stuck check for the map walk: closest distance to the next waypoint and when it last got closer. */
  private routeBest = Infinity;
  private routeBestAt = 0;
  /** Where Auto was switched on: the centre of its farming circle (the server keeps its own copy). */
  private autoAnchor: { x: number; z: number } | null = null;
  private autoRing!: AutoRing;
  hovered: Monster | null = null;
  /** A drop, NPC or rest spot under the mouse (only when no monster is): a left click walks there and uses it. */
  private hoverUse: ClickGoal | null = null;
  /** True while the player stands near an NPC (no window open): the touch "พูดคุย" button shows (owner 2026-11-12). */
  talkReady = false;
  /** Where a left click sent the player: walk there, then pick up / talk / rest on arrival. */
  private goal: ClickGoal | null = null;
  private readonly npcWalk = new NpcWalk();
  mouseWorld: Vec2 = { x: 0, z: 0 };
  /** Touch: the monster tapped to lock on to (its id), or null = aim at the nearest one. */
  private lockId: number | null = null;
  /** Red circle under the locked monster (touch). */
  private lockRing!: AutoRing;
  private skillRing!: AutoRing;
  /** Radius of the ring shown while the mouse is on a skill button, or null. */
  private skillRingR: number | null = null;
  /** Touch: the aim line / ground circle while a finger drags off a skill button. */
  aimGuide!: AimGuide;
  touch!: TouchControls;

  /** Camera zoom: world units shown top to bottom; starts at the standard (currentBalance().camera.view). */
  private viewSize = codeCamera().view;
  /** Seconds since the player last zoomed (wheel or pinch), for the glide back to the standard. */
  private zoomIdle = 0;
  /** The player has zoomed at least once; until then the view follows /admin's standard as it loads or changes. */
  private zoomTouched = false;
  /** True while two fingers pinch: the camera holds its zoom until they lift. */
  zoomHeld = false;
  private readonly camTarget = new THREE.Vector3();
  /** Seconds left of a hit's freeze (fxLayer.ts): effects and animation clocks stop, positions keep moving. */
  private hitstopT = 0;
  private shakeT = 0;
  private shakeAmt = 0;
  private readonly sound = new GameAudio();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly tmp = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private readonly playerViews: ViewSet<Player, PlayerView>;
  private readonly monsterViews: ViewSet<Monster, MonsterView>;
  private readonly projectileViews: ViewSet<ProjectileLike, ProjectileView>;
  private readonly lootViews: ViewSet<Loot, LootView>;
  private last = 0;
  /** Frames drawn so far, up to 3: the first entry's loading screen lifts after the third. */
  private frames = 0;
  /** The corner shade, map tone and sun shafts over the finished picture (docs/systems/shaders.md). */
  private readonly postFx = new PostFx();
  /** Clouds around the screen edge while zoomed out (cloudEdge.ts, owner 2026-12-10). */
  private readonly cloudEdge: CloudEdge;
  /** Scratch for the light layer: the screen's right and up in the world, and where the camera looks along them. */
  private readonly screenAxis = new THREE.Vector3();
  private readonly postGround = new THREE.Vector2();

  constructor(container: HTMLElement, readonly backend: Backend) {
    this.zone = backend.zone;
    this.zoneSeq = backend.zoneSeq;
    preloadLoadingArt();
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    setTexShareRenderer(this.renderer);
    // A mount seen on the front diagonal is cut in two around its rider (cosmeticViews.ts).
    this.renderer.localClippingEnabled = true;
    container.prepend(this.renderer.domElement);
    this.cloudEdge = new CloudEdge(this.renderer.domElement);

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.OrthographicCamera(-aspect, aspect, 1, -1, 0.1, 400);
    this.updateProjection();

    this.world = new World(this.scene, backend.terrain);
    this.world.bakeMap(this.renderer);
    this.input = new Input(this.renderer.domElement);
    this.fx = new Effects(this.scene);
    this.fx.layerHooks = {
      me: () => this.player.id,
      shake: (a) => this.shake(a),
      hitstop: (sec) => { this.hitstopT = Math.max(this.hitstopT, sec); },
    };
    this.fx.posOf = (id) => this.backend.players.find((p) => p.id === id) ?? null;
    this.fx.skinKeyOf = (id) => {
      const p = this.backend.players.find((q) => q.id === id);
      const def = p && shownCos(p, 'skin');
      return def && def.cls === p.cls.id ? def.skinKey : undefined;
    };
    this.fx.levelUpOf = (id) => {
      const p = this.backend.players.find((q) => q.id === id);
      return p && shownCos(p, 'levelup')?.id;
    };
    this.fx.dashOf = (id) => {
      const p = this.backend.players.find((q) => q.id === id);
      return p && shownCos(p, 'dash')?.id;
    };
    this.fx.ghostOf = (id) => {
      const v = this.viewById(id);
      return v instanceof PlayerView ? v.ghost() : null;
    };
    this.autoRing = new AutoRing(this.scene);
    this.lockRing = new AutoRing(this.scene, '#ff4a3a');
    this.skillRing = new AutoRing(this.scene, '#ffcf5a');
    this.aimGuide = new AimGuide(this.scene);
    this.hazardViews = new HazardViews(this.scene);
    this.floating = new Floating(document.getElementById('float-layer')!);

    this.camTarget.set(this.player.x, 0, this.player.z);

    this.playerViews = new ViewSet((p) => new PlayerView(p, this.scene, p === this.backend.me));
    this.monsterViews = new ViewSet((m) => new MonsterView(m, this.scene));
    this.projectileViews = new ViewSet((pr) => new ProjectileView(pr, this.scene, this.fx));
    this.lootViews = new ViewSet((l) => new LootView(l, this.scene, this.fx));
    this.syncViews();
    this.placeNpcs();

    this.hud = new Hud(this);
    this.hoshi = new Hoshi(this);
    this.sysMenu = new SystemMenu(this);
    this.party = new PartyUI(this);
    this.trade = new TradeUI(this);
    this.friends = new FriendsUI(this);
    this.cosmetics = new CosmeticsUI(this);
    this.cashShop = new CashShopUI(this);
    this.channels = new ChannelUI(this);
    this.rooms = new RoomUI(this);
    this.quests = new QuestUI(this, () => this.hud.openDialog());
    this.questTracker = new QuestTracker(this);
    // The merchant's / blacksmith's / keeper's / broker's button on a quest card opens their window inside the talk window too, when /admin has it on.
    this.tutorial = new TutorialUI(this, (id) => (id === 'merchant' && this.npcDialog.shopInTalk ? this.npcDialog.openShop(id)
      : id === 'blacksmith' && this.npcDialog.forgeInTalk ? this.npcDialog.openForge(id)
      : id === 'keeper' && this.npcDialog.stashInTalk && !this.backend.guest ? this.npcDialog.openStash(id)
      : id === 'broker' && this.npcDialog.marketInTalk ? this.npcDialog.openMarket(id)
      : this.hud.openNpcWindow(id)));
    this.npcDialog = new NpcDialog(this);
    this.mailUI = new MailUI(this);
    this.report = new ReportUI(this);
    this.megaphone = new MegaphoneUI(this);
    this.daily = new DailyUI(this);
    this.dailyQuests = new DailyQuestsUI(this);
    this.album = new AlbumUI(this);
    this.news = new NewsUI(this);
    this.dmgMeter = new DmgMeterUI(this);
    this.adminPanel = new AdminPanel(this);
    this.leaderboard = new LeaderboardUI(this);
    this.skillWin = new SkillWindow(this);
    initDraggableWindows(document.getElementById('hud')!);
    this.touch = new TouchControls(this);
    new TouchGestures(this, this.renderer.domElement);
    setTouchProbe(isTouchMode);
    this.checkGpu();
    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.updateProjection();
    });
  }

  /** Our character. Always read it from here (the backend owns it). */
  get player(): Player { return this.backend.me; }
  get monsters(): readonly Monster[] { return this.backend.monsters; }
  get loots(): readonly Loot[] { return this.backend.loots; }
  get time(): number { return this.backend.time; }

  start(): void {
    this.resumeAuto();
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  private loop = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt);
    // Low-memory mode: load the monsters and classes now on screen, free those long gone.
    scanLazy(this.scene, now);
    // The rest screen covers everything in black: the world keeps up with the server, but nothing is drawn (battery).
    if (!this.restScreen || this.frames < 3) {
      this.renderer.render(this.scene, this.camera);
      // Where the camera looks along the screen's right and up (world units; the cloud shadows stay on the ground).
      const ax = this.screenAxis;
      this.postGround.set(
        this.camTarget.dot(ax.set(1, 0, 0).applyQuaternion(this.camera.quaternion)),
        this.camTarget.dot(ax.set(0, 1, 0).applyQuaternion(this.camera.quaternion)),
      );
      this.postFx.draw(this.renderer, this.zone, dt, this.postGround, this.viewSize);
      // Clouds hang in the world, so they need where the camera looks (cloudEdge.ts).
      this.cloudEdge.update(this.viewSize, currentBalance().camera, dt, this.postGround);
    }
    if (this.frames < 3) {
      this.frames++;
      // Behind the first entry's loading screen: send every texture to the GPU and build the shaders
      // now, so nothing appears blank (or hitches) the first time it comes on screen.
      if (this.frames === 1) {
        // Low-memory mode (lowMem.ts): each picture goes up the first time it is drawn instead (an iPhone crashed here).
        if (!slowUpload()) uploadAllTextures(this.renderer);
        this.renderer.compile(this.scene, this.camera);
        this.postFx.warm(this.renderer);
      }
      if (this.frames === 3) endEntryLoading();
    }
    this.input.endFrame();
    this.backend.drewFrame?.(now);
    requestAnimationFrame(this.loop);
  };

  /** Tells the server which GPU draws the game, and the player when it's drawn on the CPU (very slow). */
  private checkGpu(): void {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    this.backend.reportGpu?.(name);
    if (isSoftwareRenderer(name)) {
      setSoftwareRender(true); // the shader effects stay off (gfxPrefs.ts)
      this.hud.chatLine('', '⚠ เบราว์เซอร์กำลังวาดเกมด้วย CPU ไม่ได้ใช้การ์ดจอ เกมจึงกระตุก — เปิด "ใช้การเร่งกราฟิกเมื่อพร้อมใช้งาน" (Use graphics acceleration when available) ในการตั้งค่าเบราว์เซอร์ › ระบบ แล้วปิด-เปิดเบราว์เซอร์ใหม่', 60_000);
    }
  }

  // ------------------------------------------------------------ helpers

  /** Draws a ring of this radius around the player while the mouse is on a skill button; null hides it. */
  showSkillRange(radius: number | null): void {
    this.skillRingR = radius;
  }

  shake(amount: number): void {
    if (!gfxShakeOn()) return; // the player's graphics window
    this.shakeAmt = Math.max(this.shakeAmt, amount);
    this.shakeT = 0.3;
  }

  toScreen(x: number, y: number, z: number): { sx: number; sy: number; on: boolean } {
    this.tmp.set(x, y, z).project(this.camera);
    const sx = ((this.tmp.x + 1) / 2) * window.innerWidth;
    const sy = ((1 - this.tmp.y) / 2) * window.innerHeight;
    const on = sx > -80 && sx < window.innerWidth + 80 && sy > -80 && sy < window.innerHeight + 80;
    return { sx, sy, on };
  }

  /** G key or a click on the scroll in the bag: Auto Play and a clicked walk would cancel the cast, so stop both first. */
  useReturnScroll(): void {
    if (!this.player.alive || this.player.castT > 0) return;
    if (this.player.stoneCount('return_scroll') < 1) {
      this.hud.log('ไม่มีม้วนคัมภีร์กลับเมือง — ซื้อได้ที่พ่อค้า', '#ff8a6a');
      return;
    }
    if (this.autoPlay) this.toggleAuto(false, 'ปิด Auto Play — กำลังร่ายม้วนคัมภีร์กลับเมือง');
    this.goal = null;
    this.backend.useReturnScroll();
  }

  /** Step through the warp circle you stand at. Auto Play stops first, as on a map change: its circle stays on the other side of the water. */
  /** The warp gate: its floor-select window (the server decides when a floor is chosen). */
  private openWarpWin(): void {
    this.warpWin.show(this.player, floorOf(this.backend.zone));
  }

  private useWarp(): void {
    if (this.autoPlay) this.toggleAuto(false, 'ปิด Auto Play — ใช้วงวาร์ป');
    this.backend.useWarp();
  }

  toggleAuto(force?: boolean, offMsg = 'ปิด Auto Play'): void {
    if (!this.zone.allowAutoPlay) {
      this.hud.log('พื้นที่นี้ไม่รองรับ Auto Play', '#ff8a6a');
      return;
    }
    const blocked = (force ?? !this.autoPlay) ? autoBlocked(this.zone, [], this.player) : null;
    if (blocked) {
      this.hud.log(blocked, '#ff8a6a');
      return;
    }
    this.autoPlay = force ?? !this.autoPlay;
    if (this.autoPlay) {
      this.autoAnchor = { x: this.player.x, z: this.player.z };
      // Auto takes over from a map/quest walk (owner 2026-11-29: turning Auto on ends the trip).
      this.questWalk.cancel();
      this.mapRoute = [];
    }
    this.backend.setAuto(this.autoPlay);
    this.hud.log(this.autoPlay ? 'เปิด Auto Play — โจมตีเองได้ตลอด · เดินเองเมื่อไหร่ Auto จะปิด' : offMsg, '#9fd8ff');
  }

  /** Auto as the server has it after joining / reconnecting (no message to the server: it is already so). */
  private resumeAuto(): void {
    this.autoPlay = this.backend.takeAutoResume();
    if (!this.autoPlay) return;
    this.autoAnchor = { x: this.player.x, z: this.player.z };
    this.hud.log('Auto Play ยังเปิดอยู่ (ต่อจากก่อนหลุดการเชื่อมต่อ)', '#9fd8ff');
  }

  respawn(): void {
    // Also checked here in case the death event arrived while the tab was hidden.
    if (this.autoPlay) this.toggleAuto(false, 'ปิด Auto Play — ตัวละครตาย');
    this.backend.respawn();
  }

  npcDistance(id: NpcId): number {
    return this.backend.npcDistance(id);
  }

  /** Walk to a point picked on the full map, around trees and rocks. False if there is no way there. */
  walkTo(x: number, z: number, autoOffMsg = 'ปิด Auto Play — เดินตามแผนที่'): boolean {
    const p = this.player;
    this.questWalk.cancel();
    if (!p.alive) return false;
    const route = findPath(this.backend.terrain, { x: p.x, z: p.z }, { x, z });
    if (!route) {
      this.hud.log('ไปจุดนั้นไม่ได้', '#ff8a6a');
      return false;
    }
    if (this.autoPlay) this.toggleAuto(false, autoOffMsg);
    this.mapRoute = route;
    this.routeBest = Infinity;
    this.routeBestAt = performance.now();
    const end = route[route.length - 1];
    this.fx.marker(end.x, end.z);
    return true;
  }

  /** Feeds the next map-walk waypoint into the intent, and drops the route when done or stuck. */
  private followRoute(intent: Intent): Intent {
    const p = this.player;
    if (intent.move || intent.moveTo) {
      this.mapRoute = []; // walking by hand takes over
      this.questWalk.cancel();
      return intent;
    }
    while (this.mapRoute.length) {
      const next = this.mapRoute[0];
      const d = Math.hypot(next.x - p.x, next.z - p.z);
      if (d > (this.mapRoute.length > 1 ? 0.6 : 0.2)) {
        const now = performance.now();
        if (d < this.routeBest - 0.2) {
          this.routeBest = d;
          this.routeBestAt = now;
        } else if (now - this.routeBestAt > 2000) {
          this.mapRoute = [];
          this.questWalk.cancel();
          this.hud.log('ทางถูกขวาง — หยุดเดิน', '#ff8a6a');
          return intent;
        }
        return { ...intent, moveTo: { x: next.x, z: next.z } };
      }
      this.mapRoute.shift();
      this.routeBest = Infinity;
      this.routeBestAt = performance.now();
    }
    return intent;
  }

  dropFromBag(i: number): void {
    this.backend.drop(i);
  }

  private placeNpcs(): void {
    for (const n of this.npcs) {
      this.scene.remove(n.actor.group);
      n.actor.dispose();
    }
    this.npcs = [];
    for (const id of NPC_IDS) {
      const pos = this.backend.terrain.npcPos[id];
      if (!pos) continue;
      // The harbour's NPCs have their own names and pictures (npcLook).
      const look = npcLook(id, this.backend.zone.town);
      const actor = new SpriteActor(sheets[look.sheet] ?? sheets[id], 1.95, 0.4);
      actor.group.position.set(pos.x, 0, pos.z);
      actor.face(-1, -1);
      this.scene.add(actor.group);
      this.npcs.push({ id, name: look.name, action: look.action, icon: look.icon, role: look.role, portrait: look.portrait, x: pos.x, z: pos.z, actor });
    }
  }

  /**
   * The NPCs this player sees: all of them. (A navigator by nexus_city's fountain, seen only by whoever could go up, stood
   * there until 2026-11-30; The Seeker's "ไปมิติอื่น" took his place and he is no longer in NPC_IDS.)
   */
  get shownNpcs(): Npc[] {
    return this.npcs;
  }

  /** The backend moved us to another zone: redraw the map, camp and everything in it. */
  private changeZone(): void {
    // Once the player can see the map, tell the server: a boss room / wave run starts its countdown when everyone has (owner 2026-11-24).
    flashZoneLoading(this.player.cls.id, floorOf(this.backend.zone), () => this.backend.zoneReady());
    this.mapRoute = [];
    this.goal = null;
    this.world.dispose();
    this.zone = this.backend.zone;
    this.zoneSeq = this.backend.zoneSeq;
    this.world = new World(this.scene, this.backend.terrain);
    this.world.bakeMap(this.renderer);
    this.placeNpcs();
    this.syncViews();
    this.camTarget.set(this.player.x, 0, this.player.z);
    // Off after a portal (the server turns it off too); still on after a reconnect if the server kept farming.
    this.resumeAuto();
    this.hovered = null;
    this.lockId = null;
    this.hud.onZoneChanged();
    // A quest trip through the portal goes on in this map (after the reset above, on this map's terrain).
    this.questWalk.onZone();
  }

  private updateProjection(): void {
    const aspect = window.innerWidth / window.innerHeight;
    const h = this.viewSize / 2;
    this.camera.left = -h * aspect;
    this.camera.right = h * aspect;
    this.camera.top = h;
    this.camera.bottom = -h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ simulation → screen

  private syncViews(): void {
    this.playerViews.sync(this.backend.players);
    this.monsterViews.sync(this.backend.monsters);
    this.projectileViews.sync(this.backend.projectiles);
    this.lootViews.sync(this.backend.loots);
  }

  private viewById(id: number): PlayerView | MonsterView | undefined {
    for (const v of this.playerViews.values()) if (v.p.id === id) return v;
    for (const v of this.monsterViews.values()) if (v.m.id === id) return v;
    return undefined;
  }

  private handleEvent(ev: SimEvent): void {
    const me = this.player.id;
    if ('to' in ev && ev.to !== undefined && ev.to !== me) return;
    this.sound.onEvent(ev, this.backend);
    switch (ev.t) {
      case 'fx':
        (this.fx[ev.name] as (...a: unknown[]) => void).apply(this.fx, ev.args as unknown[]);
        break;
      case 'text':
        // Your own "+N สำเร็จ!" over the head would pop up mid-screen before the blacksmith window shows the
        // result (owner 2026-11-18): while that window is open it shows the result itself. Others still see it.
        if ((ev.cls === 'enh' || ev.cls === 'enhfail') && this.hud.forgeShown
          && Math.abs(ev.x - this.player.x) < 1 && Math.abs(ev.z - this.player.z) < 1) break;
        // "Only my damage numbers" (graphics window), as the server's /admin switch: `by` = who dealt or took it.
        // No `by` = not a damage number.
        if (ev.by !== undefined && ev.by !== this.player.id && gfxOwnNumsOnly()) break;
        // A worn level-up style draws its own "LEVEL UP !" title: no floating text on top of it (not worn = the old one).
        if (ev.cls === 'lvl' && ev.text === 'LEVEL UP!' && this.fx.drewLevelUpTitle(ev.x, ev.z)) break;
        if (ev.to === me && (ev.text === 'กระเป๋าเต็ม' || ev.text === 'ช่องประเภทใช้งานเต็ม')) this.hoshi.event('bagFull');
        this.floating.text(ev.x, ev.y, ev.z, ev.text, ev.cls, ev.life, ev.on, ev.dot && ev.by === me ? ev.dot : undefined);
        break;
      case 'shake':
        this.shake(ev.amount);
        break;
      case 'log':
        this.hud.log(ev.msg, ev.color);
        if (ev.to === me) this.hoshi.onLog(ev.msg);
        break;
      case 'autoOff':
        this.autoPlay = false;
        this.hud.log(ev.msg, '#ff8a6a');
        this.hud.autoSummary.autoStopped(ev.msg);
        // Not when the player asked for it (the return scroll).
        if (!ev.msg.includes('ม้วนคัมภีร์')) this.hoshi.event('autoOff', { why: ev.msg.split('—').pop()?.trim() ?? '' });
        break;
      case 'banner':
        this.hud.banner(ev.text, ev.sub, ev.color);
        break;
      case 'bossSpawn':
        this.hud.banner(`${ev.name} ปรากฏตัวแล้ว!`, `ที่ส่วนลึกของ${this.backend.zone.nameTh}`, '#ff9a6a');
        this.hoshi.event('bossSpawn', { boss: ev.name });
        break;
      case 'flash':
        this.viewById(ev.id)?.actor.flash();
        break;
      case 'anim': {
        const v = this.viewById(ev.id);
        if (v instanceof PlayerView) v.onAnim(ev);
        // A monster winding up, or a floor 2 boss's move: only sheets with those frames (the paper monsters) show it.
        else if (v) v.onAnim(ev.name, ev.duration);
        break;
      }
      case 'got':
        this.hud.claimWin.show(ev);
        break;
      case 'item':
        this.hud.logItem(ev.item);
        if (ev.item.rarity === 'legendary') this.hoshi.event('rare', { item: ev.item.name });
        this.hud.markInventory();
        break;
      case 'inventory':
      case 'stash':
        this.hud.markInventory();
        break;
      case 'died': {
        const v = this.viewById(ev.id);
        if (v instanceof PlayerView) v.onDied();
        if (ev.id === me) {
          this.hud.showDeath();
          this.hoshi.event('die');
          // Otherwise Auto walks straight back to the farm spot after respawning.
          if (this.autoPlay) this.toggleAuto(false, 'ปิด Auto Play — ตัวละครตาย');
        }
        break;
      }
      case 'revived': {
        const v = this.viewById(ev.id);
        if (v instanceof PlayerView) v.onRevived();
        if (ev.id === me) this.hud.hideDeath();
        break;
      }
    }
  }

  // ------------------------------------------------------------ frame

  private manualIntent(): Intent {
    const i = this.input;
    let mx = 0;
    let my = 0;
    if (i.down('KeyW') || i.down('ArrowUp')) my += 1;
    if (i.down('KeyS') || i.down('ArrowDown')) my -= 1;
    if (i.down('KeyD') || i.down('ArrowRight')) mx += 1;
    if (i.down('KeyA') || i.down('ArrowLeft')) mx -= 1;
    // The on-screen joystick (touch) when no walking key is held: any direction, always full speed.
    const st = i.stick;
    const sx = mx || my ? mx : st?.x ?? 0;
    const sy = mx || my ? my : st?.y ?? 0;
    let move: Vec2 | null = null;
    if (sx || sy) {
      const x = RIGHT.x * sx + UP.x * sy;
      const z = RIGHT.z * sx + UP.z * sy;
      const l = Math.hypot(x, z);
      if (l > 1e-6) move = { x: x / l, z: z / l };
    }
    // The touch attack button cancels a tapped walk, as attacking does with the mouse.
    const touchAttack = i.down(TOUCH_ATTACK);
    if (touchAttack) {
      this.goal = null;
      this.mapRoute = [];
      this.questWalk.cancel();
    }
    let moveTo: Vec2 | null = null;
    // Walking by hand or right-clicking forgets a clicked goal; otherwise keep walking to it.
    if (move || i.rmb) {
      this.goal = null;
      this.questWalk.cancel();
    }
    if (this.goal) {
      const to = this.goal.kind === 'npc' ? this.npcWalk.aim(this.backend.terrain, this.player, this.goal) : this.goal;
      moveTo = { x: to.x, z: to.z };
    }
    if (i.rmb) {
      moveTo = { ...this.mouseWorld };
      if (i.rmbPressed) this.fx.marker(moveTo.x, moveTo.z);
    }
    const h = this.hovered;
    const skills = (['q', 'e', 'r'] as const).filter((k) => i.down(`Key${k.toUpperCase()}`));
    return {
      move,
      moveTo,
      aim: i.aimOverride ? { ...i.aimOverride } : h ? { x: h.x, z: h.z } : isTouchMode() ? this.facingPoint() : { ...this.mouseWorld },
      basic: (i.lmb && !this.goal && !this.playerClick) || touchAttack,
      skills,
      dash: i.pressed('Space'),
      potion: i.pressed('Digit1') ? 'hp' : i.pressed('Digit2') ? 'mp' : null,
    };
  }

  private updateMouse(): void {
    this.ndc.set((this.input.mouseX / window.innerWidth) * 2 - 1, -(this.input.mouseY / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.ground, this.tmp)) this.mouseWorld = { x: this.tmp.x, z: this.tmp.z };

    // Touch: nothing is "under the mouse". The target is the tapped monster or the nearest one.
    if (isTouchMode()) {
      this.hovered = this.touchTarget();
      this.hoverUse = null;
      this.hoveredPlayer = null;
      document.body.classList.remove('cursor-attack', 'cursor-use');
      return;
    }
    const pxPerUnit = window.innerHeight / this.viewSize;
    const best = this.monsterAt(this.input.mouseX, this.input.mouseY, pxPerUnit);
    this.hovered = best;
    this.hoverUse = best ? null : this.findUsable(pxPerUnit);
    this.hoveredPlayer = best || this.hoverUse ? null : this.findPlayer(pxPerUnit);
    document.body.classList.toggle('cursor-attack', !!best);
    document.body.classList.toggle('cursor-use', !!this.hoverUse);
  }

  /** The living monster at screen point (sx, sy), if any. `scale` widens the hit circle (fingers). */
  private monsterAt(sx: number, sy: number, pxPerUnit: number, scale = 1): Monster | null {
    let best: Monster | null = null;
    let bd = Infinity;
    for (const m of this.monsters) {
      // One that can't be hit (under the ground, faded out) is not picked.
      if (!m.alive || m.untargetable) continue;
      const s = this.toScreen(m.x, m.def.height * 0.3, m.z);
      const d = Math.hypot(s.sx - sx, s.sy - sy);
      const r = Math.max(18, m.def.height * 0.4 * pxPerUnit) * scale;
      if (d < r && d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /** Touch: the monster attacks and skills go to — the tapped one while it lives, else the nearest within AUTO_LOCK_RANGE. */
  private touchTarget(): Monster | null {
    if (this.lockId !== null) {
      const m = this.monsters.find((x) => x.id === this.lockId);
      // The locked one can't be hit right now: the nearest other meanwhile, the lock kept for when it is back.
      if (!m?.alive) this.lockId = null;
      else if (!m.untargetable) return m;
    }
    const p = this.player;
    let best: Monster | null = null;
    let bd = AUTO_LOCK_RANGE;
    for (const m of this.monsters) {
      if (!m.alive || m.untargetable) continue;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /**
   * Touch drag-to-aim: a finger dragged (dx, dy) screen pixels off a button aims from the player toward the
   * ground under the player's screen spot plus that drag. Returns the aimed offset from the player in world
   * units: `range` long, or for a skill that lands on a spot (`byDrag`), longer the further the finger goes
   * (full range at AIM_FULL_DRAG px).
   */
  dragAimOffset(dx: number, dy: number, range: number, byDrag: boolean): Vec2 {
    const p = this.player;
    const v = this.tmp.set(p.x, 0, p.z).project(this.camera);
    this.ndc.set(v.x + (dx / window.innerWidth) * 2, v.y - (dy / window.innerHeight) * 2);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    let x = RIGHT.x * dx - UP.x * dy;
    let z = RIGHT.z * dx - UP.z * dy;
    if (this.raycaster.ray.intersectPlane(this.ground, this.tmp)) {
      x = this.tmp.x - p.x;
      z = this.tmp.z - p.z;
    }
    const l = Math.hypot(x, z) || 1;
    const dist = byDrag ? range * Math.min(1, Math.max(0.15, Math.hypot(dx, dy) / AIM_FULL_DRAG)) : range;
    return { x: (x / l) * dist, z: (z / l) * dist };
  }

  /** A point a few steps ahead of where the player faces (touch, with no monster to aim at). */
  private facingPoint(): Vec2 {
    const p = this.player;
    const l = Math.hypot(p.faceX, p.faceZ) || 1;
    return { x: p.x + (p.faceX / l) * 3, z: p.z + (p.faceZ / l) * 3 };
  }

  /** Touch: a quick tap on the game at screen point (sx, sy). A monster locks on (tap it again to let go),
   *  a drop / NPC / rest spot / boss altar is walked to and used, another player opens the player menu,
   *  and open ground is walked to. A tap never attacks: that's the attack button's job. */
  tapAt(sx: number, sy: number): void {
    if (!this.player.alive || this.hud.dialogOpen) return;
    const pxPerUnit = window.innerHeight / this.viewSize;
    const m = this.monsterAt(sx, sy, pxPerUnit, TAP_SCALE);
    if (m) {
      this.lockId = this.lockId === m.id ? null : m.id;
      return;
    }
    const use = this.findUsable(pxPerUnit, sx, sy, TAP_SCALE);
    if (use) {
      this.mapRoute = [];
      this.questWalk.cancel();
      this.goal = use;
      this.fx.marker(use.x, use.z);
      return;
    }
    const other = this.findPlayer(pxPerUnit, sx, sy, TAP_SCALE);
    if (other) {
      this.party.playerMenu(other, sx, sy);
      return;
    }
    this.lockId = null;
    this.ndc.set((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.ground, this.tmp)) return;
    this.goal = null;
    this.walkTo(this.tmp.x, this.tmp.z, 'ปิด Auto Play — เดินเอง');
  }

  /** Camera zoom (world units shown top to bottom), as the mouse wheel and the pinch set it. */
  get zoom(): number {
    return this.viewSize;
  }

  set zoom(v: number) {
    this.viewSize = Math.max(CAMERA_MIN_VIEW, Math.min(CAMERA_MAX_VIEW, v));
    this.zoomIdle = 0;
    this.zoomTouched = true;
    this.updateProjection();
  }

  /**
   * Zoomed out past the standard and left alone for /admin's seconds: glide back to the standard (owner 2026-12-10,
   * cameraTuning.ts). Zoomed in closer stays. Before the player ever zooms, the view just follows the standard.
   */
  private easeZoomBack(dt: number): void {
    const cam = currentBalance().camera;
    if (!this.zoomTouched) {
      if (this.viewSize !== cam.view) {
        this.viewSize = cam.view;
        this.updateProjection();
      }
      return;
    }
    if (!cam.snapBack || this.zoomHeld || this.viewSize <= cam.view) return;
    this.zoomIdle += dt;
    if (this.zoomIdle < cam.delaySec) return;
    const next = cam.view + (this.viewSize - cam.view) * Math.exp(-cam.returnRate * dt);
    this.viewSize = next - cam.view < 0.01 ? cam.view : next;
    this.updateProjection();
  }

  /** Another player at screen point (sx, sy) (default: under the mouse), if any. */
  private findPlayer(pxPerUnit: number, sx = this.input.mouseX, sy = this.input.mouseY, scale = 1): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const o of this.backend.players) {
      if (o === this.player) continue;
      const s = this.toScreen(o.x, 0.9, o.z);
      const d = Math.hypot(s.sx - sx, s.sy - sy);
      if (s.on && d < Math.max(20, 0.6 * pxPerUnit) * scale && d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  /** The drop, NPC or rest spot nearest screen point (mx, my) (default: the mouse), if it is close enough on screen. */
  private findUsable(pxPerUnit: number, mx = this.input.mouseX, my = this.input.mouseY, scale = 1): ClickGoal | null {
    let best: ClickGoal | null = null;
    let bd = Infinity;
    const consider = (g: ClickGoal, y: number, r: number) => {
      const s = this.toScreen(g.x, y, g.z);
      const d = Math.hypot(s.sx - mx, s.sy - my);
      if (s.on && d < r * scale && d < bd) {
        bd = d;
        best = g;
      }
    };
    for (const l of this.backend.loots) {
      if (!l.dead && l.canTake(this.player, this.backend.time)) consider({ kind: 'loot', id: l.id, x: l.x, z: l.z }, 0.2, Math.max(16, 0.5 * pxPerUnit));
    }
    for (const n of this.shownNpcs) consider({ kind: 'npc', id: n.id, x: n.x, z: n.z }, 1, Math.max(22, 0.9 * pxPerUnit));
    for (const s of this.backend.terrain.restSpots) consider({ kind: 'rest', x: s.x, z: s.z }, 0.6, Math.max(22, (s.kind === 'fountain' ? 2.2 : 0.9) * pxPerUnit));
    const wg = this.backend.terrain.warpGate;
    if (wg) consider({ kind: 'gate', x: wg.x, z: wg.z }, 2, Math.max(30, 2.4 * pxPerUnit));
    // Only what is on this side of a whirlpool's water: the Kraken Maelstrom's summoner and island circle can't be walked to from the shore.
    const zone = this.backend.terrain.zone;
    const side = (x: number, z: number) => !!islandAt(zone, x, z) === !!islandAt(zone, this.player.x, this.player.z);
    const sm = this.backend.terrain.summoner;
    if (sm && side(sm.x, sm.z)) consider({ kind: 'summoner', x: sm.x, z: sm.z }, 1.4, Math.max(22, 1.2 * pxPerUnit));
    for (const w of zone.warps ?? []) if (side(w.x, w.z)) consider({ kind: 'warp', x: w.x, z: w.z }, 0.05, Math.max(22, 1.1 * pxPerUnit));
    // Treasure chests and shrines: only when playing by hand (Auto never uses them, owner 2026-11-27).
    if (!this.autoPlay) {
      const t = currentBalance().treasure;
      if (t.chests) for (const c of this.backend.chests) consider({ kind: 'chest', id: c.id, x: c.x, z: c.z }, 0.5, Math.max(22, 0.9 * pxPerUnit));
      if (t.shrines) for (const c of zone.shrines ?? []) consider({ kind: 'shrine', id: c.id, x: c.x, z: c.z }, 1.2, Math.max(22, 1 * pxPerUnit));
    }
    return best;
  }

  /** The nearest treasure chest (still there) or shrine within reach of the player, if any. */
  private treasureNear(): { kind: 'chest' | 'shrine'; id: string; x: number; z: number; buff?: ShrineKind } | null {
    const t = currentBalance().treasure;
    const zone = this.backend.terrain.zone;
    const p = this.player;
    let best: { kind: 'chest' | 'shrine'; id: string; x: number; z: number; buff?: ShrineKind } | null = null;
    let bd = t.range;
    if (t.chests) for (const c of this.backend.chests) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d <= bd) { bd = d; best = { kind: 'chest', ...c }; }
    }
    if (t.shrines) for (const c of zone.shrines ?? []) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d <= bd) { bd = d; best = { kind: 'shrine', ...c }; }
    }
    return best;
  }

  /** The chest we are opening now ('' = none): the one in reach while our opening bar runs. */
  private openingChest(): string {
    if (this.player.chestT <= 0) return '';
    const t = this.treasureNear();
    return t?.kind === 'chest' ? t.id : '';
  }

  /** The portals near the player that lead to a farm map, with that map's recommended Power (owner 2026-11-30). */
  private portalPowerRows(): { x: number; z: number; name: string; power: string; color: string }[] {
    if (!recShown()) return [];
    const have = myPower(this.player).total;
    const out: { x: number; z: number; name: string; power: string; color: string }[] = [];
    for (const pt of this.zone.portals) {
      if (pt.soonName || Math.hypot(pt.x - this.player.x, pt.z - this.player.z) > PORTAL_BADGE_RANGE) continue;
      const rec = recommendedFor(pt.to);
      if (!rec) continue;
      out.push({
        x: pt.x, z: pt.z, name: `🌀 ${zoneById(pt.to).nameTh}`,
        power: `${POWER_ICON} Power แนะนำ ${fmtPower(rec.power)}`, color: POWER_CSS[powerColor(have, rec.power)],
      });
    }
    return out;
  }

  /** The line over a chest or shrine within reach. */
  private treasurePrompt(tr: { kind: 'chest' | 'shrine'; id: string; buff?: ShrineKind }, key: string): string {
    const p = this.player;
    if (tr.kind === 'chest') return p.chestT > 0 ? 'กำลังเปิดหีบสมบัติ…' : `หีบสมบัติ — ${key}เพื่อเปิด`;
    const cd = p.shrineCd[`${this.backend.terrain.zone.id}:${tr.id}`] ?? 0;
    const what = !tr.buff || tr.buff === 'random' ? 'สุ่มพร 1 ใน 3' : `${SHRINE_BUFF_NAME[tr.buff]} +${shrinePct(currentBalance().treasure, tr.buff)}%`;
    return cd > 0 ? `ศาลเจ้า — ใช้ได้อีกใน ${fmtSecs(cd)}` : `ศาลเจ้า (${what}) — ${key}เพื่อรับพร`;
  }

  /** Walking to a clicked goal: once there, pick it up / talk / rest, then forget it. */
  private reachGoal(): void {
    const g = this.goal;
    const p = this.player;
    if (!g) return;
    if (!p.alive || this.hud.dialogOpen) {
      this.goal = null;
      p.moveTarget = null;
      return;
    }
    const d = Math.hypot(p.x - g.x, p.z - g.z);
    if (g.kind === 'loot') {
      const l = this.backend.loots.find((x) => x.id === g.id);
      if (!l || l.dead) this.goal = null;
      else if (d < 1) {
        this.backend.pickup(g.id);
        this.goal = null;
      }
    } else if (g.kind === 'npc') {
      if (d < NPC_TALK_RANGE - 0.4) {
        this.hud.talkTo(g.id);
        this.goal = null;
      }
    } else if (g.kind === 'summoner') {
      if (d < SUMMONER_RANGE - 0.4) {
        this.rooms.toggle(true);
        this.goal = null;
      }
    } else if (g.kind === 'warp') {
      if (d < WARP_RANGE - 0.4) {
        this.useWarp();
        this.goal = null;
      }
    } else if (g.kind === 'chest' || g.kind === 'shrine') {
      if (d < currentBalance().treasure.range - 0.4) {
        if (g.kind === 'chest') this.backend.openChest(g.id);
        else this.backend.useShrine(g.id);
        this.goal = null;
      }
    } else if (g.kind === 'gate') {
      if (d < WARP_GATE_REACH - 0.4) {
        this.openWarpWin();
        this.goal = null;
      }
    } else {
      const spot = restSpotNear(this.backend.terrain.restSpots, p);
      if (spot && spot.x === g.x && spot.z === g.z) {
        this.backend.rest();
        this.goal = null;
      }
    }
    // Done with it: stop walking toward it, or we keep pushing into the NPC or fountain we just used.
    if (!this.goal) p.moveTarget = null;
  }

  private update(dt: number): void {
    const i = this.input;
    this.hoshi.tick();
    this.updateMouse();
    if (i.lmbPressed && this.hoverUse && this.player.alive) {
      this.questWalk.cancel();
      this.goal = this.hoverUse;
      this.fx.marker(this.goal.x, this.goal.z);
    }
    if (!i.lmb) this.playerClick = false;
    if (i.lmbPressed && this.hoveredPlayer && !this.hoverUse) {
      this.playerClick = true;
      this.party.playerMenu(this.hoveredPlayer, i.mouseX, i.mouseY);
    }
    this.reachGoal();

    if (i.pressed('KeyF')) this.toggleAuto();
    if (i.pressed('KeyG')) this.useReturnScroll();
    if (i.pressed('KeyZ')) this.backend.toggleMount();
    if (i.pressed('KeyI') || i.pressed('KeyB')) this.hud.toggleBag();
    if (i.pressed('KeyH')) this.hud.toggleHelp();
    if (i.pressed('KeyK')) this.skillWin.toggle();
    if (i.pressed('KeyM')) this.hud.toggleMap();
    if (i.pressed('Escape')) {
      if (this.warpWin.open) this.warpWin.close();
      else this.sysMenu.onEscape();
    }
    if (i.pressed('Enter')) this.hud.openChat();
    if (i.wheel) this.zoom = this.viewSize + i.wheel * 1.2;
    else this.easeZoomBack(dt);

    const p = this.player;
    let intent = IDLE_INTENT;
    if (!p.alive) {
      this.mapRoute = [];
      this.questWalk.cancel();
    }
    this.questWalk.update();
    if (p.alive) {
      intent = this.manualIntent();
      if (this.mapRoute.length) intent = this.followRoute(intent);
      if (this.hud.dialogOpen) intent = { ...intent, move: null, moveTo: null, basic: false, skills: [], dash: false };
      // The server plays Auto (so it keeps going in a hidden tab); here it only gets our manual input.
      else if (this.autoPlay && !this.mapRoute.length && (intent.move || intent.moveTo)) this.toggleAuto(false, 'ปิด Auto Play — เดินเอง');
    }
    updateHudLayout();
    this.sysMenu.update(dt, intent.basic || intent.skills.length > 0, !!(intent.move || intent.moveTo || intent.dash));
    const events = this.backend.frame(dt, intent);
    if (this.backend.zoneSeq !== this.zoneSeq) this.changeZone();
    this.sound.update(dt, this.backend);
    this.skillWin.update();

    this.syncViews();
    for (const ev of events) this.handleEvent(ev);
    // A hit's freeze stops only the look (animation clocks and effects); positions still follow the server.
    const vdt = this.hitstopT > 0 ? 0 : dt;
    this.hitstopT = Math.max(0, this.hitstopT - dt);
    for (const v of this.playerViews.values()) v.update(vdt, this.fx);
    for (const v of this.monsterViews.values()) v.update(vdt, this.fx);
    for (const v of this.projectileViews.values()) v.update();
    for (const v of this.lootViews.values()) v.update();

    // Camp NPCs: face the player, show a talk prompt for the nearest one in range.
    let near: Npc | null = null;
    let nearD = NPC_TALK_RANGE;
    const shown = this.shownNpcs;
    for (const n of this.npcs) n.actor.group.visible = shown.includes(n);
    for (const n of shown) {
      n.actor.face(p.x - n.x, p.z - n.z);
      n.actor.update(dt, false);
      const d = Math.hypot(p.x - n.x, p.z - n.z);
      if (p.alive && d < nearD) {
        nearD = d;
        near = n;
      }
    }
    // The fountain and campfires: rest there (HP and MP full) when no NPC is closer.
    const spots = this.backend.terrain.restSpots;
    // The boss summoner on this map, when no NPC is closer.
    const sm = this.backend.terrain.summoner;
    const summ = !near && p.alive && sm && Math.hypot(p.x - sm.x, p.z - sm.z) < SUMMONER_RANGE ? sm : null;
    // A warp circle on the ground (the Kraken Maelstrom's way onto its whirlpool's island and back).
    const zone = this.backend.terrain.zone;
    const pad = !near && !summ && p.alive ? warpPadNear(zone, p.x, p.z) : null;
    // The warp gate in a floor's town (owner 2026-12-01): opens its floor-select window.
    const wg = this.backend.terrain.warpGate;
    const gate = !near && !summ && !pad && p.alive && wg && Math.hypot(p.x - wg.x, p.z - wg.z) < WARP_GATE_REACH ? wg : null;
    if (this.warpWin.open && !gate) this.warpWin.close();
    else this.warpWin.update(p, floorOf(this.backend.zone));
    const rest = !near && !summ && !pad && !gate && p.alive ? restSpotNear(spots, p) : null;
    // A treasure chest or shrine within reach (docs/systems/chests-shrines.md): only when playing by hand.
    const tr = !near && !summ && !pad && !gate && !rest && p.alive && !this.autoPlay ? this.treasureNear() : null;
    const restIn = Math.max(0, Math.ceil(p.restCd));
    const restName = rest?.kind === 'fountain' ? 'น้ำพุ' : 'กองไฟ';
    // Touch: no T key — tap the NPC, rest spot or altar itself; near an NPC a "พูดคุย" button shows too.
    const key = isTouchMode() ? 'แตะ' : `กด ${keyHint('talk')} `;
    const prompt = this.hud.dialogOpen || this.npcDialog.open ? null
      : near ? `${near.name} — ${key}เพื่อ${near.action}`
      : summ ? `แท่นเรียก${bossShortName(MONSTERS[summ.boss].nameTh)} — ${key}เพื่อใส่กุญแจ`
      : pad ? `วงวาร์ป — ${key}เพื่อ${islandAt(zone, pad.toX, pad.toZ) ? 'ข้ามไปเกาะกลางน้ำวน' : 'กลับขึ้นฝั่ง'}`
      // No prompt line at the hub's fountain (owner 2026-11-19): its "ฟื้นพลัง" badge says it already. Campfires keep theirs.
      : rest && rest.kind !== 'fountain' ? (restIn > 0 ? `${restName} — พักได้อีกใน ${restIn} วิ` : `${restName} — ${key}เพื่อฟื้น HP/MP ให้เต็ม`)
      : tr ? this.treasurePrompt(tr, key)
      : null;
    this.talkReady = !!near && !this.hud.dialogOpen && !this.npcDialog.open;
    this.floating.npcBadges(this, shown);
    this.floating.restBadges(this, spots, restIn);
    this.floating.gateBadge(this, wg);
    this.floating.portalBadges(this, this.portalPowerRows());
    if (near) this.floating.npcPrompt(this, near.x, 3.7, near.z, prompt);
    else if (summ) this.floating.npcPrompt(this, summ.x, SUMMONER_HEIGHT + 0.6, summ.z, prompt);
    else if (pad) this.floating.npcPrompt(this, pad.x, 1.4, pad.z, prompt);
    else if (tr) this.floating.npcPrompt(this, tr.x, tr.kind === 'chest' ? 1.4 : 2.8, tr.z, prompt);
    // Rest spots: stack the label just above the spot's own badge (same anchor, lifted by the badge's
    // height plus room for its 4px bob) so the two never overlap whatever the zoom.
    else if (rest) this.floating.npcPrompt(this, rest.x, Floating.restBadgeY(rest.kind), rest.z, prompt, this.floating.restBadgeHeight(spots.indexOf(rest)) + 8);
    else this.floating.npcPrompt(this, 0, 0, 0, prompt);
    if (near && i.pressed('KeyT')) this.hud.talkTo(near.id);
    else if (summ && i.pressed('KeyT')) this.rooms.toggle();
    else if (pad && i.pressed('KeyT')) this.useWarp();
    else if (gate && i.pressed('KeyT')) this.openWarpWin();
    else if (rest && i.pressed('KeyT')) this.backend.rest();
    else if (tr && i.pressed('KeyT') && p.chestT <= 0) {
      if (tr.kind === 'chest') this.backend.openChest(tr.id);
      else this.backend.useShrine(tr.id);
    }

    // Farming circle: while Auto runs (around where it started) and while the settings window is open
    // (around the player if Auto is off), following the number as it is typed.
    const preview = this.hud.autoRangePreview();
    if (this.autoPlay || preview !== null) {
      const c = this.autoPlay && this.autoAnchor ? this.autoAnchor : p;
      this.autoRing.show(c.x, c.z, (preview ?? p.autoSettings.range) / AUTO_PX_PER_UNIT);
    } else this.autoRing.hide();
    if (this.skillRingR !== null) this.skillRing.show(p.x, p.z, this.skillRingR);
    else this.skillRing.hide();
    // Touch: red circle under the monster tapped to lock on.
    const locked = this.lockId !== null && isTouchMode() && this.hovered?.id === this.lockId ? this.hovered : null;
    if (locked) this.lockRing.show(locked.x, locked.z, locked.def.radius + 0.2);
    else this.lockRing.hide();

    this.fx.update(vdt);
    this.hazardViews.update(this.backend.hazards, this.backend.time, p);
    this.world.update(dt, p.x, p.z);
    const tz = this.backend.terrain.zone.id;
    this.world.treasure?.update(performance.now() / 1000, this.backend.chests, (id) => (p.shrineCd[`${tz}:${id}`] ?? 0) > 0, currentBalance().treasure, this.openingChest());
    this.updateCamera(dt);
    this.cosmetics.update();
    this.cashShop.update();
    this.floating.update(dt, this);
    this.hud.update(dt);
    this.touch.update();
    this.party.update();
    this.trade.update();
    this.friends.update();
    this.channels.update();
    this.rooms.update();
    this.quests.update();
    this.questTracker.update();
    this.tutorial.update();
    this.npcDialog.update();
  }

  private updateCamera(dt: number): void {
    const p = this.player;
    const k = 1 - Math.exp(-dt * 8);
    this.camTarget.x += (p.x - this.camTarget.x) * k;
    this.camTarget.z += (p.z - this.camTarget.z) * k;
    let sx = 0;
    let sz = 0;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmt * (this.shakeT / 0.3);
      sx = (Math.random() - 0.5) * a;
      sz = (Math.random() - 0.5) * a;
      if (this.shakeT <= 0) this.shakeAmt = 0;
    }
    this.camera.position.set(this.camTarget.x + sx, 0, this.camTarget.z + sz).addScaledVector(ISO_DIR, 80);
    this.camera.up.copy(CAM_UP); // same roll as before; also keeps lookAt steady when looking straight down
    this.camera.lookAt(this.camTarget.x + sx, 0, this.camTarget.z + sz);
    this.camera.updateMatrixWorld();
  }
}
