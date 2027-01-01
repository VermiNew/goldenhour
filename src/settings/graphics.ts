/*
  Graphics presets, like in any ordinary game: Niskie, Średnie, Wysokie, Ultra.
  Each preset is a full set of values; "custom" keeps whatever the player set.
  Targets (docs/vision.md): Ultra stays smooth on an i5-4590 + GTX 1050 Ti,
  Niskie on a laptop with integrated graphics.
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
    renderScale: 0.75,
    maxPixelRatio: 1,
    shadowMapSize: 1024,
    shadowArea: 40,
    ambientOcclusion: 'off',
    antialiasing: 'off',
    grassBlades: 0,
    grassRadius: 0,
    viewDistance: 260,
    autoResolution: true,
    rainDrops: 1500,
    detailDistance: 0.6,
    reflections: 0,
    lightShafts: false,
    dust: 0,
    forestTrees: 90,
    groundTextureSize: 512,
    anisotropy: 2,
  },
  medium: {
    renderScale: 1,
    maxPixelRatio: 1,
    shadowMapSize: 2048,
    shadowArea: 60,
    ambientOcclusion: 'low',
    antialiasing: 'smaa',
    grassBlades: 30_000,
    grassRadius: 14,
    viewDistance: 340,
    autoResolution: true,
    rainDrops: 3000,
    detailDistance: 0.8,
    reflections: 0,
    lightShafts: false,
    dust: 250,
    forestTrees: 140,
    groundTextureSize: 1024,
    anisotropy: 4,
  },
  high: {
    renderScale: 1,
    maxPixelRatio: 1.25,
    shadowMapSize: 4096,
    shadowArea: 80,
    ambientOcclusion: 'high',
    antialiasing: 'smaa',
    grassBlades: 70_000,
    grassRadius: 20,
    viewDistance: 420,
    autoResolution: true,
    rainDrops: 6000,
    detailDistance: 1,
    reflections: 0.5,
    lightShafts: true,
    dust: 500,
    forestTrees: 190,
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
  return { ...PRESETS[name], preset: name, base: name, bloom: DEFAULT_BLOOM, fov: DEFAULT_FOV };
}

const STORAGE_KEY = 'goldenhour.graphics';

export function loadGraphics(fallback: PresetName): GraphicsSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<GraphicsSettings>;
      const start = saved.preset && saved.preset !== 'custom' ? saved.preset : (saved.base ?? fallback);
      return { ...presetSettings(start), ...saved };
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
