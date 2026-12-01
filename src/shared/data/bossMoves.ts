// The code values of floor 1's two scripted bosses: the Bog Witch's spells (sim/bogWitch.ts) and the Volcano Heart's
// attacks (sim/volcanoHeart.ts). The game reads each monster's numbers in use from /admin (monsterParams.ts); these are
// what they start at. Damage numbers are times the boss's ATK, so keys (×ATK) make them stronger too.

// ---------------------------------------------------------- Bog Witch
/** Seconds between spells (a random time in this range), times her frenzy's `skill` once enraged. */
export const SPELL_GAP: [number, number] = [8, 12];
/** Seconds before the first spell of a fight. */
export const FIRST_SPELL = 3;
/** Players farther than this from her are left alone. */
export const SPELL_RANGE = 16;
export const VIAL = { flight: 0.5, hitMult: 0.4, radius: 3.6, poolTime: 5, tickEvery: 1, mult: 0.4, slow: 0.3, slowFor: 0.3 };
/** One hand under each player and `extra` more around them, `spread` away at most. */
export const GRASP = { warn: 0.5, radius: 1.4, mult: 1.2, hold: 1.5, show: 0.8, extra: 4, spread: 4 };
export const HEX = { follow: 2, flash: 0.5, radius: 2.2, toad: 2 };

// ---------------------------------------------------------- Volcano Heart
/** Attack sizes and damage. */
export const METEOR = { radius: 2, count: 5, every: 0.6, mult: 1.4 };
export const RING = { count: 3, speed: 5, width: 1.2, gaps: 3, gapArc: (50 * Math.PI) / 180, mult: 1 };
export const BEAMS = { count: 4, width: 1.2, duration: 6, hitEvery: 1, mult: 1.2 };
export const BLAST = { spots: 6, spotAt: 9, safeR: 2, mult: 35 };
/** Every attack also takes this share of the player's max HP, whatever their defense. */
export const HEART_HP_SHARE = 0.1;
/**
 * A long fight makes it worse: GROW.after seconds after its first hit, attacks get GROW.step bigger
 * (meteors, ring and beam width) and GROW.step stronger, and again every GROW.every seconds, with no cap.
 * Everything still stays inside the arena: only players in it are hit.
 */
export const GROW = { after: 30, every: 10, step: 0.05 };

export interface HeartPhase {
  meteorWarn: number;
  ringWarn: number;
  ringEvery: number;
  beamWarn: number;
  /** Beam turn speed, radians per second. */
  beamSpin: number;
  blastWarn: number;
  /** Pause between sets. */
  rest: number;
}
const deg = (d: number) => (d * Math.PI) / 180;
export const HEART_PHASES: HeartPhase[] = [
  { meteorWarn: 1.2, ringWarn: 1, ringEvery: 1.3, beamWarn: 1.5, beamSpin: deg(30), blastWarn: 3, rest: 3 },
  { meteorWarn: 1, ringWarn: 0.9, ringEvery: 1.15, beamWarn: 1.3, beamSpin: deg(40), blastWarn: 2.8, rest: 2.2 },
  { meteorWarn: 0.9, ringWarn: 0.8, ringEvery: 1, beamWarn: 1.1, beamSpin: deg(50), blastWarn: 2.5, rest: 1.5 },
];
/** HP share below which each later phase starts. */
export const PHASE_AT = [0.5, 0.3];
/** Seconds a hurt boss waits with nobody in its clearing before it recovers. */
export const RESET_AFTER = 10;
/** Seconds between someone stepping in and the first attack. */
export const FIRST_ATTACK = 2;
