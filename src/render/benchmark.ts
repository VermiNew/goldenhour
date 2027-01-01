/*
  "Test wydajności": how long this computer really needs to draw the garden,
  in different places, at different times of day and in different weather,
  with each preset, and what each big part of the picture costs.

  Three kinds of measurement, about five minutes in all on a GTX 1050 Ti:

  1. Held frames. Each frame is drawn and then waited for: reading back one
     pixel makes the browser wait until the graphics card has really finished
     (gl.finish does not: Chrome returns at once). Start of drawing to end of
     the wait is the frame's real cost. Where the browser allows it, a timer on
     the graphics card measures its own share too (EXT_disjoint_timer_query),
     and the time until the drawing calls return is the processor's share.
     Reported: the usual frame (median) and the worst 5% (95th percentile).
  2. The parts: the same scenes without grass, trees, shadows, effects or the
     pond's reflection; the difference is what that part costs.
  3. Walking: a few seconds per scene at the screen's own pace, walking forwards,
     as in the game. Reported: frames per second and how many frames came late
     (a visible stutter).

  The garden must leave room for the browser, the webcam body tracking and
  voice, so a preset fits when the graphics card's usual frame needs at most
  10 ms of the 16.7 ms a 60 Hz frame has, its worst frames at most 13 ms, the
  processor at most 6 ms, and walking misses 60 frames a second less than 5%
  of the time (see fits()).
*/
import type { GraphicsSettings, PresetName } from '../settings/graphics.ts';
import { PRESET_LABELS, presetSettings } from '../settings/graphics.ts';
import type { WeatherName } from '../ui/sky-panel.ts';

/**
  The graphics card's usual frame (median) may take this much of a 60 Hz frame; the rest is for the
  webcam body tracking, voice and the browser. In the game the processor prepares the next frame while
  the card draws this one, so the card's time is what limits the frame rate; the processor has its own,
  separate limit (CPU_BUDGET_MS), since the body tracking will run on the processor.
*/
export const FRAME_BUDGET_MS = 10;
/** The worst 5% of frames may take this much of the card's time. */
export const SPIKE_BUDGET_MS = 13;
/** The processor's usual share of a frame (drawing calls, animation, the world). */
export const CPU_BUDGET_MS = 6;
/** What "in time" means while walking: 60 frames a second, whatever the screen's own refresh. */
const TARGET_FRAME_MS = 1000 / 60;

/** Whether a preset leaves room: judged by the card's time where the browser measures it. */
export function fits(p: PresetResult): boolean {
  const card = p.gpu ?? p.frame;
  return card.median <= FRAME_BUDGET_MS && card.worst <= SPIKE_BUDGET_MS && p.cpu.median <= CPU_BUDGET_MS && (!p.walk || p.walk.late < 0.05);
}

/** A few words for the results table. */
export function verdict(p: PresetResult): string {
  if (fits(p)) return 'z zapasem';
  const card = p.gpu ?? p.frame;
  return card.median <= TARGET_FRAME_MS && (!p.walk || p.walk.fps >= 58) ? 'płynnie, bez zapasu' : 'za ciężko';
}

/** A place (one of the fixed viewpoints) with its light. */
export interface BenchScene {
  label: string;
  view: number;
  hour: number;
  weather: WeatherName;
}

export const SCENES: BenchScene[] = [
  { label: 'Aleja, złota godzina', view: 0, hour: 19.3, weather: 'clear' },
  { label: 'Łąka pod wzgórzem, popołudnie', view: 1, hour: 16, weather: 'clear' },
  { label: 'Placyk, deszcz', view: 2, hour: 14, weather: 'rain' },
  { label: 'Cały ogród, południe', view: 3, hour: 12.5, weather: 'clear' },
  { label: 'Gaj, mgła o świcie', view: 4, hour: 6.8, weather: 'fog' },
  { label: 'Łąka, pochmurno', view: 5, hour: 11, weather: 'cloudy' },
  { label: 'Staw nocą, latarnie', view: 6, hour: 22.5, weather: 'clear' },
];

export interface BenchmarkHooks {
  gl: WebGL2RenderingContext;
  /** Waits until the graphics card has finished everything drawn so far (reads back one pixel). */
  sync(): void;
  /** Loads everything the scenes need (every sky), before measuring. */
  prepare(): Promise<void>;
  /**
    Puts the camera at a scene's place, `walked` metres forwards, with your character in front of
    it. `light` false keeps the current time of day and weather.
  */
  setScene(scene: BenchScene, walked: number, light: boolean): void;
  /** Time of day, weather and camera as they were before the test. */
  restore(): void;
  /** Draws one full frame: world update by `dt` seconds, then the picture. */
  drawFrame(dt: number): void;
  applySettings(settings: GraphicsSettings): void;
  /** Turns one part of the picture off (true) or back on (false), for the breakdown. */
  without(part: Part, off: boolean): void;
  nextFrame(): Promise<void>;
  progress(label: string, fraction: number, secondsLeft: number | null): void;
  /** True once the player pressed "Przerwij". */
  cancelled(): boolean;
}

export type Part = 'grass' | 'trees' | 'shadows' | 'effects' | 'reflection';
export const PART_LABELS: Record<Part, string> = {
  grass: 'trawa',
  trees: 'drzewa i las',
  shadows: 'cienie od słońca',
  effects: 'efekty obrazu (cienie w zakamarkach, poświata, smugi, wygładzanie)',
  reflection: 'odbicie w stawie',
};

export interface Stat {
  /** The usual frame (median), ms. */
  median: number;
  /** The worst 5% start here (95th percentile), ms. */
  worst: number;
}

export interface Walk {
  /** Frames per second while walking, at the screen's own pace. */
  fps: number;
  /** Share of frames that came late: more than 1.5 × 1/60 s after the one before (or 1.5 refreshes of a slower screen). */
  late: number;
}

export interface PresetResult {
  /** Whole frame, from the start of drawing until the graphics card finished. */
  frame: Stat;
  /** The graphics card's own time, where the browser can measure it. */
  gpu: Stat | null;
  /** The processor: until the drawing calls return. */
  cpu: Stat;
  /** The usual frame in each scene (same order as `scenes`). */
  scenes: number[];
  walk: Walk | null;
}

export interface BenchmarkResult {
  quick: boolean;
  presets: Partial<Record<PresetName, PresetResult>>;
  /** For the preset being broken down: milliseconds each part costs (average over the scenes). */
  parts: Partial<Record<Part, number>>;
  partsOf: PresetName;
  recommended: PresetName;
  scenes: string[];
  /** Size of the picture the test drew, in pixels. */
  resolution: string;
  /** The graphics card, as the browser names it. */
  gpu: string;
  /** The screen's refresh rate, as measured. */
  refreshHz: number;
  seconds: number;
}

export class BenchmarkCancelled extends Error {
  constructor() {
    super('Test przerwany');
  }
}

const quantile = (v: number[], q: number) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))]!;
};
const stat = (v: number[]): Stat => ({ median: quantile(v, 0.5), worst: quantile(v, 0.95) });

/** The graphics card's own clock (EXT_disjoint_timer_query_webgl2), where the browser offers it. */
class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private pending: { query: WebGLQuery; sink: number[] }[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimer['ext'];
  }

  get available(): boolean {
    return !!this.ext;
  }

  begin(): WebGLQuery | null {
    if (!this.ext) return null;
    const query = this.gl.createQuery();
    if (query) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    return query;
  }

  end(query: WebGLQuery | null, sink: number[]): void {
    if (!this.ext || !query) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push({ query, sink });
  }

  /** Collects finished measurements; a disjoint event (the clock was disturbed) drops them. */
  poll(): void {
    if (!this.ext || !this.pending.length) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const { query, sink } = this.pending[0]!;
      if (!disjoint && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) sink.push((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
      gl.deleteQuery(query);
      this.pending.shift();
    }
  }

  async flush(nextFrame: () => Promise<void>): Promise<void> {
    for (let i = 0; i < 30 && this.pending.length; i++) {
      this.poll();
      await nextFrame();
    }
    for (const { query } of this.pending) this.gl.deleteQuery(query);
    this.pending = [];
  }
}

/**
  `short` shrinks every count to a few frames: only for checking the test itself under a software
  renderer (URL `?bench-short`), never for real numbers.
*/
export async function runBenchmark(h: BenchmarkHooks, current: GraphicsSettings, options: { quick?: boolean; short?: boolean } = {}): Promise<BenchmarkResult> {
  const quick = !!options.quick;
  const short = !!options.short;
  const started = performance.now();
  const timer = new GpuTimer(h.gl);
  const order: PresetName[] = quick ? ['low', 'medium', 'high'] : ['low', 'medium', 'high', 'ultra'];
  // The quick test (first visit, behind the loading screen) keeps the current light and uses three places.
  const scenes = quick ? [SCENES[0]!, SCENES[3]!, SCENES[6]!] : SCENES;
  const light = !quick;
  const FRAMES = short ? 3 : quick ? 10 : 100;
  const WARM = short ? 1 : quick ? 4 : 20;
  const PART_FRAMES = short ? 2 : 60;
  const WALK_SECONDS = short ? 1 : 2.5;
  // The breakdown is for Wysokie: the preset the garden is tuned to fit, whatever is chosen now.
  const partsOf: PresetName = 'high';
  const withCurrent = (name: PresetName): GraphicsSettings => ({
    ...presetSettings(name),
    // Automatic resolution off while measuring: every preset at its own, fixed resolution.
    autoResolution: false,
    bloom: current.bloom,
    fov: current.fov,
  });

  // Progress in frames of work, for the bar and the time left.
  const partCount = Object.keys(PART_LABELS).length;
  const totalWork =
    order.length * scenes.length * (WARM + FRAMES) +
    (quick ? 0 : scenes.length * ((short ? 1 : 15) + PART_FRAMES + partCount * ((short ? 1 : 10) + PART_FRAMES))) +
    (quick ? 0 : order.length * scenes.length * WALK_SECONDS * 60);
  let done = 0;
  let label = '';
  const report = () => {
    const fraction = Math.min(0.999, done / totalWork);
    const elapsed = (performance.now() - started) / 1000;
    const left = fraction > 0.04 ? (elapsed / fraction) * (1 - fraction) : null;
    h.progress(label, fraction, left);
  };
  const check = () => {
    if (h.cancelled()) throw new BenchmarkCancelled();
  };

  /** Held frames: each drawn and waited for. Yields to the browser every few frames. */
  const held = async (frames: number, warm: number, into: { total: number[]; cpu: number[]; gpu: number[] }) => {
    for (let i = 0; i < warm; i++) {
      h.drawFrame(1 / 60);
      done++;
      if (i % 8 === 7) {
        h.sync();
        await h.nextFrame();
        check();
      }
    }
    h.sync();
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      const query = timer.begin();
      h.drawFrame(1 / 60);
      const t1 = performance.now();
      timer.end(query, into.gpu);
      h.sync();
      into.total.push(performance.now() - t0);
      into.cpu.push(t1 - t0);
      timer.poll();
      done++;
      if (i % 10 === 9) {
        report();
        await h.nextFrame();
        check();
      }
    }
  };

  try {
    if (light) {
      label = 'wczytuję niebo na każdą porę dnia';
      report();
      await h.prepare();
    }
    check();

    // 1. Every preset in every scene.
    const presets: BenchmarkResult['presets'] = {};
    for (const name of order) {
      h.applySettings(withCurrent(name));
      await h.nextFrame();
      const all = { total: [] as number[], cpu: [] as number[], gpu: [] as number[] };
      const perScene: number[] = [];
      for (const scene of scenes) {
        label = `${scene.label} · ${PRESET_LABELS[name]}`;
        report();
        h.setScene(scene, 0, light);
        const here = { total: [] as number[], cpu: all.cpu, gpu: all.gpu };
        await held(FRAMES, WARM, here);
        all.total.push(...here.total);
        perScene.push(quantile(here.total, 0.5));
      }
      await timer.flush(h.nextFrame);
      presets[name] = {
        frame: stat(all.total),
        gpu: all.gpu.length >= all.total.length * 0.5 ? stat(all.gpu) : null,
        cpu: stat(all.cpu),
        scenes: perScene,
        walk: null,
      };
    }

    // 2. What each part costs, in every scene, for the preset in use.
    const parts: BenchmarkResult['parts'] = {};
    if (!quick) {
      h.applySettings(withCurrent(partsOf));
      await h.nextFrame();
      const sums = new Map<Part, number>();
      for (const scene of scenes) {
        label = `${scene.label} · co ile kosztuje`;
        h.setScene(scene, 0, light);
        const full = { total: [] as number[], cpu: [] as number[], gpu: [] as number[] };
        await held(PART_FRAMES, short ? 1 : 15, full);
        await timer.flush(h.nextFrame);
        // The card's own time where measured: it changes far less from frame to frame than the whole.
        const cost = (m: typeof full) => (m.gpu.length >= m.total.length * 0.5 ? quantile(m.gpu, 0.5) : quantile(m.total, 0.5));
        for (const part of Object.keys(PART_LABELS) as Part[]) {
          label = `${scene.label} · bez: ${PART_LABELS[part]}`;
          h.without(part, true);
          const less = { total: [] as number[], cpu: [] as number[], gpu: [] as number[] };
          await held(PART_FRAMES, short ? 1 : 10, less);
          await timer.flush(h.nextFrame);
          h.without(part, false);
          sums.set(part, (sums.get(part) ?? 0) + Math.max(0, cost(full) - cost(less)));
        }
      }
      for (const part of Object.keys(PART_LABELS) as Part[]) parts[part] = (sums.get(part) ?? 0) / scenes.length;
    }

    // 3. Walking, at the screen's own pace.
    let refreshHz = 60;
    if (!quick) {
      // The screen's refresh: rAF with nothing drawn.
      const ticks: number[] = [];
      let last = 0;
      for (let i = 0; i < 40; i++) {
        await new Promise<void>(resolve =>
          requestAnimationFrame(now => {
            if (last) ticks.push(now - last);
            last = now;
            resolve();
          }),
        );
      }
      const refresh = quantile(ticks, 0.5) || 1000 / 60;
      refreshHz = Math.round(1000 / refresh);
      // A 200 Hz screen refreshes every 5 ms; a frame is late only when it misses 60 frames a second.
      const lateAfter = Math.max(refresh, TARGET_FRAME_MS) * 1.5;
      for (const name of order) {
        h.applySettings(withCurrent(name));
        await h.nextFrame();
        let frames = 0;
        let lateCount = 0;
        let seconds = 0;
        for (const scene of scenes) {
          label = `${scene.label} · spacer · ${PRESET_LABELS[name]}`;
          report();
          h.setScene(scene, 0, light);
          // A few frames to settle after the jump to a new place.
          for (let i = 0; i < (short ? 1 : 10); i++) h.drawFrame(1 / 60);
          h.sync();
          await h.nextFrame();
          await new Promise<void>((resolve, reject) => {
            let previous = 0;
            let first = 0;
            let walked = 0;
            const step = (now: number) => {
              if (h.cancelled()) return reject(new BenchmarkCancelled());
              if (!first) first = now;
              const interval = previous ? now - previous : refresh;
              if (previous) {
                frames++;
                if (interval > lateAfter) lateCount++;
              }
              previous = now;
              const dt = Math.min(interval, 100) / 1000;
              walked += dt * 1.3;
              h.setScene(scene, walked, false);
              h.drawFrame(dt);
              done += interval / (1000 / 60);
              if (now - first >= WALK_SECONDS * 1000) {
                seconds += (now - first) / 1000;
                report();
                resolve();
              } else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });
        }
        presets[name]!.walk = { fps: frames / Math.max(0.001, seconds), late: frames ? lateCount / frames : 0 };
      }
    }

    // The best preset that fits; Niskie if none does.
    let recommended: PresetName = 'low';
    for (const name of order) {
      const r = presets[name];
      if (r && fits(r)) recommended = name;
    }

    const canvas = h.gl.canvas as HTMLCanvasElement;
    const info = h.gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = info ? String(h.gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'nieznana';
    return {
      quick,
      presets,
      parts,
      partsOf,
      recommended,
      scenes: scenes.map(s => s.label),
      resolution: `${canvas.width}×${canvas.height}`,
      gpu,
      refreshHz,
      seconds: Math.round((performance.now() - started) / 1000),
    };
  } finally {
    await timer.flush(h.nextFrame);
    h.applySettings(current);
    h.restore();
  }
}

const ms = (v: number) => `${v.toFixed(1).replace('.', ',')} ms`;

/** The result as plain text, to paste into a message. */
export function describe(r: BenchmarkResult): string {
  const lines = [
    `Goldenhour — test wydajności, wersja ${__APP_VERSION__}`,
    `Karta: ${r.gpu}`,
    `Obraz: ${r.resolution}, ekran ${r.refreshHz} Hz, test trwał ${Math.round(r.seconds / 60)} min ${r.seconds % 60} s`,
    '',
    'Jakość: klatka zwykle / najgorsze 5% | karta | procesor | w ruchu',
  ];
  for (const [name, p] of Object.entries(r.presets)) {
    const gpu = p.gpu ? `${ms(p.gpu.median)} / ${ms(p.gpu.worst)}` : 'brak pomiaru';
    const walk = p.walk ? `${Math.round(p.walk.fps)} kl./s, spóźnione ${(p.walk.late * 100).toFixed(1).replace('.', ',')}%` : '—';
    lines.push(`${PRESET_LABELS[name as PresetName]}: ${ms(p.frame.median)} / ${ms(p.frame.worst)} | ${gpu} | ${ms(p.cpu.median)} / ${ms(p.cpu.worst)} | ${walk}`);
  }
  const broken = r.presets[r.partsOf];
  if (broken) {
    lines.push('', `Miejsca (${PRESET_LABELS[r.partsOf]}, zwykła klatka):`);
    r.scenes.forEach((s, i) => lines.push(`  ${s}: ${ms(broken.scenes[i] ?? 0)}`));
  }
  if (Object.keys(r.parts).length) {
    lines.push('', `Ile kosztuje każda część (${PRESET_LABELS[r.partsOf]}, średnio w miejscach):`);
    for (const [part, v] of Object.entries(r.parts)) lines.push(`  ${PART_LABELS[part as Part]}: ${ms(v)}`);
  }
  lines.push('', `Zalecane: ${PRESET_LABELS[r.recommended]}`, `Przeglądarka: ${navigator.userAgent}`);
  return lines.join('\n');
}
