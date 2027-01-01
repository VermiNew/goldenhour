/*
  Small life in the garden: butterflies over the flowerbeds and meadow by day,
  fireflies over the grass and in the grove after dusk.

  Both are a few hundred instances drawn in one call each, moving by a
  formula (no simulation): each one wanders around its own home spot on slow,
  different curves, so the garden never looks like it repeats.
*/
import * as THREE from 'three';
import { FLOWERBEDS, GROVE, LAWN } from './layout.ts';
import { rng } from './noise.ts';
import { heightAt } from './terrain.ts';

export interface Life {
  group: THREE.Group;
  /** `day` 0–1 (how much daylight), `night` 0–1 (how dark), `rain` 0–1 (everything hides). */
  update(time: number, day: number, night: number, rain: number): void;
}

function homes(count: number, pick: (r: () => number) => [number, number], seed: number): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const [x, z] = pick(r);
    out.set([x, heightAt(x, z), z, r()], i * 4);
  }
  return out;
}

export function createLife(): Life {
  const group = new THREE.Group();
  group.name = 'Life';

  // --- Fireflies: soft warm-green points that pulse, low over the grass and among the grove's trees.
  const fireflyCount = 260;
  const fireflyHomes = homes(
    fireflyCount,
    r => {
      if (r() < 0.45) return [GROVE.x + (r() - 0.5) * GROVE.radius * 2, GROVE.z + (r() - 0.5) * GROVE.radius * 2];
      const a = r() * Math.PI * 2;
      const d = 1.1 + r() * 0.9;
      return [LAWN.x + Math.cos(a) * LAWN.rx * d, LAWN.z + Math.sin(a) * LAWN.rz * d];
    },
    71,
  );
  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fireflyCount * 3), 3));
  fireflyGeometry.setAttribute('aHome', new THREE.BufferAttribute(fireflyHomes, 4));
  fireflyGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const fireflyUniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
  const fireflies = new THREE.Points(
    fireflyGeometry,
    new THREE.ShaderMaterial({
      uniforms: fireflyUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec4 aHome;
        uniform float uTime;
        uniform float uNight;
        varying float vGlow;
        void main() {
          float s = aHome.w * 100.0;
          float t = uTime * (0.25 + aHome.w * 0.2);
          vec3 p = aHome.xyz + vec3(
            sin(t + s) * 1.6 + sin(t * 2.3 + s * 1.7) * 0.5,
            0.35 + 0.9 * (0.5 + 0.5 * sin(t * 0.7 + s * 2.1)),
            cos(t * 0.9 + s * 1.3) * 1.6 + sin(t * 1.9 + s) * 0.5);
          // A slow, uneven blink: on for a moment, then resting.
          float blink = pow(max(0.0, sin(uTime * (0.9 + aHome.w) + s * 3.0)), 6.0);
          vGlow = blink * uNight;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(9.0, (3.0 + 5.0 * blink) * (14.0 / max(1.0, -mv.z)));
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vGlow;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vec3(0.75, 1.0, 0.35) * core * core * vGlow * 2.2, 1.0);
        }
      `,
    }),
  );
  fireflies.name = 'Fireflies';
  fireflies.frustumCulled = false;
  group.add(fireflies);

  // --- Butterflies: two wings that flap, fluttering between flowers on wandering paths.
  const butterflyCount = 36;
  const butterflyHomes = homes(
    butterflyCount,
    r => {
      if (r() < 0.6 && FLOWERBEDS.length) {
        const bed = FLOWERBEDS[Math.floor(r() * FLOWERBEDS.length)]!;
        return [bed.x + (r() - 0.5) * 4, bed.z + (r() - 0.5) * 4];
      }
      const a = r() * Math.PI * 2;
      const d = 1.15 + r() * 0.6;
      return [LAWN.x + Math.cos(a) * LAWN.rx * d, LAWN.z + Math.sin(a) * LAWN.rz * d];
    },
    93,
  );
  const wing = new THREE.PlaneGeometry(0.05, 0.04);
  wing.translate(0.025, 0, 0);
  const wings = new THREE.InstancedBufferGeometry();
  wings.index = wing.index;
  wings.setAttribute('position', wing.getAttribute('position'));
  wings.setAttribute('uv', wing.getAttribute('uv'));
  const perWing = new Float32Array(butterflyCount * 2 * 4);
  const side = new Float32Array(butterflyCount * 2);
  for (let i = 0; i < butterflyCount; i++) {
    for (let k = 0; k < 2; k++) {
      perWing.set(butterflyHomes.subarray(i * 4, i * 4 + 4), (i * 2 + k) * 4);
      side[i * 2 + k] = k === 0 ? 1 : -1;
    }
  }
  wings.setAttribute('aHome', new THREE.InstancedBufferAttribute(perWing, 4));
  wings.setAttribute('aSide', new THREE.InstancedBufferAttribute(side, 1));
  wings.instanceCount = butterflyCount * 2;
  wings.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const butterflyUniforms = { uTime: { value: 0 }, uDay: { value: 1 } };
  const butterflyMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 });
  butterflyMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, butterflyUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aHome;
        attribute float aSide;
        uniform float uTime;
        uniform float uDay;
        varying float vKind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `float s = aHome.w * 100.0;
        float t = uTime * (0.35 + aHome.w * 0.25);
        vec3 centre = aHome.xyz + vec3(sin(t + s) * 2.2 + sin(t * 2.7 + s) * 0.6, 0.45 + 0.35 * sin(t * 1.3 + s * 1.9) + 0.08 * sin(uTime * 9.0 + s), cos(t * 0.8 + s * 1.4) * 2.2);
        // Heading along the path, so the butterfly flies forwards.
        vec3 ahead = vec3(cos(t + s) * 2.2 + cos(t * 2.7 + s) * 1.6, 0.0, -sin(t * 0.8 + s * 1.4) * 1.76);
        float yaw = atan(ahead.x, ahead.z);
        float flap = sin(uTime * (16.0 + aHome.w * 6.0) + s) * 1.1;
        vec3 transformed = position;
        // Wing hinged at the body: fold up and down around the forward axis.
        transformed.x *= aSide;
        float angle = flap * aSide;
        transformed = vec3(transformed.x * cos(angle), abs(transformed.x) * sin(flap) , transformed.y);
        float cy = cos(yaw), sy = sin(yaw);
        transformed = vec3(transformed.x * cy + transformed.z * sy, transformed.y, -transformed.x * sy + transformed.z * cy);
        transformed = transformed * uDay + centre;
        vKind = fract(aHome.w * 7.0);`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKind;')
      .replace(
        '#include <map_fragment>',
        `// Cabbage whites, brimstones and a few peacocks: the butterflies of a Polish garden in August.
        vec3 wingColour = vKind < 0.5 ? vec3(0.85, 0.85, 0.8) : vKind < 0.8 ? vec3(0.9, 0.82, 0.3) : vec3(0.55, 0.12, 0.08);
        diffuseColor.rgb = wingColour;`,
      );
  };
  const butterflies = new THREE.Mesh(wings, butterflyMaterial);
  butterflies.name = 'Butterflies';
  butterflies.frustumCulled = false;
  group.add(butterflies);

  return {
    group,
    update(time, day, night, rain) {
      fireflyUniforms.uTime.value = time;
      fireflyUniforms.uNight.value = night * (1 - rain);
      fireflies.visible = fireflyUniforms.uNight.value > 0.01;
      butterflyUniforms.uTime.value = time;
      // Butterflies rest (vanish by folding to nothing) at night and in the rain.
      butterflyUniforms.uDay.value = day * (1 - rain);
      butterflies.visible = butterflyUniforms.uDay.value > 0.01;
    },
  };
}
