/*
  Entry point: loads the garden step by step behind the loading screen, warms up
  every shader so the first seconds are smooth, then lets the visitor walk.

  URL parameters (for testing and screenshots):
    ?preset=low|medium|high|ultra   graphics preset for this visit
    ?shot=0..6                      start at one of the fixed viewpoints
    ?time=<seconds>                 freeze the wind at this moment
    ?hour=<0–24>                    time of day (18.5 is the golden hour)
    ?weather=clear|cloudy|rain|fog  weather
    ?free                           fly around with a free camera instead of a character
                                    (the default with ?shot, unless ?player is given too)
    ?avatar=<id>                    which character to play (see public/assets/avatars/catalog.json)
    ?view=front                     third-person camera in front of the character (screenshots)
    ?distance=<m>                   third-person camera distance (screenshots)
    ?eyes-closed, ?look-camera      face tests: eyelids shut, head and eyes towards the camera
    ?top=<hex>&bottom=<hex>         clothing colours without the # (screenshots)
    ?speed=<m/s>                    play the character's steps at this speed without moving (screenshots)
*/
import './styles/main.css';
import * as THREE from 'three';
import { loadAvatar, loadCatalog, type ClothesColours } from './avatar/avatar.ts';
import { createWalkCamera } from './camera/walk-camera.ts';
import { createPlayer, type Collider, type Prompt } from './player/player.ts';
import { Progress } from './core/progress.ts';
import { createPipeline, createRenderer } from './render/pipeline.ts';
import { PRESETS, loadGraphics, presetSettings, saveGraphics, type GraphicsSettings, type PresetName } from './settings/graphics.ts';
import { createCharacterPicker } from './ui/character-picker.ts';
import { createSkyPanel, type WeatherName } from './ui/sky-panel.ts';
import { createBenchmarkScreen, createControlsScreen, createFpsCounter, createGestureMenu, createPauseMenu, createStartScreen } from './ui/menus.ts';
import { BenchmarkCancelled, runBenchmark, type BenchmarkHooks, type Part } from './render/benchmark.ts';
import { createSettingsScreen } from './ui/settings-screen.ts';
import { loadControls, loadInterface, loadName, saveControls, saveInterface, saveName, type InterfaceSettings } from './settings/preferences.ts';
import { createNameTags } from './ui/nametags.ts';
import { createRemotePeople } from './net/remote.ts';
import { createSession } from './net/session.ts';
import { founderLink, founderToken, invitation, inviteLink, loadKnownRooms } from './net/known-rooms.ts';
import type { RoomInfo } from './net/protocol.ts';
import { createCreateRoomScreen, createPeoplePanel, createRoomScreen, createToasts, createTogetherSection } from './ui/together.ts';
import { showLoading } from './ui/loading.ts';
import { installAtmosphere } from './render/atmosphere.ts';
import { createDust } from './world/dust.ts';
import { createGrass } from './world/grass.ts';
import { POND, SPAWN, placements, pondDistance, seats, trees, walkable, type Placement } from './world/layout.ts';
import { createProps } from './world/props.ts';
import { createRain } from './world/rain.ts';
import { createLife } from './world/life.ts';
import { DEFAULT_TIME, createSky, type Weather } from './world/sky.ts';
import { createSunlight } from './world/sunlight.ts';
import { buildMasks, createTerrain, heightAt } from './world/terrain.ts';
import { createTrees } from './world/trees.ts';
import { createWater } from './world/water.ts';

const params = new URLSearchParams(location.search);
const progress = new Progress();
const loading = showLoading(progress);

/** Lets the loading screen paint before a long synchronous step. */
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

/**
  Radius (m, at scale 1) of the circle a model blocks. The mossy rock set by the pond is a cluster of
  stones about 8 m across at scale 1 (0.3–0.5 there): its circle covers the stones, not the gaps.
*/
/**
  Things you cannot walk through, in the model's own frame (metres at scale 1): a circle of radius
  `r`, or a rectangle from `x0..x1` by `z0..z1` (measured from the placed pieces: the bench is only
  the two-seat part of its kit). `h`: how tall, so the camera looks over low things; `camera: false`:
  the camera ignores it (a thin lamp post).
*/
type Solid = { r: number; h: number; camera?: boolean } | { x0: number; x1: number; z0: number; z1: number; h: number };
const SOLID: Record<string, Solid> = {
  street_lamp_01: { r: 0.18, h: 3.9, camera: false },
  boulder_01: { r: 1.0, h: 0.93 },
  tree_stump_01: { r: 0.7, h: 0.38 },
  stone_fire_pit: { r: 0.72, h: 0.2 },
  concrete_cat_statue: { r: 0.15, h: 0.28 },
  planter_box_01: { x0: -0.46, x1: 0.46, z0: -0.21, z1: 0.21, h: 0.42 },
  potted_plant_01: { r: 0.35, h: 1.34 },
  rock_moss_set_01: { r: 2.6, h: 1.1 },
  wooden_picnic_table: { x0: -1.12, x1: 1.12, z0: -1.5, z1: 1.52, h: 0.75 },
  outdoor_table_chair_set_01: { x0: -0.45, x1: 0.33, z0: -0.91, z1: 0.92, h: 0.85 },
  modular_street_seating: { x0: -1.2, x1: 1.25, z0: -0.37, z1: 0.3, h: 0.87 },
  // A clump of four bushes in a row, up to 2 m tall.
  shrub_02: { x0: -2.31, x1: 4.26, z0: -1.19, z1: 1.34, h: 1.94 },
};

/** A placed prop's solid shape in the world. */
function solidOf(p: Placement, s: Solid): Collider {
  if ('r' in s) return { x: p.x, z: p.z, r: s.r * p.scale, h: s.h * p.scale, ...(s.camera === false ? { camera: false } : {}) };
  // The rectangle's middle, turned and scaled into the world (three turns about y: x = lx·cos + lz·sin).
  const mx = ((s.x0 + s.x1) / 2) * p.scale;
  const mz = ((s.z0 + s.z1) / 2) * p.scale;
  const cos = Math.cos(p.yaw);
  const sin = Math.sin(p.yaw);
  return {
    x: p.x + mx * cos + mz * sin,
    z: p.z - mx * sin + mz * cos,
    hx: ((s.x1 - s.x0) / 2) * p.scale,
    hz: ((s.z1 - s.z0) / 2) * p.scale,
    yaw: p.yaw,
    h: s.h * p.scale,
  };
}

/** Fixed viewpoints: x, z, yaw, pitch. */
const SHOTS: [number, number, number, number][] = [
  [SPAWN.x, SPAWN.z, SPAWN.yaw, -0.04],
  [4, 14, 0.75, 0.02],
  [-1, -27.5, -1.35, -0.1],
  [-31, -30, -2.37, -0.18],
  [-31, 19, 0.7, -0.12],
  [-6, 4, 0.6, -0.32],
  [10.5, -17.5, -1.62, -0.1],
];

const WEATHERS: Record<WeatherName, Weather> = {
  clear: { cloud: 0, rain: 0, fog: 0 },
  cloudy: { cloud: 1, rain: 0, fog: 0 },
  rain: { cloud: 1, rain: 1, fog: 0.15 },
  fog: { cloud: 0.3, rain: 0, fog: 1 },
};

function fogDensity(viewDistance: number): number {
  // About 90% haze at the view distance.
  return Math.sqrt(Math.log(10)) / viewDistance;
}

async function start(): Promise<void> {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const presetParam = params.get('preset') as PresetName | null;
  let settings: GraphicsSettings = presetParam && presetParam in PRESETS ? presetSettings(presetParam) : loadGraphics('high');

  const renderer = createRenderer(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.1, settings.viewDistance * 1.6);

  const spots = trees();
  const masks = await progress.run('Układam alejki i trawniki', 2, async () => {
    await nextFrame();
    return buildMasks(spots);
  });

  const startHour = params.has('hour') ? Number(params.get('hour')) : Number(readStored('goldenhour.hour') ?? DEFAULT_TIME);
  const sky = await progress.run('Rozświetlam niebo', 2, () => createSky(renderer, Number.isFinite(startHour) ? startHour : DEFAULT_TIME));
  const startWeather = WEATHERS[(params.get('weather') ?? readStored('goldenhour.weather') ?? 'clear') as WeatherName] ?? WEATHERS.clear;
  sky.setWeather(startWeather, true);
  scene.add(sky.dome);
  scene.environment = sky.environment;
  // The sky light fills the shadows; a little under 1 keeps the low sun the main light.
  scene.environmentIntensity = 0.72;
  const fog = new THREE.FogExp2(sky.horizonColor.clone().multiplyScalar(0.92), fogDensity(settings.viewDistance));
  scene.fog = fog;

  const sun = createSunlight(scene, sky.sunDirection, settings);
  /** Light of the sun (or moon) for effects that glow against it: grass and leaves backlit, dust. */
  const sunRadiance = new THREE.Color();
  const updateLight = () => {
    sun.setDirection(sky.sunDirection);
    sun.light.color.copy(sky.lightColor);
    sun.light.intensity = sky.lightIntensity;
    sun.light.shadow.intensity = 1 - 0.75 * sky.overcast;
    sunRadiance.copy(sky.lightColor).multiplyScalar(sky.lightIntensity * 0.35);
    scene.environment = sky.environment;
    fog.color.copy(sky.horizonColor).multiplyScalar(0.92);
    fog.density = fogDensity(settings.viewDistance) * (1 + 2.6 * sky.weather.fog + 0.7 * sky.weather.rain);
  };
  updateLight();
  // Haze glows warm towards the sun, cooler away from it. Must run before anything compiles.
  installAtmosphere();

  // The disc light shafts stream from: where the sun sits in the sky, far away, never drawn itself.
  const sunDiscMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(), transparent: true, depthWrite: false, fog: false });
  const sunSource = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), sunDiscMaterial);
  sunSource.name = 'Sun disc';

  const terrain = await progress.run('Kładę ziemię i żwir', 3, () => createTerrain(masks, settings));
  scene.add(terrain.mesh);

  const water = createWater(masks);
  scene.add(water.mesh);

  const grass = createGrass(masks, sky.sunDirection, sunRadiance, settings);
  scene.add(grass.mesh);

  const treeSet = await progress.run('Sadzę drzewa', 3, async () => {
    await nextFrame();
    return createTrees(renderer, spots, sky.sunDirection, sunRadiance, settings.forestTrees);
  });
  scene.add(treeSet.group);

  const props = await progress.run('Stawiam ławki i kwiaty', 4, () => createProps(placements()));
  scene.add(props.group);
  props.setDetail(settings.detailDistance);
  treeSet.setDetail(settings.detailDistance);

  const life = createLife();
  scene.add(life.group);

  const rain = createRain(9000);
  rain.setCount(settings.rainDrops);
  scene.add(rain.mesh);
  let wetness = sky.weather.rain;
  const rainLight = new THREE.Color();

  const dust = createDust(800, sky.skySunDirection, sunRadiance);
  dust.setCount(settings.dust);
  dust.points.visible = settings.dust > 0;
  scene.add(dust.points);

  // The visitor's character.
  const catalog = await progress.run('Przychodzi Twoja postać', 2, () => loadCatalog());
  const wanted = params.get('avatar') ?? readStored('goldenhour.avatar') ?? 'Male_Adult_01';
  const entry = catalog.avatars.find(a => a.id === wanted) ?? catalog.avatars[0]!;
  let avatar = await loadAvatar(entry, catalog);
  avatar.setClothes(storedClothes(avatar.entry.id));
  scene.add(avatar.root);
  const colliders: Collider[] = [
    // Trees by their trunk; bushes by their crown (about 0.38 of their height across the middle),
    // or the character walks half into the leaves.
    ...spots.map(t => (t.preset.startsWith('Bush') ? { x: t.x, z: t.z, r: t.height * 0.38, h: t.height } : { x: t.x, z: t.z, r: 0.22 + t.height * 0.018 })),
    // Props you cannot walk through (SOLID).
    ...placements()
      .filter(p => p.model in SOLID)
      .map(p => solidOf(p, SOLID[p.model]!)),
  ];
  const prompt = document.createElement('div');
  prompt.className = 'prompt';
  prompt.setAttribute('aria-live', 'polite');
  document.body.append(prompt);
  const PROMPTS: Record<Exclude<Prompt, null>, string> = {
    sit: '<kbd>E</kbd> usiądź',
    stand: '<kbd>E</kbd> wstań',
  };
  const showPrompt = (p: Prompt) => {
    if (p) prompt.innerHTML = PROMPTS[p];
    prompt.toggleAttribute('data-shown', p !== null);
  };
  // The pond and the forest ring are the garden's edges: there the way is blocked (and you slide along).
  // At the pond the ground must stand at least 0.22 m above the water, so the character stops half a
  // metre or more from the waterline and its feet stay dry (the pond's outline alone let it stand
  // among the rocks with its feet in the water).
  const shoreBlocked = (x: number, z: number) => {
    const d = pondDistance(x, z);
    return d < 0.35 || (d < 3 && heightAt(x, z) < POND.level + 0.22);
  };
  const player = createPlayer(camera, canvas, avatar, colliders, (x, z) => shoreBlocked(x, z) || !walkable(x, z), seats(), showPrompt);
  const forcedSpeed = params.has('speed') ? Number(params.get('speed')) : null;
  if (params.has('eyes-closed')) avatar.holdEyesClosed(true);
  if (params.has('top') || params.has('bottom')) {
    avatar.setClothes({ top: params.get('top') ? `#${params.get('top')}` : null, bottom: params.get('bottom') ? `#${params.get('bottom')}` : null });
  }

  const pipeline = createPipeline(renderer, scene, camera, settings, sunSource);
  const syncResolution = () => {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    water.setReflectionScale(settings.reflections, size.x, size.y);
    (dust.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio!.value = renderer.getPixelRatio();
  };
  syncResolution();
  // Count draw calls and triangles for the whole frame, not only the last post-processing pass.
  renderer.info.autoReset = false;
  /** While the performance test runs, it places the camera itself. */
  let benchmarking = false;
  let plainRender = false;
  // Start-screen camera (see updateWorld).
  let cinematic = 1;
  let cinematicTarget = 1;
  let cinematicAngle = 0.6;
  const cinePos = new THREE.Vector3();
  const cineTarget = new THREE.Vector3();
  const cineMatrix = new THREE.Matrix4();
  const cineQuat = new THREE.Quaternion();
  /** Set once the menus exist: what to do when the character picker closes. */
  let pickerClosed = () => undefined as void;
  /** Small per-frame jobs added later in start-up (time flowing). */
  const tickers: ((dt: number) => void)[] = [];
  const free = params.has('free') || (params.has('shot') && !params.has('player'));
  const walk = free ? createWalkCamera(camera, canvas) : null;
  const shot = SHOTS[Number(params.get('shot') ?? -1)] ?? SHOTS[0]!;
  if (walk) {
    walk.setPose(shot[0], shot[1], shot[2], shot[3]);
    avatar.root.visible = false;
  } else {
    // Camera yaw 0 looks towards -z; a character facing 0 looks towards +z.
    if (params.has('distance')) player.setDistance(Number(params.get('distance')));
    player.place(shot[0], shot[1], shot[2] + Math.PI, params.get('view') === 'front');
    if (params.has('look-camera')) avatar.lookAt(camera.position);
  }

  const frozenTime = params.has('time') ? Number(params.get('time')) : null;
  const clock = new THREE.Timer();
  let time = frozenTime ?? 0;

  let worldFrame = 0;
  const updateWorld = (dt: number) => {
    // Below Ultra the sun's shadows (even frames) and the pond's reflection (odd frames) are each
    // redrawn every other frame, taking turns so no frame pays for both. Both change slowly, and the
    // reflection is rippled: the difference does not show.
    worldFrame++;
    const everyFrame = settings.preset === 'ultra';
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = everyFrame || worldFrame % 2 === 0;
    for (const tick of tickers) tick(dt);
    sky.update(dt, camera);
    updateLight();
    // Light shafts only from a visible sun: they fade with clouds and go once it has set (from the
    // moon they made a glow round it the size of a second sun).
    sunDiscMaterial.color.copy(sky.lightColor).multiplyScalar(1.6 * THREE.MathUtils.clamp(sky.lightIntensity / 3, 0, 1) * THREE.MathUtils.smoothstep(sky.sunElevation, -3, 1));
    props.setNight(THREE.MathUtils.smoothstep(-sky.sunElevation, -6, 3) * 0.9 + sky.weather.fog * 0.1, camera.position);
    if (benchmarking) avatar.update(dt);
    else if (walk) walk.update(dt);
    else if (forcedSpeed !== null) {
      avatar.setSpeed(forcedSpeed);
      avatar.update(dt);
    } else player.update(dt);
    // Start screen: the camera drifts slowly round the garden; entering glides it down behind you.
    cinematic += (cinematicTarget - cinematic) * (1 - Math.exp(-dt * 1.4));
    if (cinematic > 0.002 && !walk && !benchmarking) {
      cinematicAngle += dt * 0.025;
      const a = cinematicAngle;
      cinePos.set(4 + Math.cos(a) * 30, 0, 2 + Math.sin(a) * 30);
      cinePos.y = heightAt(cinePos.x, cinePos.z) + 7.5;
      cineTarget.set(2, 2.5, -4);
      cineMatrix.lookAt(cinePos, cineTarget, THREE.Object3D.DEFAULT_UP);
      cineQuat.setFromRotationMatrix(cineMatrix);
      const e = cinematic * cinematic * (3 - 2 * cinematic);
      camera.position.lerp(cinePos, e);
      camera.quaternion.slerp(cineQuat, e);
    }
    const sunDistance = camera.far * 0.85;
    sunSource.position.copy(camera.position).addScaledVector(sky.skySunDirection, sunDistance);
    sunSource.scale.setScalar(sunDistance * 0.05);
    sunSource.updateMatrixWorld();
    dust.update(time, camera);
    dust.points.visible = settings.dust > 0 && sky.lightIntensity > 0.8;
    // Rain, and the ground that gets wet quickly and dries slowly.
    rain.setAmount(sky.weather.rain);
    rain.update(time, camera, rainLight.copy(sky.horizonColor).multiplyScalar(0.9));
    wetness += (sky.weather.rain - wetness) * (1 - Math.exp(-dt * (sky.weather.rain > wetness ? 0.25 : 0.03)));
    terrain.uniforms.wetness.value = wetness;
    water.setRain(sky.weather.rain);
    life.update(
      time,
      THREE.MathUtils.smoothstep(sky.sunElevation, 2, 12) * (1 - sky.weather.fog),
      THREE.MathUtils.smoothstep(-sky.sunElevation, 2, 10),
      sky.weather.rain,
    );
    sun.update(camera);
    grass.update(time, camera);
    water.update(time);
    treeSet.update(time);
    props.update(camera);
    // The reflection is small and rippled: simpler trees and no small plants look the same there.
    if (everyFrame || worldFrame % 2 === 1) {
      treeSet.setDetail(settings.detailDistance * 0.4);
      water.renderReflection(renderer, scene, camera, [grass.mesh, dust.points, rain.mesh, life.group, ...props.small]);
      treeSet.setDetail(settings.detailDistance);
    }
  };

  // Warm-up: compile every shader and draw a few frames while the loading screen is still up.
  progress.setLabel('Przygotowuję grafikę');
  await nextFrame();
  updateWorld(0);
  // Every shader the garden can need, prepared now rather than on its first appearance (which shows
  // as a stutter): three.js prepares only what is visible, so for this moment everything is shown,
  // the near and far version of every model, every tree detail level, rain, fireflies. Both versions
  // of each: with the lamps' lights (night) and without (day).
  const hidden: THREE.Object3D[] = [];
  scene.traverse(o => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  props.forceLamps(true);
  await renderer.compileAsync(scene, camera);
  props.forceLamps(false);
  await renderer.compileAsync(scene, camera);
  for (const o of hidden) o.visible = false;
  updateWorld(0);
  for (let i = 0; i < 3; i++) {
    pipeline.render(1 / 60);
    await nextFrame();
  }
  // Choosing a character: on the first visit, and with C at any time.
  let swapping = 0;
  let hintShown = false;
  const picker = createCharacterPicker({
    catalog,
    current: () => avatar.entry.id,
    canClose: () => true,
    onPick: async next => {
      if (next.id === avatar.entry.id) return;
      const ticket = ++swapping;
      const replacement = await loadAvatar(next, catalog);
      if (ticket !== swapping) {
        replacement.dispose();
        return;
      }
      const old = avatar;
      replacement.root.position.copy(old.root.position);
      replacement.root.rotation.copy(old.root.rotation);
      scene.add(replacement.root);
      scene.remove(old.root);
      old.dispose();
      avatar = replacement;
      avatar.setClothes(storedClothes(next.id));
      player.setAvatar(avatar);
      player.setPortrait(true);
      writeStored('goldenhour.avatar', next.id);
      picker.refresh();
      session.lookChanged();
    },
    currentClothes: () => avatar.clothes,
    onClothes: colours => {
      avatar.setClothes(colours);
      const all = readClothes();
      all[avatar.entry.id] = colours;
      writeStored('goldenhour.clothes', JSON.stringify(all));
      session.lookChanged();
    },
    onOpenChange: open => {
      player.setEnabled(!open && playing);
      player.setPortrait(open);
      if (!open) {
        writeStored('goldenhour.avatar', avatar.entry.id);
        pickerClosed();
      }
    },
  });
  // Time of day and weather: T.
  let weatherName: WeatherName = (Object.keys(WEATHERS) as WeatherName[]).find(k => WEATHERS[k] === startWeather) ?? 'clear';
  let flowing = readStored('goldenhour.flowing') === '1';
  let storeTimer = 0;
  const skyPanel = createSkyPanel({
    hour: () => sky.time,
    weather: () => weatherName,
    flowing: () => flowing,
    onHour: (hours, dragging) => {
      sky.setTime(hours, dragging);
      writeStored('goldenhour.hour', String(hours));
      session.setSky({ hour: hours, weather: weatherName });
    },
    onWeather: name => {
      weatherName = name;
      sky.setWeather(WEATHERS[name]);
      writeStored('goldenhour.weather', name);
      session.setSky({ hour: sky.time, weather: name });
    },
    onFlowing: on => {
      flowing = on;
      writeStored('goldenhour.flowing', on ? '1' : '0');
    },
    onOpenChange: () => undefined,
  });
  tickers.push(dt => {
    if (!flowing) return;
    // An hour of the garden in two minutes.
    sky.setTime(sky.time + dt / 120, true);
    skyPanel.refresh();
    storeTimer -= dt;
    if (storeTimer <= 0) {
      storeTimer = 10;
      writeStored('goldenhour.hour', String(sky.time));
    }
  });

  const applySettings = (next: GraphicsSettings, save = true) => {
    settings = next;
    if (save) saveGraphics(settings);
    pipeline.apply(settings);
    sun.apply(settings);
    grass.apply(settings);
    terrain.uniforms.grassRadius.value = settings.grassRadius;
    fog.density = fogDensity(settings.viewDistance);
    camera.far = settings.viewDistance * 1.6;
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
    dust.setCount(settings.dust);
    rain.setCount(settings.rainDrops);
    props.setDetail(settings.detailDistance);
    treeSet.setDetail(settings.detailDistance);
    syncResolution();
  };

  // ---------------------------------------------------------------- Menus

  let controls = loadControls();
  player.setControls(controls);
  let ui: InterfaceSettings = loadInterface();
  const fps = createFpsCounter();
  // Names above heads: yours now, the others' once you meet.
  let myName = loadName();
  const nameTags = createNameTags();
  const showMyName = () =>
    nameTags.set('me', myName, out => {
      if (!ui.ownNameTag || !playing || player.firstPerson || anyModal()) return false;
      avatar.head.getWorldPosition(out);
      out.y += 0.3;
      return true;
    });
  showMyName();

  // ---------------------------------------------------------------- Together (rooms on the server)

  const toasts = createToasts();
  const peoplePanel = createPeoplePanel();
  const remote = createRemotePeople(scene, catalog, nameTags, heightAt);
  const lookNow = () => ({ name: myName, avatar: avatar.entry.id, top: avatar.clothes.top, bottom: avatar.clothes.bottom });
  /** The room from the link this page was opened with (#pokoj=…), and what the server says about it. */
  const invited = invitation();
  let invite: RoomInfo | 'unknown' | null = invited ? 'unknown' : null;
  let knownInfo: RoomInfo[] = [];
  let busy: string | null = null;
  /** After creating a room: show its invitation link once inside. */
  let justCreated = false;
  let skySendTimer = 0;
  const ROOM_ERRORS: Record<string, string> = {
    'no-room': 'Tego pokoju nie ma na tym serwerze. Poproś o nowy link.',
    full: 'Pokój jest pełny.',
    busy: 'Serwer ma teraz za dużo pokoi albo próśb. Spróbuj za chwilę.',
    version: 'Ta wersja gry nie pasuje do serwera. Odśwież stronę.',
    invalid: 'Coś poszło nie tak z wiadomością do serwera.',
    'not-founder': 'Porę dnia i pogodę zmienia założyciel pokoju.',
  };
  const lockSky = () => skyPanel.setLocked(session.room && !session.founder ? 'Porę dnia i pogodę w tym pokoju ustawia jego założyciel.' : null);
  const refreshTogether = () => {
    together.show({ available: session.available, invite, rooms: knownInfo, busy });
    // Invited (and not in the room yet): joining is the first thing on the start screen.
    const slot = start.root.querySelector<HTMLElement>('.start__together')!;
    const nav = start.root.querySelector<HTMLElement>('.menu__buttons')!;
    const enter = start.root.querySelector<HTMLButtonElement>('[data-action="enter"]')!;
    const invitedNow = session.available && !!invite && !session.room;
    if (invitedNow) nav.before(slot);
    else nav.after(slot);
    enter.classList.toggle('button--main', !invitedNow);
    enter.textContent = session.room ? 'Wróć do ogrodu' : invitedNow ? 'Wejdź sam do ogrodu' : 'Wejdź do ogrodu';
    peoplePanel.show(session.room, session.people());
    pause.setInRoom(!!session.room);
    lockSky();
  };
  const askRooms = () => {
    const keys = loadKnownRooms().map(r => r.key);
    if (invited && !keys.includes(invited)) keys.unshift(invited);
    session.askInfo(keys);
  };
  const session = createSession({
    look: lookNow,
    avatar: () => avatar,
    remote,
    events: {
      change: () => {
        if (session.room && busy) {
          busy = null;
          // Joined from the start screen: walk in, next to the entrance but not inside someone else.
          if (start.isOpen) {
            const side = (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 1.8);
            const back = Math.random() * 1.5;
            const facing = SPAWN.yaw + Math.PI;
            player.place(SPAWN.x + Math.cos(SPAWN.yaw) * side + Math.sin(SPAWN.yaw) * back, SPAWN.z - Math.sin(SPAWN.yaw) * side + Math.cos(SPAWN.yaw) * back, facing);
            enterGarden();
          }
          if (justCreated) {
            justCreated = false;
            openRoomScreen();
          }
        }
        if (!session.room && session.status === 'online') askRooms();
        refreshTogether();
      },
      sky: (next, immediately) => {
        flowing = false;
        weatherName = next.weather;
        sky.setTime(next.hour, immediately);
        sky.setWeather(WEATHERS[next.weather], immediately);
        if (immediately) wetness = WEATHERS[next.weather].rain;
        skyPanel.refresh();
      },
      arrival: (name, entered) => toasts.show(entered ? `${name} przychodzi do ogrodu` : `${name} wychodzi z ogrodu`),
      info: rooms => {
        knownInfo = rooms.filter(r => loadKnownRooms().some(k => k.key === r.key));
        if (invited && invite === 'unknown') {
          invite = rooms.find(r => r.key === invited) ?? null;
          if (!invite) toasts.show(ROOM_ERRORS['no-room']!);
        }
        refreshTogether();
      },
      error: code => {
        busy = null;
        toasts.show(ROOM_ERRORS[code] ?? 'Coś poszło nie tak.');
        refreshTogether();
      },
      created: () => {
        justCreated = true;
      },
    },
  });
  const openRoomScreen = () => {
    const room = session.room;
    if (!room) return;
    if (pause.isOpen) pause.close();
    const token = session.founder ? founderToken(room.key) : undefined;
    roomScreen.show(room, inviteLink(room.key), token ? founderLink(room.key, token) : null);
    syncInput();
  };
  const roomScreen = createRoomScreen({
    leave: () => {
      roomScreen.close();
      session.leave();
      toasts.show('Wyszedłeś z pokoju. Jesteś w ogrodzie sam.');
      syncInput();
    },
    close: () => {
      roomScreen.close();
      syncInput();
    },
  });
  const createRoomScreen_ = createCreateRoomScreen({
    create: (name, capacity) => {
      createRoomScreen_.close();
      busy = 'Tworzę pokój…';
      session.create(name, capacity, { hour: sky.time, weather: weatherName });
      start.open();
      refreshTogether();
    },
    close: () => {
      createRoomScreen_.close();
      start.open();
    },
  });
  tickers.push(dt => {
    session.update(dt);
    remote.update(dt, camera.position);
    // The founder's flowing time reaches the others now and then; their sky glides after it.
    if (session.founder && flowing) {
      skySendTimer -= dt;
      if (skySendTimer <= 0) {
        skySendTimer = 5;
        session.setSky({ hour: sky.time, weather: weatherName });
      }
    }
  });

  const applyInterface = (next: InterfaceSettings) => {
    ui = next;
    nameTags.setVisible(ui.nameTags);
    document.documentElement.style.setProperty('--ui-scale', String(ui.scale));
    document.documentElement.toggleAttribute('data-reduced-motion', ui.reducedMotion);
    fps.setVisible(ui.fps);
  };
  applyInterface(ui);

  /** In the garden (playing) or on the start screen. */
  let playing = false;
  let returnTo: 'start' | 'pause' | null = null;
  const anyModal = () =>
    start.isOpen || pause.isOpen || settingsScreen.isOpen || controlsScreen.isOpen || picker.isOpen || bench.isOpen || roomScreen.isOpen || createRoomScreen_.isOpen;
  const syncInput = () => player.setEnabled(playing && !anyModal());

  const enterGarden = () => {
    start.close();
    playing = true;
    cinematicTarget = 0;
    // First visit: choose who you are, then walk in.
    if (!readStored('goldenhour.avatar') && !params.has('avatar')) picker.open();
    else if (ui.hints && !hintShown) {
      showHint();
      hintShown = true;
    }
    syncInput();
  };
  const openFrom = (from: 'start' | 'pause', open: () => void) => {
    returnTo = from;
    (from === 'start' ? start : pause).close();
    open();
    syncInput();
  };
  const backFromSubscreen = () => {
    const to = returnTo;
    returnTo = null;
    if (to === 'start') start.open();
    else if (to === 'pause') pause.open();
    syncInput();
  };

  const start = createStartScreen(
    {
      name: name => {
        myName = name;
        saveName(name);
        showMyName();
        session.lookChanged();
        refreshTogether();
      },
      enter: enterGarden,
      character: () => {
        start.close();
        cinematicTarget = 0;
        returnTo = 'start';
        picker.open();
      },
      sky: () => skyPanel.open(),
      settings: () => openFrom('start', () => settingsScreen.open()),
      controls: () => openFrom('start', () => controlsScreen.open()),
    },
    `wersja ${__APP_VERSION__}`,
    myName,
  );
  const together = createTogetherSection(start.root.querySelector<HTMLElement>('.start__together')!, {
    join: key => {
      busy = 'Łączę z pokojem…';
      session.join(key);
      refreshTogether();
    },
    create: () => {
      start.close();
      createRoomScreen_.openWith(myName ? `Ogród: ${myName}` : 'Nasz ogród');
    },
  });
  const pause = createPauseMenu({
    resume: () => {
      pause.close();
      syncInput();
    },
    room: () => openRoomScreen(),
    character: () => {
      pause.close();
      picker.open();
    },
    sky: () => {
      pause.close();
      skyPanel.open();
      syncInput();
    },
    settings: () => openFrom('pause', () => settingsScreen.open()),
    controls: () => openFrom('pause', () => controlsScreen.open()),
    mainMenu: () => {
      pause.close();
      playing = false;
      cinematicTarget = 1;
      start.open();
      syncInput();
    },
  });
  const settingsScreen = createSettingsScreen({
    graphics: () => settings,
    onGraphics: applySettings,
    controls: () => controls,
    onControls: next => {
      controls = next;
      saveControls(controls);
      player.setControls(controls);
    },
    interface: () => ui,
    onInterface: next => {
      applyInterface(next);
      saveInterface(next);
    },
    onBenchmark: () => {
      // The test takes the settings' place; closing it goes back to the same menu.
      settingsScreen.hide();
      bench.show(null);
      bench.open();
      syncInput();
    },
    onClose: backFromSubscreen,
  });

  // ---------------------------------------------------------------- Performance test

  const gl = renderer.getContext() as WebGL2RenderingContext;
  const onePixel = new Uint8Array(4);
  let before: { hour: number; weather: WeatherName; wetness: number } | null = null;
  const lookYaw = new THREE.Euler();
  const hooks: BenchmarkHooks = {
    gl,
    sync() {
      // Through three.js, so its record of the bound framebuffer stays true.
      renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
    },
    async prepare() {
      await sky.preloadAll();
    },
    setScene(testScene, walked, light) {
      if (!before) before = { hour: sky.time, weather: weatherName, wetness };
      if (light) {
        sky.setTime(testScene.hour, true);
        sky.setWeather(WEATHERS[testScene.weather], true);
        wetness = WEATHERS[testScene.weather].rain;
      }
      const [sx, sz, yaw, pitch] = SHOTS[testScene.view]!;
      // Camera yaw 0 looks towards -z.
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const x = sx + fx * walked;
      const z = sz + fz * walked;
      camera.position.set(x, heightAt(x, z) + 1.62, z);
      camera.quaternion.setFromEuler(lookYaw.set(pitch, yaw, 0, 'YXZ'));
      camera.updateMatrixWorld();
      // Your character a few steps ahead, walking the same way, as in the game.
      const ax = x + fx * 3.2;
      const az = z + fz * 3.2;
      avatar.root.position.set(ax, heightAt(ax, az), az);
      avatar.root.rotation.y = yaw + Math.PI;
      avatar.root.updateMatrixWorld(true);
      // Not standing in the pond: there the character stays out of the picture.
      avatar.root.visible = pondDistance(ax, az) >= 0.35;
      avatar.setSpeed(walked > 0 ? 1.3 : 0);
    },
    restore() {
      if (before) {
        sky.setTime(before.hour, true);
        sky.setWeather(WEATHERS[before.weather], true);
        wetness = before.wetness;
        before = null;
      }
      avatar.root.visible = true;
      avatar.setSpeed(0);
    },
    drawFrame(dt) {
      renderer.info.reset();
      time += dt;
      updateWorld(dt);
      if (plainRender) renderer.render(scene, camera);
      else pipeline.render(dt);
    },
    // During the test settings are tried, not saved.
    applySettings: next => applySettings(next, false),
    without(part: Part, off) {
      // Back on means back to what the preset has (Niskie has no grass at all).
      if (part === 'grass') grass.mesh.visible = !off && settings.grassBlades > 0;
      else if (part === 'trees') treeSet.group.visible = !off;
      else if (part === 'shadows') renderer.shadowMap.enabled = !off && settings.shadowMapSize > 0;
      else if (part === 'effects') plainRender = off;
      else if (part === 'reflection') {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        water.setReflectionScale(off ? 0 : settings.reflections, size.x, size.y);
      }
    },
    nextFrame,
    progress: (label, fraction, left) => benchProgress(label, fraction, left),
    cancelled: () => benchCancel,
  };
  let benchCancel = false;
  let benchProgress = (label: string, fraction: number, left: number | null) => bench.progress(label, fraction, left);
  const runTest = async (quick: boolean) => {
    benchmarking = true;
    benchCancel = false;
    const previous = settings;
    try {
      return await runBenchmark(hooks, previous, { quick, short: params.has('bench-short') });
    } finally {
      applySettings(previous, false);
      benchmarking = false;
    }
  };
  const bench = createBenchmarkScreen({
    run: () => {
      runTest(false).then(
        result => bench.show(result),
        err => {
          // Przerwij: back to the start of the test screen.
          if (!(err instanceof BenchmarkCancelled)) console.error(err);
          bench.show(null);
        },
      );
    },
    cancel: () => {
      benchCancel = true;
    },
    apply: preset => {
      applySettings({ ...presetSettings(preset), bloom: settings.bloom, fov: settings.fov, fpsLimit: settings.fpsLimit });
      bench.close();
      backFromSubscreen();
    },
    close: () => {
      bench.close();
      backFromSubscreen();
    },
  });
  const controlsScreen = createControlsScreen(() => {
    controlsScreen.close();
    backFromSubscreen();
  });
  const gestureMenu = createGestureMenu(
    g => {
      avatar.gesture(g);
      session.gesture(g);
    },
    () => {
      gestureMenu.close();
      syncInput();
    },
  );
  // The picker was made before the menus: when it closes, go back where it was opened from.
  pickerClosed = () => {
    if (returnTo === 'start') {
      returnTo = null;
      cinematicTarget = 1;
      start.open();
    } else if (playing && ui.hints && !hintShown) {
      showHint();
      hintShown = true;
    }
    syncInput();
  };

  window.addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape') {
      if (gestureMenu.isOpen) gestureMenu.close();
      else if (skyPanel.isOpen) skyPanel.close();
      else if (playing && !anyModal()) {
        pause.open();
        syncInput();
      }
      e.preventDefault();
    } else if ((e.key === '?' || e.code === 'F1') && !e.repeat && playing && !anyModal()) {
      // Help: the keys, over the garden; closing it goes straight back.
      e.preventDefault();
      if (gestureMenu.isOpen) gestureMenu.close();
      returnTo = null;
      controlsScreen.open();
      syncInput();
    } else if (e.code === 'KeyQ' && !e.repeat && playing && !anyModal()) {
      // The player waves by itself (player.ts); the others see it too.
      session.gesture('wave');
    } else if (e.code === 'KeyG' && !e.repeat && playing && !anyModal()) {
      if (gestureMenu.isOpen) gestureMenu.close();
      else gestureMenu.open();
    }
  });

  // First visit: measure this computer and pick the graphics quality for it (about ten seconds,
  // still behind the loading screen). Friends with laptops never have to open the settings.
  const firstVisit = !readStored('goldenhour.graphics') && !params.has('preset') && !navigator.webdriver;
  if (firstVisit) {
    benchProgress = () => progress.setLabel('Dobieram jakość grafiki do komputera');
    const result = await runTest(true);
    applySettings({ ...presetSettings(result.recommended), bloom: settings.bloom, fov: settings.fov });
    benchProgress = (label, fraction, left) => bench.progress(label, fraction, left);
  }
  loading.done();

  // Tests and screenshots go straight into the garden; everyone else starts at the start screen.
  if (walk || params.has('player') || params.has('play')) {
    playing = true;
    cinematicTarget = 0;
    cinematic = 0;
    syncInput();
  } else {
    start.open();
    syncInput();
  }

  window.addEventListener('resize', () => {
    pipeline.resize();
    syncResolution();
  });

  /*
    Automatic resolution: when the last two seconds ran under 55 frames per
    second, draw at a slightly lower resolution (down to 70% of the chosen one);
    when it has run at a steady 60 for a while, go back up a step. Steps are
    small and slow, so the change is hard to notice, and it never goes above
    what the player chose.
  */
  let dynScale = 1;
  let windowTime = 0;
  let windowFrames = 0;
  let calmFor = 0;
  let holdUntil = 0;
  let clockTime = 0;
  const autoResolution = (dt: number) => {
    clockTime += dt;
    // Not under automation (screenshots run in a slow software renderer and must keep their size).
    if (!settings.autoResolution || navigator.webdriver) {
      if (dynScale !== 1) pipeline.setDynamicScale((dynScale = 1));
      return;
    }
    windowTime += dt;
    windowFrames++;
    if (windowTime < 2) return;
    const fpsNow = windowFrames / windowTime;
    windowTime = 0;
    windowFrames = 0;
    const target = settings.fpsLimit || 60;
    if (fpsNow < target * 0.92 && dynScale > 0.7) {
      dynScale = Math.max(0.7, dynScale - 0.08);
      pipeline.setDynamicScale(dynScale);
      calmFor = 0;
      holdUntil = clockTime + 10;
    } else if (fpsNow >= target * 0.975) {
      calmFor += 2;
      if (calmFor >= 8 && dynScale < 1 && clockTime > holdUntil) {
        dynScale = Math.min(1, dynScale + 0.05);
        pipeline.setDynamicScale(dynScale);
        calmFor = 0;
        // Going up and straight back down again: stay put for longer next time.
        holdUntil = clockTime + 30;
      }
    } else calmFor = 0;
  };

  let nextDue = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (benchmarking) return;
    // Frame limit: frames are due on a fixed schedule, so the average is exactly the limit even on a
    // 144 or 200 Hz screen, whose refreshes do not divide evenly into 1/60 s (on 200 Hz: every 15 ms
    // and 20 ms in turn). Skipping "too soon after the last one" gave 67 there (every 15 ms).
    if (settings.fpsLimit > 0) {
      const interval = 1000 / settings.fpsLimit;
      if (now < nextDue - 1) return;
      nextDue = now - nextDue > interval ? now + interval : nextDue + interval;
    }
    clock.update();
    const dt = Math.min(clock.getDelta(), 0.1);
    if (frozenTime === null) time += dt;
    // Reset first, so the pond's reflection pass is counted too.
    renderer.info.reset();
    updateWorld(dt);
    autoResolution(dt);
    pipeline.render(dt);
    nameTags.update(camera);
    fps.frame(dt);
  };
  requestAnimationFrame(frame);

  (window as unknown as { goldenhour: unknown }).goldenhour = { ready: true, renderer, scene, camera, player, Box3: THREE.Box3, Vector3: THREE.Vector3, get avatar() { return avatar; } };
}

function readClothes(): Record<string, ClothesColours> {
  try {
    return JSON.parse(readStored('goldenhour.clothes') ?? '{}') as Record<string, ClothesColours>;
  } catch {
    return {};
  }
}

function storedClothes(id: string): ClothesColours {
  const c = readClothes()[id];
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  return { top: hex(c?.top), bottom: hex(c?.bottom) };
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private windows may refuse storage; the choice then lasts for this visit only.
  }
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function showHint(): void {
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.innerHTML =
    '<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> chodzenie · <kbd>Spacja</kbd> skok · <kbd>E</kbd> usiądź · <kbd>Q</kbd> pomachaj · <kbd>G</kbd> gesty · <kbd>?</kbd> wszystkie klawisze · <kbd>Esc</kbd> menu';
  document.body.append(hint);
  window.setTimeout(() => (hint.dataset.hidden = ''), 9000);
  window.setTimeout(() => hint.remove(), 11000);
}

start().catch(err => {
  console.error(err);
  loading.fail('Nie udało się wczytać ogrodu. Odśwież stronę, a jeśli to nie pomoże, napisz do Michała.');
});
