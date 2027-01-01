/*
  The player: moves their character with the keyboard and looks with the mouse.

  - W A S D or arrows walk, relative to where the camera looks; Shift runs,
    Ctrl (or Caps Lock) strolls slowly.
  - Third person by default: the camera floats behind and a little beside the
    character (over the shoulder), wheel zooms. V switches to first person,
    seen from the character's eyes.
  - The character speeds up and slows down like a person, not instantly, and
    turns towards where it walks over a fraction of a second.
  - Trees, lampposts and the pond block the way (simple circles and the pond's
    shape); the camera never dips below the ground.
*/
import * as THREE from 'three';
import type { Avatar } from '../avatar/avatar.ts';
import { TERRAIN_SIZE } from '../world/layout.ts';
import { heightAt } from '../world/terrain.ts';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface Player {
  update(dt: number): void;
  /** Puts the character somewhere, facing `yaw` (0 = +z), the camera behind it. */
  place(x: number, z: number, yaw: number, cameraInFront?: boolean): void;
  /** Camera distance in third person, metres. */
  setDistance(metres: number): void;
  setAvatar(avatar: Avatar): void;
  /** Keys and mouse do nothing while a menu is open. */
  setEnabled(enabled: boolean): void;
  /** The camera glides round to face the character (for choosing a character), and back. */
  setPortrait(on: boolean): void;
  readonly firstPerson: boolean;
  dispose(): void;
}

const WALK = 1.35;
const STROLL = 0.8;
const RUN = 3.1;
/** Camera target: roughly the shoulders, a bit to the right of the character. */
const SHOULDER = new THREE.Vector3(0.38, 1.52, 0);

export function createPlayer(
  camera: THREE.PerspectiveCamera,
  element: HTMLElement,
  avatar: Avatar,
  colliders: Collider[],
  blocked: (x: number, z: number) => boolean,
): Player {
  let current = avatar;
  let yaw = 0; // camera yaw; 0 looks towards -z
  let pitch = -0.18;
  let distance = 3.1;
  let firstPerson = false;
  let facing = 0; // character yaw; 0 faces +z
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const keys = new Set<string>();
  let dragging = false;
  let capsLock = false;
  let enabled = true;
  let portrait = false;
  let portraitT = 0;

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'];
  const keydown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || !enabled) return;
    capsLock = e.getModifierState?.('CapsLock') ?? false;
    if (MOVE_KEYS.includes(e.code)) {
      keys.add(e.code);
      e.preventDefault();
    } else if (e.code === 'KeyV' && !e.repeat) {
      firstPerson = !firstPerson;
      current.setHeadVisible(!firstPerson);
    }
  };
  const keyup = (e: KeyboardEvent) => {
    capsLock = e.getModifierState?.('CapsLock') ?? false;
    keys.delete(e.code);
  };
  const blur = () => keys.clear();
  const look = (dx: number, dy: number) => {
    yaw -= dx * 0.0024;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0022, firstPerson ? -1.35 : -1.1, firstPerson ? 1.3 : 0.55);
  };
  const pointerdown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    dragging = true;
    element.setPointerCapture(e.pointerId);
  };
  const pointerup = (e: PointerEvent) => {
    dragging = false;
    if (element.hasPointerCapture(e.pointerId)) element.releasePointerCapture(e.pointerId);
  };
  const pointermove = (e: PointerEvent) => {
    if (!enabled) return;
    if (dragging || document.pointerLockElement === element) look(e.movementX, e.movementY);
  };
  const wheel = (e: WheelEvent) => {
    if (firstPerson || !enabled) return;
    distance = THREE.MathUtils.clamp(distance * Math.exp(e.deltaY * 0.001), 1.2, 7);
    e.preventDefault();
  };
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  element.addEventListener('pointerdown', pointerdown);
  element.addEventListener('pointerup', pointerup);
  element.addEventListener('pointermove', pointermove);
  element.addEventListener('wheel', wheel, { passive: false });

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const wish = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const target = new THREE.Vector3();
  const smoothTarget = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const portraitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const portraitQuat = new THREE.Quaternion();
  const portraitPos = new THREE.Vector3();
  const limit = TERRAIN_SIZE / 2 - 60;

  const collide = (p: THREE.Vector3) => {
    const radius = 0.3;
    for (const c of colliders) {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x = c.x + (dx / d) * min;
        p.z = c.z + (dz / d) * min;
      }
    }
    p.x = THREE.MathUtils.clamp(p.x, -limit, limit);
    p.z = THREE.MathUtils.clamp(p.z, -limit, limit);
  };

  const placeCamera = (dt: number) => {
    euler.set(pitch, yaw, 0);
    camera.quaternion.setFromEuler(euler);
    if (firstPerson && portraitT <= 0.001) {
      current.head.getWorldPosition(eye);
      // Slightly in front of the head bone, at eye level.
      eye.x += Math.sin(facing) * 0.09;
      eye.z += Math.cos(facing) * 0.09;
      eye.y += 0.07;
      camera.position.copy(eye);
      return;
    }
    // Over the shoulder: the target follows the character softly, so steps do not shake the view.
    target.set(SHOULDER.x, SHOULDER.y, SHOULDER.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw).add(position);
    if (dt <= 0) smoothTarget.copy(target);
    else smoothTarget.lerp(target, 1 - Math.exp(-dt * 12));
    offset.set(0, 0, distance).applyQuaternion(camera.quaternion);
    camera.position.copy(smoothTarget).add(offset);
    if (portraitT > 0.001) {
      // In front of the character, a little to its side, so it stands left of the menu.
      const e = portraitT * portraitT * (3 - 2 * portraitT);
      portraitEuler.set(-0.06, facing, 0);
      portraitQuat.setFromEuler(portraitEuler);
      portraitPos.set(0.62, 1.05, 0).applyQuaternion(portraitQuat).add(position);
      portraitPos.add(offset.set(0, 0, 2.7).applyQuaternion(portraitQuat));
      camera.position.lerp(portraitPos, e);
      camera.quaternion.slerp(portraitQuat, e);
    }
    const ground = heightAt(camera.position.x, camera.position.z) + 0.35;
    if (camera.position.y < ground) camera.position.y = ground;
  };

  const player: Player = {
    get firstPerson() {
      return firstPerson;
    },
    update(dt) {
      portraitT = THREE.MathUtils.clamp(portraitT + (portrait ? dt : -dt) / 0.7, 0, 1);
      if (!enabled) keys.clear();
      forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      wish.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) wish.add(forward);
      if (keys.has('KeyS') || keys.has('ArrowDown')) wish.sub(forward);
      if (keys.has('KeyD') || keys.has('ArrowRight')) wish.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) wish.sub(right);
      const slow = keys.has('ControlLeft') || keys.has('ControlRight') || capsLock;
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const top = fast ? RUN : slow ? STROLL : WALK;
      if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(top);
      // People take about half a second to get going and a bit less to stop.
      const rate = wish.lengthSq() > velocity.lengthSq() ? 4.5 : 6;
      velocity.lerp(wish, 1 - Math.exp(-dt * rate));
      if (velocity.lengthSq() < 1e-5) velocity.set(0, 0, 0);

      const next = position.clone().addScaledVector(velocity, dt);
      collide(next);
      if (blocked(next.x, next.z)) {
        // Slide along the water's edge instead of stopping dead.
        const alongX = new THREE.Vector3(next.x, 0, position.z);
        const alongZ = new THREE.Vector3(position.x, 0, next.z);
        if (!blocked(alongX.x, alongX.z)) next.copy(alongX);
        else if (!blocked(alongZ.x, alongZ.z)) next.copy(alongZ);
        else next.copy(position);
      }
      const moved = Math.hypot(next.x - position.x, next.z - position.z);
      position.set(next.x, 0, next.z);

      // Turn towards the way of walking; in first person the body follows the view.
      const speed = dt > 0 ? moved / dt : 0;
      let want = facing;
      if (firstPerson) want = yaw + Math.PI;
      else if (speed > 0.05) want = Math.atan2(velocity.x, velocity.z);
      let delta = ((want - facing + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      const turn = (firstPerson ? 10 : 7) * dt;
      delta = THREE.MathUtils.clamp(delta, -turn * Math.max(1, Math.abs(delta)), turn * Math.max(1, Math.abs(delta)));
      facing += delta;

      current.root.position.set(position.x, heightAt(position.x, position.z), position.z);
      current.root.rotation.y = facing;
      current.root.updateMatrixWorld(true);
      current.setSpeed(speed);
      current.update(dt);
      current.root.updateMatrixWorld(true);
      placeCamera(dt);
    },
    place(x, z, newFacing, cameraInFront = false) {
      position.set(x, 0, z);
      velocity.set(0, 0, 0);
      facing = newFacing;
      yaw = cameraInFront ? newFacing : newFacing + Math.PI;
      if (cameraInFront) pitch = -0.08;
      current.root.position.set(x, heightAt(x, z), z);
      current.root.rotation.y = facing;
      current.update(0);
      current.root.updateMatrixWorld(true);
      placeCamera(0);
    },
    setEnabled(on) {
      enabled = on;
      if (!on) {
        keys.clear();
        dragging = false;
      }
    },
    setPortrait(on) {
      portrait = on;
      // The face must be there to be seen.
      current.setHeadVisible(on || !firstPerson);
    },
    setDistance(metres) {
      distance = THREE.MathUtils.clamp(metres, 0.8, 7);
      placeCamera(0);
    },
    setAvatar(next) {
      current = next;
      current.setHeadVisible(!firstPerson);
    },
    dispose() {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      element.removeEventListener('pointerdown', pointerdown);
      element.removeEventListener('pointerup', pointerup);
      element.removeEventListener('pointermove', pointermove);
      element.removeEventListener('wheel', wheel);
    },
  };
  return player;
}
