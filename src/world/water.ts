/*
  The pond's surface. A standard physical material does the reflections of the
  sky and the sun's glint; the shader adds small moving ripples, a colour that
  deepens with the water's depth (read from the same height map as the ground)
  and a clear, soft edge along the shore.
*/
import * as THREE from 'three';
import { DETAIL_SIZE, POND } from './layout.ts';
import type { GroundMasks } from './terrain.ts';

export interface Water {
  mesh: THREE.Mesh;
  update(time: number): void;
}

export function createWater(masks: GroundMasks): Water {
  const span = Math.max(POND.rx, POND.rz) * 2 + 6;
  const geometry = new THREE.PlaneGeometry(span, span, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uHeight: { value: masks.height },
    uDetailSize: { value: DETAIL_SIZE },
    uLevel: { value: POND.level },
    uTime: { value: 0 },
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
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_PARS}`)
      .replace('#include <map_fragment>', WATER_COLOR)
      .replace('#include <normal_fragment_maps>', WATER_NORMAL);
  };
  material.customProgramCacheKey = () => 'goldenhour-water';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Pond';
  mesh.position.set(POND.x, POND.level, POND.z);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;

  return {
    mesh,
    update(time) {
      uniforms.uTime.value = time;
    },
  };
}

const WATER_PARS = /* glsl */ `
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
float wWaves(vec2 p) {
  float h = 0.0;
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
{
  vec2 p = vWaterPos.xz;
  float e = 0.06;
  float h0 = wWaves(p);
  float hx = wWaves(p + vec2(e, 0.0));
  float hz = wWaves(p + vec2(0.0, e));
  vec3 worldN = normalize(vec3(-(hx - h0) / e * 0.07, 1.0, -(hz - h0) / e * 0.07));
  normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
}
`;
