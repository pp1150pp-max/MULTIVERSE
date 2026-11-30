// What character-bound items may do (owner 2026-12-01, src/shared/boundTuning.ts): in code the megaphone goes into
// the stash and nothing else changes; /admin can open or close each action per kind; the stash swap can't be used to
// sneak a locked item in; a market listing stays readable when its kind is locked later.
import { finish, ok } from './check';
import { applyBalance, checkBalance } from '../src/shared/balance';
import { ZONE_HUB } from '../src/shared/data/zones';
import { stoneSellPrice } from '../src/shared/data/stones';
import { lockedFor } from '../src/shared/boundRules';
import { Sim } from '../src/shared/sim/Sim';
import { marketListable, marketSellable } from '../src/shared/sim/market';
import { makeOffer } from '../src/shared/trade';
import type { StoneKind, StoneStack } from '../src/shared/types';

const hub = () => {
  const sim = new Sim(ZONE_HUB);
  const p = sim.addPlayer({ name: 'B', classId: 'sword', level: 15, exp: 0, gold: 0, equipment: {}, bag: [] });
  const keeper = sim.terrain.npcPos.keeper!;
  const merchant = sim.terrain.npcPos.merchant!;
  const at = (n: { x: number; z: number }) => { p.x = n.x + 0.5; p.z = n.z + 0.5; };
  const slot = (k: StoneKind) => p.bag.findIndex((e) => !!e && 'stone' in e && e.stone === k);
  return { sim, p, toKeeper: () => at(keeper), toMerchant: () => at(merchant), slot };
};
const stack = (stone: StoneKind): StoneStack => ({ stone, count: 1 });

// ---- the code values
{
  ok(!lockedFor(stack('megaphone'), 'stash'), 'code: the megaphone may be stashed');
  ok((['sell', 'drop', 'trade', 'market'] as const).every((a) => lockedFor(stack('megaphone'), a)), 'and nothing else');
  ok(['exp_scroll', 'drop_scroll'].every((k) => (['stash', 'sell', 'drop', 'trade', 'market'] as const).every((a) => lockedFor(stack(k as StoneKind), a))), 'the scrolls stay fully locked');
  ok(!lockedFor(stack('enhance'), 'trade') && lockedFor({ stone: 'enhance', count: 1, bound: true }, 'stash'), 'unbound things are free; a marked stack is locked');

  const { sim, p, toKeeper, toMerchant, slot } = hub();
  p.addStones('megaphone', 5);
  p.addStones('exp_scroll', 2);
  toKeeper();
  ok(sim.stashSplit(p, 'bag', slot('megaphone'), 'stash', 0, 2) && sim.stashPut(p, slot('megaphone')), 'into the stash, in parts or whole');
  ok(p.stoneCount('megaphone') === 0 && p.stash.items.reduce((n, e) => n + (e && 'stone' in e && e.stone === 'megaphone' ? e.count : 0), 0) === 5, 'all 5 are in the stash');
  ok(!sim.stashPut(p, slot('exp_scroll')), 'a scroll is still refused');
  // Dragging a stash stack onto a locked item in the bag would swap that item into the stash.
  p.addStones('enhance', 1);
  sim.stashPut(p, slot('enhance'), 5);
  ok(!sim.stashTake(p, 5, slot('exp_scroll')) && p.stoneCount('exp_scroll') === 2 && p.stash.items[5] !== null, 'no swapping a scroll into the stash');
  ok(sim.stashTake(p, 0, -1) && p.stoneCount('megaphone') > 0, 'taken back out');
  toMerchant();
  const i = slot('megaphone');
  ok(sim.sellItem(p, i) === 0 && !sim.dropFromBag(p, i) && typeof makeOffer(p.bag, i) === 'string' && !marketSellable(p.bag[i]), 'no selling, dropping, trading or listing');
}

// ---- /admin opens everything for one kind
{
  const sent = checkBalance({ boundItems: { megaphone: { stash: false, trade: true, market: true, drop: true, sell: 40 }, exp_scroll: { stash: false, sell: 0 } } }, true);
  ok('tuning' in sent && JSON.stringify(sent.tuning!.boundItems) === JSON.stringify({ megaphone: { stash: false, trade: true, market: true, drop: true, sell: 40 } }), 'only what differs is saved');
  for (const bad of [{ megaphone: { sell: -1 } }, { megaphone: { sell: 1.5 } }, { megaphone: { trade: 'yes' } }, { megaphone: { nope: true } }, { phoenix: {} }]) {
    ok('error' in checkBalance({ boundItems: bad }, true), `refused: ${JSON.stringify(bad)}`);
  }
  applyBalance((sent as { tuning: object }).tuning);
  const { sim, p, toKeeper, toMerchant, slot } = hub();
  p.addStones('megaphone', 4);
  toKeeper();
  ok(!sim.stashPut(p, slot('megaphone')), 'stash switched off');
  ok(typeof makeOffer(p.bag, slot('megaphone')) !== 'string' && marketSellable(p.bag[slot('megaphone')]), 'trade and market switched on');
  toMerchant();
  ok(stoneSellPrice('megaphone') === 40 && sim.sellItem(p, slot('megaphone'), 1) === 40 && p.gold === 40, 'sold at the set price');
  ok(!!sim.dropFromBag(p, slot('megaphone')) && p.stoneCount('megaphone') === 0, 'dropped');
  ok(stoneSellPrice('exp_scroll') === 0, 'other kinds unchanged');
  applyBalance({});
  ok(!marketSellable(stack('megaphone')) && marketListable(stack('megaphone')), 'locked again: not listable now, but a listing already up still reads');
}

finish('bound-items');
