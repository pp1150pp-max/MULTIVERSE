// Skin-themed basic-attack effects (docs/systems/cosmetics.md "สกิน"): a character wearing a skin draws its basic attack
// with the skin's own pictures (one row of 6 frames each, public/assets/sprites/paper/fx/skin_<theme>_<name>.png) and,
// with the three.quarks switch on, in the skin's colours. Anything else (no skin, switch off, picture not loaded yet)
// keeps the class's own effects.
import type { SkillEffect } from '../shared/sim/types';
import type { FxSheet } from './assets';

export type SkinTheme = 'pirate' | 'dragon' | 'cyber';

/** CosmeticDef.skinKey → theme. */
export const SKIN_THEME: Record<string, SkinTheme> = { pirate: 'pirate', flame: 'dragon', cyber: 'cyber' };

/** The skin's one-row pictures (loaded the first time somebody on screen plays one). */
export const SKIN_SHEETS = [
  'skin_pirate_slash', 'skin_pirate_thrust', 'skin_pirate_burst',
  'skin_dragon_fireball', 'skin_dragon_explosion', 'skin_dragon_burst',
  'skin_cyber_muzzle', 'skin_cyber_bolt', 'skin_cyber_impact',
] as const satisfies readonly FxSheet[];

/** Effect name → the skin's picture that replaces it (same size, life and height as the original: EFFECTS in effects.ts). */
export const SKIN_EFFECT: Record<SkinTheme, Partial<Record<SkillEffect, FxSheet>>> = {
  pirate: { slash: 'skin_pirate_slash', charge: 'skin_pirate_thrust', quake: 'skin_pirate_burst' },
  dragon: { explosion: 'skin_dragon_explosion', crater: 'skin_dragon_burst' },
  cyber: { muzzle: 'skin_cyber_muzzle', impact: 'skin_cyber_impact' },
};

/** Flying shots: the colour the Sim gives the class's own shot → the skin's picture (size as the original's SHOT_ART). */
export const SKIN_SHOT: Partial<Record<SkinTheme, Record<string, { sheet: FxSheet; scale: number }>>> = {
  // dragon: the mage's basic bolt (#9fd8ff) and the Fireball skill (#ff7a2a); cyber: the basic shot, the buffed one (#ffb040), the burst (#ffc85a)
  dragon: { '#9fd8ff': { sheet: 'skin_dragon_fireball', scale: 2.6 }, '#ff7a2a': { sheet: 'skin_dragon_fireball', scale: 2.4 } },
  cyber: { '#ffe08a': { sheet: 'skin_cyber_bolt', scale: 2.4 }, '#ffb040': { sheet: 'skin_cyber_bolt', scale: 2.4 }, '#ffc85a': { sheet: 'skin_cyber_bolt', scale: 2.4 } },
};

/** Theme colours: [from, to] for the particles' gradient, the first one for the glow. */
export const SKIN_COLORS: Record<SkinTheme, [string, string]> = {
  pirate: ['#2EC4B6', '#FFD36A'],
  dragon: ['#FF4A1C', '#FFB000'],
  cyber: ['#00E5FF', '#FF2E97'],
};

/** The skills whose particles and glow take the theme colours: the three basic attacks (quarksHooks.ts ON_CUE). */
export const SKIN_BASIC_SKILLS: ReadonlySet<string> = new Set(['slash', 'bolt', 'shot']);
