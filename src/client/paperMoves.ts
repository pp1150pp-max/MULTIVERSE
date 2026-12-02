// Which pictures a paper monster sheet shows for a Sim 'anim' event, and for how long (SpriteActor plays them). A sheet has
// 4 columns per move, in the order of its meta.json `moves` (walk first); sheets without names have walk and attack only.
// No three / DOM here: tests/paper-moves.test.ts runs it.

/** One picture of a move: its sheet column and how long it shows. */
export interface Step { col: number; secs: number }

/** Columns per move. */
const FRAMES = 4;
/** A strike's frames after its wind-up: each shown this long. */
const STRIKE_SECS = 0.11;
/** The crab ducking into its shell (normal, pulling in, hidden), and peeking out before the barrage ends. */
const DUCK = [0.15, 0.15, 0.4];
const PEEK_SECS = 0.5;
/** One cannon shot of the barrage loop: crouch, brace, recoil, settle. */
const VOLLEY = [0.25, 0.15, 0.2, 0.2];
/** Held a little past the Sim's time, so a late event does not flash the walk frame in between. */
const TAIL = 0.15;

type Pic = (move: string, frame: number, secs: number) => Step;
type Timeline = (pic: Pic, duration: number) => Step[];

/** The first picture while it winds up, then the other three quickly, the strike as the wind-up ends. */
const strike = (move: string): Timeline => (pic, d) => [pic(move, 0, d), ...[1, 2, 3].map((f) => pic(move, f, STRIKE_SECS))];

/** Two pictures over the wind-up, then the third as the Sim acts, and the fourth. */
const release = (move: string, act: number, after: number): Timeline => (pic, d) =>
  [pic(move, 0, d / 2), pic(move, 1, d / 2), pic(move, 2, act), pic(move, 3, after)];

/** The crab's low-HP hide: into the shell, cannon shots over and over while the barrage falls, a peek out at the end. */
const shellBarrage: Timeline = (pic, d) => {
  // A hide too short for it all (/admin) shortens the duck and the peek alike.
  const k = Math.min(1, d / (DUCK[0] + DUCK[1] + DUCK[2] + PEEK_SECS));
  const steps = DUCK.map((s, f) => pic('shell', f, s * k));
  const peek = PEEK_SECS * k;
  let left = d - peek - (DUCK[0] + DUCK[1] + DUCK[2]) * k;
  for (let i = 0; left > 1e-6; i++) {
    const secs = Math.min(VOLLEY[i % FRAMES], left);
    steps.push(pic('cannon', i % FRAMES, secs));
    left -= secs;
  }
  steps.push(pic('shell', 3, peek));
  return steps;
};

/** Going under (fading, burrowing, sinking) over `d`, held on the third picture: it stays hidden after the event. */
const goUnder = (move: string): Timeline => (pic, d) => [pic(move, 0, d / 3), pic(move, 1, d / 3), pic(move, 2, d / 3 + TAIL)];

/** The bear's gallop along its rush: low, then gathering itself, over and over. */
const GALLOP = 0.09;
const gallop: Timeline = (pic, d) =>
  Array.from({ length: Math.max(1, Math.ceil(d / GALLOP - 1e-6)) }, (_, i) => pic('attack', i % 2 ? 0 : 2, Math.min(GALLOP, d - i * GALLOP)));

/**
 * The bosses' own moves, and a few field monsters', by paper sheet name then Sim event name (sim/forestBear.ts, cannonCrab.ts,
 * peglegCaptain.ts, ghostCaptain.ts, kraken.ts, graveMoves.ts, maelstromMoves.ts). Other sheets only play 'attack', their second move.
 */
const BOSS_MOVES: Record<string, Record<string, Timeline>> = {
  // The Forest Bear (sim/forestBear.ts): its sheet has walk and attack only; its own moves reuse the attack pictures
  // (0 ready, 1 reared up, 2 head down, 3 coming back).
  forest_bear: {
    crouch: (pic, d) => [pic('attack', 2, d + TAIL)],
    rush: gallop,
    roar: (pic, d) => [pic('attack', 0, d * 0.25), pic('attack', 1, d * 0.75 + 0.6), pic('attack', 3, 0.2)],
    recover: (pic, d) => [pic('attack', 3, d)],
  },
  giant_crab: {
    // Wind-up, then the claw shuts; a grab is followed by claw_hold (lifted high) and claw_fling (thrown aside).
    claw: strike('claw'),
    claw_hold: (pic, d) => [pic('claw', 1, Math.min(STRIKE_SECS, d)), pic('claw', 2, Math.max(0, d - STRIKE_SECS) + TAIL)],
    claw_fling: (pic, d) => [pic('claw', 3, d)],
    cannon: release('cannon', 0.2, 0.2),
    shell: shellBarrage,
  },
  peg_captain: {
    anchor: strike('anchor'),
    shout: release('shout', 0.35, 0.2),
    // His deck moves (sim/captainMoves.ts) reuse those pictures: hook raised for the broadside order, then pointing.
    broadside: (pic, d) => {
      const raise = Math.min(0.2, d / 2);
      return [pic('shout', 0, raise), pic('shout', 1, d - raise), pic('shout', 2, 0.4), pic('shout', 3, 0.2)];
    },
    kick: release('shout', 0.3, 0.2),
    // Holding on overhead all the way over (the anchor's wind-up), then the cut all round as its warning ends.
    swing: (pic, d) => [pic('anchor', 0, d + TAIL)],
    sweep: strike('anchor'),
    // Pointing at the one he aims at until the shot.
    duel: (pic, d) => [pic('shout', 2, d + TAIL)],
  },
  ghost_captain: {
    // The slash only follows a warp: he rises behind his target (vanish's last picture), then raises the sabre.
    slash: (pic, d) => {
      const rise = Math.min(0.2, d * 0.4);
      return [pic('vanish', 3, rise), pic('slash', 0, d - rise), ...[1, 2, 3].map((f) => pic('slash', f, STRIKE_SECS))];
    },
    bell: release('bell', 0.35, 0.2),
    // Fading away over the time he is gone; the slash event takes over when he is back.
    vanish: (pic, d) => {
      const each = Math.min(0.2, d / 3);
      return [pic('vanish', 0, each), pic('vanish', 1, each), pic('vanish', 2, d - 2 * each + TAIL)];
    },
    // His sword planted (the sabre raised, then held down), his crew order and his cannon call (the bell's swing) (owner 2026-12-02).
    sword: (pic, d) => [pic('slash', 0, Math.min(0.3, d / 2)), pic('slash', 3, Math.max(0, d - 0.3) + TAIL)],
    order: release('bell', 0.25, 0.2),
    cannon: release('bell', 0.2, 0.2),
  },
  // The Kraken in its room's corner (owner 2026-11-28 pictures): a side arm sweeping, its head surfacing, ink, sinking.
  kraken: {
    arm_slam: strike('arm_slam'),
    arm_cut: release('arm_cut', 0.25, 0.3),
    ink: release('ink', 0.15, 0.2),
    // Down over the time it takes; it stays faded under the water afterwards (its rise is the next arm_cut).
    dive: goUnder('dive'),
  },
  // Its giant arms round the floor: the slam is 'attack' (their second move); a grab coils and holds while it drags.
  kraken_arm: {
    grab: (pic, d) => {
      const reach = Math.min(0.5, d / 2);
      return [pic('grab', 0, reach * 0.3), pic('grab', 1, reach * 0.3), pic('grab', 2, reach * 0.4), pic('grab', 3, Math.max(0, d - reach) + TAIL)];
    },
  },
  // Floor 2 field monsters closing the gap unseen (sim/graveMoves.ts phase, maelstromMoves.ts dive): it stays hidden after.
  ghost_sailor: { fade: goUnder('fade') },
  // A powder-keg runner (views.ts) runs with the lit keg (its walk = charge); standing on its fuse, it holds it up until the blast.
  keg_prisoner: { fuse: (pic, d) => [pic('charge', 0, d + TAIL)] },
  shark_knight: { dive: goUnder('dive') },
};

/**
 * The pictures for event `name` on `sheet` lasting `duration` seconds (a wind-up, a hold), or null when the sheet does not
 * play it. `moves` = the sheet's meta.json names, absent on sheets that only have walk and attack.
 */
export function moveSteps(sheet: string, moves: readonly string[] | undefined, name: string, duration: number): Step[] | null {
  const d = Math.max(0, duration);
  if (name === 'attack') return strike('')((_, f, secs) => ({ col: FRAMES + f, secs }), d);
  const own = BOSS_MOVES[sheet];
  if (!own || !Object.hasOwn(own, name)) return null;
  // A sheet without names has the two every paper monster has.
  const names = moves ?? ['walk', 'attack'];
  let missing = false;
  const steps = own[name]((move, f, secs) => {
    const i = names.indexOf(move);
    if (i < 0) missing = true;
    return { col: i * FRAMES + f, secs };
  }, d);
  return missing ? null : steps;
}

/** The column to show `t` seconds in, or -1 once the steps are over. */
export function stepColumn(steps: readonly Step[], t: number): number {
  let end = 0;
  for (const s of steps) {
    end += s.secs;
    if (t < end) return s.col;
  }
  return -1;
}
