/*
  Graphics presets, like in any ordinary game: Niskie, Średnie, Wysokie, Ultra.
  Each preset is a full set of values; "custom" keeps whatever the player set.
  Targets: Wysokie at 60 frames per second on a GTX 1050 Ti with room to spare,
  Niskie on 13th-generation Intel integrated graphics, and on both enough left
  for the webcam body tracking (see src/render/benchmark.ts, FRAME_BUDGET_MS).
*/
export type PresetName = 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsSettings {
  preset: PresetName | 'custom';
  /** The preset a custom setup started from: its values are the defaults the ↺ buttons go back to. */
  base: PresetName;
  /** Fraction of the window's pixels the scene is drawn at (before the device pixel ratio cap). */
  renderScale: number;
  /** Highest device pixel ratio used, so 4K laptop screens do not draw 4× the pixels. */
  maxPixelRatio: number;
  /** Side of the sun's shadow map in texels; 0 turns shadows off. */
  shadowMapSize: 0 | 1024 | 2048 | 4096;
  /** Width of the area around the visitor that gets sun shadows, metres. */
  shadowArea: number;
  /** low: half resolution, fast; high: half resolution, finer; full: full resolution. */
  ambientOcclusion: 'off' | 'low' | 'high' | 'full';
  /** Lowers the resolution a little, only while the computer cannot keep 60 frames per second. */
  autoResolution: boolean;
  /** Most frames drawn per second (0: as many as the screen shows). Fewer frames, less work for the computer. */
  fpsLimit: 0 | 30 | 45 | 60;
  antialiasing: 'off' | 'smaa';
  /** Glow strength 0..1. Kept low by default: strong glow washes out faces and the sky. */
  bloom: number;
  /** Tufts of grass (three blades each) drawn around the visitor. 0 leaves the lawn as a painted ground. */
  grassBlades: number;
  /** Radius around the visitor that has real grass blades, metres. */
  grassRadius: number;
  /** How far the camera sees before the haze takes over, metres. */
  viewDistance: number;
  /** Pond reflections: fraction of the screen resolution the mirrored scene is drawn at; 0 reflects only the sky. */
  reflections: number;
  /** Light shafts from the low sun through trees and over the hill. */
  lightShafts: boolean;
  /** Specks of dust and pollen that light up against the sun. */
  dust: number;
  /** How far from the camera models keep their full detail, relative to the default. */
  detailDistance: number;
  /** Raindrops around the visitor when it rains. */
  rainDrops: number;
  /** Trees in the forest ring around the garden. */
  forestTrees: number;
  /** Texture resolution for the ground. */
  groundTextureSize: 512 | 1024;
  anisotropy: number;
  fov: number;
}

export const PRESETS: Record<PresetName, Omit<GraphicsSettings, 'preset' | 'base' | 'fov' | 'bloom'>> = {
  low: {
    renderScale: 0.7,
    maxPixelRatio: 1,
    shadowMapSize: 1024,
    shadowArea: 36,
    ambientOcclusion: 'off',
    antialiasing: 'off',
    grassBlades: 0,
    grassRadius: 0,
    viewDistance: 240,
    autoResolution: true,
    fpsLimit: 60,
    rainDrops: 1500,
    detailDistance: 0.55,
    reflections: 0,
    lightShafts: false,
    dust: 0,
    forestTrees: 80,
    groundTextureSize: 512,
    anisotropy: 2,
  },
  medium: {
    renderScale: 0.85,
    maxPixelRatio: 1,
    shadowMapSize: 2048,
    shadowArea: 50,
    ambientOcclusion: 'low',
    antialiasing: 'smaa',
    grassBlades: 24_000,
    grassRadius: 12,
    viewDistance: 320,
    autoResolution: true,
    fpsLimit: 60,
    rainDrops: 3000,
    detailDistance: 0.75,
    reflections: 0,
    lightShafts: false,
    dust: 200,
    forestTrees: 130,
    groundTextureSize: 1024,
    anisotropy: 4,
  },
  high: {
    renderScale: 1,
    maxPixelRatio: 1.25,
    shadowMapSize: 4096,
    shadowArea: 70,
    ambientOcclusion: 'high',
    antialiasing: 'smaa',
    grassBlades: 60_000,
    grassRadius: 18,
    viewDistance: 420,
    autoResolution: true,
    fpsLimit: 60,
    rainDrops: 6000,
    detailDistance: 1,
    reflections: 0.5,
    lightShafts: true,
    dust: 500,
    forestTrees: 150,
    groundTextureSize: 1024,
    anisotropy: 8,
  },
  ultra: {
    renderScale: 1,
    maxPixelRatio: 1.5,
    shadowMapSize: 4096,
    shadowArea: 100,
    ambientOcclusion: 'full',
    antialiasing: 'smaa',
    grassBlades: 130_000,
    grassRadius: 27,
    viewDistance: 480,
    autoResolution: true,
    fpsLimit: 60,
    rainDrops: 9000,
    detailDistance: 1.5,
    reflections: 0.75,
    lightShafts: true,
    dust: 700,
    forestTrees: 240,
    groundTextureSize: 1024,
    anisotropy: 16,
  },
};

export const DEFAULT_BLOOM = 0.3;
export const DEFAULT_FOV = 60;

export function presetSettings(name: PresetName): GraphicsSettings {
  // Niskie has no glow: its blur passes cost integrated graphics more than they give.
  return { ...PRESETS[name], preset: name, base: name, bloom: name === 'low' ? 0 : DEFAULT_BLOOM, fov: DEFAULT_FOV };
}

const STORAGE_KEY = 'goldenhour.graphics';

export function loadGraphics(fallback: PresetName): GraphicsSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<GraphicsSettings>;
      if (saved.preset && saved.preset !== 'custom') {
        // A named preset always means its current values (presets get retuned between versions);
        // only the personal choices that are not part of a preset carry over.
        const personal: Partial<GraphicsSettings> = {};
        for (const key of ['bloom', 'fov', 'fpsLimit', 'autoResolution'] as const) {
          if (saved[key] !== undefined) (personal as Record<string, unknown>)[key] = saved[key];
        }
        return { ...presetSettings(saved.preset), ...personal };
      }
      return { ...presetSettings(saved.base ?? fallback), ...saved };
    }
  } catch {
    // Storage can be unavailable (private mode) or hold something unreadable: use the preset.
  }
  return presetSettings(fallback);
}

export function saveGraphics(settings: GraphicsSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Not fatal: the setting lasts for this session only.
  }
}

export const PRESET_LABELS: Record<PresetName, string> = {
  low: 'Niskie',
  medium: 'Średnie',
  high: 'Wysokie',
  ultra: 'Ultra',
};

/** Settings that only take effect the next time the garden loads (they rebuild big things). */
export const NEEDS_RELOAD: (keyof GraphicsSettings)[] = ['forestTrees', 'groundTextureSize', 'anisotropy'];
