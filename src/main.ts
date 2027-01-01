/*
  Entry point: loads the garden step by step behind the loading screen, warms up
  every shader so the first seconds are smooth, then lets the visitor walk.

  URL parameters (for testing and screenshots):
    ?preset=low|medium|high|ultra   graphics preset for this visit
    ?shot=0..5                      start at one of the fixed viewpoints
    ?time=<seconds>                 freeze the wind at this moment
*/
import './styles/main.css';
import * as THREE from 'three';
import { createWalkCamera } from './camera/walk-camera.ts';
import { Progress } from './core/progress.ts';
import { createPipeline, createRenderer } from './render/pipeline.ts';
import { PRESET_LABELS, PRESETS, loadGraphics, presetSettings, saveGraphics, type GraphicsSettings, type PresetName } from './settings/graphics.ts';
import { showLoading } from './ui/loading.ts';
import { createGrass } from './world/grass.ts';
import { SPAWN, placements, trees } from './world/layout.ts';
import { createProps } from './world/props.ts';
import { createSky } from './world/sky.ts';
import { SUN_COLOR, SUN_INTENSITY, createSunlight } from './world/sunlight.ts';
import { buildMasks, createTerrain } from './world/terrain.ts';
import { createTrees } from './world/trees.ts';
import { createWater } from './world/water.ts';

const params = new URLSearchParams(location.search);
const progress = new Progress();
const loading = showLoading(progress);

/** Lets the loading screen paint before a long synchronous step. */
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** Fixed viewpoints: x, z, yaw, pitch. */
const SHOTS: [number, number, number, number][] = [
  [SPAWN.x, SPAWN.z, SPAWN.yaw, -0.04],
  [4, 14, 0.75, 0.02],
  [-1, -27.5, -1.35, -0.1],
  [-31, -30, -2.37, -0.18],
  [-31, 19, 0.7, -0.12],
  [-6, 4, 0.6, -0.32],
];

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

  const sky = await progress.run('Rozświetlam niebo', 2, () => createSky(renderer));
  scene.add(sky.dome);
  scene.environment = sky.environment;
  // The sky light fills the shadows; a little under 1 keeps the low sun the main light.
  scene.environmentIntensity = 0.72;
  const fog = new THREE.FogExp2(sky.horizonColor.clone().multiplyScalar(0.92), fogDensity(settings.viewDistance));
  scene.fog = fog;

  const sun = createSunlight(scene, sky.sunDirection, settings);
  const sunRadiance = SUN_COLOR.clone().multiplyScalar(SUN_INTENSITY * 0.35);

  const terrain = await progress.run('Kładę ziemię i żwir', 3, () => createTerrain(masks, settings));
  scene.add(terrain.mesh);

  const water = createWater(masks);
  scene.add(water.mesh);

  const grass = createGrass(masks, sky.sunDirection, sunRadiance, settings);
  scene.add(grass.mesh);

  const treeSet = await progress.run('Sadzę drzewa', 3, async () => {
    await nextFrame();
    return createTrees(spots, sky.sunDirection, sunRadiance);
  });
  scene.add(treeSet.group);

  const props = await progress.run('Stawiam ławki i kwiaty', 4, () => createProps(placements()));
  scene.add(props.group);

  const pipeline = createPipeline(renderer, scene, camera, settings);
  // Count draw calls and triangles for the whole frame, not only the last post-processing pass.
  renderer.info.autoReset = false;
  const walk = createWalkCamera(camera, canvas);
  const shot = SHOTS[Number(params.get('shot') ?? -1)] ?? SHOTS[0]!;
  walk.setPose(shot[0], shot[1], shot[2], shot[3]);

  const frozenTime = params.has('time') ? Number(params.get('time')) : null;
  const clock = new THREE.Timer();
  let time = frozenTime ?? 0;

  const updateWorld = (dt: number) => {
    walk.update(dt);
    sky.follow(camera);
    sun.update(camera);
    grass.update(time, camera);
    water.update(time);
    treeSet.update(time);
  };

  // Warm-up: compile every shader and draw a few frames while the loading screen is still up.
  progress.setLabel('Przygotowuję grafikę');
  await nextFrame();
  updateWorld(0);
  await renderer.compileAsync(scene, camera);
  for (let i = 0; i < 3; i++) {
    pipeline.render(1 / 60);
    await nextFrame();
  }
  loading.done();
  showHint();

  const applySettings = (next: GraphicsSettings) => {
    settings = next;
    saveGraphics(settings);
    pipeline.apply(settings);
    sun.apply(settings);
    grass.apply(settings);
    terrain.uniforms.grassRadius.value = settings.grassRadius;
    fog.density = fogDensity(settings.viewDistance);
    camera.far = settings.viewDistance * 1.6;
    camera.updateProjectionMatrix();
    showQuality(PRESET_LABELS[settings.preset as PresetName] ?? 'Własne');
  };

  window.addEventListener('keydown', e => {
    const presets: PresetName[] = ['low', 'medium', 'high', 'ultra'];
    const index = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (index >= 0) applySettings(presetSettings(presets[index]!));
  });
  window.addEventListener('resize', () => pipeline.resize());

  const frame = () => {
    clock.update();
    const dt = Math.min(clock.getDelta(), 0.1);
    if (frozenTime === null) time += dt;
    updateWorld(dt);
    renderer.info.reset();
    pipeline.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  (window as unknown as { goldenhour: unknown }).goldenhour = { ready: true, renderer, scene, camera };
}

function showHint(): void {
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.innerHTML = '<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> spacer · przytrzymaj mysz, żeby się rozejrzeć · <kbd>Shift</kbd> szybciej · <kbd>1</kbd>–<kbd>4</kbd> jakość grafiki';
  document.body.append(hint);
  window.setTimeout(() => (hint.dataset.hidden = ''), 9000);
  window.setTimeout(() => hint.remove(), 11000);
}

let qualityTimer = 0;
function showQuality(label: string): void {
  let el = document.querySelector<HTMLElement>('.quality');
  if (!el) {
    el = document.createElement('div');
    el.className = 'quality';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = `Jakość grafiki: ${label}`;
  el.dataset.shown = '';
  window.clearTimeout(qualityTimer);
  qualityTimer = window.setTimeout(() => el && delete el.dataset.shown, 2200);
}

start().catch(err => {
  console.error(err);
  loading.fail('Nie udało się wczytać ogrodu. Odśwież stronę, a jeśli to nie pomoże, napisz do Michała.');
});
