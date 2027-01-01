/*
  Trees from EZ-Tree (MIT), generated once per kind and cloned for every spot.

  EZ-Tree ships simple Phong materials; here they become physically based ones,
  so the trees take the same sky light as everything else. Leaves get rounded
  normals (pointing out of the crown, which makes the crown read as one soft
  volume instead of thousands of flat cards), our own wind, and light through
  the leaves when the sun is behind them.
*/
import { Tree } from '@dgreenheck/ez-tree';
import * as THREE from 'three';
import { heightAt } from './terrain.ts';
import { SUN_AZIMUTH_TARGET, type TreeSpot } from './layout.ts';
import { rng } from './noise.ts';
import { createImpostorForest, type ImpostorSpot } from './impostors.ts';

export interface Trees {
  group: THREE.Group;
  update(time: number): void;
  /** Scales the distances at which trees switch to simpler versions (graphics presets). */
  setDetail(scale: number): void;
}

interface Variant {
  source: THREE.Group;
  /** Height of the generated tree in its own units. */
  height: number;
}

const leafUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
};

/**
  Switching a tree to a simpler version from one frame to the next shows as a jump. Instead, in a
  band of a few metres, both versions are drawn and each pixel belongs to one of them: the old version
  keeps a share of pixels that shrinks across the band while the new one takes the rest, in a fine
  fixed pattern (dithering). Games call it a cross-fade between detail levels.

  Every garden tree has its own copies of its materials (ownMaterials), so each can be at its own point
  of a fade; the copies share textures and the compiled shader, so they cost almost nothing.
*/
interface FadeUniforms {
  uLodT: { value: number };
  /** 0 drawn whole, 1 fading out, 2 fading in. */
  uLodDir: { value: number };
}

const LOD_DITHER = /* glsl */ `
if (uLodDir > 0.5) {
  // Interleaved gradient noise: a fixed, even pattern over the screen.
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (uLodDir < 1.5 ? n < uLodT : n >= uLodT) discard;
}
`;

type ShaderExtra = (shader: THREE.WebGLProgramParametersWithUniforms) => void;

/** Adds the cross-fade to a material (and `extra`, the material's own shader changes); returns its uniforms. */
function fadeable(material: THREE.Material, extra?: ShaderExtra): FadeUniforms {
  const fade: FadeUniforms = { uLodT: { value: 0 }, uLodDir: { value: 0 } };
  material.userData.fade = fade;
  material.userData.extra = extra;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, fade);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLodT;\nuniform float uLodDir;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${LOD_DITHER}`);
    extra?.(shader);
  };
  return fade;
}

/** A tree's own copies of its materials, with their own fade (three.js does not copy onBeforeCompile). */
function ownMaterials(mesh: THREE.Mesh): void {
  const original = mesh.material as THREE.Material;
  const copy = original.clone();
  fadeable(copy, original.userData.extra as ShaderExtra | undefined);
  copy.customProgramCacheKey = original.customProgramCacheKey;
  mesh.material = copy;
}

function setFade(object: THREE.Object3D, t: number, dir: number): void {
  for (const child of object.children) {
    const fade = ((child as THREE.Mesh).material as THREE.Material | undefined)?.userData.fade as FadeUniforms | undefined;
    if (!fade) continue;
    fade.uLodT.value = t;
    fade.uLodDir.value = dir;
  }
}

/**
  THREE.LOD with a cross-fade band before each switch: in the last `band` metres before the next level
  both are drawn, the next one taking over pixel by pixel.
*/
class FadingLOD extends THREE.LOD {
  private readonly here = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  override update(camera: THREE.Camera): void {
    const levels = this.levels;
    if (levels.length < 2) {
      super.update(camera);
      return;
    }
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.here.setFromMatrixPosition(this.matrixWorld);
    const d = this.eye.distanceTo(this.here) / ((camera as THREE.PerspectiveCamera).zoom ?? 1);
    let i = 0;
    while (i < levels.length - 1 && d >= levels[i + 1]!.distance) i++;
    for (const level of levels) level.object.visible = false;
    const current = levels[i]!.object;
    current.visible = true;
    setFade(current, 0, 0);
    const next = levels[i + 1];
    if (next) {
      const band = Math.max(2.5, next.distance * 0.15);
      const t = (d - (next.distance - band)) / band;
      if (t > 0) {
        next.object.visible = true;
        setFade(current, t, 1);
        setFade(next.object, t, 2);
      }
    }
    (this as unknown as { _currentLevel: number })._currentLevel = i;
  }
}

function standardBranches(old: THREE.MeshPhongMaterial): THREE.MeshStandardMaterial {
  if (old.map) old.map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({
    name: 'bark',
    color: old.color.clone().multiplyScalar(0.92),
    map: old.map,
    normalMap: old.normalMap,
    // EZ-Tree sets a roughness map on its Phong material even though Phong does not use it.
    roughnessMap: (old as unknown as { roughnessMap?: THREE.Texture | null }).roughnessMap ?? null,
    aoMap: old.aoMap,
    roughness: 1,
    metalness: 0,
  });
  fadeable(material);
  material.customProgramCacheKey = () => 'goldenhour-bark';
  return material;
}

function standardLeaves(old: THREE.MeshPhongMaterial, tint: THREE.Color): THREE.MeshStandardMaterial {
  if (old.map) old.map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({
    name: 'leaves',
    map: old.map,
    color: tint,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0,
  });
  fadeable(material, shader => {
    Object.assign(shader.uniforms, leafUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vLeafWorld;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // Sway grows with height in the crown; each tree gets its own phase from its position.
        vec3 treeOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #ifdef USE_INSTANCING
          treeOrigin += instanceMatrix[3].xyz;
        #endif
        float phase = dot(treeOrigin.xz, vec2(0.13, 0.29));
        float sway = sin(uTime * 0.9 + phase + position.y * 0.02) * 0.6 + sin(uTime * 2.3 + phase * 1.7 + position.x * 0.05) * 0.25;
        float flutter = sin(uTime * 6.0 + position.x * 0.8 + position.z * 0.6) * 0.12;
        float heightFactor = clamp(position.y / 60.0, 0.0, 1.0);
        transformed.x += (sway * 0.8 + flutter) * heightFactor;
        transformed.z += (sway * 0.35 + flutter * 0.7) * heightFactor;
        #ifdef USE_INSTANCING
          vLeafWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vLeafWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uSunColor;\nvarying vec3 vLeafWorld;`)
      // Leaves are rough: their sky reflection is approximated from the sky light already known,
      // saving two texture reads on every leaf pixel (crowns are a big part of the picture).
      .replace('#include <lights_fragment_maps>', LEAF_LIGHTS_MAPS)
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `#include <aomap_fragment>
        {
          vec3 toEye = normalize(cameraPosition - vLeafWorld);
          float back = pow(max(dot(-toEye, normalize(uSunDir)), 0.0), 4.0);
          totalEmissiveRadiance += uSunColor * diffuseColor.rgb * back * 0.9;
        }`,
      );
  });
  material.customProgramCacheKey = () => 'goldenhour-leaves';
  return material;
}

// For a rough surface the blurred sky reflection is close to the light from the whole sky (the
// irradiance, already worked out) divided by pi: the same brightness, without the extra reads.
const LEAF_LIGHTS_MAPS = THREE.ShaderChunk.lights_fragment_maps.replace(
  'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
  'vec3 iblRadiance = irradiance * RECIPROCAL_PI;',
);
if (LEAF_LIGHTS_MAPS === THREE.ShaderChunk.lights_fragment_maps) console.warn('Leaves: three.js lighting chunk changed; leaves keep the full sky reflection.');

/** Normals pointing out of the crown's centre, slightly upwards: soft, volumetric leaf shading. */
function crownNormals(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(centre);
    v.set(v.x / size.x, (v.y / size.y) * 0.8 + 0.25, v.z / size.z).normalize();
    normals[i * 3] = v.x;
    normals[i * 3 + 1] = v.y;
    normals[i * 3 + 2] = v.z;
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

const LEAF_TINTS: Record<string, THREE.Color> = {
  Oak: new THREE.Color().setRGB(0.78, 0.86, 0.6, THREE.SRGBColorSpace),
  Ash: new THREE.Color().setRGB(0.86, 0.9, 0.62, THREE.SRGBColorSpace),
  Aspen: new THREE.Color().setRGB(0.62, 0.86, 0.5, THREE.SRGBColorSpace),
  Bush: new THREE.Color().setRGB(0.7, 0.82, 0.56, THREE.SRGBColorSpace),
};

/**
  Detail levels from the same seed, so a tree keeps its shape when it switches:
  0 near (full), 1 middle (fewer, bigger leaf cards, thinner branch meshes),
  2 far (the fewest cards, single-sided, coarse branches).
*/
/** 0 up close, 1 middle, 2 far, 3 the distant forest ring. */
type Detail = 0 | 1 | 2 | 3;

function simplify(options: Record<string, any>, detail: Detail): void {
  const branch = options.branch;
  const leaves = options.leaves;
  if (detail === 0) {
    // EZ-Tree's presets are made for looking at one tree up close: rounder branches than a game
    // needs. A fifth fewer rings and a quarter fewer sides look the same from a few metres.
    for (const key of Object.keys(branch.sections)) branch.sections[key] = Math.max(2, Math.round(branch.sections[key] * 0.8));
    for (const key of Object.keys(branch.segments)) branch.segments[key] = Math.max(3, Math.round(branch.segments[key] * 0.75));
    return;
  }
  const keep = [1, 0.6, 0.35, 0.22][detail]!;
  for (const key of Object.keys(branch.sections)) branch.sections[key] = Math.max(2, Math.round(branch.sections[key] * keep));
  for (const key of Object.keys(branch.segments)) branch.segments[key] = Math.max(3, Math.round(branch.segments[key] * [1, 0.6, 0.4, 0.25][detail]!));
  const leafKeep = [1, 0.5, 0.28, 0.2][detail]!;
  if (detail === 3) {
    // The thinnest twigs are invisible from a hundred metres: the forest ring drops them
    // and hangs the leaves (fewer, bigger) on the branches one level up instead.
    const twigsPerBranch = branch.children[branch.levels - 1] ?? 3;
    branch.levels = Math.max(1, branch.levels - 1);
    leaves.count = Math.max(1, Math.round(leaves.count * twigsPerBranch * leafKeep));
    leaves.size *= 2.1;
    leaves.start = Math.min(leaves.start, 0.1);
    leaves.billboard = 'single';
    return;
  }
  leaves.count = Math.max(1, Math.round(leaves.count * leafKeep));
  // Bigger cards keep the crown as full as before with far fewer of them.
  leaves.size *= 1 / Math.sqrt(leafKeep) * 0.92;
  // From the middle distance on, one card per leaf instead of two crossed ones: half the leaf pixels to
  // draw (leaves are the trees' main cost), and from 18 m the crossing cannot be told apart.
  leaves.billboard = 'single';
}

function buildVariant(preset: TreeSpot['preset'], seed: number, detail: Detail = 0): Variant {
  const tree = new Tree();
  tree.loadPreset(preset);
  tree.options.seed = seed;
  simplify(tree.options as unknown as Record<string, any>, detail);
  tree.generate();

  const kind = preset.split(' ')[0] ?? 'Oak';
  const branches = tree.branchesMesh as THREE.Mesh;
  const leaves = tree.leavesMesh as THREE.Mesh;
  const oldBark = branches.material as THREE.MeshPhongMaterial;
  const oldLeaves = leaves.material as THREE.MeshPhongMaterial;
  branches.material = standardBranches(oldBark);
  leaves.material = standardLeaves(oldLeaves, LEAF_TINTS[kind] ?? LEAF_TINTS.Oak!);
  oldBark.dispose();
  oldLeaves.dispose();
  crownNormals(leaves.geometry);

  const group = new THREE.Group();
  group.name = `${preset} #${seed} detail ${detail}`;
  for (const mesh of [branches, leaves]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const box = new THREE.Box3().setFromObject(group);
  return { source: group, height: Math.max(1, box.max.y) };
}

/** Distances (metres) at which a garden tree switches to detail 1 and 2. */
const LOD_DISTANCES: [number, number] = [18, 40];

export function createTrees(
  renderer: THREE.WebGLRenderer,
  spots: TreeSpot[],
  sunDirection: THREE.Vector3,
  sunColor: THREE.Color,
  forestCount: number,
): Trees {
  // Shared with the sky: they change with the time of day.
  leafUniforms.uSunDir.value = sunDirection;
  leafUniforms.uSunColor.value = sunColor;

  // A few variants per kind is plenty: each spot also gets its own size, turn and lean.
  const cache = new Map<string, Variant[]>();
  const levelsOf = (preset: TreeSpot['preset'], index: number): Variant[] => {
    const key = `${preset}/${index}`;
    let levels = cache.get(key);
    if (!levels) {
      const seed = 1000 + index * 137 + preset.length;
      // Bushes are small and low: one detail level is enough.
      levels = preset.startsWith('Bush') ? [buildVariant(preset, seed, 0)] : ([0, 1, 2] as Detail[]).map(d => buildVariant(preset, seed, d));
      cache.set(key, levels);
    }
    return levels;
  };

  const group = new THREE.Group();
  group.name = 'Trees';
  const r = rng(77);
  const lods: { lod: FadingLOD; base: number[] }[] = [];
  for (const spot of spots) {
    const count = spot.preset.startsWith('Bush') ? 2 : 3;
    const levels = levelsOf(spot.preset, spot.seed % count);
    const scale = spot.height / levels[0]!.height;
    const lod = new FadingLOD();
    lod.name = `Tree ${spot.preset}`;
    levels.forEach((level, i) => {
      const tree = level.source.clone(false);
      for (const child of level.source.children) {
        const mesh = child.clone() as THREE.Mesh;
        ownMaterials(mesh);
        tree.add(mesh);
      }
      // Far levels cast no shadow: they are outside the sun's shadow area anyway.
      if (i === 2) tree.traverse(o => (o.castShadow = false));
      lod.addLevel(tree, i === 0 ? 0 : LOD_DISTANCES[i - 1]! * Math.max(1, spot.height / 14));
    });
    lod.scale.setScalar(scale);
    lod.position.set(spot.x, heightAt(spot.x, spot.z) - 0.08, spot.z);
    lod.rotation.set((r() - 0.5) * 0.05, r() * Math.PI * 2, (r() - 0.5) * 0.05);
    lod.updateMatrixWorld(true);
    group.add(lod);
    lods.push({ lod, base: lod.levels.map(l => l.distance) });
  }

  // The forest ring gets its own, even simpler trees.
  const forestCache = new Map<string, Variant>();
  const forestLevel = (preset: TreeSpot['preset'], index: number): Variant => {
    const key = `${preset}/${index}`;
    let variant = forestCache.get(key);
    if (!variant) {
      variant = buildVariant(preset, 1000 + index * 137 + preset.length, 3);
      forestCache.set(key, variant);
    }
    return variant;
  };
  group.add(createForestBelt(forestCount, forestLevel));
  // The pictures behind stay as many on every preset (they cost almost nothing), so a thinner
  // ring of real trees on lower presets still closes the horizon.
  group.add(createFarForest(renderer, Math.max(forestCount, 190) * 11, forestLevel));

  return {
    group,
    update(time) {
      leafUniforms.uTime.value = time;
    },
    setDetail(scale) {
      for (const { lod, base } of lods) lod.levels.forEach((level, i) => (level.distance = base[i]! * scale));
    },
  };
}

/**
  The forest around the garden: a thick ring of far trees that closes the
  horizon, so the garden feels like a clearing and never like the edge of the
  world. Always far away, so it uses the simplest detail level, drawn as a
  handful of instanced meshes, and casts no shadows.
*/
function createForestBelt(count: number, farLevel: (preset: TreeSpot['preset'], index: number) => Variant): THREE.Group {
  const belt = new THREE.Group();
  belt.name = 'Forest';
  if (count <= 0) return belt;
  const kinds: TreeSpot['preset'][] = ['Oak Large', 'Ash Large', 'Aspen Large'];
  const r = rng(4242);
  const spots = new Map<string, { variant: Variant; matrices: THREE.Matrix4[] }>();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < count * 20) {
    attempts++;
    const a = r() * Math.PI * 2;
    // Towards the sun the forest stands farther and lower, so the low sun still shines over it.
    const sunward = Math.max(0, Math.cos(a - SUN_AZIMUTH_TARGET));
    const inner = 70 + sunward * 70;
    const d = inner + Math.pow(r(), 0.8) * 34;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    // Keep the view down the entrance avenue open.
    if (Math.abs(x) < 10 && z > 60 && z < 110) continue;
    const kind = kinds[Math.floor(r() * kinds.length)]!;
    const index = Math.floor(r() * 3);
    const variant = farLevel(kind, index);
    const height = (15 + r() * 9) * (1 - sunward * 0.3);
    const scale = height / variant.height;
    q.setFromAxisAngle(up, r() * Math.PI * 2);
    const key = `${kind}/${index}`;
    const entry = spots.get(key) ?? { variant, matrices: [] };
    entry.matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) - 0.2, z), q, new THREE.Vector3(scale, scale * (0.9 + r() * 0.2), scale)));
    spots.set(key, entry);
    placed++;
  }
  for (const { variant, matrices } of spots.values()) {
    for (const child of variant.source.children) {
      const mesh = child as THREE.Mesh;
      const instanced = new THREE.InstancedMesh(mesh.geometry, mesh.material, matrices.length);
      matrices.forEach((m, i) => instanced.setMatrixAt(i, m));
      instanced.instanceMatrix.needsUpdate = true;
      instanced.computeBoundingSphere();
      instanced.castShadow = false;
      instanced.receiveShadow = true;
      belt.add(instanced);
    }
  }
  return belt;
}

/**
  Behind the real forest ring, a deep forest of pictures (see impostors.ts)
  reaching to the haze: the garden is a clearing in the woods from every side.
*/
function createFarForest(
  renderer: THREE.WebGLRenderer,
  count: number,
  forestLevel: (preset: TreeSpot['preset'], index: number) => Variant,
): THREE.Object3D {
  const kinds: TreeSpot['preset'][] = ['Oak Large', 'Ash Large', 'Aspen Large'];
  const trees: THREE.Object3D[] = [];
  for (const kind of kinds) for (let i = 0; i < 3; i++) trees.push(forestLevel(kind, i).source);
  const r = rng(9001);
  const spots: ImpostorSpot[] = [];
  let attempts = 0;
  while (spots.length < count && attempts < count * 20) {
    attempts++;
    const a = r() * Math.PI * 2;
    const sunward = Math.max(0, Math.cos(a - SUN_AZIMUTH_TARGET));
    const inner = 98 + sunward * 60;
    const d = inner + Math.pow(r(), 1.3) * 150;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (Math.abs(x) < 9 && z > 60 && z < 140) continue;
    const variant = Math.floor(r() * trees.length);
    spots.push({
      x,
      y: heightAt(x, z) - 0.3,
      z,
      height: (16 + r() * 10) * (1 - sunward * 0.3),
      variant,
      flip: r() < 0.5,
    });
  }
  return createImpostorForest(renderer, trees, spots);
}
