/*
  Lamp light on the ground, from every lamp at once.

  Real lights cost every lit pixel on every frame, so only the three lamps
  nearest to the player have one (for characters, benches and trees). The
  pool of light each lamp throws on the ground is worked out once at load
  instead, for all lamps, into a small texture over the garden: the ground and
  the grass read it with a single texture lookup. Games call this baked
  lighting. Nothing switches on as you walk up to a lamp any more, and the
  ground stops paying for real lights at night.

  The falloff is the same as three.js uses for the real lamp lights (inverse
  square, the cosine of the angle to the ground, and the same cut-off at the
  light's range), so baked and real light match, plus a soft glow around the
  lamp's foot so the light seems to fill its surroundings.
*/
import * as THREE from 'three';
import { DETAIL_SIZE } from './layout.ts';

/**
  The real lamp lights: candela at full night, range in metres, colour. A warm, yellowish white: a
  deep orange mixed with the blue of the night sky's light turned the gravel pink.
*/
export const LAMP_INTENSITY = 22;
export const LAMP_RANGE = 18;
export const LAMP_COLOR = new THREE.Color().setRGB(1.0, 0.8, 0.55, THREE.SRGBColorSpace);

/** The soft glow around each lamp's foot: how far (m), and how strong next to the brightest spot. */
const LAMP_GLOW_RADIUS = 10;
const LAMP_GLOW = 0.7;

/** Shared by the ground and grass shaders; `uLampIntensity` follows the night (props.setNight). */
export const lampUniforms = {
  uLampPool: { value: blank() as THREE.Texture },
  uLampColor: { value: LAMP_COLOR },
  uLampIntensity: { value: 0 },
  uLampArea: { value: DETAIL_SIZE },
};

function blank(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

/**
  Bakes the light pools of lamp heads (world positions; y is the lamp's height above the ground)
  into the ground texture. One texel ≈ 0.375 m at 512 texels: the pools are soft, so that is plenty.
*/
export function bakeLampPools(heads: { x: number; z: number; height: number }[], resolution = 512): void {
  const res = resolution;
  const cell = DETAIL_SIZE / res;
  const half = DETAIL_SIZE / 2;
  const light = new Float32Array(res * res);
  for (const head of heads) {
    const h = head.height;
    const reach = LAMP_RANGE;
    const i0 = Math.max(0, Math.floor((head.x - reach + half) / cell));
    const i1 = Math.min(res - 1, Math.ceil((head.x + reach + half) / cell));
    const j0 = Math.max(0, Math.floor((head.z - reach + half) / cell));
    const j1 = Math.min(res - 1, Math.ceil((head.z + reach + half) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = -half + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const x = -half + (i + 0.5) * cell;
        const d2 = (x - head.x) ** 2 + (z - head.z) ** 2 + h * h;
        const d = Math.sqrt(d2);
        // three.js: intensity / d² × smooth cut-off at the range; × cos(angle) = h / d on flat ground.
        const cutoff = Math.max(0, 1 - (d / LAMP_RANGE) ** 4) ** 2;
        // Plus a wide, soft glow around the foot of the lamp: light bouncing off the path and the
        // glass's haze. Strictly physical light makes a small hot spot and leaves the lamp's
        // surroundings black, which reads as a lamp that does not light anything.
        const flat = Math.hypot(x - head.x, z - head.z) / LAMP_GLOW_RADIUS;
        const glow = flat < 1 ? (1 - flat * flat) ** 2 * (LAMP_GLOW / (h * h)) : 0;
        light[j * res + i]! += (1 / d2) * cutoff * (h / d) + glow;
      }
    }
  }
  // Stored as the square root (more steps in the dim tail, where the eye notices them), scaled so
  // that directly under a lamp at 3.45 m is about 0.65: overlapping pools still fit.
  const scale = 3.45 * 3.45 * 0.25;
  const data = new Uint8Array(res * res);
  for (let k = 0; k < data.length; k++) data[k] = Math.round(Math.min(1, Math.sqrt(light[k]! * scale)) * 255);
  const texture = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  lampUniforms.uLampPool.value = texture;
  poolScale = 1 / scale;
}

let poolScale = 1;

/** Lamps: 0 off … 1 full night. Sets the baked light's strength to match the real lamp lights. */
export function setLampNight(amount: number): void {
  lampUniforms.uLampIntensity.value = amount * LAMP_INTENSITY * poolScale;
}

/** GLSL declarations for a shader that adds the baked lamp light. */
export const LAMP_PARS = /* glsl */ `
uniform sampler2D uLampPool;
uniform vec3 uLampColor;
uniform float uLampIntensity;
uniform float uLampArea;
`;

/**
  GLSL, after three's lights_fragment_end: adds the baked lamp light as direct diffuse light.
  `worldXZ` is the fragment's position on the ground. uLampIntensity already holds the night
  amount times the lamp intensity times the storage scale.
*/
export const lampLight = (worldXZ: string) => /* glsl */ `
if (uLampIntensity > 0.0) {
  vec2 lampUv = ${worldXZ} / uLampArea + 0.5;
  float pool = texture2D(uLampPool, lampUv).r;
  reflectedLight.directDiffuse += uLampColor * (uLampIntensity * pool * pool) * BRDF_Lambert(material.diffuseColor);
}
`;

/**
  three's lights_fragment_begin without its point light loop, for a material that gets the lamps
  baked instead: it pays nothing for the real lamp lights at night. (The loop cannot be switched
  off with #undef: three writes the light count into the shader text before compiling.)
*/
export function lightsWithoutPointLights(): string {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const start = chunk.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = chunk.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  if (start < 0 || end < start) return chunk;
  return chunk.slice(0, start) + chunk.slice(end);
}
