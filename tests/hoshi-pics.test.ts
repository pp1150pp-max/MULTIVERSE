// Hoshi's pictures per line and the announcement line (src/shared/hoshi.ts, /admin tab "โฮชิ"): what may be saved, what the
// game then shows, and that every picture is a real file.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBalance, mergeBalance } from '../src/shared/balance';
import { checkHoshiTuning, codeHoshi, HOSHI_ANNOUNCE, HOSHI_PICS, HOSHI_TOUR, hoshiChanges, hoshiFigurePic, hoshiPeekPic, hoshiPicsFor, mergeHoshi } from '../src/shared/hoshi';
import { HOSHI_LEAVE, HOSHI_TIPS, hoshiTipsFor, type HoshiTipFacts } from '../src/shared/hoshi';
import { finish, ok } from './check';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
for (const p of HOSHI_PICS) ok(existsSync(join(ROOT, 'public/assets/sprites/paper/mascot', `${p.id}.png`)), `picture ${p.id} exists`);

const code = codeHoshi();
ok(Object.values(code.rows).every((r) => r.pic === ''), 'the code uses the expressions (no picture of its own)');
ok(hoshiPeekPic(code.rows['ev.lvl']) === 'exp_cheer' && hoshiPeekPic(code.rows['topic.bag']) === 'peek_happy', 'no picture = the same look as before');
ok(hoshiFigurePic(code.rows['tour.skills'], 'down') === 'point_down', 'tour: no picture = her pointing pose');
ok(!!code.rows[HOSHI_ANNOUNCE.id]?.on, 'the announcement line exists and is on');

const t = { rows: { 'ev.lvl': { pic: 'point_up' }, 'tour.hello': { pic: 'exp_starry' }, [HOSHI_ANNOUNCE.id]: { on: false, pic: 'exp_proud' } } };
const c = checkHoshiTuning(t, true);
ok('tuning' in c && JSON.stringify(c.tuning) === JSON.stringify(t), 'pictures and the announcement switch are stored');
const m = mergeHoshi('tuning' in c ? c.tuning : undefined);
ok(hoshiPeekPic(m.rows['ev.lvl']) === 'point_up' && hoshiFigurePic(m.rows['tour.hello'], 'talk') === 'exp_starry', 'and used');
ok(hoshiChanges(code, m).some((l) => l.includes('รูป')), 'the audit tells the picture change');
ok('error' in checkHoshiTuning({ rows: { 'ev.lvl': { pic: 'frame' } } }, true), 'a non-Hoshi picture is refused');
ok('error' in checkHoshiTuning({ rows: { 'tour.hello': { pic: 'peek_happy' } } }, true), 'a peeking pose is refused for the tour (it floats whole)');
ok(hoshiPicsFor(HOSHI_TOUR[0].id).every((p) => !p.id.startsWith('peek_')) && hoshiPicsFor('ev.die').length === HOSHI_PICS.length, 'which pictures each line offers');
const loose = checkHoshiTuning({ rows: { 'ev.lvl': { pic: '../x', text: 'ok' } } }, false);
ok('tuning' in loose && JSON.stringify(loose.tuning) === JSON.stringify({ rows: { 'ev.lvl': { text: 'ok' } } }), 'a loose check drops a bad picture');
ok(JSON.stringify(mergeBalance(checkBalance({ hoshi: t }, true).tuning!).hoshi.rows['ev.lvl'].pic) === '"point_up"', 'saved through the balance settings');

// Death tips: the ones that fit the character, else the general ones.
const base: HoshiTipFacts = { level: 30, skillPoints: 0, emptySlots: 0, oldestGear: 30, weaponPlus: 9, inParty: true, hpPotions: 20 };
const ids = (f: Partial<HoshiTipFacts>, c = code): string[] => hoshiTipsFor(c, { ...base, ...f }).map((t) => t.id).sort();
ok(JSON.stringify(ids({})) === JSON.stringify(HOSHI_TIPS.filter((t) => t.when === 'always').map((t) => t.id).sort()), 'nothing to fix: a general tip');
ok(JSON.stringify(ids({ skillPoints: 2 })) === '["tip.skills"]', 'skill points left: the skills tip');
ok(JSON.stringify(ids({ oldestGear: 25 })) === '["tip.gear"]' && JSON.stringify(ids({ oldestGear: 26 })) !== '["tip.gear"]', 'gear 5 levels under the character: the gear tip');
ok(JSON.stringify(ids({ weaponPlus: 4, inParty: false })) === '["tip.forge","tip.party"]', 'low forge and no party: both, one is picked');
ok(JSON.stringify(ids({ hpPotions: 0, level: 45, oldestGear: 45 })) === '["tip.potion","tip.sets"]', 'no HP potions / floor 2 level');
const off = mergeHoshi({ rows: { 'tip.skills': { on: false } }, nums: { tipForgeBelow: 10 } });
ok(!ids({ skillPoints: 2 }, off).includes('tip.skills') && ids({ weaponPlus: 9 }, off).includes('tip.forge'), 'a tip switched off is skipped, the numbers come from /admin');
ok(!!code.rows[HOSHI_LEAVE.id]?.on, 'the leave question is on in the code');

finish('hoshi pictures');
