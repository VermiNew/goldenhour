/*
  Trees from EZ-Tree (MIT), generated once per kind and cloned for every spot.

  EZ-Tree ships simple Phong materials; here they become physically based ones,
  so the trees take the same sky light as everything else. Leaves get rounded
  normals (pointing out of the crown, which makes the crown read as one soft
  volume instead of thousands of flat cards), our own wind, and light through
  the leaves when the sun is behind them.
*/
import { Tree } from '@dgreenheck/ez-tree';
import * as THREE from 'three';
import { heightAt } from './terrain.ts';
import type { TreeSpot } from './layout.ts';
import { rng } from './noise.ts';

export interface Trees {
  group: THREE.Group;
  update(time: number): void;
}

interface Variant {
  source: THREE.Group;
  /** Height of the generated tree in its own units. */
  height: number;
}

const leafUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
};

function standardBranches(old: THREE.MeshPhongMaterial): THREE.MeshStandardMaterial {
  if (old.map) old.map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    name: 'bark',
    color: old.color.clone().multiplyScalar(0.92),
    map: old.map,
    normalMap: old.normalMap,
    // EZ-Tree sets a roughness map on its Phong material even though Phong does not use it.
    roughnessMap: (old as unknown as { roughnessMap?: THREE.Texture | null }).roughnessMap ?? null,
    aoMap: old.aoMap,
    roughness: 1,
    metalness: 0,
  });
}

function standardLeaves(old: THREE.MeshPhongMaterial, tint: THREE.Color): THREE.MeshStandardMaterial {
  if (old.map) old.map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({
    name: 'leaves',
    map: old.map,
    color: tint,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0,
  });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, leafUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vLeafWorld;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // Sway grows with height in the crown; each tree gets its own phase from its position.
        vec3 treeOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float phase = dot(treeOrigin.xz, vec2(0.13, 0.29));
        float sway = sin(uTime * 0.9 + phase + position.y * 0.02) * 0.6 + sin(uTime * 2.3 + phase * 1.7 + position.x * 0.05) * 0.25;
        float flutter = sin(uTime * 6.0 + position.x * 0.8 + position.z * 0.6) * 0.12;
        float heightFactor = clamp(position.y / 60.0, 0.0, 1.0);
        transformed.x += (sway * 0.8 + flutter) * heightFactor;
        transformed.z += (sway * 0.35 + flutter * 0.7) * heightFactor;
        vLeafWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uSunColor;\nvarying vec3 vLeafWorld;`)
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `#include <aomap_fragment>
        {
          vec3 toEye = normalize(cameraPosition - vLeafWorld);
          float back = pow(max(dot(-toEye, normalize(uSunDir)), 0.0), 4.0);
          totalEmissiveRadiance += uSunColor * diffuseColor.rgb * back * 0.9;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'goldenhour-leaves';
  return material;
}

/** Normals pointing out of the crown's centre, slightly upwards: soft, volumetric leaf shading. */
function crownNormals(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(centre);
    v.set(v.x / size.x, (v.y / size.y) * 0.8 + 0.25, v.z / size.z).normalize();
    normals[i * 3] = v.x;
    normals[i * 3 + 1] = v.y;
    normals[i * 3 + 2] = v.z;
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

const LEAF_TINTS: Record<string, THREE.Color> = {
  Oak: new THREE.Color().setRGB(0.78, 0.86, 0.6, THREE.SRGBColorSpace),
  Ash: new THREE.Color().setRGB(0.86, 0.9, 0.62, THREE.SRGBColorSpace),
  Aspen: new THREE.Color().setRGB(0.62, 0.86, 0.5, THREE.SRGBColorSpace),
  Bush: new THREE.Color().setRGB(0.7, 0.82, 0.56, THREE.SRGBColorSpace),
};

function buildVariant(preset: TreeSpot['preset'], seed: number): Variant {
  const tree = new Tree();
  tree.loadPreset(preset);
  tree.options.seed = seed;
  tree.generate();

  const kind = preset.split(' ')[0] ?? 'Oak';
  const branches = tree.branchesMesh as THREE.Mesh;
  const leaves = tree.leavesMesh as THREE.Mesh;
  const oldBark = branches.material as THREE.MeshPhongMaterial;
  const oldLeaves = leaves.material as THREE.MeshPhongMaterial;
  branches.material = standardBranches(oldBark);
  leaves.material = standardLeaves(oldLeaves, LEAF_TINTS[kind] ?? LEAF_TINTS.Oak!);
  oldBark.dispose();
  oldLeaves.dispose();
  crownNormals(leaves.geometry);

  const group = new THREE.Group();
  group.name = `${preset} #${seed}`;
  for (const mesh of [branches, leaves]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const box = new THREE.Box3().setFromObject(group);
  return { source: group, height: Math.max(1, box.max.y) };
}

export function createTrees(spots: TreeSpot[], sunDirection: THREE.Vector3, sunColor: THREE.Color): Trees {
  leafUniforms.uSunDir.value.copy(sunDirection);
  leafUniforms.uSunColor.value.copy(sunColor);

  // A few variants per kind is plenty: each spot also gets its own size, turn and lean.
  const variants = new Map<string, Variant[]>();
  const variantOf = (spot: TreeSpot): Variant => {
    let list = variants.get(spot.preset);
    if (!list) {
      const count = spot.preset.startsWith('Bush') ? 2 : 3;
      list = Array.from({ length: count }, (_, i) => buildVariant(spot.preset, 1000 + i * 137 + spot.preset.length));
      variants.set(spot.preset, list);
    }
    return list[spot.seed % list.length]!;
  };

  const group = new THREE.Group();
  group.name = 'Trees';
  const r = rng(77);
  for (const spot of spots) {
    const variant = variantOf(spot);
    const tree = variant.source.clone(false);
    for (const child of variant.source.children) tree.add(child.clone());
    const scale = spot.height / variant.height;
    tree.scale.setScalar(scale);
    tree.position.set(spot.x, heightAt(spot.x, spot.z) - 0.08, spot.z);
    tree.rotation.set((r() - 0.5) * 0.05, r() * Math.PI * 2, (r() - 0.5) * 0.05);
    tree.updateMatrixWorld(true);
    tree.matrixAutoUpdate = false;
    for (const child of tree.children) child.matrixAutoUpdate = false;
    group.add(tree);
  }

  return {
    group,
    update(time) {
      leafUniforms.uTime.value = time;
    },
  };
}
