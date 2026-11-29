import './client/noBrowserMenu';
import './style.css';
import './client/touch/device';
import { assetSources, loadGameAssets, loadMenuAssets, usePaperArt } from './client/assets';
import { usePaperUi } from './client/img';
import { CLASS_IDS } from './shared/data/classes';
import { Game } from './client/Game';
import { buildMenu, facePortrait } from './client/menu';
import type { OnlineBackend } from './client/net/online';
import { audioEngine } from './client/audio/engine';
import { loadPublishedMaps } from './client/mapSync';
import { checkLangAllowed, startTranslator } from './client/i18n';
import { startLoginLook } from './client/loginLook';
import { hudMockParam, runHudMock } from './client/hudMock';

const $ = (id: string) => document.getElementById(id)!;

function start(game: Game, classId: string): void {
  $('menu').classList.add('hidden');
  $('hud-portrait').append(facePortrait(classId, 44));
  game.start();
  (window as unknown as { game: Game }).game = game;
}

function launch(backend: OnlineBackend): void {
  const game = new Game($('app'), backend);
  backend.onChat = (name, text, ch, to, links) => {
    game.hud.chatLine(name, text, undefined, ch, to, links);
    // Whispers are private: no speech bubble over the head.
    if (name && ch !== 'whisper') game.floating.bubble(name, text, ch === 'party');
  };
  backend.onFriends = (view) => game.friends.show(view);
  backend.onPartyInvite = (party, from, seconds) => game.party.invited(party, from, seconds);
  backend.onPartyInviteGone = (party) => game.party.removeInvite(party);
  backend.onTradeRequest = (from, name, seconds) => game.trade.requested(from, name, seconds);
  backend.onTradeRequestGone = (from) => game.trade.removeRequest(from);
  backend.onRoomInvite = (id, from, boss, keys, seconds) => game.rooms.invited(id, from, boss, keys, seconds);
  backend.onRoomInviteGone = (id) => game.rooms.removeInvite(id);
  backend.onRoomLobby = (view) => game.rooms.lobby(view);
  backend.onTrade = (view) => game.trade.show(view);
  backend.onTradeEnd = (ok) => game.trade.ended(ok);
  backend.onDisconnect = (msg) => game.hud.showDisconnect(msg);
  backend.onReconnecting = (attempt) => game.hud.showReconnecting(attempt);
  backend.onShutdown = (mode, seconds, text) => game.hud.shutdownCountdown(mode, seconds, text);
  backend.onAnnounce = (text, from, direct, megaphone, box, head, links) => game.hud.announce(text, from, direct, megaphone, box, head, links);
  backend.onMarketNote = (text, sub) => game.hud.marketNote(text, sub);
  backend.onMailNote = (unread, fresh) => game.mailUI.note(unread, fresh);
  backend.onNews = (v) => game.news.show(v);
  backend.onLbConf = (v) => game.leaderboard.config(v);
  backend.onLeaderboard = (q, v) => game.leaderboard.receive(q, v);
  backend.onDaily = (view) => game.daily.show(view);
  backend.onDailyQuests = (view) => game.dailyQuests.show(view);
  if (backend.dailyQuests !== undefined) game.dailyQuests.show(backend.dailyQuests);
  start(game, backend.me.cls.id);
}

/** Keeps the logo hidden until all its letters have loaded (or failed), then fades it in whole. */
function revealLogoWhenLoaded(): void {
  const logo = document.querySelector<HTMLElement>('.logo');
  if (!logo) return;
  const imgs = [...logo.querySelectorAll('img')];
  const pending = imgs.filter((img) => !img.complete);
  if (!pending.length) return;
  logo.classList.add('logo-wait');
  let left = pending.length;
  const one = (): void => {
    if (--left === 0) logo.classList.remove('logo-wait');
  };
  for (const img of pending) {
    img.addEventListener('load', one, { once: true });
    img.addEventListener('error', one, { once: true });
  }
}

async function boot(): Promise<void> {
  // English mode: translate the page before anything else is drawn (docs/systems/i18n.md).
  startTranslator();
  startLoginLook();
  void checkLangAllowed(() => 'game' in window);
  // Papercraft art everywhere (maps, characters, NPCs, monsters, UI), set before anything loads.
  usePaperArt();
  usePaperUi();
  // /admin "จัดหน้าจอเกม" shows this page as a HUD example: no login, no sound, no 3D (src/client/hudMock.ts).
  if (hudMockParam()) return runHudMock();
  audioEngine.init();
  // The Login form needs no images, so it shows as soon as this code runs. The logo letters and
  // background (index.html / CSS) are already downloading; the class portraits (a few MB) come
  // next, and only then the rest of the game (~40 MB), in the background. A slow link isn't
  // split with files the menu doesn't need yet. Entering the world waits for the game files
  // (menu.ts enterWorld).
  revealLogoWhenLoaded();
  $('loading').classList.add('hidden');
  buildMenu(launch);
  // The published map layouts (admin map editor) come with the portraits, before the game's pictures; failing or slow = the JSON in the bundle.
  await Promise.all([loadMenuAssets(CLASS_IDS), loadPublishedMaps()]);
  await loadGameAssets();
  const fromFile = Object.entries(assetSources).filter(([, v]) => v === 'file').map(([k]) => k);
  console.info(`[assets] ${fromFile.length} loaded from files:`, fromFile.join(', ') || '(none — using placeholders)');
}

boot();
