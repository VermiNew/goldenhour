/*
  The sun: one warm directional light whose shadow covers a square around the
  visitor and moves with them. The square snaps to whole shadow texels, so
  shadows do not shimmer while walking.
*/
import * as THREE from 'three';
import type { GraphicsSettings } from '../settings/graphics.ts';

export interface Sunlight {
  light: THREE.DirectionalLight;
  apply(settings: GraphicsSettings): void;
  /** Where the light comes from (the sun by day, the moon at night); unit vector towards it. */
  setDirection(direction: THREE.Vector3): void;
  update(camera: THREE.Camera): void;
}

/** Late-afternoon sunlight, a little past golden: warm but not orange. */
export const SUN_COLOR = new THREE.Color().setRGB(1.0, 0.7, 0.44, THREE.SRGBColorSpace);
export const SUN_INTENSITY = 4.2;

export function createSunlight(scene: THREE.Scene, direction: THREE.Vector3, settings: GraphicsSettings): Sunlight {
  const light = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  light.name = 'Sun';
  light.castShadow = true;
  scene.add(light);
  scene.add(light.target);

  const dir = direction.clone().normalize();
  const distance = 150;
  let area = settings.shadowArea;

  const ahead = new THREE.Vector3();
  const forward = new THREE.Vector3();
  // A basis that looks along the sun, used to snap the shadow square to texels.
  const lightBasis = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.clone().negate(), new THREE.Vector3(0, 1, 0));
  const lightBasisInv = lightBasis.clone().invert();
  const setDirection = (d: THREE.Vector3) => {
    dir.copy(d).normalize();
    lightBasis.lookAt(new THREE.Vector3(), dir.clone().negate(), new THREE.Vector3(0, 1, 0));
    lightBasisInv.copy(lightBasis).invert();
  };
  const local = new THREE.Vector3();

  const apply = (s: GraphicsSettings) => {
    area = s.shadowArea;
    light.castShadow = s.shadowMapSize > 0;
    if (!light.castShadow) return;
    const shadow = light.shadow;
    shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize);
    shadow.map?.dispose();
    shadow.map = null;
    const cam = shadow.camera;
    cam.left = -area / 2;
    cam.right = area / 2;
    cam.top = area / 2;
    cam.bottom = -area / 2;
    cam.near = 1;
    cam.far = distance * 2;
    cam.updateProjectionMatrix();
    // Bias scaled to texel size: bigger texels need more bias against acne.
    const texel = area / s.shadowMapSize;
    shadow.bias = -0.00015;
    shadow.normalBias = texel * 1.6;
    shadow.radius = s.shadowMapSize >= 4096 ? 3 : 2;
    shadow.blurSamples = 8;
  };
  apply(settings);

  return {
    light,
    apply,
    setDirection,
    update(camera) {
      // Centre the square a little ahead of where the visitor looks.
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      ahead.copy(camera.position).addScaledVector(forward, area * 0.28);
      if (light.castShadow) {
        const texel = area / light.shadow.mapSize.x;
        local.copy(ahead).applyMatrix4(lightBasisInv);
        local.x = Math.round(local.x / texel) * texel;
        local.y = Math.round(local.y / texel) * texel;
        ahead.copy(local).applyMatrix4(lightBasis);
      }
      light.target.position.copy(ahead);
      light.position.copy(ahead).addScaledVector(dir, distance);
      light.target.updateMatrixWorld();
      light.updateMatrixWorld();
    },
  };
}
