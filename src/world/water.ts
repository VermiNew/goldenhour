/*
  The pond's surface. A standard physical material does the sun's glint; the
  shader adds small moving ripples, a colour that deepens with the water's depth
  (read from the same height map as the ground) and a clear, soft edge along the
  shore.

  Reflections: on Wysokie and Ultra the scene is drawn a second time, mirrored
  in the water plane, at a reduced resolution and without the grass (three.js
  Reflector does the mirror camera and clipping). The water then shows the real
  trees, hill and sky, rippled, with the right amount depending on the viewing
  angle (Fresnel). On lower presets the water reflects only the sky.
*/
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { DETAIL_SIZE, POND } from './layout.ts';
import type { GroundMasks } from './terrain.ts';

export interface Water {
  mesh: THREE.Mesh;
  update(time: number): void;
  /** Draws the mirrored scene into the reflection texture; call before the frame is drawn. */
  renderReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, hidden: THREE.Object3D[]): void;
  /** 0 dry … 1 steady rain: rings from the drops on the water. */
  setRain(amount: number): void;
  /** Reflection resolution as a fraction of the screen; 0 turns planar reflections off. */
  setReflectionScale(scale: number, width: number, height: number): void;
}

export function createWater(masks: GroundMasks): Water {
  const span = Math.max(POND.rx, POND.rz) * 2 + 6;
  // Lies in the local XY plane and is turned flat by the mesh's rotation: that is what Reflector expects.
  const geometry = new THREE.PlaneGeometry(span, span, 1, 1);
  const reflector = new Reflector(geometry, { textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0 });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(POND.x, POND.level, POND.z);
  reflector.updateMatrixWorld();
  const reflectorUniforms = (reflector.material as THREE.ShaderMaterial).uniforms;
  let reflectionScale = 0;
  const frustum = new THREE.Frustum();
  const projScreen = new THREE.Matrix4();
  const pondSphere = new THREE.Sphere(new THREE.Vector3(POND.x, POND.level, POND.z), Math.max(POND.rx, POND.rz) + 2);

  const uniforms = {
    uHeight: { value: masks.height },
    uDetailSize: { value: DETAIL_SIZE },
    uLevel: { value: POND.level },
    uTime: { value: 0 },
    uReflection: { value: reflector.getRenderTarget().texture },
    uReflMatrix: { value: reflectorUniforms.textureMatrix!.value as THREE.Matrix4 },
    uPlanar: { value: 0 },
    uRain: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0x0a1410,
    roughness: 0.035,
    metalness: 0,
    transparent: true,
    depthWrite: false,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix;\nvarying vec3 vWaterPos;\nvarying vec4 vReflUv;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvReflUv = uReflMatrix * vec4(transformed, 1.0);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_PARS}`)
      .replace('#include <map_fragment>', WATER_COLOR)
      .replace('#include <normal_fragment_maps>', WATER_NORMAL)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${WATER_REFLECTION}`);
  };
  material.customProgramCacheKey = () => 'goldenhour-water';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Pond';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(POND.x, POND.level, POND.z);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;

  return {
    mesh,
    update(time) {
      uniforms.uTime.value = time;
    },
    renderReflection(renderer, scene, camera, hidden) {
      if (reflectionScale <= 0) return;
      // Only when the pond is on screen and near enough to see a reflection in it.
      if (camera.position.distanceTo(mesh.position) > 110) return;
      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
      if (!frustum.intersectsSphere(pondSphere)) return;
      const was = hidden.map(o => o.visible);
      hidden.forEach(o => (o.visible = false));
      mesh.visible = false;
      // The reflection must never draw the sun's shadow map: it would do so with its own simpler,
      // shadowless far trees and hidden plants, and the main picture would then lose those shadows.
      const shadowsDue = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = false;
      reflector.onBeforeRender(renderer, scene, camera, undefined as never, undefined as never, undefined as never);
      renderer.shadowMap.needsUpdate = shadowsDue;
      mesh.visible = true;
      hidden.forEach((o, i) => (o.visible = was[i]!));
    },
    setRain(amount) {
      uniforms.uRain.value = amount;
    },
    setReflectionScale(scale, width, height) {
      reflectionScale = scale;
      uniforms.uPlanar.value = scale > 0 ? 1 : 0;
      if (scale > 0) reflector.getRenderTarget().setSize(Math.max(64, Math.round(width * scale)), Math.max(64, Math.round(height * scale)));
    },
  };
}

const WATER_PARS = /* glsl */ `
uniform sampler2D uReflection;
uniform float uPlanar;
varying vec4 vReflUv;
uniform sampler2D uHeight;
uniform float uDetailSize;
uniform float uLevel;
uniform float uTime;
varying vec3 vWaterPos;

float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1, 0)), u.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), u.x), u.y);
}
uniform float uRain;
// Rings spreading from raindrops: a grid of cells, each with a drop at a random moment.
float wRings(vec2 p) {
  vec2 cell = floor(p * 2.2);
  float h = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      float rnd = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
      vec2 centre = (c + vec2(fract(rnd * 7.13), fract(rnd * 3.71))) / 2.2;
      float t = fract(uTime * 0.9 + rnd);
      float d = length(p - centre);
      float ring = sin((d - t * 0.5) * 60.0) * smoothstep(0.08, 0.0, abs(d - t * 0.5)) * (1.0 - t);
      h += ring;
    }
  }
  return h;
}
float wWaves(vec2 p) {
  float h = uRain * wRings(p) * 0.12;
  h += wNoise(p * 0.9 + vec2(uTime * 0.18, uTime * 0.07)) * 0.5;
  h += wNoise(p * 2.3 - vec2(uTime * 0.11, uTime * 0.21)) * 0.3;
  h += wNoise(p * 5.7 + vec2(uTime * 0.31, -uTime * 0.16)) * 0.2;
  return h;
}
`;

const WATER_COLOR = /* glsl */ `
vec2 wuv = vWaterPos.xz / uDetailSize + 0.5;
float ground = texture2D(uHeight, wuv).r;
float depth = uLevel - ground;
if (depth < 0.0) discard;
vec3 shallow = vec3(0.06, 0.08, 0.045);
vec3 deep = vec3(0.006, 0.016, 0.015);
diffuseColor.rgb = mix(shallow, deep, smoothstep(0.05, 0.9, depth));
diffuseColor.a = smoothstep(0.0, 0.3, depth) * 0.96;
`;

const WATER_NORMAL = /* glsl */ `
vec3 waterWorldN;
{
  vec2 p = vWaterPos.xz;
  float e = 0.06;
  float h0 = wWaves(p);
  float hx = wWaves(p + vec2(e, 0.0));
  float hz = wWaves(p + vec2(0.0, e));
  waterWorldN = normalize(vec3(-(hx - h0) / e * 0.07, 1.0, -(hz - h0) / e * 0.07));
  normal = normalize((viewMatrix * vec4(waterWorldN, 0.0)).xyz);
}
`;

/*
  Replaces the sky-only reflection with the mirrored scene, nudged by the ripples,
  weighted by Fresnel: almost a mirror at a grazing angle, see-through from above.
*/
const WATER_REFLECTION = /* glsl */ `
if (uPlanar > 0.5) {
  vec2 ruv = vReflUv.xy / vReflUv.w + waterWorldN.xz * 0.045;
  vec3 mirrored = texture2D(uReflection, ruv).rgb;
  float cosV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
  reflectedLight.indirectSpecular = mirrored * fresnel;
}
`;
