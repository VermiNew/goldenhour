/*
  Rain: thin streaks falling around the visitor. Each drop keeps its own place
  in a box that travels with the camera (like the grass and the dust), falls at
  about 9 m/s with a little wind, and is drawn as a narrow card turned towards
  the camera, lit by the sky. Cheap enough for thousands of drops.
*/
import * as THREE from 'three';
import { rng } from './noise.ts';

export interface Rain {
  mesh: THREE.Mesh;
  /** 0 dry … 1 steady rain. */
  setAmount(amount: number): void;
  /** How many drops to draw (up to the number it was made with). */
  setCount(count: number): void;
  update(time: number, camera: THREE.Camera, skyLight: THREE.Color): void;
}

const BOX = new THREE.Vector3(34, 16, 34);

export function createRain(count: number): Rain {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  const seeds = new Float32Array(count * 4);
  const r = rng(31);
  for (let i = 0; i < count; i++) seeds.set([r() * BOX.x, r() * BOX.y, r() * BOX.z, r()], i * 4);
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

  const uniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uBox: { value: BOX },
    uAmount: { value: 0 },
    uLight: { value: new THREE.Color(0.6, 0.65, 0.7) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uCamera;
      uniform vec3 uBox;
      uniform float uAmount;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vec3 fall = vec3(0.9, -9.0 - aSeed.w * 2.0, 0.35);
        vec3 p = aSeed.xyz + fall * uTime;
        vec3 origin = uCamera - uBox * vec3(0.5, 0.35, 0.5);
        p = origin + mod(p - origin, uBox);
        // Only a share of the drops fall in light rain.
        float on = step(aSeed.w, uAmount);
        vec3 toCam = normalize(vec3(uCamera.x - p.x, 0.0, uCamera.z - p.z));
        vec3 side = normalize(cross(normalize(fall), toCam));
        float len = 0.45 + aSeed.w * 0.3;
        vec3 world = p + side * position.x * 0.012 + normalize(fall) * position.y * len;
        float dist = length(p - uCamera);
        vFade = on * smoothstep(0.6, 2.0, dist) * (1.0 - smoothstep(12.0, 17.0, dist));
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        if (vFade <= 0.0) discard;
        float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float along = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
        gl_FragColor = vec4(uLight, across * along * vFade * 0.32);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  mesh.visible = false;

  return {
    mesh,
    setCount(n) {
      geometry.instanceCount = Math.max(0, Math.min(count, Math.round(n)));
    },
    setAmount(amount) {
      uniforms.uAmount.value = amount;
      mesh.visible = amount > 0.01;
    },
    update(time, camera, skyLight) {
      uniforms.uTime.value = time;
      uniforms.uCamera.value.copy(camera.position);
      // Drops catch the sky's light: bright grey by day, dim blue at night.
      uniforms.uLight.value.copy(skyLight).multiplyScalar(1.15);
    },
  };
}
