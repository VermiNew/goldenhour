/*
  "Test wydajności": measures how long this computer really needs to draw one
  frame, for each preset and for each big part of the picture.

  Browsers never show more frames than the screen refreshes, so frames per
  second cannot tell a computer that is bored from one that is at its limit.
  Instead each frame is drawn and then waited for: reading back a single
  pixel makes the browser wait until the graphics card has really finished
  (gl.finish does not: Chrome returns at once). The time from the start of
  drawing to the end of the wait is the frame's real cost, in milliseconds.
  16.7 ms is the whole budget of a 60 Hz frame.

  The garden must leave room for the browser, the webcam body tracking and
  voice, so a preset counts as fitting when it needs at most ~60% of the
  frame (10 ms).
*/
import type { GraphicsSettings, PresetName } from '../settings/graphics.ts';
import { presetSettings } from '../settings/graphics.ts';

/** Share of a 60 Hz frame the garden may use, leaving the rest for tracking, voice and the browser. */
export const FRAME_BUDGET_MS = 10;

export interface BenchmarkHooks {
  gl: WebGL2RenderingContext;
  /** Waits until the graphics card has finished everything drawn so far (reads back one pixel). */
  sync(): void;
  /** Places the camera at a fixed test viewpoint (0…views-1). */
  setView(index: number): void;
  views: number;
  /** Draws one full frame (world update with a fixed step, then the picture). */
  drawFrame(): void;
  applySettings(settings: GraphicsSettings): void;
  /** Turns one part of the picture off (true) or back on (false), for the breakdown. */
  without(part: Part, off: boolean): void;
  nextFrame(): Promise<void>;
  progress(label: string, fraction: number): void;
}

export type Part = 'grass' | 'trees' | 'shadows' | 'effects' | 'reflection';
export const PART_LABELS: Record<Part, string> = {
  grass: 'trawa',
  trees: 'drzewa i las',
  shadows: 'cienie od słońca',
  effects: 'efekty obrazu (cienie w zakamarkach, poświata, smugi, wygładzanie)',
  reflection: 'odbicie w stawie',
};

export interface BenchmarkResult {
  /** Median milliseconds per frame, per preset. */
  presets: Partial<Record<PresetName, number>>;
  /** For the preset being broken down: milliseconds each part costs. */
  parts: Partial<Record<Part, number>>;
  partsOf: PresetName;
  recommended: PresetName;
  /** Size of the picture the test drew, in pixels. */
  resolution: string;
  /** The graphics card, as the browser names it. */
  gpu: string;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Milliseconds per frame at the current settings: median over every viewpoint. */
async function measure(h: BenchmarkHooks, frames: number): Promise<number> {
  const perView: number[] = [];
  for (let v = 0; v < h.views; v++) {
    h.setView(v);
    // Warm up: shaders, shadow maps and caches settle.
    for (let i = 0; i < 4; i++) h.drawFrame();
    h.sync();
    const times: number[] = [];
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      h.drawFrame();
      h.sync();
      times.push(performance.now() - t0);
    }
    perView.push(median(times));
    await h.nextFrame();
  }
  return Math.max(...perView) * 0.5 + median(perView) * 0.5;
}

export async function runBenchmark(h: BenchmarkHooks, current: GraphicsSettings, options: { quick?: boolean } = {}): Promise<BenchmarkResult> {
  const frames = options.quick ? 8 : 18;
  const order: PresetName[] = options.quick ? ['low', 'medium', 'high'] : ['low', 'medium', 'high', 'ultra'];
  const presets: BenchmarkResult['presets'] = {};
  const total = order.length + (options.quick ? 0 : 6);
  let step = 0;
  for (const name of order) {
    h.progress(`Jakość: ${name}`, step++ / total);
    // Automatic resolution off while measuring: every preset at its own, fixed resolution.
    h.applySettings({ ...presetSettings(name), autoResolution: false, bloom: current.bloom, fov: current.fov });
    await h.nextFrame();
    presets[name] = await measure(h, frames);
  }

  // The best preset that fits the budget; Niskie if none does.
  let recommended: PresetName = 'low';
  for (const name of order) if ((presets[name] ?? Infinity) <= FRAME_BUDGET_MS) recommended = name;

  const parts: BenchmarkResult['parts'] = {};
  const partsOf: PresetName = current.preset === 'custom' ? current.base : current.preset;
  if (!options.quick) {
    h.applySettings({ ...presetSettings(partsOf), autoResolution: false, bloom: current.bloom, fov: current.fov });
    await h.nextFrame();
    h.progress('Cały obraz', step++ / total);
    const full = await measure(h, frames);
    for (const part of Object.keys(PART_LABELS) as Part[]) {
      h.progress(`Bez: ${PART_LABELS[part]}`, step++ / total);
      h.without(part, true);
      const less = await measure(h, frames);
      h.without(part, false);
      parts[part] = Math.max(0, full - less);
    }
  }
  h.applySettings(current);
  const canvas = h.gl.canvas as HTMLCanvasElement;
  const info = h.gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(h.gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'nieznana';
  return { presets, parts, partsOf, recommended, resolution: `${canvas.width}×${canvas.height}`, gpu };
}

/** The result as plain text, to paste into a message. */
export function describe(r: BenchmarkResult): string {
  const lines = [`Goldenhour — test wydajności (${r.resolution})`, `Karta: ${r.gpu}`];
  for (const [name, ms] of Object.entries(r.presets)) lines.push(`${name}: ${ms.toFixed(1)} ms na klatkę`);
  if (Object.keys(r.parts).length) {
    lines.push(`Koszt części (${r.partsOf}):`);
    for (const [part, ms] of Object.entries(r.parts)) lines.push(`  ${PART_LABELS[part as Part]}: ${ms.toFixed(1)} ms`);
  }
  lines.push(`Zalecane: ${r.recommended}`);
  lines.push(`Przeglądarka: ${navigator.userAgent}`);
  lines.push(`Wersja gry: ${__APP_VERSION__}`);
  return lines.join('\n');
}
