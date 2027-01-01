/*
  Everything placed in the garden from a model file: benches, lanterns, stones,
  plants. Each model loads once; every mesh inside it becomes one instanced mesh
  holding all of its placements, so a flowerbed of sixty plants costs a handful
  of draw calls, not hundreds.

  Each model comes in two versions (see tools/assets/build.mjs): the full one for
  up close and a light one for farther away. A few times a second every placement
  is sorted into one or the other by its distance from the camera; small plants
  far away are not drawn at all (the grass and the fog hide them anyway).
*/
import * as THREE from 'three';
import { LAMP_COLOR, LAMP_INTENSITY, LAMP_RANGE, bakeLampPools, setLampNight } from './lamplight.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Placement } from './layout.ts';
import { heightAt, normalAt } from './terrain.ts';

export interface Props {
  group: THREE.Group;
  /** Small plants: left out of the pond's reflection, where nobody would see them. */
  small: THREE.Object3D[];
  /** Re-sorts placements into near, far and hidden; cheap, but only needs to run a few times a second. */
  update(camera: THREE.Camera): void;
  /** Scales every switch distance (graphics presets: less detail on weaker computers). */
  setDetail(scale: number): void;
  /**
    Lamps: 0 off (daylight), 1 fully on. The glass glows, every lamp's pool of light shows on the
    ground (baked), and the few lamps nearest to `near` light characters and benches for real.
  */
  setNight(amount: number, near: THREE.Vector3): void;
  /** Switches the lamp lights on or off without easing (to compile both versions of the shaders at load). */
  forceLamps(on: boolean): void;
}

/**
  Lamps with a real light at once: the nearest ones, for characters, benches and trees. The pool
  of light on the ground comes from every lamp, baked (lamplight.ts).
*/
const LAMP_LIGHTS = 3;
/** The real lights fade out between these distances (m) from the player, so a swap never shows. */
const LAMP_FADE: [number, number] = [9, 17];

/** Distance (m) up to which the full model is used, and beyond which small plants are not drawn. */
const NEAR_DISTANCE = 26;
const SMALL_NEAR_DISTANCE = 16;
const SMALL_CULL_DISTANCE = 55;

/** Models that should stand upright even on a slope (furniture, lanterns); the rest lean with the ground. */
const UPRIGHT = new Set(['modular_street_seating', 'wooden_picnic_table', 'outdoor_table_chair_set_01', 'street_lamp_01', 'planter_box_01', 'potted_plant_01', 'concrete_cat_statue', 'watering_can_metal_01', 'stone_fire_pit']);
/** Small plants do not need to cast shadows: it saves a lot of shadow-map work and looks the same. */
const LANTERN_GLOW = new THREE.Color().setRGB(1.0, 0.62, 0.3, THREE.SRGBColorSpace);
/**
  Some model files are kits with several pieces laid side by side. This picks the
  pieces that make up the object we want and moves it to the origin: the bench
  kit becomes one two-seat bench with a backrest (without the stool and the loose
  frame connectors floating next to it).
*/
const KIT_PARTS: Record<string, { keep: RegExp; offset: THREE.Vector3 }> = {
  modular_street_seating: {
    keep: /^(crossbar|legs_double|legs_single|suspended_support_01|back_support_[lr]|arm_rest_0[12]|seat|seat_back)$/,
    offset: new THREE.Vector3(1.16, 0, 0),
  },
};
const NO_SHADOW = new Set(['periwinkle_plant', 'dandelion_01', 'shrub_sorrel_01', 'fern_02']);

export async function createProps(placements: Placement[], onModelLoaded?: () => void): Promise<Props> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const byModel = new Map<string, Placement[]>();
  for (const p of placements) {
    const list = byModel.get(p.model) ?? [];
    list.push(p);
    byModel.set(p.model, list);
  }

  const group = new THREE.Group();
  group.name = 'Props';
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  const tilt = new THREE.Quaternion();
  const yawQ = new THREE.Quaternion();
  const instanceMatrix = new THREE.Matrix4();

  interface ModelSet {
    small: boolean;
    positions: THREE.Vector3[];
    matrices: THREE.Matrix4[];
    near: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[];
    far: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[];
  }
  const sets: ModelSet[] = [];
  const smallProps: THREE.Object3D[] = [];
  const glass: THREE.MeshStandardMaterial[] = [];

  const prepareMaterial = (material: THREE.MeshStandardMaterial) => {
    if (/glass/i.test(material.name)) {
      // Lamp glass: dark by day, glowing from dusk (setNight).
      material.transparent = true;
      material.depthWrite = false;
      material.emissive = LANTERN_GLOW;
      material.emissiveIntensity = 0.9;
      glass.push(material);
    } else if (material.alphaTest > 0 || material.transparent) {
      // Foliage cards: cut out cleanly instead of blending, so they sort and shadow correctly.
      material.transparent = false;
      material.alphaTest = Math.max(material.alphaTest, 0.45);
      material.side = THREE.DoubleSide;
    }
  };

  const instancesOf = (scene: THREE.Object3D, model: string, level: string, count: number, small: boolean) => {
    scene.updateMatrixWorld(true);
    const kit = KIT_PARTS[model];
    const shift = new THREE.Matrix4().makeTranslation(kit?.offset ?? new THREE.Vector3());
    const out: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[] = [];
    scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Kit pieces are named by their node; a mesh split into several materials is named node_1, node_2…
      const nodeName = (mesh.parent && mesh.parent !== scene && !mesh.parent.name.startsWith('Scene') ? mesh.parent.name : mesh.name).replace(/_\d+$/, '');
      if (kit && !kit.keep.test(mesh.name) && !kit.keep.test(nodeName)) return;
      prepareMaterial(mesh.material as THREE.MeshStandardMaterial);
      const instanced = new THREE.InstancedMesh(mesh.geometry, mesh.material, count);
      instanced.name = `${model}/${level}/${mesh.name}`;
      instanced.count = 0;
      instanced.castShadow = !small;
      instanced.receiveShadow = true;
      group.add(instanced);
      if (small) smallProps.push(instanced);
      out.push({ mesh: instanced, local: shift.clone().multiply(mesh.matrixWorld) });
    });
    return out;
  };

  await Promise.all(
    [...byModel.entries()].map(async ([model, list]) => {
      const [nearGltf, farGltf] = await Promise.all([
        loader.loadAsync(`/assets/models/${model}.glb`),
        loader.loadAsync(`/assets/models/${model}.far.glb`),
      ]);
      const upright = UPRIGHT.has(model);
      const small = NO_SHADOW.has(model);
      const positions: THREE.Vector3[] = [];
      const matrices = list.map(p => {
        yawQ.setFromAxisAngle(up, p.yaw);
        if (upright) {
          tilt.identity();
        } else {
          normalAt(p.x, p.z, normal);
          tilt.setFromUnitVectors(up, normal.lerp(up, 0.4).normalize());
        }
        const q = tilt.clone().multiply(yawQ);
        // Sink a little so nothing hovers where the ground dips between samples.
        const y = heightAt(p.x, p.z) - (upright ? 0.01 : 0.04);
        const position = new THREE.Vector3(p.x, y, p.z);
        positions.push(position);
        return new THREE.Matrix4().compose(position, q, new THREE.Vector3(p.scale, p.scale, p.scale));
      });
      sets.push({
        small,
        positions,
        matrices,
        near: instancesOf(nearGltf.scene, model, 'near', list.length, small),
        far: instancesOf(farGltf.scene, model, 'far', list.length, small),
      });
      onModelLoaded?.();
    }),
  );

  let detail = 1;
  const lastCamera = new THREE.Vector3(Infinity, 0, 0);
  const place = (parts: ModelSet['near'], slot: number, matrix: THREE.Matrix4) => {
    for (const part of parts) {
      instanceMatrix.multiplyMatrices(matrix, part.local);
      part.mesh.setMatrixAt(slot, instanceMatrix);
    }
  };
  const sortAll = (cameraPosition: THREE.Vector3) => {
    for (const set of sets) {
      const nearLimit = (set.small ? SMALL_NEAR_DISTANCE : NEAR_DISTANCE) * detail;
      const cullLimit = set.small ? SMALL_CULL_DISTANCE * Math.max(0.8, detail) : Infinity;
      let nNear = 0;
      let nFar = 0;
      set.positions.forEach((position, i) => {
        const d = position.distanceTo(cameraPosition);
        if (d < nearLimit) place(set.near, nNear++, set.matrices[i]!);
        else if (d < cullLimit) place(set.far, nFar++, set.matrices[i]!);
      });
      for (const [parts, n] of [[set.near, nNear], [set.far, nFar]] as const) {
        for (const { mesh } of parts) {
          mesh.count = n;
          mesh.visible = n > 0;
          if (n > 0) {
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
          }
        }
      }
    }
    lastCamera.copy(cameraPosition);
  };

  // Lamp heads: the glass lantern sits about 3.45 m up the 3.87 m post.
  const lampHeads = placements
    .filter(p => p.model === 'street_lamp_01')
    .map(p => new THREE.Vector3(p.x, heightAt(p.x, p.z) + 3.45 * p.scale, p.z));
  bakeLampPools(lampHeads.map(h => ({ x: h.x, z: h.z, height: h.y - heightAt(h.x, h.z) })));
  const lampLights = Array.from({ length: Math.min(LAMP_LIGHTS, lampHeads.length) }, () => {
    const light = new THREE.PointLight(LAMP_COLOR, 0, LAMP_RANGE, 2);
    light.name = 'Lamp light';
    group.add(light);
    return light;
  });
  let lampTimer = 0;

  return {
    group,
    small: smallProps,
    forceLamps(on) {
      for (const l of lampLights) l.visible = on;
    },
    setNight(amount, near) {
      for (const m of glass) m.emissiveIntensity = 0.12 + amount * 7;
      setLampNight(amount);
      lampTimer -= 1;
      if (lampTimer <= 0) {
        lampTimer = 20;
        const nearest = [...lampHeads].sort((a, b) => a.distanceToSquared(near) - b.distanceToSquared(near));
        lampLights.forEach((l, i) => l.position.copy(nearest[i]!));
      }
      // By day the lights are off and out of the scene's light count: every lit pixel would
      // otherwise pay for three lamps that give nothing (both shader versions are compiled at load).
      for (const l of lampLights) {
        const dx = l.position.x - near.x;
        const dz = l.position.z - near.z;
        const fade = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz), LAMP_FADE[0], LAMP_FADE[1]);
        l.intensity = amount * LAMP_INTENSITY * fade;
        l.visible = amount > 0.02;
      }
    },
    update(camera) {
      // Walking a metre or two changes nothing visible; re-sort only after moving a bit.
      if (camera.position.distanceToSquared(lastCamera) > 2.25) sortAll(camera.position);
    },
    setDetail(scale) {
      detail = scale;
      sortAll(lastCamera.x === Infinity ? new THREE.Vector3() : lastCamera.clone());
    },
  };
}
