/*
  The ground: its height everywhere, the masks that say where paths, stone,
  leaves and grass are, and the mesh with a material that blends four ground
  textures using those masks.

  One height function drives everything (the mesh, the grass roots, the water's
  shoreline and where props stand), so nothing floats or sinks.
*/
import * as THREE from 'three';
import { LAMP_PARS, lampLight, lampUniforms, lightsWithoutPointLights } from './lamplight.ts';
import { loadArrayTexture } from '../core/textures.ts';
import type { GraphicsSettings } from '../settings/graphics.ts';
import { DETAIL_SIZE, FLOWERBEDS, GROVE, HILL, LAWN, PATHS, PLAZA, POND, TERRAIN_SIZE, placements, pondDistance, type TreeSpot } from './layout.ts';
import { clamp01, fbm, lerp, smoothstep } from './noise.ts';

// ---------------------------------------------------------------- Height

const PLAZA_HEIGHT = 0.15;

/** Ground height in metres at (x, z). */
export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const garden = smoothstep(80, 45, r);
  let h = 0.9 * fbm(x * 0.025, z * 0.025, 4, 3) + 0.25 * fbm(x * 0.11, z * 0.11, 3, 4);
  h *= lerp(1, 0.35, garden);

  // The hill in the north-west, with a soft top where the bench stands.
  const dh = Math.hypot(x - HILL.x, z - HILL.z);
  const sigma = HILL.radius / 2.1;
  h += HILL.height * Math.exp(-(dh * dh) / (2 * sigma * sigma)) * (1 + 0.06 * fbm(x * 0.2, z * 0.2, 2, 9));

  // Rolling hills far away, fading into the haze.
  h += smoothstep(90, 200, r) * (9 + 12 * fbm(x * 0.008, z * 0.008, 3, 21));

  // The pond: a bowl below the water level.
  const pd = pondDistance(x, z);
  if (pd < 2) h -= POND.depth * smoothstep(1.2, -3.2, pd) + 0.15 * smoothstep(2, 0, pd);

  // The plaza is level.
  const dp = Math.hypot(x - PLAZA.x, z - PLAZA.z);
  h = lerp(h, PLAZA_HEIGHT, smoothstep(PLAZA.radius + 2.5, PLAZA.radius - 0.5, dp));

  return h;
}

export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.35;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-dx, 2 * e, -dz).normalize();
}

// ---------------------------------------------------------------- Masks

export interface GroundMasks {
  /** RGBA per texel: R gravel path, G stone, B leaves (forest floor), A grass density. */
  mask: THREE.DataTexture;
  /** Ground height per texel, metres (for grass roots and the water's shoreline). */
  height: THREE.DataTexture;
  /**
    Baked shade per texel (1 open sky … 0 fully covered): under tree crowns, and close around
    benches, stones, shrubs and lampposts. Worked out once here, so every preset gets the soft
    "shadows in corners" that ambient occlusion would otherwise compute every frame.
  */
  shade: THREE.DataTexture;
  resolution: number;
}

export function buildMasks(trees: TreeSpot[], resolution = 768): GroundMasks {
  const res = resolution;
  const cell = DETAIL_SIZE / res;
  const half = DETAIL_SIZE / 2;
  const texelX = (i: number) => -half + (i + 0.5) * cell;
  const toIndex = (v: number) => Math.floor((v + half) / cell);

  // Distance to the nearest path, rasterised segment by segment (only texels near each segment).
  const pathDist = new Float32Array(res * res).fill(1e6);
  const pathHalfWidth = new Float32Array(res * res).fill(1);
  for (const path of PATHS) {
    const reach = path.width / 2 + 1.5;
    const pts = path.points;
    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s]!;
      const b = pts[s + 1]!;
      const i0 = Math.max(0, toIndex(Math.min(a.x, b.x) - reach));
      const i1 = Math.min(res - 1, toIndex(Math.max(a.x, b.x) + reach));
      const j0 = Math.max(0, toIndex(Math.min(a.z, b.z) - reach));
      const j1 = Math.min(res - 1, toIndex(Math.max(a.z, b.z) + reach));
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) {
        const z = texelX(j);
        for (let i = i0; i <= i1; i++) {
          const x = texelX(i);
          const t = clamp01(((x - a.x) * dx + (z - a.z) * dz) / len2);
          const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
          const k = j * res + i;
          if (d - path.width / 2 < pathDist[k]! - pathHalfWidth[k]!) {
            pathDist[k] = d;
            pathHalfWidth[k] = path.width / 2;
          }
        }
      }
    }
  }

  const mask = new Uint8Array(res * res * 4);
  const height = new Float32Array(res * res);
  const shade = bakeShade(trees, res);
  for (let j = 0; j < res; j++) {
    const z = texelX(j);
    for (let i = 0; i < res; i++) {
      const x = texelX(i);
      const k = j * res + i;
      const edgeNoise = 0.22 * fbm(x * 0.9, z * 0.9, 2, 31);

      const gravel = 1 - smoothstep(pathHalfWidth[k]! - 0.35 + edgeNoise, pathHalfWidth[k]! + 0.2 + edgeNoise, pathDist[k]!);

      const dp = Math.hypot(x - PLAZA.x, z - PLAZA.z);
      const stone = 1 - smoothstep(PLAZA.radius - 0.2 + edgeNoise, PLAZA.radius + 0.25 + edgeNoise, dp);

      let leaves = 1 - smoothstep(GROVE.radius * 0.7, GROVE.radius + 3, Math.hypot(x - GROVE.x, z - GROVE.z));
      for (const t of trees) {
        if (t.preset.startsWith('Bush')) continue;
        const crown = t.height * 0.32;
        const d = Math.hypot(x - t.x, z - t.z);
        if (d < crown * 1.3) leaves = Math.max(leaves, (1 - smoothstep(crown * 0.35, crown * 1.2, d + edgeNoise * 4)) * 0.85);
      }
      leaves *= 0.75 + 0.25 * fbm(x * 0.3, z * 0.3, 2, 41);

      const pd = pondDistance(x, z);
      const water = 1 - smoothstep(-0.2, 0.9, pd);

      let bed = 0;
      for (const f of FLOWERBEDS) {
        const e = Math.hypot((x - f.x) / (f.rx + 0.4), (z - f.z) / (f.rz + 0.4));
        bed = Math.max(bed, 1 - smoothstep(0.85, 1.05, e));
      }

      // Slightly thinner grass on the hill's steep side and in patches, so the lawn is not a carpet.
      const patches = 0.85 + 0.15 * fbm(x * 0.15, z * 0.15, 3, 51);
      const grass = clamp01((1 - gravel) * (1 - stone) * (1 - water) * (1 - smoothstep(0.2, 0.7, leaves)) * (1 - bed * 0.75) * patches);

      mask[k * 4] = Math.round(gravel * 255);
      mask[k * 4 + 1] = Math.round(stone * 255);
      mask[k * 4 + 2] = Math.round(clamp01(leaves + bed * 0.5) * 255);
      mask[k * 4 + 3] = Math.round(grass * 255);
      height[k] = heightAt(x, z);
    }
  }

  const maskTex = new THREE.DataTexture(mask, res, res, THREE.RGBAFormat, THREE.UnsignedByteType);
  maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping;
  maskTex.minFilter = THREE.LinearMipmapLinearFilter;
  maskTex.magFilter = THREE.LinearFilter;
  maskTex.generateMipmaps = true;
  maskTex.needsUpdate = true;

  const heightTex = new THREE.DataTexture(height, res, res, THREE.RedFormat, THREE.FloatType);
  heightTex.wrapS = heightTex.wrapT = THREE.ClampToEdgeWrapping;
  heightTex.minFilter = THREE.LinearFilter;
  heightTex.magFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;

  const shadeData = new Uint8Array(res * res);
  for (let k = 0; k < shadeData.length; k++) shadeData[k] = Math.round(clamp01(shade[k]!) * 255);
  const shadeTex = new THREE.DataTexture(shadeData, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  shadeTex.wrapS = shadeTex.wrapT = THREE.ClampToEdgeWrapping;
  shadeTex.minFilter = THREE.LinearFilter;
  shadeTex.magFilter = THREE.LinearFilter;
  shadeTex.needsUpdate = true;

  return { mask: maskTex, height: heightTex, shade: shadeTex, resolution: res };
}

/** Shade-casting size (m) and strength of each kind of model; small plants cast none worth baking. */
const SHADE_CASTERS: Record<string, [radius: number, strength: number]> = {
  modular_street_seating: [1.1, 0.45],
  wooden_picnic_table: [1.5, 0.5],
  outdoor_table_chair_set_01: [1.2, 0.4],
  street_lamp_01: [0.35, 0.35],
  rock_moss_set_01: [0.9, 0.45],
  rock_07: [0.8, 0.45],
  rock_09: [0.8, 0.45],
  boulder_01: [1.8, 0.55],
  tree_stump_01: [0.7, 0.45],
  stone_fire_pit: [1.0, 0.4],
  planter_box_01: [0.8, 0.4],
  potted_plant_01: [0.5, 0.4],
  concrete_cat_statue: [0.5, 0.4],
  shrub_01: [1.0, 0.45],
  shrub_02: [1.0, 0.45],
  shrub_03: [1.0, 0.45],
  shrub_04: [1.0, 0.45],
};

/**
  Soft shade on the ground: each caster covers part of the sky above a point; the parts multiply.
  A tree crown shades widely and gently (it lets light through); a bench or a stone shades a little
  ring tightly around itself, darkest at its foot, which is what makes things sit on the ground.
*/
function bakeShade(trees: TreeSpot[], res: number): Float32Array {
  const cell = DETAIL_SIZE / res;
  const half = DETAIL_SIZE / 2;
  const open = new Float32Array(res * res).fill(1);
  const cast = (cx: number, cz: number, radius: number, strength: number, power: number) => {
    const i0 = Math.max(0, Math.floor((cx - radius + half) / cell));
    const i1 = Math.min(res - 1, Math.ceil((cx + radius + half) / cell));
    const j0 = Math.max(0, Math.floor((cz - radius + half) / cell));
    const j1 = Math.min(res - 1, Math.ceil((cz + radius + half) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = -half + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const x = -half + (i + 0.5) * cell;
        const d = Math.hypot(x - cx, z - cz) / radius;
        if (d >= 1) continue;
        open[j * res + i]! *= 1 - strength * (1 - d) ** power;
      }
    }
  };
  for (const t of trees) {
    if (t.preset.startsWith('Bush')) {
      cast(t.x, t.z, 1.4, 0.5, 1.6);
      continue;
    }
    // The crown's wide, soft shade, and the trunk's foot.
    cast(t.x, t.z, t.height * 0.42, 0.42, 1.2);
    cast(t.x, t.z, 0.9, 0.35, 2);
  }
  for (const p of placements()) {
    const c = SHADE_CASTERS[p.model];
    if (c) cast(p.x, p.z, c[0] * p.scale, c[1], 1.8);
  }
  return open;
}

// ---------------------------------------------------------------- Mesh

/**
  A square grid whose cells are small inside the garden and large in the far
  meadow: most vertices go where the visitor walks.
*/
function terrainGeometry(segments: number): THREE.BufferGeometry {
  const innerFraction = 0.62;
  const innerHalf = DETAIL_SIZE / 2 + 4;
  const outerHalf = TERRAIN_SIZE / 2;
  const coord = (u: number) => {
    const s = u * 2 - 1;
    const a = Math.abs(s);
    const p = a <= innerFraction ? (a / innerFraction) * innerHalf : innerHalf + ((a - innerFraction) / (1 - innerFraction)) * (outerHalf - innerHalf);
    return Math.sign(s) * p;
  };
  const n = segments + 1;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const normal = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const z = coord(j / segments);
    for (let i = 0; i < n; i++) {
      const x = coord(i / segments);
      const k = (j * n + i) * 3;
      positions[k] = x;
      positions[k + 1] = heightAt(x, z);
      positions[k + 2] = z;
      normalAt(x, z, normal);
      normals[k] = normal.x;
      normals[k + 1] = normal.y;
      normals[k + 2] = normal.z;
    }
  }
  const index = new Uint32Array(segments * segments * 6);
  let p = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      index[p++] = a;
      index[p++] = c;
      index[p++] = b;
      index[p++] = b;
      index[p++] = c;
      index[p++] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const GROUND_LAYERS = ['leafy_grass', 'gravel_floor', 'grey_stone_path', 'brown_mud_leaves_01'];

export interface TerrainUniforms {
  grassRadius: { value: number };
  /** 0 dry … 1 soaked by rain: darker soil and gravel, glossy stones. */
  wetness: { value: number };
}

export interface Terrain {
  mesh: THREE.Mesh;
  uniforms: TerrainUniforms;
}

/** Average colour of the grass blades, so the far lawn matches the near one. */
export const GRASS_FAR_COLOR = new THREE.Color(0.115, 0.19, 0.04);
/**
  The same for the meadow beyond the mown lawn, whose blades are a deeper, cooler green
  (grass.ts): with the lawn's colour there, the grass round the visitor was a dark disc on a
  brighter field.
*/
export const MEADOW_FAR_COLOR = new THREE.Color(0.076, 0.156, 0.046);

export async function createTerrain(masks: GroundMasks, settings: GraphicsSettings): Promise<Terrain> {
  const size = settings.groundTextureSize;
  const base = '/assets/textures';
  const [color, normal, arm] = await Promise.all([
    loadArrayTexture(GROUND_LAYERS.map(id => `${base}/${id}/color.webp`), size, THREE.SRGBColorSpace),
    loadArrayTexture(GROUND_LAYERS.map(id => `${base}/${id}/normal.webp`), size, THREE.NoColorSpace),
    loadArrayTexture(GROUND_LAYERS.map(id => `${base}/${id}/arm.webp`), size, THREE.NoColorSpace),
  ]);
  for (const t of [color, normal, arm]) t.anisotropy = settings.anisotropy;

  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = {
    uMask: { value: masks.mask },
    uShade: { value: masks.shade },
    uDetailSize: { value: DETAIL_SIZE },
    uColorArr: { value: color },
    uNormalArr: { value: normal },
    uArmArr: { value: arm },
    uGrassFar: { value: GRASS_FAR_COLOR },
    uMeadowFar: { value: MEADOW_FAR_COLOR },
    uWaterLevel: { value: POND.level },
    grassRadius: { value: settings.grassRadius },
    wetness: { value: 0 },
  };

  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      uMask: uniforms.uMask,
      uShade: uniforms.uShade,
      uDetailSize: uniforms.uDetailSize,
      uColorArr: uniforms.uColorArr,
      uNormalArr: uniforms.uNormalArr,
      uArmArr: uniforms.uArmArr,
      uGrassFar: uniforms.uGrassFar,
      uMeadowFar: uniforms.uMeadowFar,
      uLawn: { value: new THREE.Vector4(LAWN.x, LAWN.z, LAWN.rx, LAWN.rz) },
      uWaterLevel: uniforms.uWaterLevel,
      uGrassRadius: uniforms.grassRadius,
      uWetness: uniforms.wetness,
      uPond: { value: new THREE.Vector4(POND.x, POND.z, 0, POND.rotation) },
      uPondSize: { value: new THREE.Vector2(POND.rx, POND.rz) },
      ...lampUniforms,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;\nvarying vec3 vGroundNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGroundNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_PARS}\n${LAMP_PARS}`)
      // The lamps reach the ground baked (lamplight.ts), not as real lights.
      .replace('#include <lights_fragment_begin>', lightsWithoutPointLights())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${lampLight('vGroundPos.xz')}`)
      .replace('#include <map_fragment>', GROUND_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = groundArm.g;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', GROUND_NORMAL)
      // Baked shade: all of the sky light, and a little of the sun's (the sun's own shadows do the rest).
      .replace(
        '#include <aomap_fragment>',
        'float baked = inside ? texture2D(uShade, muv).r : 1.0;\nreflectedLight.indirectDiffuse *= groundAO * baked;\nreflectedLight.indirectSpecular *= groundAO * baked;\nreflectedLight.directDiffuse *= mix(1.0, baked, 0.3);',
      );
  };
  material.customProgramCacheKey = () => 'goldenhour-ground';

  const segments = settings.preset === 'low' ? 280 : 400;
  const mesh = new THREE.Mesh(terrainGeometry(segments), material);
  mesh.name = 'Ground';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return { mesh, uniforms };
}

const GROUND_PARS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2D uMask;
uniform sampler2D uShade;
uniform float uDetailSize;
uniform sampler2DArray uColorArr;
uniform sampler2DArray uNormalArr;
uniform sampler2DArray uArmArr;
uniform vec3 uGrassFar;
uniform vec3 uMeadowFar;
uniform vec4 uLawn;
uniform float uWaterLevel;
uniform float uWetness;
uniform float uGrassRadius;
uniform vec4 uPond;
uniform vec2 uPondSize;
varying vec3 vGroundPos;
varying vec3 vGroundNormal;

float groundHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float groundNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1, 0)), f.x), mix(groundHash(i + vec2(0, 1)), groundHash(i + vec2(1, 1)), f.x), f.y);
}
mat2 groundRot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

/*
  Texture coordinates run along x and against z, so a normal map's "up" points
  north. Soil is sampled at two scales and rotations and mixed by a slow noise,
  which hides the tiling; every layer is then weighted by the masks.
*/
const GROUND_MAP = /* glsl */ `
vec2 gp = vGroundPos.xz;
vec2 muv = gp / uDetailSize + 0.5;
bool inside = all(greaterThan(muv, vec2(0.0))) && all(lessThan(muv, vec2(1.0)));
vec4 gm = inside ? texture2D(uMask, muv) : vec4(0.0, 0.0, 0.0, 1.0);
float gdist = length(gp - cameraPosition.xz);
float macro = groundNoise(gp * 0.045) * 0.6 + groundNoise(gp * 0.19) * 0.4;

vec2 uvBase = vec2(gp.x, -gp.y);
vec2 uvS1 = uvBase / 2.8;
vec2 uvS2 = groundRot(1.1) * uvBase / 7.3;
float soilMix = smoothstep(0.35, 0.65, macro);
// Far away the relief of normal and roughness maps is smaller than a pixel: skip those reads there.
bool detail = gdist < 70.0;

vec2 uvG = groundRot(0.4) * uvBase / 1.9;
vec2 uvP = uvBase / 2.4;
vec2 uvL = groundRot(2.2) * uvBase / 2.6;
float wG = gm.r;
float wS = gm.g * (1.0 - wG);
float wL = gm.b * (1.0 - wG) * (1.0 - wS);
float wB = max(0.0, 1.0 - wG - wS - wL);

// Only the layers that are really there are read (most pixels have one or two).
vec3 groundAlbedo = vec3(0.0);
vec3 groundNormalTS = vec3(0.0);
vec3 groundArm = vec3(0.0);
const vec3 FLAT_N = vec3(0.5, 0.5, 1.0);
const vec3 FAR_ARM = vec3(1.0, 0.9, 0.0);
if (wB > 0.001) {
  groundAlbedo += mix(texture(uColorArr, vec3(uvS1, 0.0)).rgb, texture(uColorArr, vec3(uvS2, 0.0)).rgb, soilMix) * wB;
  groundNormalTS += (detail ? mix(texture(uNormalArr, vec3(uvS1, 0.0)).xyz, texture(uNormalArr, vec3(uvS2, 0.0)).xyz, soilMix) : FLAT_N) * wB;
  groundArm += (detail ? mix(texture(uArmArr, vec3(uvS1, 0.0)).rgb, texture(uArmArr, vec3(uvS2, 0.0)).rgb, soilMix) : FAR_ARM) * wB;
}
if (wG > 0.001) {
  groundAlbedo += texture(uColorArr, vec3(uvG, 1.0)).rgb * wG;
  groundNormalTS += (detail ? texture(uNormalArr, vec3(uvG, 1.0)).xyz : FLAT_N) * wG;
  groundArm += (detail ? texture(uArmArr, vec3(uvG, 1.0)).rgb : FAR_ARM) * wG;
}
if (wS > 0.001) {
  groundAlbedo += texture(uColorArr, vec3(uvP, 2.0)).rgb * wS;
  groundNormalTS += (detail ? texture(uNormalArr, vec3(uvP, 2.0)).xyz : FLAT_N) * wS;
  groundArm += (detail ? texture(uArmArr, vec3(uvP, 2.0)).rgb : FAR_ARM) * wS;
}
if (wL > 0.001) {
  groundAlbedo += texture(uColorArr, vec3(uvL, 3.0)).rgb * wL;
  groundNormalTS += (detail ? texture(uNormalArr, vec3(uvL, 3.0)).xyz : FLAT_N) * wL;
  groundArm += (detail ? texture(uArmArr, vec3(uvL, 3.0)).rgb : FAR_ARM) * wL;
}

// Lawn: under the blades the soil turns green and dark; beyond them it becomes the grass colour.
float cover = gm.a * (1.0 - wG) * (1.0 - wS);
float farGrass = uGrassRadius > 0.0 ? smoothstep(uGrassRadius * 0.5, uGrassRadius * 0.95, gdist) : 1.0;
// Lawn or meadow, exactly where the blades change (grass.ts: wild).
float wildGround = smoothstep(1.2, 1.8, length((gp - uLawn.xy) / uLawn.zw));
vec3 grassTone = mix(uGrassFar, uMeadowFar, wildGround) * (0.78 + 0.44 * macro);
// The texture keeps its detail as brightness only, so the lawn reads green, not straw-coloured.
float groundLuma = dot(groundAlbedo, vec3(0.2126, 0.7152, 0.0722));
vec3 lawnTone = grassTone * (0.45 + 2.6 * groundLuma);
groundAlbedo = mix(groundAlbedo, lawnTone * 0.75, cover * 0.85);
groundAlbedo = mix(groundAlbedo, grassTone, cover * farGrass * 0.55);
groundNormalTS = mix(groundNormalTS, vec3(0.5, 0.5, 1.0), cover * farGrass * 0.7);
groundArm.g = mix(groundArm.g, 0.95, cover);

// Wet soil along the water (only around the pond, not in every dip of the meadow).
vec2 pondLocal = groundRot(-uPond.w) * (gp - uPond.xy);
float nearPond = 1.0 - smoothstep(1.2, 1.5, length(pondLocal / uPondSize));
float wet = smoothstep(uWaterLevel + 0.35, uWaterLevel - 0.02, vGroundPos.y) * nearPond;
groundAlbedo *= mix(1.0, 0.5, wet);
groundArm.g = mix(groundArm.g, 0.3, wet);

// Rain: bare soil, gravel and stone darken and turn glossy; grass much less so.
float rainWet = uWetness * (1.0 - cover * 0.75);
groundAlbedo *= mix(1.0, 0.58, rainWet);
groundArm.g = mix(groundArm.g, 0.22 + groundArm.g * 0.2, rainWet);

groundAlbedo *= 0.88 + 0.24 * macro;
float groundAO = mix(1.0, groundArm.r, 0.85);
diffuseColor.rgb = groundAlbedo;
`;

const GROUND_NORMAL = /* glsl */ `
{
  vec3 nTS = normalize(groundNormalTS * 2.0 - 1.0);
  vec3 N = normalize(vGroundNormal);
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
  vec3 B = cross(N, T);
  vec3 worldN = normalize(T * nTS.x + B * nTS.y + N * nTS.z);
  normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
}
`;
