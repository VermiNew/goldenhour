/*
  How a frame is drawn: the renderer, the sun's shadow, and the post-processing
  chain (ambient occlusion, a soft glow, antialiasing, film-like tone mapping and
  a gentle warm grade). All of it follows the graphics settings.
*/
import { N8AOPostPass } from 'n8ao';
import {
  BloomEffect,
  BrightnessContrastEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  KernelSize,
  HueSaturationEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  type Effect,
} from 'postprocessing';
import * as THREE from 'three';
import type { GraphicsSettings } from '../settings/graphics.ts';

export interface Pipeline {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  apply(settings: GraphicsSettings): void;
  /** Automatic resolution: draws at this fraction of the chosen resolution (1 = as chosen). */
  setDynamicScale(factor: number): void;
  resize(): void;
  render(delta: number): void;
}

export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Tone mapping happens in the post-processing chain, once, for the whole picture.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

export function createPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  settings: GraphicsSettings,
  /** A small disc where the sun is in the sky; light shafts stream from it. Kept out of the scene itself. */
  sunSource: THREE.Mesh,
): Pipeline {
  let composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  let current = settings;
  /** Automatic resolution (see main.ts): a factor under renderScale, 1 when the computer keeps up. */
  let dynamicScale = 1;

  const build = (s: GraphicsSettings) => {
    composer.dispose();
    composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    composer.addPass(new RenderPass(scene, camera));

    if (s.ambientOcclusion !== 'off') {
      const { width, height } = renderer.getDrawingBufferSize(new THREE.Vector2());
      const ao = new N8AOPostPass(scene, camera, width, height);
      ao.configuration.gammaCorrection = false;
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.color = new THREE.Color(0.08, 0.06, 0.04);
      // Half resolution for all but the top setting: after N8AO's upsampling it looks the same and
      // costs a quarter of the work, the biggest single saving on a GTX 1050 Ti.
      ao.configuration.halfRes = s.ambientOcclusion !== 'full';
      ao.setQualityMode(s.ambientOcclusion === 'low' ? 'Performance' : 'Medium');
      composer.addPass(ao);
    }

    const effects: Effect[] = [];
    if (s.lightShafts) {
      // Soft, warm shafts: only where the sun is actually blocked by the hill, the trees or the forest.
      const rays = new GodRaysEffect(camera, sunSource, {
          resolutionScale: 0.5,
          kernelSize: KernelSize.SMALL,
          blur: true,
          density: 0.94,
          decay: 0.93,
          weight: 0.32,
          exposure: 0.42,
          samples: 36,
          clampMax: 1,
        });
      // Its extra passes cost a lot and show nothing when the sun is behind the camera, well off
      // screen, below the horizon or lost in clouds: skip them then and let the shafts fade out.
      const update = rays.update.bind(rays);
      const toSun = new THREE.Vector3();
      const view = new THREE.Vector3();
      let strength = 0;
      rays.update = (r, input, dt) => {
        camera.getWorldDirection(view);
        toSun.copy(sunSource.position).sub(camera.position).normalize();
        const disc = sunSource.material as THREE.MeshBasicMaterial;
        const lit = Math.max(disc.color.r, disc.color.g, disc.color.b);
        const facing = THREE.MathUtils.smoothstep(view.dot(toSun), 0.35, 0.6) * THREE.MathUtils.clamp(lit * 2, 0, 1);
        strength += (facing - strength) * Math.min(1, (dt ?? 0.016) * 4);
        rays.blendMode.opacity.value = strength;
        if (strength > 0.01) update(r, input, dt);
      };
      effects.push(rays);
    }
    if (s.bloom > 0) {
      // Six blur levels below Ultra instead of eight: the two widest add a haze nobody notices, and cost.
      effects.push(new BloomEffect({ intensity: s.bloom * 1.4, luminanceThreshold: 1.1, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.72, levels: s.preset === 'ultra' ? 8 : 6 }));
    }
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    // A warm, slightly soft late-summer grade. Subtle on purpose.
    effects.push(new HueSaturationEffect({ saturation: 0.06, hue: 0 }));
    effects.push(new BrightnessContrastEffect({ brightness: 0.0, contrast: 0.06 }));
    effects.push(new VignetteEffect({ offset: 0.32, darkness: 0.42 }));
    composer.addPass(new EffectPass(camera, ...effects));
    if (s.antialiasing === 'smaa') composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
  };

  const resize = () => {
    const canvas = renderer.domElement;
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, current.maxPixelRatio) * current.renderScale * dynamicScale;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    composer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const setDynamicScale = (f: number) => {
    if (Math.abs(f - dynamicScale) < 1e-3) return;
    dynamicScale = f;
    resize();
  };

  const apply = (s: GraphicsSettings) => {
    current = s;
    renderer.shadowMap.enabled = s.shadowMapSize > 0;
    build(s);
    resize();
  };

  apply(settings);

  return {
    setDynamicScale,
    renderer,
    get composer() {
      return composer;
    },
    apply,
    resize,
    render(delta: number) {
      composer.render(delta);
    },
  };
}
