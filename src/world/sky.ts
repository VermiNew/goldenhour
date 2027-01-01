/*
  The sky: a large photographed sky for the background, a small HDR copy of it
  for image-based lighting, and the sun's direction found in that HDR.

  The sky is turned so that the sun stands where the garden was laid out for it
  (SUN_AZIMUTH_TARGET, north-west above the hill), whatever the photo's own
  orientation.
*/
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { SUN_AZIMUTH_TARGET } from './layout.ts';

export interface Sky {
  dome: THREE.Mesh;
  environment: THREE.Texture;
  /** Unit vector from the ground towards the sun that lights the scene (raised a little for softer shadows). */
  sunDirection: THREE.Vector3;
  /** Unit vector towards the sun as it appears in the sky photo: where light shafts come from. */
  skySunDirection: THREE.Vector3;
  /** Average colour of the horizon, for the haze. */
  horizonColor: THREE.Color;
  /** Call every frame with the camera position, so the sky stays infinitely far away. */
  follow(camera: THREE.Camera): void;
}

const SKY_ID = 'kloppenheim_06_puresky';
/** Must match "exposure" for this sky in tools/assets/manifest.json: the packing multiplied by it. */
const SKY_PACK_EXPOSURE = 0.85;
/** The sun is hidden in low clouds in this photo; lighting uses a slightly higher sun for longer, softer shadows. */
const MIN_SUN_ELEVATION = THREE.MathUtils.degToRad(11);

interface FloatHdr {
  data: Float32Array;
  width: number;
  height: number;
}

async function loadHdr(url: string): Promise<FloatHdr> {
  const loader = new HDRLoader();
  loader.setDataType(THREE.FloatType);
  const buffer = await (await fetch(url)).arrayBuffer();
  const parsed = loader.parse(buffer) as unknown as FloatHdr;
  return { data: parsed.data, width: parsed.width, height: parsed.height };
}

/** Direction (azimuth like Math.atan2(z, x), elevation) of the brightest part of the upper half. */
function findSun(hdr: FloatHdr): { azimuth: number; elevation: number } {
  const { data, width, height } = hdr;
  let max = 0;
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const l = 0.2126 * data[k]! + 0.7152 * data[k + 1]! + 0.0722 * data[k + 2]!;
      if (l > max) max = l;
    }
  }
  // Centre of everything within 80% of the brightest pixel, averaged as directions.
  let sx = 0;
  let sz = 0;
  let sy = 0;
  let count = 0;
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const l = 0.2126 * data[k]! + 0.7152 * data[k + 1]! + 0.0722 * data[k + 2]!;
      if (l < max * 0.8) continue;
      // Row 0 of the image is the top of the sky.
      const u = (x + 0.5) / width;
      const v = 1 - (y + 0.5) / height;
      const phi = (u - 0.5) * Math.PI * 2;
      sx += Math.cos(phi);
      sz += Math.sin(phi);
      sy += (v - 0.5) * Math.PI;
      count++;
    }
  }
  return { azimuth: Math.atan2(sz, sx), elevation: count ? sy / count : 0.2 };
}

/** Rolls the image around its vertical axis so a direction at sky azimuth `az + delta` lands at world azimuth `az`. */
function rollHdr(hdr: FloatHdr, delta: number): FloatHdr {
  const { data, width, height } = hdr;
  const shift = Math.round((delta / (Math.PI * 2)) * width);
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + ((((x + shift) % width) + width) % width)) * 4;
      const dst = (y * width + x) * 4;
      out[dst] = data[src]!;
      out[dst + 1] = data[src + 1]!;
      out[dst + 2] = data[src + 2]!;
      out[dst + 3] = 1;
    }
  }
  return { data: out, width, height };
}

function horizonAverage(hdr: FloatHdr): THREE.Color {
  const { data, width, height } = hdr;
  const y = Math.floor(height * 0.47);
  const c = new THREE.Color(0, 0, 0);
  for (let x = 0; x < width; x++) {
    const k = (y * width + x) * 4;
    c.r += data[k]!;
    c.g += data[k + 1]!;
    c.b += data[k + 2]!;
  }
  return c.multiplyScalar(1 / width);
}

export async function createSky(renderer: THREE.WebGLRenderer): Promise<Sky> {
  const [envHdr, skyTexture] = await Promise.all([
    loadHdr(`/assets/sky/${SKY_ID}-env.hdr`),
    new THREE.TextureLoader().loadAsync(`/assets/sky/${SKY_ID}-sky.jpg`),
  ]);

  const sun = findSun(envHdr);
  const delta = sun.azimuth - SUN_AZIMUTH_TARGET;
  const rolled = rollHdr(envHdr, delta);

  // Half floats filter linearly on every WebGL2 card; full floats need an extension.
  const half = new Uint16Array(rolled.data.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(rolled.data[i]!, 65000));
  const envTexture = new THREE.DataTexture(half, rolled.width, rolled.height, THREE.RGBAFormat, THREE.HalfFloatType);
  envTexture.mapping = THREE.EquirectangularReflectionMapping;
  envTexture.colorSpace = THREE.LinearSRGBColorSpace;
  envTexture.minFilter = THREE.LinearFilter;
  envTexture.magFilter = THREE.LinearFilter;
  envTexture.flipY = true;
  envTexture.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(envTexture).texture;
  envTexture.dispose();
  pmrem.dispose();

  const elevation = Math.max(sun.elevation, MIN_SUN_ELEVATION);
  const sunDirection = new THREE.Vector3(
    Math.cos(SUN_AZIMUTH_TARGET) * Math.cos(elevation),
    Math.sin(elevation),
    Math.sin(SUN_AZIMUTH_TARGET) * Math.cos(elevation),
  ).normalize();

  const skyElevation = THREE.MathUtils.clamp(sun.elevation, THREE.MathUtils.degToRad(2), THREE.MathUtils.degToRad(30));
  const skySunDirection = new THREE.Vector3(
    Math.cos(SUN_AZIMUTH_TARGET) * Math.cos(skyElevation),
    Math.sin(skyElevation),
    Math.sin(SUN_AZIMUTH_TARGET) * Math.cos(skyElevation),
  ).normalize();

  skyTexture.colorSpace = THREE.NoColorSpace;
  skyTexture.minFilter = THREE.LinearFilter;
  skyTexture.magFilter = THREE.LinearFilter;
  skyTexture.generateMipmaps = false;
  skyTexture.wrapS = THREE.RepeatWrapping;

  const material = new THREE.ShaderMaterial({
    name: 'Sky',
    uniforms: {
      uSky: { value: skyTexture },
      uDelta: { value: delta },
      uIntensity: { value: 1 / SKY_PACK_EXPOSURE },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSky;
      uniform float uDelta;
      uniform float uIntensity;
      varying vec3 vDir;
      vec3 srgbToLinear(vec3 c) {
        return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
      }
      void main() {
        vec3 d = normalize(vDir);
        float u = (atan(d.z, d.x) + uDelta) / 6.28318530718 + 0.5;
        float v = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359 + 0.5;
        vec3 packed = srgbToLinear(texture2D(uSky, vec2(u, v)).rgb);
        packed = min(packed, vec3(0.996));
        gl_FragColor = vec4(packed / (1.0 - packed) * uIntensity, 1.0);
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

  const horizonColor = horizonAverage(rolled);

  return {
    dome,
    environment,
    sunDirection,
    skySunDirection,
    horizonColor,
    follow(camera) {
      dome.position.copy(camera.position);
      const far = (camera as THREE.PerspectiveCamera).far ?? 1000;
      dome.scale.setScalar(far * 0.9);
    },
  };
}
