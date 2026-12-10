// A bot that plays the arena the way a player would: it only presses skills that are off cooldown and allowed
// (resources come from its own basic attacks and skills), aims at the pack, and steps back when mobs get close.
// Nothing is cheated: default lab numbers (mob HP/damage), mobs hit back, the player can fall.
window.ComboBot = (() => {
  const PRIORITY = {
    sword: ['L8', 'X5', 'M2', 'M4', 'L5', 'L3', 'L7', 'X7', 'M1', 'X3', 'X1', 'L1'],
    mage: ['X3', 'L7', 'X7', 'L3', 'X1', 'L5', 'M4', 'M1', 'M2', 'X5', 'L1', 'X8', 'L8', 'M6'],
    gun: ['X1', 'X3', 'X5', 'M4', 'M1', 'L3', 'L5', 'X7', 'M2', 'L7', 'L1', 'M6', 'L8', 'X8'],
  };
  const KITE = { sword: 0, mage: 2.6, gun: 2.6 };
  function setup(cls, count, seedN) {
    D.cls = cls; arenaInit();
    D.arena = { ...D.arena, all: true, dummies: false, boss: false, mobs: false, tier: 0, vfx: true, feel: true, godot: true, aura: false, p: {} };
    arenaReset(); const p = S.pl; p.x = 13; p.y = 10; p.face = -Math.PI / 2;
    for (let i = 0; i < count; i++) {   // a pack in the upper middle, spread out a little
      const m = freshEnemy(newMob(0)); m.x = 8 + (i % 4) * 3.3 + (Math.floor(i / 4) % 2) * 1.2; m.y = 2.5 + Math.floor(i / 4) * 2.2; m.hx = m.x; m.hy = m.y; S.en.push(m);
    }
    S.total = count; S.kills = 0; S.clearAt = null; S.dmg = 0; S.casts = []; S.t0 = S.t;
    S.mouse.down = true;
    return S;
  }
  function step() {
    const p = S.pl, es = alive();
    for (const e of S.en) if (e.dead && e.counted) e.dead = 99;   // dead stays dead (the lab would respawn it after 3 s)
    if (!p.dead) {
      const near = es.slice().sort((a, b) => dist(a, p) - dist(b, p));
      const aimTo = near.slice(0, 4);
      const c = aimTo.length ? { x: aimTo.reduce((s, e) => s + e.x, 0) / aimTo.length, y: aimTo.reduce((s, e) => s + e.y, 0) / aimTo.length } : { x: p.x, y: p.y - 4 };
      S.mouse.x = c.x; S.mouse.y = c.y;
      if (!p.dash) p.face = Math.atan2(c.y - p.y, c.x - p.x);
      // step back from the nearest mob (ranged classes), stay in the arena
      S.keys = {};
      const n0 = near[0];
      if (n0 && KITE[D.cls] && dist(n0, p) < KITE[D.cls]) { if (p.y < AH - 1.5) S.keys.s = true; if (n0.x > p.x) S.keys.a = true; else S.keys.d = true; }
      if (S.gcd <= 0 && es.length) {
        for (const id of PRIORITY[D.cls]) {
          if ((S.cd[id] || 0) > 0 || !rk(id) || !C().sk[id]?.act || C().blocked?.(id)) continue;
          const before = S.castAt?.[id];
          useSkill(id); p.say = null;
          if (S.castAt?.[id] !== before && (S.cd[id] || 0) > 0) { S.casts.push([+(S.t - S.t0).toFixed(1), id]); break; }
        }
      }
    }
    for (const e of S.en) { if (e.dead && !e.counted) { e.counted = true; S.kills++; if (S.kills === S.total) S.clearAt = S.t - S.t0; } else if (!e.dead) e.counted = false; }
  }
  return { setup, step };
})();
