// The full-screen light layer (docs/systems/shaders.md, plan 4): the shade in the corners, each map's tone and the
// slanting sun shafts, drawn over the finished picture after the scene's own render (no EffectComposer, so nothing the
// game already draws changes colour). Low: one sheet blended over the screen. High: noise streaks in the shafts, and
// where a map changes colour strength or brightness the screen is copied and redrawn. Off: nothing here touches the
// renderer. The screen holds sRGB values and these shaders work on them as they are: no colorspace_fragment.
// One sun, light in the map (owner 2026-11-29): `shaftAngle` places the sun; its shafts fall through the gaps of one
// cloud layer fixed to the ground (the same noise the cloud shadows use), streaming away from the sun and lighting
// patches of ground where they land. They stay put in the map while the player walks and drift with the clouds. The
// floor's own colour stays still: the tone never swings and the fire flicker is off in code.
// The light moves (owner 2026-11-28): the shafts breathe, rock a little around the sun and shimmer on high, fire light
// flickers, and on high cloud shadows drift over the ground.
import * as THREE from 'three';
import { currentBalance } from '../shared/balance';
import { postLook, sceneGradeOf } from '../shared/sceneGrade';
import type { ZoneDef } from '../shared/data/zones';
import { gfxPost } from './gfxPrefs';
import { frac, noiseTexture } from './waterFx';

/** The shafts' light is the map's tone lifted toward this warm white (0 = the tone itself). */
const WARM_WHITE = [1, 0.95, 0.8];
const WARM_SHARE = 0.4;
/** How long a shaft is at ×1 `shaftLen` (noise tiles; about 0.8 of a screen height at the usual zoom). */
const RAY_LEN = 0.28;
/** Samples along a shaft: low, high. */
const RAY_STEPS_LOW = 4;
const RAY_STEPS_HIGH = 7;
/** The shafts' opacity is the clear sky they gather × this, so a shaft under a wide gap reaches the map's peak. */
const RAY_GAIN = 1.6;
/** The ground patch where a shaft lands, as a share of the shaft's own opacity at ×1 `shaftPool`. */
const POOL_SHARE = 0.45;
/** Seconds a whole breath of the shafts takes, and how deep it goes. */
const BREATH_PERIOD = 8;
const BREATH_DEPTH = 0.3;

// The light moving (owner 2026-11-28), each at ×1 strength and speed:
/** The sun's rock around `shaftAngle` (degrees, period). */
const SWAY_LEAN = 2;
const SWAY_LEAN_PERIOD = 23;
/** Shimmer: how fast the streaks run along the shafts (noise tiles a second) and how much the shafts flutter. */
const SHIMMER_RUN = 0.04;
const SHIMMER_FLUTTER = 0.1;
/** The shafts' slow swing in brightness (`lmTone`): seconds per swing. */
const TONE_PERIOD = 40;
/**
 * The cloud layer (shadows and the gaps the light falls through): noise tiles per screen height at the usual zoom of
 * CLOUD_VIEW world units (bigger = smaller clouds), and their drift (screen heights a second).
 */
const CLOUD_SCALE = 0.35;
const CLOUD_VIEW = 17;
const CLOUD_DRIFT = 0.015;
/** The fire light's colour (#ff7a2e as screen values). */
const FLAME = [1, 0.478, 0.18];

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uTint, uShaftColor;
  uniform float uTintK, uVignette, uAspect, uStreak, uRead, uSaturation, uBrightness;
  uniform vec2 uSun, uStreakShift, uCloudAt;
  uniform float uCloud, uFlicker, uCloudSpan, uShaft, uPool, uRayLen, uRaySteps;
  uniform vec3 uFlame;
  uniform sampler2D uNoise, uScreen;
  varying vec2 vUv;

  // Lays one more translucent sheet over what is gathered so far (premultiplied). Only ever blends toward a colour,
  // so snow and white paper never burn out.
  void over(inout vec4 acc, vec3 colour, float a) {
    acc = vec4(colour * a + acc.rgb * (1.0 - a), a + acc.a * (1.0 - a));
  }

  // 1 where the cloud layer is open sky, 0 under cloud.
  float clearSky(vec2 q) {
    return 1.0 - smoothstep(0.3, 0.45, texture2D(uNoise, q).g);
  }

  void main() {
    vec4 acc = vec4(0.0);
    over(acc, uTint, uTintK);
    // Fire light, the same all over (off in code: it pulses the floor).
    if (uFlicker > 0.0) over(acc, uFlame, uFlicker);

    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    // The cloud layer, fixed to the ground (uCloudAt follows the camera) and blown with the wind.
    vec2 q = p * uCloudSpan + uCloudAt;
    // Cloud shadows: soft patches where the layer is thick.
    if (uCloud > 0.0) {
      float c = texture2D(uNoise, q).g;
      over(acc, vec3(0.06, 0.08, 0.14), smoothstep(0.5, 0.75, c) * uCloud);
    }

    if (uShaft > 0.0) {
      // The light reaching this spot came through the cloud layer somewhere toward the sun: gather the open sky along
      // that line, so each gap streams a shaft away from the sun. The patch it lights on the ground is the gap right
      // above (a little toward the sun, as the light slants).
      float sky = 0.0;
      for (int i = 1; i <= ${RAY_STEPS_HIGH}; i++) {
        if (float(i) > uRaySteps) break;
        sky += clearSky(q + uSun * uRayLen * float(i) / uRaySteps);
      }
      float shaft = clamp(sky / uRaySteps * ${RAY_GAIN.toFixed(2)}, 0.0, 1.0);
      if (uStreak > 0.5) {
        vec2 across = vec2(uSun.y, -uSun.x);
        float n = texture2D(uNoise, vec2(dot(q, across) * 9.0, dot(q, uSun) * 0.8) + uStreakShift).r;
        shaft *= 0.6 + n * 0.8;
      }
      over(acc, uShaftColor, clamp(shaft * uShaft, 0.0, 0.5));
      float pool = clearSky(q + uSun * uRayLen * 0.12);
      over(acc, uShaftColor, pool * uShaft * uPool);
    }

    // 1 in the corners, nothing over the middle of the screen.
    float r = length(vUv - 0.5) * 1.41421356;
    over(acc, vec3(0.0), smoothstep(0.45, 1.0, r) * uVignette);

    if (uRead > 0.5) {
      vec3 c = texture2D(uScreen, vUv).rgb;
      c = clamp(mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uSaturation) * uBrightness, 0.0, 1.0);
      gl_FragColor = vec4(c * (1.0 - acc.a) + acc.rgb, 1.0);
    } else {
      gl_FragColor = acc;
    }
  }
`;

/** #rrggbb as the screen's own (sRGB) values; THREE.Color would turn it linear. */
const rgb = (hex: string, into: THREE.Vector3): THREE.Vector3 => {
  const n = parseInt(hex.slice(1), 16);
  return into.set((n >> 16) & 255, (n >> 8) & 255, n & 255).divideScalar(255);
};

export class PostFx {
  private readonly uniforms = {
    uTint: { value: new THREE.Vector3() }, uShaftColor: { value: new THREE.Vector3() },
    uTintK: { value: 0 }, uVignette: { value: 0 }, uAspect: { value: 1 }, uStreak: { value: 0 },
    uRead: { value: 0 }, uSaturation: { value: 1 }, uBrightness: { value: 1 },
    uSun: { value: new THREE.Vector2(0, 1) }, uStreakShift: { value: new THREE.Vector2() },
    uCloudAt: { value: new THREE.Vector2() }, uCloud: { value: 0 }, uFlicker: { value: 0 }, uCloudSpan: { value: CLOUD_SCALE },
    uShaft: { value: 0 }, uPool: { value: POOL_SHARE }, uRayLen: { value: RAY_LEN }, uRaySteps: { value: RAY_STEPS_LOW },
    uFlame: { value: new THREE.Vector3(FLAME[0], FLAME[1], FLAME[2]) },
    uNoise: { value: noiseTexture() }, uScreen: { value: null as THREE.Texture | null },
  };
  // One material for both levels, so changing level never builds a shader.
  private readonly material = new THREE.ShaderMaterial({
    uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    // Premultiplied "over"; the canvas keeps its own alpha.
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  /** The copy of the screen, only while a map's colours need it. */
  private screen: THREE.FramebufferTexture | null = null;
  private readonly size = new THREE.Vector2();
  /** Seconds of shaft time: added up, so changing /admin's speed doesn't make the light jump. */
  private t = 0;
  /** The same for each moving part (seconds × its /admin speed), and how far the shimmer and the clouds have gone. */
  private swayT = 0;
  private toneT = 0;
  private flickerT = 0;
  private shimmerRun = 0;
  private readonly cloudDrift = new THREE.Vector2();

  constructor() {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    sheet.frustumCulled = false;
    this.scene.add(sheet);
  }

  /** Builds the shader behind the loading screen, so turning the light on later doesn't hitch. Draws nothing. */
  warm(renderer: THREE.WebGLRenderer): void {
    renderer.compile(this.scene, this.camera);
  }

  /**
   * Draws the layer over the frame just rendered. Everything is read each frame, so the player's setting and /admin
   * apply at once. `ground`: where the camera looks, along the screen's right and up (world units), and `view`: the
   * screen's height in world units (zoom), so the cloud layer and the light through it stay fixed to the ground at any zoom.
   */
  draw(renderer: THREE.WebGLRenderer, zone: ZoneDef, dt: number, ground: THREE.Vector2, view: number): void {
    const level = gfxPost();
    const balance = currentBalance();
    const cfg = balance.fxLayer;
    const look = level ? postLook(level, cfg, sceneGradeOf(zone.id, balance.sceneGrade), !!zone.roomOf) : null;
    if (!look?.read) this.release();
    if (!look) return;

    const u = this.uniforms;
    renderer.getDrawingBufferSize(this.size);
    const aspect = this.size.x / this.size.y;
    u.uAspect.value = aspect;
    rgb(look.tint, u.uTint.value);
    u.uShaftColor.value.set(WARM_WHITE[0], WARM_WHITE[1], WARM_WHITE[2]).lerp(u.uTint.value, 1 - WARM_SHARE);
    // The map's tone lies still over the ground (owner 2026-11-29); its slow swing breathes in the shafts instead.
    this.toneT = (this.toneT + dt * cfg.lmToneSpeed) % TONE_PERIOD;
    const toneBreath = 1 + look.toneSwing * Math.sin((this.toneT / TONE_PERIOD) * Math.PI * 2);
    u.uTintK.value = look.tintK;
    u.uVignette.value = look.vignette;

    // Fire light: three uneven waves, so it never repeats in an obvious beat.
    this.flickerT = (this.flickerT + dt * cfg.lmFlickerSpeed) % 1000;
    const f = this.flickerT;
    const flick = 0.5 + 0.25 * Math.sin(f * 4.1) + 0.15 * Math.sin(f * 9.7 + 1.3) + 0.1 * Math.sin(f * 17.3 + 2.6);
    u.uFlicker.value = look.flicker * flick;

    // The cloud layer: the camera's spot minus how far the wind has carried it (windDir: 0 right, 90 down). The shafts
    // fall through it, so it moves (with the wind) whenever there are shafts, even where its shadows are off.
    u.uCloud.value = look.cloud;
    if (look.cloud > 0 || look.shaft > 0) {
      const a = THREE.MathUtils.degToRad(cfg.windDir);
      this.cloudDrift.x = frac(this.cloudDrift.x + Math.cos(a) * CLOUD_DRIFT * CLOUD_SCALE * cfg.lmCloudSpeed * dt);
      this.cloudDrift.y = frac(this.cloudDrift.y - Math.sin(a) * CLOUD_DRIFT * CLOUD_SCALE * cfg.lmCloudSpeed * dt);
      u.uCloudAt.value.set(frac((ground.x / CLOUD_VIEW) * CLOUD_SCALE - this.cloudDrift.x), frac((ground.y / CLOUD_VIEW) * CLOUD_SCALE - this.cloudDrift.y));
      u.uCloudSpan.value = (view / CLOUD_VIEW) * CLOUD_SCALE;
    }

    // The sun sits `shaftAngle` from straight up (minus = top-left), rocking a little around it while the light sways;
    // `uSun` points toward it on screen (y up), so the shafts stream the other way.
    this.t += dt * cfg.shaftSpeed;
    this.swayT = (this.swayT + dt * cfg.lmShaftSpeed) % 100000;
    this.shimmerRun = frac(this.shimmerRun + dt * cfg.lmShaftSpeed * SHIMMER_RUN * look.shimmer);
    const rock = look.sway * SWAY_LEAN * Math.sin((this.swayT / SWAY_LEAN_PERIOD) * Math.PI * 2);
    const lean = THREE.MathUtils.degToRad(cfg.shaftAngle + rock);
    u.uSun.value.set(Math.sin(lean), Math.cos(lean));
    const breath = 1 - BREATH_DEPTH * 0.5 * (1 - Math.sin((this.t / BREATH_PERIOD) * Math.PI * 2));
    const flutter = 1 + look.shimmer * SHIMMER_FLUTTER * Math.sin(this.swayT * 5.3);
    u.uShaft.value = look.shaft * breath * flutter * toneBreath;
    u.uPool.value = POOL_SHARE * cfg.shaftPool;
    u.uRayLen.value = RAY_LEN * cfg.shaftLen;
    u.uRaySteps.value = level === 2 ? RAY_STEPS_HIGH : RAY_STEPS_LOW;
    u.uStreak.value = look.streaks ? 1 : 0;
    u.uStreakShift.value.set(frac(this.t * 0.011), frac(this.t * 0.017 + this.shimmerRun));

    u.uRead.value = look.read ? 1 : 0;
    u.uSaturation.value = look.saturation;
    u.uBrightness.value = look.brightness;
    if (look.read) {
      if (!this.screen || this.screen.image.width !== this.size.x || this.screen.image.height !== this.size.y) {
        this.release();
        this.screen = new THREE.FramebufferTexture(this.size.x, this.size.y);
        u.uScreen.value = this.screen;
      }
      renderer.copyFramebufferToTexture(this.screen);
    }
    this.material.blending = look.read ? THREE.NoBlending : THREE.CustomBlending;

    const autoClear = renderer.autoClear;
    renderer.autoClear = false; // the picture under it stays
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  /** Frees the screen copy (level changed, or a map that doesn't need it). */
  private release(): void {
    if (!this.screen) return;
    this.screen.dispose();
    this.screen = null;
    this.uniforms.uScreen.value = null;
  }
}
