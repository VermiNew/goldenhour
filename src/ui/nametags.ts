/*
  Names above heads. Each tag is a small HTML label (sharp text at any size),
  placed every frame over a point in the world, usually just above a head.
  Tags fade out with distance and hide behind the camera.
*/
import * as THREE from 'three';

export interface NameTags {
  /** `anchor` writes the world point the tag sits on into `out`; false hides the tag this frame. */
  set(id: string, name: string, anchor: (out: THREE.Vector3) => boolean): void;
  remove(id: string): void;
  setVisible(on: boolean): void;
  update(camera: THREE.Camera): void;
}

/** Distances (m) over which a tag fades out. */
const FADE: [number, number] = [16, 28];

export function createNameTags(): NameTags {
  const layer = document.createElement('div');
  layer.className = 'nametags';
  document.body.append(layer);
  const tags = new Map<string, { el: HTMLDivElement; anchor: (out: THREE.Vector3) => boolean }>();
  const point = new THREE.Vector3();
  const view = new THREE.Vector3();
  let visible = true;

  return {
    set(id, name, anchor) {
      let tag = tags.get(id);
      if (!tag) {
        const el = document.createElement('div');
        el.className = 'nametag';
        layer.append(el);
        tag = { el, anchor };
        tags.set(id, tag);
      }
      tag.anchor = anchor;
      tag.el.textContent = name;
      tag.el.hidden = !name;
    },
    remove(id) {
      tags.get(id)?.el.remove();
      tags.delete(id);
    },
    setVisible(on) {
      visible = on;
      layer.hidden = !on;
    },
    update(camera) {
      if (!visible) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const { el, anchor } of tags.values()) {
        if (!el.textContent || !anchor(point)) {
          el.style.opacity = '0';
          continue;
        }
        const distance = point.distanceTo(camera.position);
        view.copy(point).project(camera);
        if (view.z > 1 || Math.abs(view.x) > 1.2 || Math.abs(view.y) > 1.2) {
          el.style.opacity = '0';
          continue;
        }
        const fade = 1 - THREE.MathUtils.smoothstep(distance, FADE[0], FADE[1]);
        el.style.opacity = fade.toFixed(3);
        // Placing a label over a moving point (not an animation of the interface itself).
        el.style.transform = `translate(${((view.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-view.y * 0.5 + 0.5) * h).toFixed(1)}px) translate(-50%, -100%)`;
      }
    },
  };
}
