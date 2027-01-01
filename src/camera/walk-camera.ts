/*
  A walking camera for exploring the garden before characters exist: eye height
  above the ground, WASD or arrows to walk, the mouse (held) or the pointer lock
  to look around, Shift to walk faster. Movement eases in and out so it does
  not feel like a fly-through.
*/
import * as THREE from 'three';
import { heightAt } from '../world/terrain.ts';
import { TERRAIN_SIZE } from '../world/layout.ts';

export interface WalkCamera {
  update(dt: number): void;
  setPose(x: number, z: number, yaw: number, pitch?: number, eye?: number): void;
  dispose(): void;
}

const EYE_HEIGHT = 1.62;
const WALK_SPEED = 1.6;
const RUN_SPEED = 4.2;

export function createWalkCamera(camera: THREE.PerspectiveCamera, element: HTMLElement): WalkCamera {
  let yaw = 0;
  let pitch = -0.05;
  let eye = EYE_HEIGHT;
  const position = new THREE.Vector3(camera.position.x, 0, camera.position.z);
  const velocity = new THREE.Vector3();
  const keys = new Set<string>();
  let dragging = false;

  const onKey = (e: KeyboardEvent, down: boolean) => {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(k)) {
      if (down) keys.add(k);
      else keys.delete(k);
      e.preventDefault();
    }
  };
  const keydown = (e: KeyboardEvent) => onKey(e, true);
  const keyup = (e: KeyboardEvent) => onKey(e, false);
  const blur = () => keys.clear();

  const look = (dx: number, dy: number) => {
    yaw -= dx * 0.0022;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0022, -1.2, 1.1);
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
    if (dragging || document.pointerLockElement === element) look(e.movementX, e.movementY);
  };

  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  element.addEventListener('pointerdown', pointerdown);
  element.addEventListener('pointerup', pointerup);
  element.addEventListener('pointermove', pointermove);

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const wish = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const limit = TERRAIN_SIZE / 2 - 40;

  const apply = () => {
    const ground = heightAt(position.x, position.z);
    camera.position.set(position.x, ground + eye, position.z);
    euler.set(pitch, yaw, 0);
    camera.quaternion.setFromEuler(euler);
  };

  return {
    update(dt) {
      forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      wish.set(0, 0, 0);
      if (keys.has('KeyW') || keys.has('ArrowUp')) wish.add(forward);
      if (keys.has('KeyS') || keys.has('ArrowDown')) wish.sub(forward);
      if (keys.has('KeyD') || keys.has('ArrowRight')) wish.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) wish.sub(right);
      const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
      if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
      // Ease towards the wished velocity: about a quarter of a second to start or stop.
      velocity.lerp(wish, 1 - Math.exp(-dt * 7));
      position.addScaledVector(velocity, dt);
      position.x = THREE.MathUtils.clamp(position.x, -limit, limit);
      position.z = THREE.MathUtils.clamp(position.z, -limit, limit);
      apply();
    },
    setPose(x, z, newYaw, newPitch = -0.05, newEye = EYE_HEIGHT) {
      position.set(x, 0, z);
      velocity.set(0, 0, 0);
      yaw = newYaw;
      pitch = newPitch;
      eye = newEye;
      apply();
    },
    dispose() {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      element.removeEventListener('pointerdown', pointerdown);
      element.removeEventListener('pointerup', pointerup);
      element.removeEventListener('pointermove', pointermove);
    },
  };
}
