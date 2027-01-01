/*
  The far forest as pictures of trees (impostors), the way games of the
  2010s drew forests on the horizon. At load time each simple tree model is
  photographed once from the side into a small texture atlas; the forest beyond
  the real trees is then thousands of flat cards that always turn to face the
  visitor, lit by the same sun and sky as everything else. Two triangles a tree,
  so the garden can sit in a deep, closed forest and stay light for the GPU.
*/
import * as THREE from 'three';

export interface ImpostorSpot {
  x: number;
  y: number;
  z: number;
  /** Height of the tree in metres. */
  height: number;
  /** Which photographed tree to use. */
  variant: number;
  /** Mirror the picture, so the same tree does not repeat exactly. */
  flip: boolean;
}

const CELL = 256;

/** Photographs each tree into one cell of an atlas; returns the atlas and how much of each cell the tree fills. */
function bake(renderer: THREE.WebGLRenderer, trees: THREE.Object3D[]): { texture: THREE.Texture; grid: number; heightFraction: number[] } {
  const grid = Math.ceil(Math.sqrt(trees.length));
  const target = new THREE.WebGLRenderTarget(CELL * grid, CELL * grid, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  target.texture.anisotropy = 4;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const heightFraction: number[] = [];
  const previous = {
    target: renderer.getRenderTarget(),
    clearColor: renderer.getClearColor(new THREE.Color()),
    clearAlpha: renderer.getClearAlpha(),
    toneMapping: renderer.toneMapping,
    autoClear: renderer.autoClear,
    shadows: renderer.shadowMap.autoUpdate,
  };
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = false;
  renderer.clear();

  const basics: THREE.Material[] = [];
  trees.forEach((tree, i) => {
    // Plain colours only (texture × tint): the real lighting is added when the card is drawn.
    const copy = tree.clone(true);
    copy.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material as THREE.MeshStandardMaterial;
      const basic = new THREE.MeshBasicMaterial({
        map: source.map,
        color: source.color,
        alphaTest: Math.max(0.3, source.alphaTest),
        side: THREE.DoubleSide,
        fog: false,
      });
      basics.push(basic);
      mesh.material = basic;
    });
    const box = new THREE.Box3().setFromObject(copy);
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z, size.y) * 1.02;
    heightFraction.push(size.y / span);
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    camera.left = cx - span / 2;
    camera.right = cx + span / 2;
    camera.bottom = box.min.y;
    camera.top = box.min.y + span;
    camera.position.set(0, 0, cz + 100);
    camera.updateProjectionMatrix();
    scene.add(copy);
    const col = i % grid;
    const row = Math.floor(i / grid);
    target.viewport.set(col * CELL, row * CELL, CELL, CELL);
    target.scissor.set(col * CELL, row * CELL, CELL, CELL);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    scene.remove(copy);
  });
  basics.forEach(m => m.dispose());

  target.scissorTest = false;
  renderer.setRenderTarget(previous.target);
  renderer.setClearColor(previous.clearColor, previous.clearAlpha);
  renderer.toneMapping = previous.toneMapping;
  renderer.autoClear = previous.autoClear;
  renderer.shadowMap.autoUpdate = previous.shadows;
  return { texture: target.texture, grid, heightFraction };
}

export function createImpostorForest(renderer: THREE.WebGLRenderer, trees: THREE.Object3D[], spots: ImpostorSpot[]): THREE.Mesh {
  const { texture, grid, heightFraction } = bake(renderer, trees);

  const quad = new THREE.PlaneGeometry(1, 1);
  quad.translate(0, 0.5, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('normal', quad.getAttribute('normal'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  const offsets = new Float32Array(spots.length * 4);
  const cells = new Float32Array(spots.length * 2);
  spots.forEach((s, i) => {
    offsets.set([s.x, s.y, s.z, s.height / heightFraction[s.variant]!], i * 4);
    cells.set([s.variant, s.flip ? 1 : 0], i * 2);
  });
  geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4));
  geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
  geometry.instanceCount = spots.length;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

  const material = new THREE.MeshStandardMaterial({
    map: texture,
    alphaTest: 0.4,
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uGrid = { value: grid };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec4 aOffset;
        attribute vec2 aCell;
        uniform float uGrid;
        varying float vCrownY;`,
      )
      .replace(
        '#include <uv_vertex>',
        /* glsl */ `#include <uv_vertex>
        {
          vec2 cellUv = vec2(aCell.y > 0.5 ? 1.0 - uv.x : uv.x, uv.y);
          vec2 cell = vec2(mod(aCell.x, uGrid), floor(aCell.x / uGrid));
          vMapUv = (cell + cellUv) / uGrid;
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `vec3 toCamera = cameraPosition - aOffset.xyz;
        toCamera.y = 0.0;
        toCamera = normalize(toCamera);
        // Lit as a rounded crown: facing the visitor, tilted towards the sky.
        vec3 objectNormal = normalize(toCamera + vec3(0.0, 0.55, 0.0));`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCamera));
        vec3 transformed = aOffset.xyz + right * position.x * aOffset.w + vec3(0.0, position.y * aOffset.w, 0.0);
        vCrownY = position.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCrownY;')
      // The inside and bottom of a crown are in its own shade.
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.05, 0.75, vCrownY));');
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Forest impostors';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
