/*
  Dust and pollen drifting in the air around the visitor. Invisible most of the
  time; when the visitor looks towards the low sun, the specks light up like
  they do in real backlight. A few hundred points in a box that travels with
  the camera (each speck keeps its place in the world, like the grass).
*/
import * as THREE from 'three';
import { rng } from './noise.ts';

export interface Dust {
  points: THREE.Points;
  /** How many specks to draw (up to the number it was made with); 0 hides them. */
  setCount(count: number): void;
  update(time: number, camera: THREE.Camera): void;
}

const BOX = new THREE.Vector3(26, 7, 26);

export function createDust(count: number, sunDirection: THREE.Vector3, sunColor: THREE.Color): Dust {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const r = rng(5);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = r() * BOX.x;
    positions[i * 3 + 1] = r() * BOX.y;
    positions[i * 3 + 2] = r() * BOX.z;
    seeds[i] = r();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

  const uniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uBox: { value: BOX },
    // Shared with the sky: they change with the time of day.
    uSunDir: { value: sunDirection },
    uSunColor: { value: sunColor },
    uPixelRatio: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform vec3 uCamera;
      uniform vec3 uBox;
      uniform vec3 uSunDir;
      uniform float uPixelRatio;
      varying float vGlow;
      void main() {
        vec3 drift = vec3(sin(uTime * 0.13 + aSeed * 40.0), sin(uTime * 0.09 + aSeed * 17.0) * 0.6, cos(uTime * 0.11 + aSeed * 29.0)) * 0.8;
        drift.x += uTime * 0.12;
        vec3 p = position + drift;
        // Keep every speck in the box centred on the camera.
        vec3 origin = uCamera - uBox * vec3(0.5, 0.25, 0.5);
        p = origin + mod(p - origin, uBox);
        vec3 toSpeck = p - uCamera;
        float dist = length(toSpeck);
        float phase = pow(max(dot(normalize(toSpeck), normalize(uSunDir)), 0.0), 6.0);
        float twinkle = 0.6 + 0.4 * sin(uTime * (1.0 + aSeed * 2.0) + aSeed * 60.0);
        vGlow = phase * twinkle * smoothstep(0.6, 2.0, dist) * (1.0 - smoothstep(9.0, 13.0, dist));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.4 + aSeed * 1.8) * uPixelRatio * (8.0 / max(1.0, -mv.z));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunColor;
      varying float vGlow;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float soft = smoothstep(0.5, 0.0, length(c));
        gl_FragColor = vec4(uSunColor * vGlow * soft, 1.0);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'Dust';
  points.frustumCulled = false;
  points.renderOrder = 10;

  return {
    points,
    setCount(n) {
      geometry.setDrawRange(0, Math.max(0, Math.min(count, Math.round(n))));
    },
    update(time, camera) {
      uniforms.uTime.value = time;
      uniforms.uCamera.value.copy(camera.position);
    },
  };
}
