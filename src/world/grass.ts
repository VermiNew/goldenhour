/*
  Grass blades around the visitor.

  One instanced mesh holds a fixed square of blades centred on the camera. Each
  blade has a fixed place in the world; when it falls out of the square on one
  side it reappears on the other, so the square travels with the visitor while
  every blade stays put. The ground masks decide where grass grows, the height
  map puts every root on the ground, and a slow noise field moves the wind.
  Beyond the blades the ground shader paints the lawn in the same colour.
*/
import * as THREE from 'three';
import { LAMP_PARS, lampLight, lampUniforms, lightsWithoutPointLights } from './lamplight.ts';
import type { GraphicsSettings } from '../settings/graphics.ts';
import { DETAIL_SIZE, LAWN } from './layout.ts';
import { rng } from './noise.ts';
import type { GroundMasks } from './terrain.ts';

export interface Grass {
  mesh: THREE.Mesh;
  update(time: number, camera: THREE.Camera): void;
  apply(settings: GraphicsSettings): void;
}

const SEGMENTS = 4;
/** Blades per instance: a small tuft reads as denser grass than single blades for the same cost per instance. */
const TUFT = 3;

function bladeGeometry(): THREE.BufferGeometry {
  // Each blade is a strip from root to tip: two vertices per level, one at the tip. `uv.y` is the height
  // along the blade. `aBlade` holds the blade's turn within the tuft, where it stands and how tall it is.
  const positions: number[] = [];
  const uvs: number[] = [];
  const blade: number[] = [];
  const index: number[] = [];
  const perBlade = SEGMENTS * 2 + 1;
  for (let b = 0; b < TUFT; b++) {
    const turn = (b / TUFT) * Math.PI * 2 + b * 0.7;
    const spot = b * 2.4;
    const tall = 1 - b * 0.16;
    const first = b * perBlade;
    for (let i = 0; i < SEGMENTS; i++) {
      const y = i / SEGMENTS;
      positions.push(-0.5, y, 0, 0.5, y, 0);
      uvs.push(0, y, 1, y);
      blade.push(turn, spot, tall, turn, spot, tall);
    }
    positions.push(0, 1, 0);
    uvs.push(0.5, 1);
    blade.push(turn, spot, tall);
    for (let i = 0; i < SEGMENTS - 1; i++) {
      const a = first + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const top = first + (SEGMENTS - 1) * 2;
    index.push(top, top + 1, first + SEGMENTS * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 3));
  g.setIndex(index);
  return g;
}

function instancedBlades(count: number): THREE.InstancedBufferGeometry {
  const base = bladeGeometry();
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  geometry.setAttribute('aBlade', base.getAttribute('aBlade'));
  const offsets = new Float32Array(count * 2);
  const rand = new Float32Array(count * 4);
  const r = rng(7);
  for (let i = 0; i < count; i++) {
    offsets[i * 2] = r();
    offsets[i * 2 + 1] = r();
    rand[i * 4] = r() * Math.PI * 2; // yaw
    rand[i * 4 + 1] = r(); // height
    rand[i * 4 + 2] = r(); // width
    rand[i * 4 + 3] = r(); // colour and keep/drop
  }
  geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  geometry.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
  geometry.instanceCount = count;
  // Bounds are computed in the shader; a huge sphere keeps three.js from culling the mesh.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return geometry;
}

export function createGrass(masks: GroundMasks, sunDirection: THREE.Vector3, sunColor: THREE.Color, settings: GraphicsSettings): Grass {
  const uniforms = {
    uMask: { value: masks.mask },
    uShade: { value: masks.shade },
    uHeight: { value: masks.height },
    uDetailSize: { value: DETAIL_SIZE },
    uTime: { value: 0 },
    uRadius: { value: Math.max(1, settings.grassRadius) },
    uCamera: { value: new THREE.Vector2() },
    // Shared with the sky: they change with the time of day.
    uSunDir: { value: sunDirection },
    uSunColor: { value: sunColor },
    uLawn: { value: new THREE.Vector4(LAWN.x, LAWN.z, LAWN.rx, LAWN.rz) },
  };

  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, lampUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GRASS_VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', GRASS_VERTEX_BLADE)
      .replace('#include <begin_vertex>', 'vec3 transformed = bladeWorld;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GRASS_FRAGMENT_PARS}\n${LAMP_PARS}`)
      // The lamps reach the grass baked (lamplight.ts), not as real lights.
      .replace('#include <lights_fragment_begin>', lightsWithoutPointLights())
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${lampLight('vWorldPositionGrass.xz')}`)
      // Seen from behind, three turns a double-sided face's normal right round, so a blade's
      // normal (mostly the sky's) pointed into the ground and the blade went black: dark clumps
      // from above, black blades up close. Only the blade's face turns round; up stays up.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', GRASS_BACK_FACE))
      .replace('#include <map_fragment>', 'diffuseColor.rgb = vGrassColor;')
      .replace('#include <aomap_fragment>', GRASS_FRAGMENT_LIGHT);
  };
  material.customProgramCacheKey = () => 'goldenhour-grass';

  let mesh = new THREE.Mesh(instancedBlades(Math.max(1, settings.grassBlades)), material);
  mesh.name = 'Grass';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.visible = settings.grassBlades > 0;

  return {
    get mesh() {
      return mesh;
    },
    update(time, camera) {
      uniforms.uTime.value = time;
      uniforms.uCamera.value.set(camera.position.x, camera.position.z);
    },
    apply(s) {
      uniforms.uRadius.value = Math.max(1, s.grassRadius);
      mesh.visible = s.grassBlades > 0;
      if (s.grassBlades > 0 && (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount !== s.grassBlades) {
        const parent = mesh.parent;
        mesh.geometry.dispose();
        const next = new THREE.Mesh(instancedBlades(s.grassBlades), material);
        next.name = 'Grass';
        next.frustumCulled = false;
        next.receiveShadow = true;
        parent?.remove(mesh);
        parent?.add(next);
        mesh = next;
      }
    },
  };
}

const GRASS_VERTEX_PARS = /* glsl */ `
attribute vec2 aOffset;
attribute vec4 aRand;
attribute vec3 aBlade;
uniform sampler2D uMask;
uniform sampler2D uShade;
varying float vGrassShade;
uniform sampler2D uHeight;
uniform float uDetailSize;
uniform float uTime;
uniform float uRadius;
uniform vec2 uCamera;
uniform vec4 uLawn;
varying vec3 vGrassColor;
varying float vBladeY;
varying vec3 vWorldPositionGrass;

float gHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
}
`;

const GRASS_VERTEX_BLADE = /* glsl */ `
// Where this blade lives: its fixed world place nearest to the camera.
float patchSize = uRadius * 2.0;
vec2 home = aOffset * patchSize;
vec2 worldXZ = home + patchSize * floor((uCamera - home) / patchSize + 0.5);
vec2 muv = worldXZ / uDetailSize + 0.5;
vec4 gmask = texture2D(uMask, muv);
vGrassShade = texture2D(uShade, muv).r;
float groundY = texture2D(uHeight, muv).r;
bool insideDetail = all(greaterThan(muv, vec2(0.002))) && all(lessThan(muv, vec2(0.998)));

float gDist = length(worldXZ - uCamera);
// Thins out over the last 12 m before the edge of the detail square, so the meadow does not end
// in a straight line where the painted lawn takes over (seen from the forest side).
vec2 toEdge = min(muv, 1.0 - muv) * uDetailSize;
float edgeThin = smoothstep(0.0, 12.0, min(toEdge.x, toEdge.y));
float keep = step(aRand.w, gmask.a * edgeThin) * (insideDetail ? 1.0 : 0.0);
float fade = 1.0 - smoothstep(uRadius * 0.72, uRadius, gDist);

// Taller, wilder grass away from the mown lawn; a slow noise makes soft patches.
float lawnE = length((worldXZ - uLawn.xy) / uLawn.zw);
float wild = smoothstep(1.2, 1.8, lawnE);
float patchNoise = gNoise(worldXZ * 0.18);
// Mown lawn: short and fine. Meadow: knee-low and a little wider.
float bladeHeight = mix(0.09, 0.17, aRand.y) * mix(0.8, 1.2, patchNoise);
float meadowHeight = mix(0.16, 0.5, aRand.y * aRand.y) * mix(0.6, 1.3, gNoise(worldXZ * 0.31 + 4.0));
bladeHeight = mix(bladeHeight, meadowHeight, wild);
// Kept short along the paths, like a mown edge.
float nearPath = textureLod(uMask, muv, 3.0).r;
bladeHeight *= mix(1.0, 0.45, smoothstep(0.05, 0.35, nearPath) * wild);
bladeHeight *= aBlade.z;
float bladeWidth = mix(0.016, 0.026, aRand.z) * mix(1.0, 1.35, wild);
// Farther out, fewer but wider blades: beyond a third of the radius up to 60% of the tufts drop
// out and the rest widen to fill in. Far blades are a pixel or two wide; thinning them saves
// most of the grass's drawing work and looks the same.
float thin = smoothstep(uRadius * 0.33, uRadius * 0.9, gDist) * 0.6;
keep *= step(thin, fract(aRand.x * 7.31 + aRand.z * 3.17));
bladeWidth *= 1.0 + thin * 1.1;
float gScale = keep * mix(0.0, 1.0, fade);

float gY = uv.y;
float gSide = uv.x - 0.5;
float yaw = aRand.x + aBlade.x;
vec2 across = vec2(cos(yaw), sin(yaw));
vec2 facing = vec2(-across.y, across.x);

// Wind: a slow travelling field, plus a quick flutter near the tip.
float gust = gNoise(worldXZ * 0.07 + vec2(uTime * 0.35, uTime * 0.12));
float flutter = sin(uTime * 3.1 + aRand.x * 7.0 + worldXZ.x * 0.6) * 0.5 + 0.5;
vec2 windDir = normalize(vec2(0.8, 0.35));
float lean = 0.15 + 0.45 * aRand.z;
float windBend = (gust * 0.55 + flutter * 0.08) * (0.6 + wild * 0.5);
float bend = gY * gY;

vec3 gLocal = vec3(0.0);
gLocal.xz = across * gSide * bladeWidth * (1.0 - gY * 0.85);
gLocal.y = gY * bladeHeight * (1.0 - 0.18 * bend * (lean + windBend));
gLocal.xz += facing * bend * lean * bladeHeight * 0.45;
gLocal.xz += windDir * bend * windBend * bladeHeight;

vec2 tuftSpot = vec2(cos(aRand.x + aBlade.y), sin(aRand.x + aBlade.y)) * step(0.1, aBlade.y) * 0.035;
vec3 bladeWorld = vec3(worldXZ.x + tuftSpot.x * gScale, groundY, worldXZ.y + tuftSpot.y * gScale) + gLocal * gScale;

// Normal: the blade's face, rounded across its width and blended towards the sky.
vec3 faceN = normalize(vec3(facing.x, 0.35, facing.y));
vec3 roundN = normalize(faceN + vec3(across.x, 0.0, across.y) * gSide * 1.2);
// Mostly the ground's normal, like grass in most games: blades standing side-on to the
// low sun would otherwise catch four times the light of the ground and turn straw-yellow.
vec3 objectNormal = normalize(mix(roundN, vec3(0.0, 1.0, 0.0), 0.68));

// Colour: dark at the root, warm light green at the tip; a few dry, straw-coloured blades.
// Not much darker than the ground it grows from: darker roots read as black specks from above.
vec3 rootC = vec3(0.058, 0.094, 0.026);
// Little red in the greens: the low orange sun already warms them a lot.
vec3 tipC = mix(vec3(0.075, 0.2, 0.045), vec3(0.115, 0.235, 0.05), patchNoise);
// The meadow is a deeper, cooler green than the mown lawn, with only a few dry stems.
tipC = mix(tipC, vec3(0.058, 0.165, 0.055), wild * 0.85);
float dry = smoothstep(0.92, 1.0, aRand.w) * 0.7 + wild * (0.02 + 0.1 * gNoise(worldXZ * 0.09 + 9.0));
tipC = mix(tipC, vec3(0.3, 0.28, 0.11), dry);
tipC *= 0.85 + 0.3 * gHash(home * 17.0);
vGrassColor = mix(rootC, tipC, smoothstep(0.0, 0.85, gY));
vBladeY = gY;
vWorldPositionGrass = bladeWorld;
`;

const GRASS_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vGrassColor;
varying float vBladeY;
varying vec3 vWorldPositionGrass;
varying float vGrassShade;
`;

const GRASS_BACK_FACE = /* glsl */ `
{
  vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float up = dot(normal, upView);
  normal = normalize((normal - up * upView) * faceDirection + up * upView);
}
`;

/*
  Light through the blades: when the visitor looks towards the low sun, the tips
  glow. Added where three.js applies ambient occlusion, so it stays after shading.
*/
const GRASS_FRAGMENT_LIGHT = /* glsl */ `
{
  float rootShade = mix(0.55, 1.0, smoothstep(0.0, 0.6, vBladeY));
  reflectedLight.indirectDiffuse *= rootShade * vGrassShade;
  reflectedLight.directDiffuse *= mix(0.55, 1.0, rootShade) * mix(1.0, vGrassShade, 0.3);
  // Thin blades barely mirror the sky; without this the meadow turns a pale, washed-out straw colour.
  reflectedLight.indirectSpecular *= 0.2 * rootShade;
  reflectedLight.directSpecular *= 0.35;
  vec3 viewDirW = normalize(cameraPosition - vWorldPositionGrass);
  float back = pow(max(dot(-viewDirW, normalize(uSunDir)), 0.0), 3.0);
  totalEmissiveRadiance += uSunColor * vGrassColor * back * vBladeY * 0.8;
}
`;
