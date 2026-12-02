// Every sound effect is synthesised, so the game ships no audio files.
import type { SfxGroup } from '../../shared/audioTuning';
import { currentBalance } from '../../shared/balance';
import type { SfxName } from '../../shared/sim/types';
import { BOSS_SOUNDS } from './bossSounds';
import { audioEngine } from './engine';
import { EXTRA_SOUNDS } from './extraSounds';
import { IMPACT_SOUNDS, SKILL_SOUNDS } from './skillSounds';

type SkillSound =
  | 'slash' | 'whirlwind' | 'charge' | 'earthquake'
  | 'bolt' | 'fireball' | 'frostnova' | 'meteor'
  | 'shot' | 'rapidfire' | 'pierce' | 'headshot'
  | 'dash';
type WorldSound = 'explosion' | 'crater' | 'impact' | 'hit' | 'hurt' | 'level_up' | 'death' | 'revive' | 'portal' | 'ui_click';
type BaseSound = SfxName | SkillSound | WorldSound;
export type SoundName = BaseSound | keyof typeof SKILL_SOUNDS | keyof typeof IMPACT_SOUNDS | keyof typeof BOSS_SOUNDS | keyof typeof EXTRA_SOUNDS;

/** Sounds playing at once. Past this, combat sounds are dropped; `always` sounds still play. */
const MAX_VOICES = 24;

export interface Sound {
  /** Shortest time between two plays, in ms. Stops Auto Play and area skills from machine-gunning. */
  gap: number;
  always?: boolean;
  /** Which volume group it follows (the player's slider × /admin's switch and loudness, audioTuning.ts). */
  group: SfxGroup;
  make(s: Voice): void;
}

/** What every base sound below is (the skill, impact and boss tables set their own). */
const GROUP_OF: Record<BaseSound, SfxGroup> = {
  slash: 'skill', whirlwind: 'skill', charge: 'skill', earthquake: 'skill',
  bolt: 'skill', fireball: 'skill', frostnova: 'skill', meteor: 'skill',
  shot: 'skill', rapidfire: 'skill', pierce: 'skill', headshot: 'skill', dash: 'skill', headshot_fire: 'skill', warp: 'skill', dashslash: 'skill',
  explosion: 'skill', crater: 'skill', impact: 'skill',
  hit: 'monster', crit: 'monster', monster_die: 'monster',
  boss_die: 'boss', boss_slam: 'boss', boss_arrive: 'boss', boss_appear: 'boss',
  witch_cast: 'boss', witch_vial: 'boss', witch_grasp: 'boss', witch_hex: 'boss',
  heart_meteor: 'boss', heart_ring: 'boss', heart_beam: 'boss', heart_charge: 'boss', heart_phase: 'boss',
  captain_order: 'boss', captain_broadside: 'boss', captain_kick: 'boss', captain_barrel: 'boss', captain_swing: 'boss',
  captain_land: 'boss', captain_sweep: 'boss', captain_cock: 'boss', captain_aim: 'boss', captain_shot: 'boss',
  ghost_fog: 'boss', ghost_split: 'boss', ghost_fuse: 'boss', ghost_pop: 'boss', ghost_drain: 'boss', ghost_sword: 'boss',
  ghost_curse: 'boss', ghost_order: 'boss', ghost_rage: 'boss', ghost_cannon: 'boss', ghost_boom: 'boss',
  bear_rush: 'boss', bear_crash: 'boss', bear_throw: 'boss', bear_rise: 'boss',
  hurt: 'player', death: 'player', revive: 'player', level_up: 'player', portal: 'player',
  pickup_gold: 'player', pickup_item: 'player', pickup_potion: 'player', drink: 'player', trade: 'player',
  enhance_ok: 'player', enhance_fail: 'player',
  ui_click: 'ui',
};

/** One playing sound: a set of envelopes sharing an output, cleaned up when the last one ends. */
export class Voice {
  private pending = 0;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode, private readonly t0: number, private readonly onDone: () => void) {}

  /** A pitched blip gliding from f0 to f1 Hz. */
  tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, at = 0): void {
    const t = this.t0 + at;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const env = this.envelope(t, dur, vol);
    o.connect(env);
    this.finish(o, env, t, dur);
  }

  /** A filtered burst of noise whose filter sweeps from f0 to f1 Hz. */
  noise(f0: number, f1: number, dur: number, vol: number, at = 0, q = 1.2, type: BiquadFilterType = 'bandpass'): void {
    const t = this.t0 + at;
    const src = this.ctx.createBufferSource();
    src.buffer = audioEngine.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const env = this.envelope(t, dur, vol);
    src.connect(f);
    f.connect(env);
    this.finish(src, env, t, dur);
  }

  private envelope(t: number, dur: number, vol: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.006, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.out);
    return g;
  }

  private finish(src: AudioScheduledSourceNode, env: GainNode, t: number, dur: number): void {
    this.pending++;
    src.onended = () => {
      env.disconnect();
      if (--this.pending === 0) this.onDone();
    };
    src.start(t);
    src.stop(t + dur + 0.01);
  }
}

const BASE: Record<BaseSound, Omit<Sound, 'group'>> = {
  // ---------------- Sword
  slash: { gap: 60, make: (s) => s.noise(1400, 4200, 0.13, 0.32) },
  whirlwind: {
    gap: 200,
    make: (s) => {
      for (let i = 0; i < 4; i++) s.noise(900 + i * 400, 3800, 0.16, 0.3, i * 0.09);
    },
  },
  charge: {
    gap: 200,
    make: (s) => {
      s.tone('sawtooth', 110, 420, 0.28, 0.14);
      s.noise(500, 2800, 0.34, 0.28);
    },
  },
  earthquake: {
    gap: 200,
    make: (s) => {
      s.tone('triangle', 92, 28, 0.6, 0.65);
      s.noise(420, 70, 0.72, 0.6, 0, 0.7, 'lowpass');
      s.noise(1000, 240, 0.25, 0.22, 0.08);
    },
  },
  // ---------------- Mage
  bolt: {
    gap: 60,
    make: (s) => {
      s.tone('triangle', 620, 1300, 0.12, 0.26);
      s.tone('square', 1240, 2100, 0.08, 0.05);
    },
  },
  fireball: {
    gap: 120,
    make: (s) => {
      s.noise(380, 1500, 0.3, 0.32);
      s.tone('sawtooth', 170, 360, 0.24, 0.1);
    },
  },
  frostnova: {
    gap: 200,
    make: (s) => {
      [1760, 2093, 2637, 3136].forEach((f, i) => s.tone('triangle', f, f * 0.94, 0.42 - i * 0.05, 0.12, i * 0.045));
      s.noise(5200, 1600, 0.5, 0.17, 0, 0.8, 'highpass');
    },
  },
  meteor: {
    gap: 200,
    make: (s) => {
      s.tone('square', 1500, 180, 0.95, 0.055);
      s.noise(2600, 340, 0.95, 0.15);
    },
  },
  // ---------------- Gunslinger
  shot: {
    gap: 60,
    make: (s) => {
      s.noise(3000, 780, 0.09, 0.46, 0, 0.8);
      s.tone('square', 480, 110, 0.07, 0.11);
    },
  },
  rapidfire: {
    gap: 120,
    // One crack per shot, in step with the 0.08 s gap between the three shots.
    make: (s) => {
      for (let i = 0; i < 3; i++) {
        s.noise(3000, 780, 0.08, 0.4, i * 0.08, 0.8);
        s.tone('square', 460, 110, 0.06, 0.09, i * 0.08);
      }
    },
  },
  pierce: {
    gap: 120,
    make: (s) => {
      s.tone('sawtooth', 2100, 210, 0.2, 0.17);
      s.noise(4200, 1100, 0.14, 0.44, 0, 0.8);
    },
  },
  headshot: {
    gap: 200,
    // Taking aim: the hammer cocks, then a thin rising whine while the line shows.
    make: (s) => {
      s.noise(4200, 2600, 0.04, 0.3, 0, 2);
      s.noise(3600, 2200, 0.04, 0.26, 0.09, 2);
      s.tone('sine', 700, 1500, 0.7, 0.05, 0.1);
    },
  },
  dash: { gap: 120, make: (s) => s.noise(700, 2700, 0.2, 0.26, 0, 0.9) },

  // ---------------- Skill impacts
  explosion: {
    gap: 90,
    make: (s) => {
      s.tone('triangle', 150, 38, 0.36, 0.55);
      s.noise(1500, 130, 0.42, 0.55, 0, 0.6, 'lowpass');
    },
  },
  crater: {
    gap: 150,
    always: true,
    make: (s) => {
      s.tone('triangle', 112, 24, 0.75, 0.8);
      s.noise(2100, 72, 0.85, 0.74, 0, 0.5, 'lowpass');
      s.noise(2400, 620, 0.22, 0.26);
    },
  },
  impact: {
    gap: 60,
    make: (s) => {
      s.noise(2500, 700, 0.07, 0.3, 0, 0.8);
      s.tone('square', 260, 95, 0.05, 0.08);
    },
  },

  // ---------------- Combat
  hit: {
    gap: 55,
    make: (s) => {
      s.noise(1700, 480, 0.06, 0.24, 0, 0.9);
      s.tone('square', 230, 110, 0.05, 0.09);
    },
  },
  headshot_fire: {
    gap: 200,
    // The Headshot going off: a deep heavy boom with a sharp crack on top.
    make: (s) => {
      s.noise(2600, 300, 0.35, 0.7, 0, 0.6);
      s.tone('sawtooth', 220, 45, 0.3, 0.2);
      s.noise(5200, 2000, 0.06, 0.4, 0, 1.5);
    },
  },
  warp: {
    gap: 120,
    // The mage's Warp: a soft airy whoosh sucked in, then a bright shimmering pop where it appears.
    make: (s) => {
      s.noise(900, 3200, 0.14, 0.32, 0, 1.2);
      s.tone('sine', 520, 1400, 0.12, 0.12);
      s.tone('triangle', 1760, 2350, 0.16, 0.08, 0.1);
      s.tone('sine', 2640, 3520, 0.12, 0.05, 0.13);
    },
  },
  dashslash: {
    gap: 120,
    // The sword's Dash Slash: a fast steel swish with a bright ring of the blade at its end.
    make: (s) => {
      s.noise(1800, 6200, 0.1, 0.42, 0, 1.6);
      s.noise(5200, 2400, 0.08, 0.22, 0.05, 2.5);
      s.tone('triangle', 2100, 2900, 0.18, 0.07, 0.06);
      s.tone('sine', 3300, 3100, 0.22, 0.04, 0.08);
    },
  },
  crit: {
    gap: 90,
    make: (s) => {
      s.tone('square', 1320, 1760, 0.09, 0.09);
      s.tone('triangle', 2640, 2100, 0.14, 0.13, 0.015);
      s.noise(4400, 1500, 0.08, 0.2);
    },
  },
  hurt: {
    gap: 180,
    always: true,
    make: (s) => {
      s.tone('square', 240, 105, 0.15, 0.18);
      s.noise(800, 240, 0.12, 0.28, 0, 0.8);
    },
  },
  monster_die: {
    gap: 70,
    make: (s) => {
      s.tone('square', 340, 66, 0.26, 0.15);
      s.noise(1000, 170, 0.22, 0.16, 0.02, 0.8);
    },
  },
  boss_die: {
    gap: 800,
    always: true,
    make: (s) => {
      s.tone('sawtooth', 220, 24, 1.5, 0.3);
      s.noise(1800, 58, 1.6, 0.68, 0, 0.5, 'lowpass');
      [523, 659, 784, 1047].forEach((f, i) => s.tone('square', f, f, 0.26, 0.09, 1.0 + i * 0.13));
    },
  },
  boss_slam: {
    gap: 300,
    always: true,
    make: (s) => {
      s.tone('triangle', 88, 30, 0.5, 0.7);
      s.noise(800, 80, 0.5, 0.6, 0, 0.6, 'lowpass');
    },
  },
  // A boss rises in its room, or a field boss comes back: a low horn and a drum roll.
  boss_appear: {
    gap: 800,
    always: true,
    make: (s) => {
      for (let i = 0; i < 6; i++) s.tone('triangle', 90, 60, 0.12, 0.3, i * 0.07);
      s.tone('sawtooth', 110, 110, 1.0, 0.14, 0.45);
      s.tone('sawtooth', 165, 165, 1.0, 0.1, 0.45);
      s.tone('sawtooth', 220, 208, 1.0, 0.08, 0.45);
    },
  },
  // A boss without a roar of its own goes into a rage.
  boss_arrive: {
    gap: 800,
    always: true,
    make: (s) => {
      s.tone('sawtooth', 75, 240, 0.8, 0.26);
      s.tone('sawtooth', 79, 256, 0.8, 0.22);
      s.noise(280, 1500, 0.8, 0.28);
    },
  },

  // ---------------- Boss spells the server names (the moves with a picture of their own arrive as effects, bossSounds.ts)
  witch_cast: {
    gap: 300,
    always: true,
    // An eerie rising chord as she lifts the lantern.
    make: (s) => {
      [330, 392, 466].forEach((f, i) => s.tone('triangle', f, f * 1.5, 0.45, 0.09, i * 0.05));
      s.noise(1800, 700, 0.4, 0.12, 0, 0.7);
    },
  },
  witch_vial: {
    gap: 120,
    // Glass breaking, then the poison splashing out.
    make: (s) => {
      for (let i = 0; i < 4; i++) s.tone('square', 3200 - i * 300, 2400 - i * 250, 0.05, 0.06, i * 0.025);
      s.noise(5200, 2600, 0.08, 0.34, 0, 2);
      s.noise(1300, 360, 0.32, 0.3, 0.04, 0.8);
      [0.1, 0.2].forEach((d) => s.tone('sine', 280, 560, 0.07, 0.12, d));
    },
  },
  witch_grasp: {
    gap: 150,
    // Mud squelching up.
    make: (s) => {
      s.tone('triangle', 120, 45, 0.3, 0.4);
      s.noise(700, 160, 0.36, 0.36, 0, 0.9, 'lowpass');
      s.tone('sine', 220, 480, 0.1, 0.14, 0.12);
    },
  },
  witch_hex: {
    gap: 300,
    always: true,
    // A croak (she turns you into a toad).
    make: (s) => {
      s.tone('square', 190, 120, 0.14, 0.14);
      s.tone('square', 170, 105, 0.18, 0.14, 0.18);
      s.tone('triangle', 900, 400, 0.4, 0.08);
    },
  },
  heart_meteor: {
    gap: 250,
    // Rocks heaved up and whistling down.
    make: (s) => {
      s.tone('triangle', 90, 40, 0.25, 0.4);
      s.tone('sine', 1600, 320, 0.9, 0.07, 0.15);
      s.noise(2600, 500, 0.9, 0.1, 0.15);
    },
  },
  heart_ring: {
    gap: 300,
    // A roaring wave of fire rolling out.
    make: (s) => {
      s.noise(220, 1600, 0.9, 0.32, 0, 0.7);
      s.tone('sawtooth', 70, 140, 0.8, 0.12);
    },
  },
  heart_beam: {
    gap: 500,
    always: true,
    // The beams light up: a rising hum then a long burning drone.
    make: (s) => {
      s.tone('sawtooth', 80, 160, 0.6, 0.12);
      s.tone('sawtooth', 160, 168, 1.6, 0.06, 0.5);
      s.noise(500, 900, 1.6, 0.18, 0.5, 0.6);
    },
  },
  heart_charge: {
    gap: 500,
    always: true,
    // The big eruption building up.
    make: (s) => {
      s.tone('sawtooth', 50, 180, 1.4, 0.18);
      s.noise(120, 900, 1.4, 0.3, 0, 0.6, 'lowpass');
    },
  },
  heart_phase: {
    gap: 800,
    always: true,
    // Two heavy heartbeats, then a roar of fire.
    make: (s) => {
      [0, 0.22, 0.7, 0.92].forEach((d, i) => s.tone('triangle', i % 2 ? 70 : 90, 30, 0.22, 0.6, d));
      s.noise(200, 1400, 0.9, 0.34, 1.1, 0.6);
      s.tone('sawtooth', 70, 220, 0.9, 0.2, 1.1);
    },
  },

  // ---------------- The Peg-Leg Captain's deck moves (sim/captainMoves.ts)
  captain_order: {
    gap: 800,
    always: true,
    // The bosun's whistle: two rising pipes and a held one.
    make: (s) => {
      s.tone('square', 900, 1500, 0.22, 0.09);
      s.tone('square', 1100, 1900, 0.22, 0.09, 0.24);
      s.tone('square', 1900, 1850, 0.6, 0.08, 0.5);
    },
  },
  captain_broadside: {
    gap: 500,
    always: true,
    // Every gun at once: a rolling string of booms.
    make: (s) => {
      [0, 0.07, 0.13, 0.22, 0.34].forEach((d, i) => {
        s.tone('triangle', 110 - i * 8, 28, 0.55, 0.45, d);
        s.noise(1100, 70, 0.55, 0.34, d, 0.6, 'lowpass');
      });
    },
  },
  captain_kick: {
    gap: 300,
    always: true,
    // A boot on wood, then the kegs rumbling off.
    make: (s) => {
      s.tone('square', 180, 70, 0.1, 0.25);
      s.noise(260, 140, 0.9, 0.3, 0.08, 1.5);
      [0.2, 0.42, 0.64].forEach((d) => s.tone('triangle', 130, 80, 0.1, 0.2, d));
    },
  },
  captain_barrel: {
    gap: 90,
    // A keg bursting: a sharp crack and splinters.
    make: (s) => {
      s.tone('triangle', 130, 32, 0.4, 0.55);
      s.noise(3200, 120, 0.45, 0.5, 0, 0.7, 'lowpass');
      [0.06, 0.12, 0.19].forEach((d) => s.noise(4200, 2400, 0.04, 0.16, d, 3));
    },
  },
  captain_swing: {
    gap: 500,
    always: true,
    // The rope creaking, then the rush of air across the deck.
    make: (s) => {
      s.tone('sawtooth', 240, 330, 0.3, 0.08);
      s.noise(500, 2600, 0.8, 0.28, 0.5, 0.8);
    },
  },
  captain_land: {
    gap: 300,
    always: true,
    // Boot and peg leg hitting the planks.
    make: (s) => {
      s.tone('triangle', 95, 34, 0.4, 0.6);
      s.tone('square', 300, 120, 0.08, 0.2, 0.06);
      s.noise(900, 110, 0.35, 0.4, 0, 0.7, 'lowpass');
    },
  },
  captain_sweep: {
    gap: 300,
    always: true,
    // The cutlass singing all the way round.
    make: (s) => {
      s.noise(900, 5200, 0.35, 0.42);
      s.tone('triangle', 1700, 900, 0.3, 0.09, 0.05);
    },
  },
  captain_cock: {
    gap: 300,
    always: true,
    // The flintlock cocked: two dry clicks.
    make: (s) => {
      s.noise(2600, 2200, 0.05, 0.35, 0, 4);
      s.noise(3600, 3000, 0.06, 0.4, 0.16, 4);
    },
  },
  captain_aim: {
    gap: 300,
    always: true,
    // A rising warning pip as the line blinks.
    make: (s) => {
      [0, 0.11, 0.22].forEach((d, i) => s.tone('square', 1200 + i * 220, 1200 + i * 220, 0.07, 0.11, d));
    },
  },
  captain_shot: {
    gap: 300,
    always: true,
    // One heavy pistol shot with its puff of powder.
    make: (s) => {
      s.noise(5000, 300, 0.22, 0.6, 0, 0.6, 'lowpass');
      s.tone('square', 220, 45, 0.22, 0.28);
      s.noise(900, 240, 0.5, 0.18, 0.08, 0.7);
    },
  },
  // ---------------- The Ghost Captain's moves (sim/ghostCaptain.ts, owner 2026-12-02)
  ghost_fog: {
    gap: 800,
    always: true,
    // A cold wind rolling in under a low moan.
    make: (s) => {
      s.noise(300, 900, 1.6, 0.3, 0, 0.8);
      s.tone('sine', 140, 110, 1.4, 0.18, 0.1);
      s.tone('sine', 147, 104, 1.4, 0.12, 0.25);
    },
  },
  ghost_split: {
    gap: 500,
    always: true,
    // Ghostly whispers fanning out: detuned glides.
    make: (s) => {
      [0, 0.08, 0.16].forEach((d, i) => s.tone('sine', 520 + i * 90, 260 + i * 40, 0.6, 0.12, d));
      s.noise(2200, 600, 0.7, 0.14, 0, 1.2);
    },
  },
  ghost_fuse: {
    gap: 150,
    always: true,
    // A rising hiss: about to burst.
    make: (s) => {
      s.noise(800, 4200, 0.55, 0.25, 0, 1.5);
      s.tone('square', 600, 1400, 0.5, 0.06);
    },
  },
  ghost_pop: {
    gap: 90,
    // A spectral burst: a hollow thud and a shriek fading out.
    make: (s) => {
      s.tone('triangle', 160, 40, 0.35, 0.5);
      s.noise(2600, 300, 0.4, 0.4, 0, 0.7, 'lowpass');
      s.tone('sine', 900, 300, 0.4, 0.1, 0.05);
    },
  },
  ghost_drain: {
    gap: 400,
    // The soul pulled out: a falling whine.
    make: (s) => {
      s.tone('sine', 700, 220, 0.45, 0.14);
      s.noise(1800, 500, 0.35, 0.1, 0, 2);
    },
  },
  ghost_sword: {
    gap: 500,
    always: true,
    // The ghost sword driven into the planks, ringing.
    make: (s) => {
      s.tone('square', 260, 90, 0.12, 0.35);
      s.noise(1200, 180, 0.3, 0.35, 0, 0.8, 'lowpass');
      s.tone('triangle', 1900, 1850, 0.9, 0.09, 0.08);
      s.tone('triangle', 2470, 2400, 0.8, 0.05, 0.1);
    },
  },
  ghost_curse: {
    gap: 150,
    // The curse rings snapping shut.
    make: (s) => {
      s.tone('sawtooth', 420, 120, 0.3, 0.22);
      s.noise(1500, 400, 0.25, 0.25, 0, 1.2);
    },
  },
  ghost_order: {
    gap: 500,
    always: true,
    // A hollow command echoing: two low barks.
    make: (s) => {
      s.tone('sawtooth', 180, 150, 0.22, 0.2);
      s.tone('sawtooth', 170, 120, 0.3, 0.18, 0.26);
      s.noise(500, 300, 0.5, 0.08, 0.1, 0.8);
    },
  },
  ghost_rage: {
    gap: 2000,
    always: true,
    // The dead ship wakes: a deep groan and a swelling howl.
    make: (s) => {
      s.tone('sawtooth', 70, 45, 1.6, 0.3);
      s.tone('sine', 300, 600, 1.2, 0.14, 0.3);
      s.noise(400, 1600, 1.5, 0.2, 0.2, 0.8);
    },
  },
  ghost_cannon: {
    gap: 500,
    always: true,
    // The ghost guns firing from afar: muffled booms in a row.
    make: (s) => {
      [0, 0.12, 0.27, 0.4].forEach((d, i) => {
        s.tone('triangle', 95 - i * 6, 30, 0.5, 0.35, d);
        s.noise(700, 80, 0.45, 0.25, d, 0.6, 'lowpass');
      });
    },
  },
  ghost_boom: {
    gap: 90,
    // A green fireball landing: a crackling burst.
    make: (s) => {
      s.tone('triangle', 120, 30, 0.4, 0.45);
      s.noise(3600, 200, 0.4, 0.4, 0, 0.7, 'lowpass');
      [0.05, 0.1].forEach((d) => s.noise(5000, 3000, 0.05, 0.12, d, 3));
    },
  },
  // ---------------- The Forest Bear's own moves (its claws, the rock landing and the roar are effects, bossSounds.ts)
  bear_rush: {
    gap: 400,
    always: true,
    // A snarl, then paws drumming faster and faster.
    make: (s) => {
      s.tone('sawtooth', 130, 95, 0.5, 0.18);
      s.tone('sawtooth', 134, 99, 0.5, 0.14);
      [0.5, 0.68, 0.83, 0.96, 1.07, 1.17].forEach((d) => s.tone('triangle', 100, 40, 0.1, 0.38, d));
      s.noise(500, 1400, 0.7, 0.16, 0.5, 0.8);
    },
  },
  bear_crash: {
    gap: 300,
    always: true,
    // Head first into wood and stone.
    make: (s) => {
      s.tone('triangle', 110, 30, 0.45, 0.7);
      s.noise(2600, 300, 0.3, 0.45, 0, 0.7);
      s.noise(700, 90, 0.5, 0.4, 0.05, 0.6, 'lowpass');
    },
  },
  bear_throw: {
    gap: 250,
    // A grunt and something heavy through the air.
    make: (s) => {
      s.tone('sawtooth', 150, 85, 0.22, 0.14);
      s.noise(300, 1800, 0.35, 0.28, 0.05, 1);
      s.noise(1800, 500, 0.35, 0.2, 0.4, 1);
    },
  },
  bear_rise: {
    gap: 800,
    always: true,
    // Drawing breath as it rears up, before the roar.
    make: (s) => {
      s.noise(220, 1100, 0.9, 0.24, 0, 0.9, 'lowpass');
      s.tone('sawtooth', 60, 130, 0.9, 0.12);
    },
  },

  // ---------------- Items
  pickup_gold: {
    gap: 45,
    make: (s) => {
      s.tone('square', 1568, 1568, 0.05, 0.075);
      s.tone('square', 2093, 2093, 0.11, 0.075, 0.05);
    },
  },
  pickup_item: {
    gap: 90,
    always: true,
    make: (s) => {
      [659, 880, 1319].forEach((f, i) => s.tone('triangle', f, f, 0.14, 0.2, i * 0.055));
    },
  },
  pickup_potion: {
    gap: 90,
    make: (s) => {
      s.tone('triangle', 560, 1120, 0.09, 0.22);
      s.tone('triangle', 840, 1400, 0.09, 0.16, 0.08);
    },
  },
  drink: {
    gap: 90,
    always: true,
    make: (s) => {
      for (let i = 0; i < 3; i++) s.tone('sine', 300 + i * 80, 720 + i * 120, 0.09, 0.26, i * 0.08);
    },
  },
  trade: {
    gap: 80,
    always: true,
    make: (s) => {
      s.tone('square', 1319, 1319, 0.05, 0.08);
      s.tone('square', 1760, 1760, 0.07, 0.08, 0.05);
      s.tone('square', 2349, 2349, 0.12, 0.08, 0.11);
    },
  },
  enhance_ok: {
    gap: 200,
    always: true,
    make: (s) => {
      s.noise(4600, 2400, 0.07, 0.36, 0, 2);
      [784, 988, 1175, 1568].forEach((f, i) => s.tone('square', f, f, 0.18, 0.09, 0.08 + i * 0.075));
    },
  },
  enhance_fail: {
    gap: 200,
    always: true,
    make: (s) => {
      s.noise(4000, 2200, 0.07, 0.34, 0, 2);
      s.tone('sawtooth', 330, 311, 0.2, 0.13, 0.09);
      s.tone('sawtooth', 247, 165, 0.36, 0.14, 0.27);
    },
  },

  // ---------------- Player and world
  level_up: {
    gap: 300,
    always: true,
    make: (s) => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => s.tone('square', f, f, 0.24, 0.09, i * 0.08));
      s.tone('triangle', 2093, 2093, 0.5, 0.13, 0.4);
    },
  },
  death: {
    gap: 500,
    always: true,
    make: (s) => {
      [440, 370, 311, 220].forEach((f, i) => s.tone('square', f, f * 0.97, 0.32, 0.12, i * 0.2));
      s.tone('triangle', 110, 55, 0.9, 0.3, 0.6);
    },
  },
  revive: {
    gap: 500,
    always: true,
    make: (s) => {
      [392, 523, 659, 784].forEach((f, i) => s.tone('triangle', f, f, 0.4, 0.17, i * 0.1));
      s.noise(2400, 6200, 0.6, 0.1, 0, 0.8, 'highpass');
    },
  },
  portal: {
    gap: 500,
    always: true,
    make: (s) => {
      s.tone('sine', 220, 1200, 0.75, 0.24);
      s.tone('triangle', 330, 1800, 0.75, 0.12, 0.06);
      s.noise(600, 4800, 0.8, 0.14);
    },
  },
  ui_click: { gap: 40, always: true, make: (s) => s.tone('square', 980, 720, 0.035, 0.07) },
};

const SOUNDS = {
  ...Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, { ...v, group: GROUP_OF[k as BaseSound] }])),
  ...SKILL_SOUNDS,
  ...IMPACT_SOUNDS,
  ...BOSS_SOUNDS,
  ...EXTRA_SOUNDS,
} as Record<SoundName, Sound>;

/** The group's level: the player's own slider × /admin's loudness (0 when /admin switched it off). */
function groupLevel(g: SfxGroup): number {
  const a = currentBalance().audio.groups[g];
  if (!a.on) return 0;
  const mine = audioEngine.settings.groups[g];
  return mine * mine * a.gain;
}

export const isSoundName = (name: string): name is SoundName => name in SOUNDS;

const lastPlayed = new Map<SoundName, number>();
let voices = 0;

/** Plays a sound now. `gain` scales it (0..1), `pan` places it left/right (-1..1). */
export function playSound(name: SoundName, gain = 1, pan = 0): void {
  const ctx = audioEngine.ctx;
  const bus = audioEngine.sfxBus;
  if (!ctx || !bus || !audioEngine.running || gain <= 0) return;
  const sound = SOUNDS[name];
  gain *= groupLevel(sound.group);
  if (gain <= 0) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < sound.gap) return;
  if (voices >= MAX_VOICES && !sound.always) return;
  lastPlayed.set(name, now);

  const out = ctx.createGain();
  out.gain.value = gain;
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  out.connect(panner);
  panner.connect(bus);
  voices++;
  sound.make(new Voice(ctx, out, ctx.currentTime, () => {
    voices--;
    out.disconnect();
    panner.disconnect();
  }));
}
