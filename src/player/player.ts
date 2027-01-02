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
  - E near a bench: the character walks to the seat, turns and sits down (the
    recording carries it back onto the seat). E or any walking key stands up.
    Q waves; G opens the gestures.
*/
import * as THREE from 'three';
import type { Avatar } from '../avatar/avatar.ts';
import { DEFAULT_CONTROLS, type ControlSettings } from '../settings/preferences.ts';
import { TERRAIN_SIZE, type Seat } from '../world/layout.ts';
import { heightAt } from '../world/terrain.ts';

/**
  Something solid, seen from above: a circle (`r`) or a rectangle (`hx`, `hz`: half its width and
  depth, turned by `yaw` like the object it stands for). `h` is how tall it is: the camera looks over
  anything lower than the line to it (benches, tables, stones), so it only pulls in for trunks and
  bushes. `camera: false` leaves it out for the camera altogether (thin lamp posts: pulling in for
  those put the camera in the character's face).
*/
export interface Collider {
  x: number;
  z: number;
  r?: number;
  hx?: number;
  hz?: number;
  yaw?: number;
  h?: number;
  camera?: boolean;
}

const outward = new THREE.Vector2();
/** Distance from (x, z) to the collider's edge (negative inside), and in `outward` the way out. */
export function colliderDistance(c: Collider, x: number, z: number): number {
  const dx = x - c.x;
  const dz = z - c.z;
  if (c.hx === undefined || c.hz === undefined) {
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) outward.set(dx / d, dz / d);
    else outward.set(1, 0);
    return d - (c.r ?? 0);
  }
  // Into the rectangle's own frame (the inverse of three's turn about y).
  const cos = Math.cos(c.yaw ?? 0);
  const sin = Math.sin(c.yaw ?? 0);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const qx = Math.abs(lx) - c.hx;
  const qz = Math.abs(lz) - c.hz;
  let ox: number;
  let oz: number;
  let d: number;
  if (qx > 0 || qz > 0) {
    // Outside: towards the nearest point of the edge.
    const ex = Math.max(qx, 0);
    const ez = Math.max(qz, 0);
    d = Math.hypot(ex, ez);
    ox = Math.sign(lx) * ex;
    oz = Math.sign(lz) * ez;
  } else {
    // Inside: out through the nearer side.
    d = Math.max(qx, qz);
    ox = qx > qz ? Math.sign(lx) || 1 : 0;
    oz = qx > qz ? 0 : Math.sign(lz) || 1;
  }
  const len = Math.hypot(ox, oz) || 1;
  // Back to the world's frame.
  outward.set((ox * cos + oz * sin) / len, (-ox * sin + oz * cos) / len);
  return d;
}

export interface Player {
  update(dt: number): void;
  /** Puts the character somewhere, facing `yaw` (0 = +z), the camera behind it. */
  place(x: number, z: number, yaw: number, cameraInFront?: boolean): void;
  /** Camera distance in third person, metres. */
  setDistance(metres: number): void;
  /** Mouse speed, invert, how looking around works, default camera distance. */
  setControls(controls: ControlSettings): void;
  setAvatar(avatar: Avatar): void;
  /** Keys and mouse do nothing while a menu is open. */
  setEnabled(enabled: boolean): void;
  /** The camera glides round to face the character (for choosing a character), and back. */
  setPortrait(on: boolean): void;
  readonly firstPerson: boolean;
  dispose(): void;
}

/** What the player can do right now, for the on-screen prompt; null when nothing. */
export type Prompt = 'sit' | 'stand' | null;

const WALK = 1.35;
const STROLL = 0.8;
const RUN = 4.3;
/** Jumping: take-off speed (m/s, ≈ 0.6 m high), gravity, how long a standing jump winds up (s). */
const JUMP_SPEED = 3.5;
const GRAVITY = 9.81;
const WIND_UP = 0.16;
/** Camera target: roughly the shoulders, a bit to the right of the character. */
const SHOULDER = new THREE.Vector3(0.38, 1.52, 0);

export function createPlayer(
  camera: THREE.PerspectiveCamera,
  element: HTMLElement,
  avatar: Avatar,
  colliders: Collider[],
  blocked: (x: number, z: number) => boolean,
  seats: Seat[] = [],
  onPrompt: (prompt: Prompt) => void = () => undefined,
): Player {
  let current = avatar;
  current.setGround(heightAt);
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
  /** Walking to a seat by itself, then turning to sit. */
  // Walking to a seat: through `via` first (round the bench's end when coming from behind), then to
  // `start`, where sitting down begins.
  let approach: { seat: Seat; start: THREE.Vector3; via: THREE.Vector3[] } | null = null;
  let seat: Seat | null = null;
  let seatLift = 0;
  let standingUp = false;
  let lastPrompt: Prompt = null;
  let interact = false;
  let standRequest = false;
  let portrait = false;
  let portraitT = 0;
  // Jumping: wind-up (knees bend), in the air, landing (knees give a little).
  let jumpRequest = false;
  let jumpPhase: 'ground' | 'windup' | 'air' = 'ground';
  let jumpTimer = 0;
  let jumpHeight = 0;
  let jumpVelocity = 0;
  let crouch = 0;
  let crouchTarget = 0;
  let landing = 0;

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'];
  const keydown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || !enabled) return;
    capsLock = e.getModifierState?.('CapsLock') ?? false;
    if (MOVE_KEYS.includes(e.code)) {
      keys.add(e.code);
      e.preventDefault();
      if (current.posture === 'seated' && !e.code.startsWith('Shift') && !e.code.startsWith('Control')) standRequest = true;
      approach = null;
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) jumpRequest = true;
    } else if (e.code === 'KeyE' && !e.repeat) {
      interact = true;
    } else if (e.code === 'KeyQ' && !e.repeat) {
      current.wave();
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
  let controls: ControlSettings = { ...DEFAULT_CONTROLS };
  const look = (dx: number, dy: number) => {
    yaw -= dx * 0.0024 * controls.sensitivity;
    pitch = THREE.MathUtils.clamp(
      pitch - dy * 0.0022 * controls.sensitivity * (controls.invertY ? -1 : 1),
      firstPerson ? -1.35 : -1.1,
      firstPerson ? 1.3 : 0.55,
    );
  };
  const pointerdown = (e: PointerEvent) => {
    if (e.button !== 0 || !enabled) return;
    if (controls.look === 'lock') {
      // Click once: the cursor hides and the mouse looks around until Esc.
      if (document.pointerLockElement !== element) void element.requestPointerLock?.();
      return;
    }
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
  const rootMotion = new THREE.Vector3();
  let approachDone = false;
  const nearestSeat = (): Seat | null => {
    let best: Seat | null = null;
    let bestD = 1.7;
    for (const candidate of seats) {
      const d = Math.hypot(candidate.x - position.x, candidate.z - position.z);
      if (d < bestD) {
        bestD = d;
        best = candidate;
      }
    }
    return best;
  };
  const portraitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const portraitQuat = new THREE.Quaternion();
  const portraitPos = new THREE.Vector3();
  const limit = TERRAIN_SIZE / 2 - 60;

  /**
   * Keeps `p` out of solid things. Walking into one stops at its edge (and slides along it); but if
   * the character is already inside (standing up from a bench ends partly in it), it steps out over
   * a few frames instead of being shoved out in one.
   */
  const collide = (p: THREE.Vector3, from: THREE.Vector3, dt: number) => {
    const radius = 0.3;
    for (const c of colliders) {
      // Quick reject: far from anything this big.
      const reach = (c.r ?? Math.hypot(c.hx ?? 0, c.hz ?? 0)) + radius + 0.5;
      if (Math.abs(p.x - c.x) > reach || Math.abs(p.z - c.z) > reach) continue;
      const depth = radius - colliderDistance(c, p.x, p.z);
      if (depth <= 0) continue;
      const ox = outward.x;
      const oz = outward.y;
      const startedInside = radius - colliderDistance(c, from.x, from.z) > 0.02;
      // How far out it may go this frame: all the way when walking in, at most 1.2 m/s when it
      // started inside.
      const push = startedInside ? Math.min(depth, dt * 1.2) : depth;
      p.x += ox * push;
      p.z += oz * push;
    }
    p.x = THREE.MathUtils.clamp(p.x, -limit, limit);
    p.z = THREE.MathUtils.clamp(p.z, -limit, limit);
  };

  let shownDistance = distance;
  const rayDir = new THREE.Vector3();
  /** How far the camera can be from `from` along its backward direction before a trunk is in the way. */
  const clearDistance = (from: THREE.Vector3, rotation: THREE.Quaternion, max: number) => {
    rayDir.set(0, 0, 1).applyQuaternion(rotation);
    const dx = rayDir.x;
    const dz = rayDir.z;
    const flat = Math.hypot(dx, dz);
    if (flat < 1e-4) return max;
    let best = max;
    // The lens keeps this far from bark and leaves.
    const margin = 0.4;
    for (const c of colliders) {
      if (c.camera === false) continue;
      const reach = (c.r ?? Math.hypot(c.hx ?? 0, c.hz ?? 0)) + margin;
      if (Math.abs(from.x - c.x) > max + reach + 1 || Math.abs(from.z - c.z) > max + reach + 1) continue;
      // Standing right by it (inside the margin already): leave it be, as a wall behind you would.
      if (colliderDistance(c, from.x, from.z) < margin) continue;
      const top = c.h === undefined ? Infinity : heightAt(c.x, c.z) + c.h + 0.25;
      // Along the line to the camera, in steps a little finer than the margin.
      for (let t = 0.1; t < best; t += 0.1) {
        const x = from.x + rayDir.x * t;
        const z = from.z + rayDir.z * t;
        if (colliderDistance(c, x, z) >= margin) continue;
        // Over the top of something low: the camera sees past it.
        if (from.y + rayDir.y * t > top) continue;
        best = t;
        break;
      }
    }
    return Math.max(0.6, best - 0.05);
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
    // (Height from the character itself: on the hill the ground is metres above zero.)
    // The camera rises only part of the way with a jump, so the view does not bounce.
    const standY = current.root.position.y - jumpHeight * 0.6;
    target.set(SHOULDER.x, SHOULDER.y, SHOULDER.z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw).add(position);
    target.y += standY;
    if (dt <= 0) smoothTarget.copy(target);
    else smoothTarget.lerp(target, 1 - Math.exp(-dt * 12));
    // A tree trunk between the character and the camera pulls the camera in, and it eases back out.
    // Pulling in is quick but not instant: at once was a 2-3 m jump in one frame when walking
    // past trunks (seen on video). The wider circle in clearDistance leaves room for the quick glide.
    const wanted = Math.min(distance, clearDistance(smoothTarget, camera.quaternion, distance));
    if (dt <= 0) shownDistance = wanted;
    else shownDistance += (wanted - shownDistance) * (1 - Math.exp(-dt * (wanted < shownDistance ? 10 : 3)));
    offset.set(0, 0, shownDistance).applyQuaternion(camera.quaternion);
    camera.position.copy(smoothTarget).add(offset);
    if (portraitT > 0.001) {
      // In front of the character, a little to its side, so it stands left of the menu.
      const e = portraitT * portraitT * (3 - 2 * portraitT);
      portraitEuler.set(-0.06, facing, 0);
      portraitQuat.setFromEuler(portraitEuler);
      portraitPos.set(0.62, 1.05, 0).applyQuaternion(portraitQuat).add(position);
      portraitPos.y += standY;
      portraitPos.add(offset.set(0, 0, 2.7).applyQuaternion(portraitQuat));
      camera.position.lerp(portraitPos, e);
      camera.quaternion.slerp(portraitQuat, e);
    }
    // High enough above the ground to stay over the meadow's knee-high grass.
    const ground = heightAt(camera.position.x, camera.position.z) + 0.65;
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
      // Sitting: E near a free seat walks there; E or a walking key stands up.
      const nearSeat = current.posture === 'stand' && !approach ? nearestSeat() : null;
      if (interact) {
        if (current.posture === 'seated') standRequest = true;
        else if (nearSeat) {
          const off = current.sitOffset.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, nearSeat.facing);
          const start = new THREE.Vector3(nearSeat.x - off.x, 0, nearSeat.z - off.z);
          // Behind the bench (or level with it): round its nearer end first, instead of walking
          // through the backrest.
          const fx = Math.sin(nearSeat.facing);
          const fz = Math.cos(nearSeat.facing);
          const ax = Math.cos(nearSeat.facing);
          const az = -Math.sin(nearSeat.facing);
          const rx = position.x - nearSeat.x;
          const rz = position.z - nearSeat.z;
          const via: THREE.Vector3[] = [];
          if (rx * fx + rz * fz < 0.2) {
            const side = Math.sign(rx * ax + rz * az) || 1;
            const endX = nearSeat.x + ax * side * 2.0;
            const endZ = nearSeat.z + az * side * 2.0;
            via.push(new THREE.Vector3(endX - fx * 0.2, 0, endZ - fz * 0.2), new THREE.Vector3(endX + fx * 0.9, 0, endZ + fz * 0.9));
          }
          approach = { seat: nearSeat, start, via };
        }
        interact = false;
      }
      if (standRequest && current.posture === 'seated') {
        standingUp = true;
        void current.standUp().then(() => {
          standingUp = false;
          seatLift = 0;
          seat = null;
        });
      }
      standRequest = false;
      const prompt: Prompt = current.posture === 'seated' ? 'stand' : nearSeat ? 'sit' : null;
      if (prompt !== lastPrompt) onPrompt((lastPrompt = prompt));

      if (current.posture !== 'stand') {
        // The recordings move the character: follow their root motion, in the character's own frame.
        current.takeRootMotion(rootMotion).applyAxisAngle(THREE.Object3D.DEFAULT_UP, facing);
        position.add(rootMotion);
        velocity.set(0, 0, 0);
        const target = seat ? heightAt(seat.baseX, seat.baseZ) - 0.01 + seat.height + 0.16 - current.seatedHipHeight : 0;
        seatLift += ((current.posture === 'seated' || approachDone ? 1 : 0) - seatLift) * (1 - Math.exp(-dt * 3));
        // Standing up, the hips stay on the seat until the recording lifts them off it, and the
        // character comes down to the ground with them. (Lowering it only once the recording had
        // ended dropped it ~0.2 m in one frame.)
        const groundY = heightAt(position.x, position.z);
        const lift = standingUp && seat ? Math.max(groundY, target + current.seatedHipHeight - current.hipHeight) : target;
        current.root.position.set(position.x, THREE.MathUtils.lerp(groundY, lift, seatLift), position.z);
        current.root.rotation.y = facing;
        current.root.updateMatrixWorld(true);
        current.setSpeed(0);
        current.update(dt);
        current.root.updateMatrixWorld(true);
        placeCamera(dt);
        return;
      }
      approachDone = false;

      if (approach) {
        // Round the bench first, if coming from behind.
        while (approach.via.length && Math.hypot(approach.via[0]!.x - position.x, approach.via[0]!.z - position.z) < 0.35) approach.via.shift();
        const goal = approach.via[0] ?? approach.start;
        const to = goal.clone().sub(position);
        to.y = 0;
        const d = to.length();
        if (!approach.via.length && d < 0.06) {
          // There: turn to face away from the bench, then sit.
          position.set(approach.start.x, 0, approach.start.z);
          let turnBy = ((approach.seat.facing - facing + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          const step = THREE.MathUtils.clamp(turnBy, -5 * dt, 5 * dt);
          facing += step;
          current.setTurnRate(dt > 0 ? step / dt : 0);
          turnBy = ((approach.seat.facing - facing + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          velocity.set(0, 0, 0);
          if (Math.abs(turnBy) < 0.04) {
            facing = approach.seat.facing;
            seat = approach.seat;
            approach = null;
            approachDone = true;
            void current.sit();
          }
          current.root.position.set(position.x, heightAt(position.x, position.z), position.z);
          current.root.rotation.y = facing;
          current.root.updateMatrixWorld(true);
          current.setSpeed(0);
          current.update(dt);
          current.root.updateMatrixWorld(true);
          placeCamera(dt);
          return;
        }
        // Walk there, slowing for the last steps (not at the corners of the way round).
        wish.copy(to).normalize().multiplyScalar(approach.via.length ? WALK : Math.min(WALK, 0.4 + d * 1.4));
      }

      // Jumping: Space. Standing, the knees bend first; running, the take-off is at once.
      const onGround = jumpPhase === 'ground';
      if (jumpRequest && onGround && !approach) {
        const horizontal = Math.hypot(velocity.x, velocity.z);
        if (horizontal > 1.6) {
          jumpPhase = 'air';
          jumpVelocity = JUMP_SPEED * 1.05;
        } else {
          jumpPhase = 'windup';
          jumpTimer = WIND_UP;
        }
      }
      jumpRequest = false;
      if (jumpPhase === 'windup') {
        crouchTarget = 0.13;
        jumpTimer -= dt;
        if (jumpTimer <= 0) {
          jumpPhase = 'air';
          jumpVelocity = JUMP_SPEED;
        }
      } else if (jumpPhase === 'air') {
        crouchTarget = 0;
        jumpVelocity -= GRAVITY * dt;
        jumpHeight += jumpVelocity * dt;
        if (jumpHeight <= 0 && jumpVelocity < 0) {
          // Landing: the harder the fall, the deeper the knees give.
          landing = Math.min(0.18, -jumpVelocity * 0.04);
          jumpHeight = 0;
          jumpVelocity = 0;
          jumpPhase = 'ground';
        }
      } else crouchTarget = 0;
      landing += (0 - landing) * (1 - Math.exp(-dt * 7));
      crouch += (Math.max(crouchTarget, landing) - crouch) * (1 - Math.exp(-dt * 22));
      // Legs tuck up on the way up and stretch towards the ground on the way down.
      const tuck = jumpPhase === 'air' ? THREE.MathUtils.clamp(0.1 + jumpVelocity * 0.05, 0, 0.26) : 0;
      current.setJump(crouch, tuck, jumpPhase === 'air');

      const slow = keys.has('ControlLeft') || keys.has('ControlRight') || capsLock;
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const top = fast ? RUN : slow ? STROLL : WALK;
      if (!approach && wish.lengthSq() > 0) wish.normalize().multiplyScalar(top);
      // People take about half a second to get going and a bit less to stop; in the air there is
      // little to push against.
      const rate = jumpPhase === 'air' ? 0.8 : wish.lengthSq() > velocity.lengthSq() ? 4.5 : 6;
      velocity.lerp(wish, 1 - Math.exp(-dt * rate));
      if (velocity.lengthSq() < 1e-5) velocity.set(0, 0, 0);

      const next = position.clone().addScaledVector(velocity, dt);
      // Walking up to a seat goes right to the bench, inside its solid circles.
      // Kept out of solid things, except on the last steps to a seat (they end at the bench).
      if (!approach || approach.via.length) collide(next, position, dt);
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
      current.setTurnRate(dt > 0 ? delta / dt : 0);

      current.root.position.set(position.x, heightAt(position.x, position.z) + jumpHeight, position.z);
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
      jumpPhase = 'ground';
      jumpHeight = jumpVelocity = crouch = landing = 0;
      current.setJump(0, 0, false);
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
        // Menus need the cursor.
        if (document.pointerLockElement === element) document.exitPointerLock();
      }
    },
    setPortrait(on) {
      portrait = on;
      // The face must be there to be seen.
      current.setHeadVisible(on || !firstPerson);
    },
    setControls(next) {
      const distanceChanged = next.cameraDistance !== controls.cameraDistance;
      controls = { ...next };
      if (distanceChanged) distance = controls.cameraDistance;
      if (controls.look === 'hold' && document.pointerLockElement === element) document.exitPointerLock();
    },
    setDistance(metres) {
      distance = THREE.MathUtils.clamp(metres, 0.8, 7);
      placeCamera(0);
    },
    setAvatar(next) {
      current = next;
      current.setGround(heightAt);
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
