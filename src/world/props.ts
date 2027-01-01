/*
  Everything placed in the garden from a model file: benches, lanterns, stones,
  plants. Each model loads once; every mesh inside it becomes one instanced mesh
  holding all of its placements, so a flowerbed of sixty plants costs a handful
  of draw calls, not hundreds.
*/
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Placement } from './layout.ts';
import { heightAt, normalAt } from './terrain.ts';

export interface Props {
  group: THREE.Group;
}

/** Models that should stand upright even on a slope (furniture, lanterns); the rest lean with the ground. */
const UPRIGHT = new Set(['modular_street_seating', 'wooden_picnic_table', 'outdoor_table_chair_set_01', 'street_lamp_02', 'planter_box_01', 'potted_plant_01', 'concrete_cat_statue', 'watering_can_metal_01', 'stone_fire_pit']);
/** Small plants do not need to cast shadows: it saves a lot of shadow-map work and looks the same. */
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
  const placeMatrix = new THREE.Matrix4();
  const instanceMatrix = new THREE.Matrix4();

  await Promise.all(
    [...byModel.entries()].map(async ([model, list]) => {
      const gltf = await loader.loadAsync(`/assets/models/${model}.glb`);
      gltf.scene.updateMatrixWorld(true);
      const upright = UPRIGHT.has(model);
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
        return new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), q, new THREE.Vector3(p.scale, p.scale, p.scale));
      });

      gltf.scene.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (material.alphaTest > 0 || material.transparent) {
          // Foliage cards: cut out cleanly instead of blending, so they sort and shadow correctly.
          material.transparent = false;
          material.alphaTest = Math.max(material.alphaTest, 0.45);
          material.side = THREE.DoubleSide;
        }
        const instanced = new THREE.InstancedMesh(mesh.geometry, material, matrices.length);
        instanced.name = `${model}/${mesh.name}`;
        matrices.forEach((m, i) => {
          placeMatrix.copy(m);
          instanceMatrix.multiplyMatrices(placeMatrix, mesh.matrixWorld);
          instanced.setMatrixAt(i, instanceMatrix);
        });
        instanced.instanceMatrix.needsUpdate = true;
        instanced.computeBoundingSphere();
        instanced.castShadow = !NO_SHADOW.has(model);
        instanced.receiveShadow = true;
        group.add(instanced);
      });
      onModelLoaded?.();
    }),
  );

  return { group };
}
