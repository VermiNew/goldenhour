/*
  The sky through the day, and the weather.

  Every hour of the day has a photographed sky (Poly Haven's Qwantani series,
  all shot at one place from dawn to the middle of the night, plus the golden
  hour sky the garden was first made with). Between two of them the sky
  crossfades, and the light (the sun, or the moon at night) moves along a path
  like a late-summer sun over Poland: rising in the east-north-east, high in
  the south at lunchtime, setting in the west-north-west behind the hill.
  Each photo is turned so that its own sun sits where the light comes from.

  Weather lays a photographed overcast or misty sky over the time of day,
  matched to its brightness, dims and softens the sun, and thickens the haze.

  The background sky is HDR packed into 8-bit JPEG (see tools/assets/build.mjs,
  packSky); the image-based lighting is rebuilt from the small HDR copies
  whenever the sky has changed enough to see, a few times a minute at most.
*/
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { SUN_AZIMUTH_TARGET } from './layout.ts';

interface SkyInfo {
  sunAzimuth: number;
  sunElevation: number;
  exposure: number;
  horizon: [number, number, number];
  skyMedian: number;
}

interface FloatHdr {
  data: Float32Array;
  width: number;
  height: number;
}

interface SkyAsset {
  info: SkyInfo;
  env: FloatHdr;
  texture: THREE.Texture;
}

/**
  A moment of the day. `az` is a compass bearing in degrees (0 north, 90 east)
  of the light: the sun by day, the moon at night. `el` is its height above the
  horizon in degrees; `light` the strength of that light; `look` how bright the
  sky and its light feel compared with the golden hour (an artist's exposure:
  nights are kept readable).
*/
interface Keyframe {
  time: number;
  sky: string;
  az: number;
  el: number;
  light: number;
  color: [number, number, number];
  look: number;
  /** Colour grade of sky and sky light: night photos are long exposures and look like dusk; this makes them read as night. */
  tint?: [number, number, number];
}

const WARM: [number, number, number] = [1.0, 0.7, 0.44];
const MOON: [number, number, number] = [0.6, 0.72, 1.0];
const NIGHT: [number, number, number] = [0.42, 0.55, 1.0];
const NO_TINT: [number, number, number] = [1, 1, 1];

const DAY: Keyframe[] = [
  { time: 2.5, sky: 'qwantani_moon_noon_puresky', az: 190, el: 58, light: 0.62, color: MOON, look: 0.28, tint: NIGHT },
  { time: 5.0, sky: 'qwantani_dawn_puresky', az: 58, el: -3, light: 0, color: [1.0, 0.62, 0.45], look: 0.5, tint: [0.85, 0.88, 1.0] },
  { time: 6.0, sky: 'qwantani_sunrise_puresky', az: 68, el: 2, light: 1.4, color: [1.0, 0.6, 0.38], look: 0.85 },
  { time: 7.5, sky: 'qwantani_morning_puresky', az: 88, el: 18, light: 3.6, color: [1.0, 0.84, 0.68], look: 0.74 },
  { time: 9.5, sky: 'qwantani_mid_morning_puresky', az: 118, el: 38, light: 4.3, color: [1.0, 0.93, 0.84], look: 1.05 },
  { time: 12.5, sky: 'qwantani_noon_puresky', az: 178, el: 48, light: 4.7, color: [1.0, 0.97, 0.92], look: 1.08 },
  { time: 15.0, sky: 'qwantani_afternoon_puresky', az: 236, el: 38, light: 4.5, color: [1.0, 0.93, 0.82], look: 1.05 },
  { time: 17.0, sky: 'qwantani_late_afternoon_puresky', az: 264, el: 19, light: 4.2, color: [1.0, 0.8, 0.6], look: 1.0 },
  { time: 18.5, sky: 'kloppenheim_06_puresky', az: 285, el: 11, light: 4.2, color: WARM, look: 1.0 },
  { time: 19.75, sky: 'qwantani_sunset_puresky', az: 300, el: 4, light: 2.3, color: [1.0, 0.55, 0.32], look: 0.88 },
  { time: 20.5, sky: 'qwantani_dusk_1_puresky', az: 310, el: -3, light: 0, color: [1.0, 0.55, 0.4], look: 0.62 },
  { time: 21.25, sky: 'qwantani_dusk_2_puresky', az: 320, el: -8, light: 0, color: MOON, look: 0.36, tint: [0.7, 0.76, 1.0] },
  { time: 22.25, sky: 'qwantani_moonrise_puresky', az: 112, el: 14, light: 0.5, color: MOON, look: 0.3, tint: NIGHT },
  { time: 24.0, sky: 'qwantani_night_puresky', az: 150, el: 36, light: 0.58, color: MOON, look: 0.27, tint: NIGHT },
];
/** Golden hour: where the garden's light was designed, and the default. */
export const DEFAULT_TIME = 18.5;
/** The compass bearing the garden's layout puts at SUN_AZIMUTH_TARGET (west-north-west). */
const LAYOUT_BEARING = 285;
const OVERCAST = 'kloofendal_overcast_puresky';
const MIST = 'kloofendal_misty_morning_puresky';
/** The golden-hour sky's median brightness: every sky is scaled to feel like it, times `look`. */
const REFERENCE_MEDIAN = 0.57;
/** The lighting may not come from lower than this, for softer, longer shadows. */
const MIN_LIGHT_ELEVATION = THREE.MathUtils.degToRad(9);
const ENV_WIDTH = 512;

export interface Weather {
  /** 0 clear … 1 fully overcast. */
  cloud: number;
  /** 0 dry … 1 steady rain. */
  rain: number;
  /** 0 clear air … 1 thick fog. */
  fog: number;
}

export interface Sky {
  dome: THREE.Mesh;
  /** Image-based lighting; replaced as the sky changes (set it as scene.environment each frame). */
  environment: THREE.Texture;
  /** Unit vector towards the light (sun or moon), kept at least 9° up for softer shadows. */
  sunDirection: THREE.Vector3;
  /** Unit vector towards the sun or moon where it is in the sky: where light shafts come from. */
  skySunDirection: THREE.Vector3;
  /** Colour and strength of the sun or moon light. */
  lightColor: THREE.Color;
  lightIntensity: number;
  /** Average colour of the horizon, for the haze. */
  horizonColor: THREE.Color;
  /** How much the weather hides the sun (0–1), for shadows and light shafts. */
  overcast: number;
  weather: Weather;
  /** Hours since midnight, 0–24. */
  readonly time: number;
  /** Elevation of the real sun in degrees (negative below the horizon): lamps come on with it. */
  readonly sunElevation: number;
  setTime(hours: number, immediately?: boolean): void;
  setWeather(weather: Partial<Weather>, immediately?: boolean): void;
  /** Call every frame: moves the sky with the camera, eases time and weather, rebuilds the lighting when needed. */
  update(dt: number, camera: THREE.Camera): void;
  /** Loads every sky in the background, so changing the time later is instant. */
  preloadAll(): Promise<void>;
}

async function loadHdr(url: string): Promise<FloatHdr> {
  const loader = new HDRLoader();
  loader.setDataType(THREE.FloatType);
  const buffer = await (await fetch(url)).arrayBuffer();
  const parsed = loader.parse(buffer) as unknown as FloatHdr;
  return shrink({ data: parsed.data, width: parsed.width, height: parsed.height }, ENV_WIDTH);
}

/** Averages the HDR down to `width` (the lighting needs little detail; blending stays quick). */
function shrink(hdr: FloatHdr, width: number): FloatHdr {
  const f = Math.max(1, Math.round(hdr.width / width));
  if (f === 1) return hdr;
  const w = Math.floor(hdr.width / f);
  const h = Math.floor(hdr.height / f);
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < f; dy++) {
        for (let dx = 0; dx < f; dx++) {
          const k = ((y * f + dy) * hdr.width + x * f + dx) * 4;
          // Clamp the sun's peak: at this size it would only add fireflies to reflections.
          r += Math.min(hdr.data[k]!, 400);
          g += Math.min(hdr.data[k + 1]!, 400);
          b += Math.min(hdr.data[k + 2]!, 400);
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / (f * f);
      out[o + 1] = g / (f * f);
      out[o + 2] = b / (f * f);
      out[o + 3] = 1;
    }
  }
  return { data: out, width: w, height: h };
}

/** World azimuth (like Math.atan2(z, x)) of a compass bearing in degrees. */
const worldAzimuth = (bearing: number) => SUN_AZIMUTH_TARGET + THREE.MathUtils.degToRad(bearing - LAYOUT_BEARING);

/** The two keyframes around `time`, and how far between them (0–1). */
function around(time: number): { a: Keyframe; b: Keyframe; t: number } {
  const n = DAY.length;
  const h = ((time % 24) + 24) % 24;
  for (let i = 0; i < n; i++) {
    const a = DAY[i]!;
    const b = DAY[(i + 1) % n]!;
    const start = a.time % 24;
    let end = b.time % 24;
    if (end <= start) end += 24;
    const hh = h < start ? h + 24 : h;
    if (hh >= start && hh < end) return { a, b, t: (hh - start) / (end - start) };
  }
  return { a: DAY[0]!, b: DAY[1]!, t: 0 };
}

/** Shortest turn from bearing a to bearing b, in degrees. */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

export async function createSky(renderer: THREE.WebGLRenderer, initialTime = DEFAULT_TIME): Promise<Sky> {
  const infos = (await (await fetch('/assets/sky/skies.json')).json()) as Record<string, SkyInfo>;
  const assets = new Map<string, Promise<SkyAsset>>();
  const ready = new Map<string, SkyAsset>();
  const load = (id: string): Promise<SkyAsset> => {
    let p = assets.get(id);
    if (!p) {
      p = (async () => {
        const info = infos[id];
        if (!info) throw new Error(`No sky info for ${id}`);
        const [env, texture] = await Promise.all([
          loadHdr(`/assets/sky/${id}-env.hdr`),
          new THREE.TextureLoader().loadAsync(`/assets/sky/${id}-sky.jpg`),
        ]);
        texture.colorSpace = THREE.NoColorSpace;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        texture.wrapS = THREE.RepeatWrapping;
        const asset = { info, env, texture };
        ready.set(id, asset);
        return asset;
      })();
      assets.set(id, p);
    }
    return p;
  };

  let time = ((initialTime % 24) + 24) % 24;
  let targetTime = time;
  const weather: Weather = { cloud: 0, rain: 0, fog: 0 };
  const targetWeather: Weather = { cloud: 0, rain: 0, fog: 0 };

  // What the first frame needs, before the garden shows.
  const first = around(time);
  await Promise.all([load(first.a.sky), load(first.b.sky), load(OVERCAST), load(MIST)]);

  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    uSkyA: { value: blank as THREE.Texture },
    uSkyB: { value: blank as THREE.Texture },
    uSkyC: { value: blank as THREE.Texture },
    uDeltaA: { value: 0 },
    uDeltaB: { value: 0 },
    uDeltaC: { value: 0 },
    uScaleA: { value: 1 },
    uScaleB: { value: 1 },
    uScaleC: { value: 1 },
    uMix: { value: 0 },
    uCloud: { value: 0 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uNight: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'Sky',
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkyA;
      uniform sampler2D uSkyB;
      uniform sampler2D uSkyC;
      uniform float uDeltaA;
      uniform float uDeltaB;
      uniform float uDeltaC;
      uniform float uScaleA;
      uniform float uScaleB;
      uniform float uScaleC;
      uniform float uMix;
      uniform float uCloud;
      uniform vec3 uTint;
      uniform float uNight;
      varying vec3 vDir;
      vec3 srgbToLinear(vec3 c) {
        return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
      }
      vec3 unpack(sampler2D tex, vec3 d, float delta, float scale) {
        float u = (atan(d.z, d.x) + delta) / 6.28318530718 + 0.5;
        float v = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5;
        vec3 packed = min(srgbToLinear(texture2D(tex, vec2(u, v)).rgb), vec3(0.996));
        return packed / (1.0 - packed) * scale;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = unpack(uSkyA, d, uDeltaA, uScaleA);
        if (uMix > 0.001) c = mix(c, unpack(uSkyB, d, uDeltaB, uScaleB), uMix);
        if (uCloud > 0.001) c = mix(c, unpack(uSkyC, d, uDeltaC, uScaleC), uCloud);
        c *= uTint;
        // Night: the photos are long exposures, bright as dusk. What you see of the sky is dimmed
        // further (the light it gives the garden is not: that is the environment), and the moon's
        // peak is softened, or it glares through the bloom like a second sun.
        c *= mix(1.0, 0.38, uNight);
        c = mix(c, c / (1.0 + c / 1.5), uNight);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), material);
  dome.name = 'Sky';
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.scale.setScalar(900);

  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  const envData = new Float32Array(ENV_WIDTH * (ENV_WIDTH / 2) * 4);
  const envHalf = new Uint16Array(envData.length);

  const sunDirection = new THREE.Vector3(0, 1, 0);
  const skySunDirection = new THREE.Vector3(0, 1, 0);
  const lightColor = new THREE.Color();
  const horizonColor = new THREE.Color();
  const tint = new THREE.Color(1, 1, 1);

  /** Everything about the current moment except the environment texture. */
  const state = {
    skyA: first.a.sky,
    skyB: first.b.sky,
    mix: 0,
    azimuth: 0, // world azimuth of the light
    bearing: 0,
    elevation: 0,
    scaleA: 1,
    scaleB: 1,
    scaleC: 1,
    weatherSky: OVERCAST,
    light: 0,
    look: 1,
    sunElevation: 0,
  };
  const lastEnv = { skyA: '', skyB: '', mix: -1, bearing: 999, cloud: -1, fog: -1, weatherSky: '' };

  const evaluate = () => {
    const { a, b, t } = around(time);
    // Hold each photo for most of its hour and crossfade late, so the sky is rarely a double exposure.
    const mix = THREE.MathUtils.smoothstep(t, 0.55, 1);
    state.skyA = a.sky;
    state.skyB = b.sky;
    state.mix = mix;
    const s = THREE.MathUtils.smootherstep(t, 0, 1);
    state.bearing = a.az + turn(a.az, b.az) * s;
    state.elevation = THREE.MathUtils.lerp(a.el, b.el, s);
    state.light = THREE.MathUtils.lerp(a.light, b.light, s);
    state.look = THREE.MathUtils.lerp(a.look, b.look, s);
    lightColor.setRGB(
      THREE.MathUtils.lerp(a.color[0], b.color[0], s),
      THREE.MathUtils.lerp(a.color[1], b.color[1], s),
      THREE.MathUtils.lerp(a.color[2], b.color[2], s),
      THREE.SRGBColorSpace,
    );
    const ta = a.tint ?? NO_TINT;
    const tb = b.tint ?? NO_TINT;
    tint.setRGB(THREE.MathUtils.lerp(ta[0], tb[0], s), THREE.MathUtils.lerp(ta[1], tb[1], s), THREE.MathUtils.lerp(ta[2], tb[2], s));
    uniforms.uTint.value.copy(tint);
    // How much of night it is, by the real sun: from nautical dusk on.
    uniforms.uNight.value = 1 - THREE.MathUtils.smoothstep(sunElevationAt(time), -12, -3);
    // The real sun's height, for lamps: night keyframes follow the moon, so derive it from the clock.
    state.sunElevation = sunElevationAt(time);
    state.azimuth = worldAzimuth(state.bearing);
    const infoA = infos[a.sky]!;
    const infoB = infos[b.sky]!;
    state.scaleA = (REFERENCE_MEDIAN / infoA.skyMedian) * a.look;
    state.scaleB = (REFERENCE_MEDIAN / infoB.skyMedian) * b.look;
    // Weather sky: overcast by default, the misty one as fog takes over; brightness follows the time of day.
    state.weatherSky = weather.fog > weather.cloud ? MIST : OVERCAST;
    state.scaleC = (REFERENCE_MEDIAN / infos[state.weatherSky]!.skyMedian) * state.look * 0.82;

    const elevation = THREE.MathUtils.degToRad(state.elevation);
    const lit = Math.max(elevation, MIN_LIGHT_ELEVATION);
    sunDirection.set(Math.cos(state.azimuth) * Math.cos(lit), Math.sin(lit), Math.sin(state.azimuth) * Math.cos(lit)).normalize();
    const shown = THREE.MathUtils.clamp(elevation, THREE.MathUtils.degToRad(1), THREE.MathUtils.degToRad(40));
    skySunDirection.set(Math.cos(state.azimuth) * Math.cos(shown), Math.sin(shown), Math.sin(state.azimuth) * Math.cos(shown)).normalize();

    const overcast = Math.max(weather.cloud, weather.fog * 0.8);
    sky.overcast = overcast;
    sky.lightIntensity = state.light * (1 - 0.88 * overcast);

    const hA = infoA.horizon;
    const hB = infoB.horizon;
    const hC = infos[state.weatherSky]!.horizon;
    const cloud = overcast;
    horizonColor.setRGB(
      (hA[0] * state.scaleA * (1 - mix) + hB[0] * state.scaleB * mix) * (1 - cloud) + hC[0] * state.scaleC * cloud,
      (hA[1] * state.scaleA * (1 - mix) + hB[1] * state.scaleB * mix) * (1 - cloud) + hC[1] * state.scaleC * cloud,
      (hA[2] * state.scaleA * (1 - mix) + hB[2] * state.scaleB * mix) * (1 - cloud) + hC[2] * state.scaleC * cloud,
    );
    // The haze keeps the horizon's hue but a steady brightness (the photos' horizons vary far more
    // than what the eye accepts as haze), graded like the sky.
    const lum = Math.max(1e-4, 0.2126 * horizonColor.r + 0.7152 * horizonColor.g + 0.0722 * horizonColor.b);
    horizonColor.multiplyScalar((0.8 * state.look) / lum).multiply(tint);

    // Dome: each photo turned so its sun sits where the light comes from.
    const A = ready.get(a.sky);
    const B = ready.get(b.sky);
    const C = ready.get(state.weatherSky);
    if (A) {
      uniforms.uSkyA.value = A.texture;
      uniforms.uDeltaA.value = infoA.sunAzimuth - state.azimuth;
      uniforms.uScaleA.value = state.scaleA / infoA.exposure;
    }
    if (B) {
      uniforms.uSkyB.value = B.texture;
      uniforms.uDeltaB.value = infoB.sunAzimuth - state.azimuth;
      uniforms.uScaleB.value = state.scaleB / infoB.exposure;
    }
    if (C) {
      uniforms.uSkyC.value = C.texture;
      uniforms.uDeltaC.value = infos[state.weatherSky]!.sunAzimuth - state.azimuth;
      uniforms.uScaleC.value = state.scaleC / infos[state.weatherSky]!.exposure;
    }
    uniforms.uMix.value = B ? mix : 0;
    uniforms.uCloud.value = C ? cloud : 0;
  };

  /** Rebuilds the image-based lighting from the same blend as the dome. */
  const rebuildEnvironment = () => {
    const A = ready.get(state.skyA);
    const B = ready.get(state.skyB);
    const C = ready.get(state.weatherSky);
    if (!A) return false;
    const w = ENV_WIDTH;
    const h = ENV_WIDTH / 2;
    const cloud = uniforms.uCloud.value;
    const mix = B ? state.mix : 0;
    const layers: { hdr: FloatHdr; weight: number; shift: number }[] = [];
    const add = (asset: SkyAsset | undefined, weight: number) => {
      if (!asset || weight <= 0.001) return;
      // Same turn as the dome: the photo's sun at the light's azimuth.
      const delta = asset.info.sunAzimuth - state.azimuth;
      layers.push({ hdr: asset.env, weight, shift: Math.round((delta / (Math.PI * 2)) * asset.env.width) });
    };
    add(A, (1 - mix) * (1 - cloud) * state.scaleA);
    add(B, mix * (1 - cloud) * state.scaleB);
    add(C, cloud * state.scaleC);
    envData.fill(0);
    for (const { hdr, weight, shift } of layers) {
      const sw = hdr.width;
      for (let y = 0; y < h; y++) {
        const sy = Math.min(hdr.height - 1, Math.floor((y / h) * hdr.height));
        for (let x = 0; x < w; x++) {
          const sx = (((Math.floor((x / w) * sw) + shift) % sw) + sw) % sw;
          const k = (sy * sw + sx) * 4;
          const o = (y * w + x) * 4;
          envData[o] = envData[o]! + hdr.data[k]! * weight;
          envData[o + 1] = envData[o + 1]! + hdr.data[k + 1]! * weight;
          envData[o + 2] = envData[o + 2]! + hdr.data[k + 2]! * weight;
        }
      }
    }
    const grade = [tint.r, tint.g, tint.b, 1];
    for (let i = 0; i < envData.length; i++) envHalf[i] = THREE.DataUtils.toHalfFloat((i & 3) === 3 ? 1 : Math.min(envData[i]! * grade[i & 3]!, 65000));
    const texture = new THREE.DataTexture(envHalf, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.colorSpace = THREE.LinearSRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.flipY = true;
    texture.needsUpdate = true;
    const next = pmrem.fromEquirectangular(texture);
    texture.dispose();
    envTarget?.dispose();
    envTarget = next;
    sky.environment = next.texture;
    Object.assign(lastEnv, { skyA: state.skyA, skyB: state.skyB, mix, bearing: state.bearing, cloud, fog: weather.fog, weatherSky: state.weatherSky });
    return true;
  };

  let envCooldown = 0;
  const sky: Sky = {
    dome,
    environment: blank,
    sunDirection,
    skySunDirection,
    lightColor,
    lightIntensity: 0,
    horizonColor,
    overcast: 0,
    weather,
    get time() {
      return time;
    },
    get sunElevation() {
      return state.sunElevation;
    },
    setTime(hours, immediately = false) {
      targetTime = ((hours % 24) + 24) % 24;
      if (immediately) {
        time = targetTime;
        envCooldown = 0;
      }
      const { a, b } = around(targetTime);
      void load(a.sky);
      void load(b.sky);
    },
    setWeather(next, immediately = false) {
      Object.assign(targetWeather, next);
      if (immediately) {
        Object.assign(weather, targetWeather);
        envCooldown = 0;
      }
    },
    update(dt, camera) {
      // Time glides to a newly chosen hour along the shorter way round the clock.
      const diff = ((((targetTime - time) % 24) + 36) % 24) - 12;
      if (Math.abs(diff) > 1e-4) time = (((time + diff * (1 - Math.exp(-dt * 1.6))) % 24) + 24) % 24;
      if (Math.abs(diff) < 0.002) time = targetTime;
      for (const k of ['cloud', 'rain', 'fog'] as const) weather[k] += (targetWeather[k] - weather[k]) * (1 - Math.exp(-dt * 0.5));
      evaluate();

      envCooldown -= dt;
      const changed =
        lastEnv.skyA !== state.skyA ||
        lastEnv.skyB !== state.skyB ||
        lastEnv.weatherSky !== state.weatherSky ||
        Math.abs(lastEnv.mix - state.mix) > 0.03 ||
        Math.abs(turn(lastEnv.bearing, state.bearing)) > 2 ||
        Math.abs(lastEnv.cloud - uniforms.uCloud.value) > 0.04;
      if (changed && envCooldown <= 0) {
        if (rebuildEnvironment()) envCooldown = 0.5;
      }

      dome.position.copy(camera.position);
      const far = (camera as THREE.PerspectiveCamera).far ?? 1000;
      dome.scale.setScalar(far * 0.9);
    },
    async preloadAll() {
      for (const k of [...DAY.map(d => d.sky)]) {
        await load(k).catch(() => undefined);
      }
    },
  };
  evaluate();
  rebuildEnvironment();
  return sky;
}

/**
  Height of the sun in degrees at a given hour, for a late-summer day in Poland
  (sunrise about 6:00, highest about 48° at 12:45, sunset about 19:50).
*/
export function sunElevationAt(hours: number): number {
  const noon = 12.9;
  const halfDay = 6.9; // from noon to sunset, hours
  const x = (hours - noon) / halfDay; // -1 at sunrise, 1 at sunset
  const max = 48;
  // A cosine arc above the horizon, continued below it at night.
  return (max + 14) * Math.cos((Math.PI / 2) * x * 0.855) - 14 - (Math.abs(x) > 1 ? (Math.abs(x) - 1) * 10 : 0);
}
