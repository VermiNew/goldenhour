/*
  A player's character: a Rocketbox person (see tools/avatars/build.mjs) with
  motion-captured movements.

  Walking is a blend of four recordings (standing, strolling, walking, jogging),
  chosen by how fast the character really moves. All walking recordings are
  played at one shared step phase: the left foot is forward in all of them at
  the same moment, and the phase advances by the distance actually covered, so
  the feet stay planted on the ground instead of sliding.

  Only bone rotations are taken from the recordings (plus the height of the
  hips): every character keeps its own proportions, whoever was recorded.
*/
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface ClipInfo {
  loop: boolean;
  /** Metres per second the recording moves forward (0 for movements on the spot). */
  speed: number;
  duration: number;
}

export interface CatalogEntry {
  id: string;
  sex: 'f' | 'm';
  label: string;
  model: string;
  picture: string;
  /** Mask of the clothes on the body texture: red = top, green = bottom. */
  clothes: string;
  /** Average linear brightness of the top and bottom clothes (0 where none were found). */
  clothesBrightness: { top: number; bottom: number };
}

/** Clothing colours as CSS hex strings; null keeps the character's own colour. */
export interface ClothesColours {
  top: string | null;
  bottom: string | null;
}

export interface Catalog {
  avatars: CatalogEntry[];
  animations: Record<'f' | 'm', string>;
  clips: Record<'f' | 'm', Record<string, ClipInfo>>;
}

const BASE = '/assets/avatars/';

export async function loadCatalog(): Promise<Catalog> {
  const res = await fetch(`${BASE}catalog.json`);
  if (!res.ok) throw new Error(`catalog.json: ${res.status}`);
  return (await res.json()) as Catalog;
}

const textureLoader = new THREE.TextureLoader();
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const gltfCache = new Map<string, Promise<GLTF>>();
const loadGltf = (url: string) => {
  let p = gltfCache.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    gltfCache.set(url, p);
  }
  return p;
};

/** Gaits from slowest to fastest; the blend moves between neighbours. */
const GAITS = ['walk_slow', 'walk', 'run'] as const;

export interface Avatar {
  entry: CatalogEntry;
  /** Place and turn this; the character stands on its origin and faces +z. */
  root: THREE.Group;
  /** The head bone: for the first-person camera and for looking at people. */
  head: THREE.Object3D;
  /** Height of the eyes above the feet, standing. */
  eyeHeight: number;
  /** Sets how fast the character is moving over the ground, m/s. */
  setSpeed(speed: number): void;
  /** Hides the head (and hair) for the first-person view; its shadow stays. */
  setHeadVisible(visible: boolean): void;
  /** Someone or something to look at (head and eyes turn, within natural limits); null looks ahead. */
  lookAt(target: THREE.Vector3 | null): void;
  /** Keeps the eyes closed (tests); normally the character blinks by itself. */
  holdEyesClosed(closed: boolean): void;
  /** Sits down (the recording carries the hips back onto the seat); resolves when seated. */
  sit(): Promise<void>;
  /** Stands up from sitting; resolves when standing. */
  standUp(): Promise<void>;
  /** 'stand' (walking or standing), 'sitting' (going down or up) or 'seated'. */
  readonly posture: 'stand' | 'sitting' | 'seated';
  /** Where the sitting recordings end, relative to where they start, in the character's own frame. */
  readonly sitOffset: THREE.Vector3;
  /** Height of the hips above the seat surface it was recorded on, for placing seats. */
  readonly seatedHipHeight: number;
  /** Movement the recordings carried the character through since the last call, in its own frame. */
  takeRootMotion(out: THREE.Vector3): THREE.Vector3;
  /** Waves, with the upper body only (walking goes on). */
  wave(): void;
  /** Recolours the clothes; folds, seams and patterns stay. */
  setClothes(colours: ClothesColours): void;
  readonly clothes: ClothesColours;
  update(dt: number): void;
  dispose(): void;
}

export async function loadAvatar(entry: CatalogEntry, catalog: Catalog): Promise<Avatar> {
  const [model, moves] = await Promise.all([loadGltf(`${BASE}${entry.model}`), loadGltf(`${BASE}${catalog.animations[entry.sex]}`)]);
  const info = catalog.clips[entry.sex];

  const body = cloneSkinned(model.scene) as THREE.Group;
  const clothesUniforms = {
    uClothes: { value: null as THREE.Texture | null },
    uTop: { value: new THREE.Color() },
    uBottom: { value: new THREE.Color() },
    uTopOn: { value: 0 },
    uBottomOn: { value: 0 },
    uTopLum: { value: Math.max(0.02, entry.clothesBrightness?.top ?? 0.2) },
    uBottomLum: { value: Math.max(0.02, entry.clothesBrightness?.bottom ?? 0.2) },
  };
  textureLoader.loadAsync(`${BASE}${entry.clothes}`).then(
    t => {
      t.flipY = false;
      t.colorSpace = THREE.NoColorSpace;
      clothesUniforms.uClothes.value = t;
    },
    () => undefined,
  );
  body.traverse(o => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Skinned meshes move far from their bind-pose bounds; the character is always near the camera anyway.
    mesh.frustumCulled = false;
    const material = (mesh.material as THREE.MeshStandardMaterial).clone();
    if (material.alphaTest > 0) {
      // Hair and eyelashes.
      material.alphaTest = 0.45;
      material.side = THREE.DoubleSide;
    }
    material.envMapIntensity = 0.85;
    if (/_body$/.test(material.name)) recolourable(material, clothesUniforms);
    mesh.material = material;
  });

  const root = new THREE.Group();
  root.name = `Avatar ${entry.id}`;
  root.add(body);

  const bone = (name: string) => {
    const found = body.getObjectByName(name.replace(/ /g, '_')) ?? body.getObjectByName(name);
    if (!found) throw new Error(`${entry.id}: bone ${name} not found`);
    return found;
  };
  const hips = bone('Bip01');
  const head = bone('Bip01 Head');
  const leftFoot = bone('Bip01 L Foot');
  const rightFoot = bone('Bip01 R Foot');

  // Recordings keep the recorded person's hip height; scale it to this character's legs.
  const restHipY = hips.position.y;
  const mixer = new THREE.AnimationMixer(body);
  const actions = new Map<string, THREE.AnimationAction>();
  const rootMotion = new Map<string, { times: number[]; xz: number[] }>();
  let seatedHipY = restHipY * 0.66;
  for (const source of moves.animations) {
    const recordedHipY = firstHipY(source);
    const tracks: THREE.KeyframeTrack[] = [];
    for (const track of source.tracks) {
      const [node, property] = splitTrack(track.name);
      if (property === 'position') {
        if (node !== 'Bip01') continue;
        const scaled = track.clone();
        const ratio = recordedHipY > 0 ? restHipY / recordedHipY : 1;
        for (let i = 0; i < scaled.values.length; i++) scaled.values[i]! *= ratio;
        tracks.push(scaled);
      } else if (property !== 'scale') {
        tracks.push(track);
      }
    }
    // Sitting down and standing up travel: that travel becomes root motion (the game moves the
    // whole character along it), so the hips are never left behind when the recording ends.
    if (source.name === 'sit_down' || source.name === 'stand_up') {
      const hipTrack = tracks.find(t => t.name === 'Bip01.position');
      if (hipTrack) {
        const times = Array.from(hipTrack.times);
        const xz: number[] = [];
        for (let i = 0; i < times.length; i++) {
          xz.push(hipTrack.values[i * 3]! - hipTrack.values[0]!, hipTrack.values[i * 3 + 2]! - hipTrack.values[2]!);
          hipTrack.values[i * 3] = hipTrack.values[0]!;
          hipTrack.values[i * 3 + 2] = hipTrack.values[2]!;
        }
        rootMotion.set(source.name, { times, xz });
      }
    }
    if (source.name === 'sit') seatedHipY = tracks.find(t => t.name === 'Bip01.position')?.values[1] ?? seatedHipY;
    const clip = new THREE.AnimationClip(source.name, source.duration, tracks);
    const action = mixer.clipAction(clip);
    action.setLoop(info[source.name]?.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = true;
    actions.set(source.name, action);
  }
  const action = (name: string) => {
    const a = actions.get(name);
    if (!a) throw new Error(`${entry.id}: movement ${name} missing`);
    return a;
  };

  // Waving uses only the bones from the waist up, so it can play while walking.
  const upper = /Spine|Neck|Head|Clavicle|UpperArm|Forearm|Hand|Finger/;
  const waveSource = action('wave').getClip();
  const waveAction = mixer.clipAction(
    new THREE.AnimationClip('wave_upper', waveSource.duration, waveSource.tracks.filter(t => upper.test(t.name))),
  );
  waveAction.setLoop(THREE.LoopOnce, 1);
  waveAction.clampWhenFinished = true;

  // Where in each walking recording the left foot is farthest forward: the shared step phase starts there.
  const phaseOffset = new Map<string, number>();
  const gaitStride = new Map<string, number>();
  for (const gait of GAITS) {
    const a = action(gait);
    const d = a.getClip().duration;
    phaseOffset.set(gait, leftFootForwardTime(mixer, a, body, leftFoot, rightFoot) / d);
    // Metres covered by one full cycle (two steps) at the recording's own speed.
    gaitStride.set(gait, Math.max(0.3, (info[gait]?.speed ?? 1) * d));
  }
  mixer.stopAllAction();
  body.updateMatrixWorld(true);

  const idle = action('idle');
  idle.play();
  for (const gait of GAITS) {
    const a = action(gait);
    a.play();
    a.setEffectiveWeight(0);
    a.timeScale = 0;
  }

  // Eye height while standing, measured in the idle pose.
  mixer.update(0);
  body.updateMatrixWorld(true);
  const eyeHeight = head.getWorldPosition(new THREE.Vector3()).y + 0.08;

  const face = createFace(body, bone, root);
  let clothes: ClothesColours = { top: null, bottom: null };

  let speed = 0;
  let smoothedSpeed = 0;
  let phase = 0;
  let moving = 0;

  const gaitSpeeds = GAITS.map(g => info[g]?.speed ?? 1);

  // Layers over walking: sitting down, seated, standing up, and the wave on the upper body.
  type Posture = 'stand' | 'sitting' | 'seated';
  let posture: Posture = 'stand';
  let standWeight = 1;
  const sitDown = action('sit_down');
  const seated = action('sit');
  const standUpAction = action('stand_up');
  const oneShots = [sitDown, seated, standUpAction];
  const weights = new Map<THREE.AnimationAction, { now: number; target: number }>(oneShots.map(a => [a, { now: 0, target: 0 }]));
  let waving = 0;
  let waveTarget = 0;
  let running: { action: THREE.AnimationAction; motion: { times: number[]; xz: number[] } | undefined; last: THREE.Vector2; done: () => void } | null = null;
  const pendingMotion = new THREE.Vector3();
  const sampleMotion = (m: { times: number[]; xz: number[] }, t: number, out: THREE.Vector2) => {
    const { times, xz } = m;
    if (t <= times[0]!) return out.set(xz[0]!, xz[1]!);
    for (let i = 1; i < times.length; i++) {
      if (t <= times[i]!) {
        const k = (t - times[i - 1]!) / (times[i]! - times[i - 1]!);
        return out.set(THREE.MathUtils.lerp(xz[(i - 1) * 2]!, xz[i * 2]!, k), THREE.MathUtils.lerp(xz[(i - 1) * 2 + 1]!, xz[i * 2 + 1]!, k));
      }
    }
    return out.set(xz[xz.length - 2]!, xz[xz.length - 1]!);
  };
  const motionNow = new THREE.Vector2();
  const playOnce = (a: THREE.AnimationAction, name: string) =>
    new Promise<void>(resolve => {
      for (const other of oneShots) weights.get(other)!.target = other === a ? 1 : 0;
      a.reset();
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.play();
      running = { action: a, motion: rootMotion.get(name), last: new THREE.Vector2(), done: resolve };
    });
  const endSit = rootMotion.get('sit_down');
  const sitOffset = new THREE.Vector3(endSit ? endSit.xz[endSit.xz.length - 2]! : 0, 0, endSit ? endSit.xz[endSit.xz.length - 1]! : -0.45);

  return {
    entry,
    root,
    head,
    eyeHeight,
    get posture() {
      return posture;
    },
    sitOffset,
    seatedHipHeight: seatedHipY,
    setSpeed(s) {
      speed = posture === 'stand' ? Math.max(0, s) : 0;
    },
    async sit() {
      if (posture !== 'stand') return;
      posture = 'sitting';
      await playOnce(sitDown, 'sit_down');
      seated.reset().play();
      for (const other of oneShots) weights.get(other)!.target = other === seated ? 1 : 0;
      posture = 'seated';
    },
    async standUp() {
      if (posture !== 'seated') return;
      posture = 'sitting';
      await playOnce(standUpAction, 'stand_up');
      for (const other of oneShots) weights.get(other)!.target = 0;
      posture = 'stand';
    },
    takeRootMotion(out) {
      out.copy(pendingMotion);
      pendingMotion.set(0, 0, 0);
      return out;
    },
    wave() {
      waveAction.reset().play();
      waveTarget = 1;
    },
    setHeadVisible(visible) {
      head.scale.setScalar(visible ? 1 : 0.001);
    },
    lookAt(target) {
      face.lookTarget = target ? target.clone() : null;
    },
    holdEyesClosed(closed) {
      face.holdClosed = closed;
    },
    setClothes(colours) {
      clothes = { ...colours };
      const apply = (hex: string | null, color: { value: THREE.Color }, on: { value: number }) => {
        on.value = hex ? 1 : 0;
        if (hex) color.value.set(hex);
      };
      apply(clothes.top, clothesUniforms.uTop, clothesUniforms.uTopOn);
      apply(clothes.bottom, clothesUniforms.uBottom, clothesUniforms.uBottomOn);
    },
    get clothes() {
      return { ...clothes };
    },
    update(dt) {
      smoothedSpeed += (speed - smoothedSpeed) * (1 - Math.exp(-dt * 10));
      const v = smoothedSpeed;
      // How much the character is walking at all (vs standing): fades in over the first slow steps.
      const target = THREE.MathUtils.smoothstep(v, 0.05, 0.45);
      moving += (target - moving) * (1 - Math.exp(-dt * 8));

      // Which two gaits to blend, and how far between them.
      let lo = 0;
      while (lo < GAITS.length - 2 && v > gaitSpeeds[lo + 1]!) lo++;
      const hi = lo + 1;
      const t = THREE.MathUtils.clamp((v - gaitSpeeds[lo]!) / (gaitSpeeds[hi]! - gaitSpeeds[lo]!), 0, 1);
      const stride = THREE.MathUtils.lerp(gaitStride.get(GAITS[lo]!)!, gaitStride.get(GAITS[hi]!)!, t);
      // Below the slowest recording, keep its stride and slow the steps down.
      phase = (phase + (Math.max(v, 0.15 * moving) * dt) / stride) % 1;

      // Standing and walking fade out while sitting; each sitting layer fades in its own time.
      standWeight += ((posture === 'stand' && !running ? 1 : 0) - standWeight) * (1 - Math.exp(-dt * 8));
      for (const [a, w] of weights) {
        w.now += (w.target - w.now) * (1 - Math.exp(-dt * 9));
        a.setEffectiveWeight(w.now);
        if (w.now < 0.001 && w.target === 0 && a.isRunning()) a.stop();
      }
      idle.setEffectiveWeight((1 - moving) * standWeight);
      GAITS.forEach((gait, i) => {
        const a = action(gait);
        const w = i === lo ? 1 - t : i === hi ? t : 0;
        a.setEffectiveWeight(w * moving * standWeight);
        a.time = ((phase + phaseOffset.get(gait)!) % 1) * a.getClip().duration;
      });
      // The wave: weighted high so it wins over walking on the upper body, faded in and out.
      if (waveAction.isRunning() && waveAction.time > waveAction.getClip().duration - 0.6) waveTarget = 0;
      waving += (waveTarget - waving) * (1 - Math.exp(-dt * 6));
      waveAction.setEffectiveWeight(waving * 6);
      if (!waveAction.isRunning() && waving < 0.01) waveTarget = 0;
      mixer.update(dt);

      // Root motion of the running one-shot (sitting down, standing up).
      if (running) {
        const r = running;
        if (r.motion) {
          sampleMotion(r.motion, r.action.time, motionNow);
          pendingMotion.x += motionNow.x - r.last.x;
          pendingMotion.z += motionNow.y - r.last.y;
          r.last.copy(motionNow);
        }
        if (!r.action.isRunning() || r.action.time >= r.action.getClip().duration - 1e-3) {
          running = null;
          r.done();
        }
      }
      face.update(dt, moving);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      body.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) (mesh.material as THREE.Material).dispose();
      });
    },
  };
}

/*
  Recolouring: where the mask says "top" or "bottom", the texture's colour is
  replaced by the chosen one, scaled by how much brighter or darker that texel
  is than the garment's average. Folds, seams, stitching and stripes keep their
  light and shade; only the colour changes.
*/
function recolourable(material: THREE.MeshStandardMaterial, uniforms: Record<string, { value: unknown }>): void {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uClothes;
        uniform vec3 uTop;
        uniform vec3 uBottom;
        uniform float uTopOn;
        uniform float uBottomOn;
        uniform float uTopLum;
        uniform float uBottomLum;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (uTopOn + uBottomOn > 0.0) {
          vec3 clothMask = texture2D(uClothes, vMapUv).rgb;
          float texLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 topColour = uTop * clamp(texLum / uTopLum, 0.0, 2.2);
          vec3 bottomColour = uBottom * clamp(texLum / uBottomLum, 0.0, 2.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, topColour, clothMask.r * uTopOn);
          diffuseColor.rgb = mix(diffuseColor.rgb, bottomColour, clothMask.g * uBottomOn);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'goldenhour-recolourable';
}

function splitTrack(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return [name.slice(0, dot), name.slice(dot + 1)];
}

function firstHipY(clip: THREE.AnimationClip): number {
  const track = clip.tracks.find(t => t.name === 'Bip01.position');
  return track ? track.values[1]! : 0;
}

/** Samples a walking recording and returns the time when the left foot is farthest in front of the right. */
function leftFootForwardTime(
  mixer: THREE.AnimationMixer,
  action: THREE.AnimationAction,
  body: THREE.Object3D,
  left: THREE.Object3D,
  right: THREE.Object3D,
): number {
  mixer.stopAllAction();
  action.reset().play();
  action.setEffectiveWeight(1);
  action.timeScale = 0;
  const duration = action.getClip().duration;
  const l = new THREE.Vector3();
  const r = new THREE.Vector3();
  let best = 0;
  let bestTime = 0;
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    action.time = (i / steps) * duration;
    mixer.update(0);
    body.updateMatrixWorld(true);
    left.getWorldPosition(l);
    right.getWorldPosition(r);
    const ahead = l.z - r.z;
    if (i === 0 || ahead > best) {
      best = ahead;
      bestTime = action.time;
    }
  }
  action.stop();
  return bestTime;
}

/*
  The face's small life: blinking (every few seconds, sometimes twice), and the
  head and eyes turning towards someone to look at. Applied on top of the
  recorded movement, after it, every frame.

  Rocketbox eyelid bones sit on the lids: a blink moves the upper lid down to
  meet the lower one, along the head's own down direction.
*/
function createFace(body: THREE.Object3D, bone: (name: string) => THREE.Object3D, root: THREE.Object3D) {
  // Per eye: the upper lid travels most of the way to the lower one, the lower lid a little up.
  const lidPairs = (['R', 'L'] as const).map(side => {
    const top = bone(`Bip01 ${side}EyeBlinkTop`);
    const bottom = bone(`Bip01 ${side}EyeBlinkBottom`);
    return { top, bottom, topRest: top.position.clone(), bottomRest: bottom.position.clone() };
  });
  const eyes = [bone('Bip01 REye'), bone('Bip01 LEye')].map(b => ({ bone: b, rest: b.quaternion.clone() }));
  const neck = bone('Bip01 Neck');
  const head = bone('Bip01 Head');

  let nextBlink = 1 + Math.random() * 3;
  let blinkTime = -1;
  let doubleBlink = false;
  let yaw = 0;
  let pitch = 0;
  let saccade = new THREE.Vector2();
  let nextSaccade = 0.5;

  const down = new THREE.Vector3();
  const parentQ = new THREE.Quaternion();
  const local = new THREE.Vector3();
  const toTarget = new THREE.Vector3();
  const headPos = new THREE.Vector3();
  const rootInv = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const rootQ = new THREE.Quaternion();

  /** Rotates a bone by `angle` about a world-space axis, keeping its animated pose underneath. */
  const turn = (b: THREE.Object3D, worldAxis: THREE.Vector3, angle: number) => {
    b.parent!.getWorldQuaternion(parentQ);
    axis.copy(worldAxis).applyQuaternion(parentQ.invert());
    q.setFromAxisAngle(axis, angle);
    b.quaternion.premultiply(q);
  };

  const face = {
    lookTarget: null as THREE.Vector3 | null,
    holdClosed: false,
    update(dt: number, moving: number) {
      // Blinking: about 150 ms, every 2–6 s, now and then twice in a row.
      nextBlink -= dt;
      if (nextBlink <= 0 && blinkTime < 0) {
        blinkTime = 0;
        doubleBlink = Math.random() < 0.15;
        nextBlink = 2 + Math.random() * 4;
      }
      let closed = 0;
      if (blinkTime >= 0) {
        blinkTime += dt;
        const d = 0.16;
        closed = blinkTime < d ? Math.sin((blinkTime / d) * Math.PI) : 0;
        if (blinkTime >= d) {
          if (doubleBlink) {
            doubleBlink = false;
            blinkTime = -0.12;
            nextBlink = 0.12;
          } else blinkTime = -1;
        }
      }
      if (face.holdClosed) closed = 1;
      // Relaxed upper lids cover a sliver of the iris, as in a calm face (wide open reads as staring).
      closed = Math.max(closed, 0.14);

      // Head and eyes towards the target, within what a neck can do; eyes lead, head follows.
      let wantYaw = 0;
      let wantPitch = 0;
      if (face.lookTarget) {
        head.getWorldPosition(headPos);
        rootInv.copy(root.matrixWorld).invert();
        toTarget.copy(face.lookTarget).sub(headPos);
        root.getWorldQuaternion(rootQ);
        toTarget.applyQuaternion(rootQ.clone().invert());
        const y = Math.atan2(toTarget.x, toTarget.z);
        const p = Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z));
        // Behind the shoulder is too far to turn to: look ahead instead.
        if (Math.abs(y) < 1.9) {
          wantYaw = THREE.MathUtils.clamp(y, -1.1, 1.1) * (1 - moving * 0.5);
          wantPitch = THREE.MathUtils.clamp(p, -0.45, 0.35);
        }
      }
      yaw += (wantYaw - yaw) * (1 - Math.exp(-dt * 4));
      pitch += (wantPitch - pitch) * (1 - Math.exp(-dt * 4));

      body.updateMatrixWorld(true);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rootQ.copy(root.quaternion));
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rootQ);
      for (const [b, share] of [[neck, 0.4], [head, 0.6]] as const) {
        turn(b, up, yaw * share);
        turn(b, right, -pitch * share);
        b.updateMatrixWorld(true);
      }

      // Eyes: small quick jumps around the target, like real eyes never stay perfectly still.
      nextSaccade -= dt;
      if (nextSaccade <= 0) {
        saccade.set((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.06);
        nextSaccade = 0.4 + Math.random() * 1.6;
      }
      for (const e of eyes) {
        e.bone.quaternion.copy(e.rest);
        e.bone.updateMatrixWorld(true);
        turn(e.bone, up, (wantYaw - yaw) * 0.8 + saccade.x);
        turn(e.bone, right, -((wantPitch - pitch) * 0.8 + saccade.y));
      }

      // Eyelids: each moves along the line between the two lids (the closing direction,
      // whatever the bone axes are), measured in the current pose.
      head.updateMatrixWorld(true);
      for (const pair of lidPairs) {
        const topW = pair.top.parent!.localToWorld(local.copy(pair.topRest));
        const bottomW = pair.bottom.parent!.localToWorld(down.copy(pair.bottomRest));
        const gap = new THREE.Vector3().subVectors(bottomW, topW);
        pair.top.position.copy(pair.top.parent!.worldToLocal(topW.clone().addScaledVector(gap, 0.82 * closed)));
        pair.bottom.position.copy(pair.bottom.parent!.worldToLocal(bottomW.clone().addScaledVector(gap, -0.18 * closed)));
      }
    },
  };
  return face;
}
