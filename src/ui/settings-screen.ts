/*
  "Ustawienia": graphics, controls and interface, like in any ordinary game.

  Every row changes the game at once (a few big ones say they apply on the next
  visit). A ↺ next to a row shows only when its value differs from the default,
  and brings the default back. Changing any graphics row turns the preset into
  "Własne"; the defaults are then those of the preset it started from.
*/
import {
  NEEDS_RELOAD,
  PRESET_LABELS,
  presetSettings,
  type GraphicsSettings,
  type PresetName,
} from '../settings/graphics.ts';
import { DEFAULT_CONTROLS, DEFAULT_INTERFACE, type ControlSettings, type InterfaceSettings } from '../settings/preferences.ts';

type Tab = 'graphics' | 'controls' | 'interface';

interface ChipsRow<T> {
  kind: 'chips';
  label: string;
  hint?: string;
  options: [T, string][];
  get: () => T;
  set: (v: T) => void;
  def: () => T;
}
interface SliderRow {
  kind: 'slider';
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  get: () => number;
  set: (v: number) => void;
  def: () => number;
}
interface SwitchRow {
  kind: 'switch';
  label: string;
  hint?: string;
  get: () => boolean;
  set: (v: boolean) => void;
  def: () => boolean;
}
interface ButtonRow {
  kind: 'button';
  label: string;
  hint?: string;
  text: string;
  run: () => void;
}
type Row = ChipsRow<unknown> | SliderRow | SwitchRow | ButtonRow;

export interface SettingsOptions {
  graphics: () => GraphicsSettings;
  onGraphics: (next: GraphicsSettings) => void;
  controls: () => ControlSettings;
  onControls: (next: ControlSettings) => void;
  interface: () => InterfaceSettings;
  onInterface: (next: InterfaceSettings) => void;
  onBenchmark: () => void;
  onClose: () => void;
}

export interface SettingsScreen {
  open(): void;
  /** Closes and goes back where the screen was opened from. */
  close(): void;
  /** Closes without going back (another screen takes its place). */
  hide(): void;
  readonly isOpen: boolean;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const metres = (v: number) => `${Math.round(v)} m`;
const thousands = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)} tys.` : String(Math.round(v)));

export function createSettingsScreen(options: SettingsOptions): SettingsScreen {
  const root = document.createElement('div');
  root.className = 'menu menu--settings';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'settings-title');
  root.hidden = true;
  root.innerHTML = `
    <div class="menu__panel settings">
      <header class="settings__head">
        <h2 id="settings-title" class="menu__title">Ustawienia</h2>
        <div class="tabs" role="tablist" aria-label="Rodzaj ustawień">
          <button type="button" class="tab" role="tab" data-tab="graphics">Grafika</button>
          <button type="button" class="tab" role="tab" data-tab="controls">Sterowanie</button>
          <button type="button" class="tab" role="tab" data-tab="interface">Interfejs</button>
        </div>
      </header>
      <div class="settings__body" tabindex="-1"></div>
      <footer class="settings__foot">
        <span class="settings__note"></span>
        <button type="button" class="button button--main settings__done">Gotowe</button>
      </footer>
    </div>`;
  document.body.append(root);
  const body = root.querySelector<HTMLDivElement>('.settings__body')!;
  const note = root.querySelector<HTMLSpanElement>('.settings__note')!;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('.tab')];
  let tab: Tab = 'graphics';

  const g = () => options.graphics();
  /** Changes one graphics value; the preset becomes "Własne" unless the values match a preset exactly. */
  const setG = <K extends keyof GraphicsSettings>(key: K, value: GraphicsSettings[K]) => {
    const next = { ...g(), [key]: value };
    next.preset = 'custom';
    for (const name of Object.keys(PRESET_LABELS) as PresetName[]) {
      const p = presetSettings(name);
      const same = (Object.keys(p) as (keyof GraphicsSettings)[]).every(k => k === 'preset' || k === 'base' || k === 'bloom' || k === 'fov' || p[k] === next[k]);
      if (same) {
        next.preset = name;
        next.base = name;
      }
    }
    options.onGraphics(next);
    if (NEEDS_RELOAD.includes(key)) note.textContent = 'Część zmian zadziała przy następnym wejściu do ogrodu.';
  };
  const defG = <K extends keyof GraphicsSettings>(key: K) => presetSettings(g().base)[key];
  const c = () => options.controls();
  const setC = <K extends keyof ControlSettings>(key: K, value: ControlSettings[K]) => options.onControls({ ...c(), [key]: value });
  const u = () => options.interface();
  const setU = <K extends keyof InterfaceSettings>(key: K, value: InterfaceSettings[K]) => options.onInterface({ ...u(), [key]: value });

  const rows: Record<Tab, () => Row[]> = {
    graphics: () => [
      {
        kind: 'chips',
        label: 'Jakość',
        hint: 'Gotowy zestaw wszystkiego poniżej',
        options: [...(Object.entries(PRESET_LABELS) as [PresetName, string][]), ['custom', 'Własne']],
        get: () => g().preset,
        set: v => {
          if (v === 'custom') return;
          options.onGraphics({ ...presetSettings(v as PresetName), bloom: g().bloom, fov: g().fov });
        },
        def: () => g().base,
      } as ChipsRow<unknown>,
      { kind: 'button', label: 'Test wydajności', hint: 'Sprawdza, ile Twój komputer udźwignie, i doradza jakość', text: 'Sprawdź', run: () => options.onBenchmark() },
      {
        kind: 'chips',
        label: 'Limit klatek',
        hint: 'Mniej klatek to mniej pracy dla komputera',
        options: [[30, '30'], [45, '45'], [60, '60'], [0, 'Bez limitu']],
        get: () => g().fpsLimit,
        set: v => setG('fpsLimit', v as GraphicsSettings['fpsLimit']),
        def: () => defG('fpsLimit'),
      } as ChipsRow<unknown>,
      { kind: 'slider', label: 'Rozdzielczość obrazu', min: 0.5, max: 1, step: 0.05, format: pct, get: () => g().renderScale, set: v => setG('renderScale', v), def: () => defG('renderScale') },
      {
        kind: 'switch',
        label: 'Automatyczna rozdzielczość',
        hint: 'Obniża ją trochę tylko wtedy, gdy brakuje klatek',
        get: () => g().autoResolution,
        set: v => setG('autoResolution', v),
        def: () => defG('autoResolution'),
      },
      {
        kind: 'chips',
        label: 'Cienie',
        options: [[0, 'Wyłączone'], [1024, 'Niskie'], [2048, 'Średnie'], [4096, 'Wysokie']],
        get: () => g().shadowMapSize,
        set: v => setG('shadowMapSize', v as GraphicsSettings['shadowMapSize']),
        def: () => defG('shadowMapSize'),
      } as ChipsRow<unknown>,
      { kind: 'slider', label: 'Zasięg cieni', min: 30, max: 140, step: 10, format: metres, get: () => g().shadowArea, set: v => setG('shadowArea', v), def: () => defG('shadowArea') },
      {
        kind: 'chips',
        label: 'Cienie w zakamarkach',
        hint: 'Okluzja otoczenia',
        options: [['off', 'Wyłączone'], ['low', 'Niskie'], ['high', 'Wysokie'], ['full', 'Najwyższe']],
        get: () => g().ambientOcclusion,
        set: v => setG('ambientOcclusion', v as GraphicsSettings['ambientOcclusion']),
        def: () => defG('ambientOcclusion'),
      } as ChipsRow<unknown>,
      {
        kind: 'chips',
        label: 'Wygładzanie krawędzi',
        options: [['off', 'Wyłączone'], ['smaa', 'Włączone']],
        get: () => g().antialiasing,
        set: v => setG('antialiasing', v as GraphicsSettings['antialiasing']),
        def: () => defG('antialiasing'),
      } as ChipsRow<unknown>,
      { kind: 'slider', label: 'Poświata jasnych miejsc', min: 0, max: 1, step: 0.05, format: pct, get: () => g().bloom, set: v => setG('bloom', v), def: () => presetSettings(g().base).bloom },
      { kind: 'switch', label: 'Smugi słońca', get: () => g().lightShafts, set: v => setG('lightShafts', v), def: () => defG('lightShafts') },
      {
        kind: 'chips',
        label: 'Odbicia w stawie',
        options: [[0, 'Tylko niebo'], [0.5, 'Połowa'], [0.75, 'Trzy czwarte'], [1, 'Pełne']],
        get: () => g().reflections,
        set: v => setG('reflections', v as number),
        def: () => defG('reflections'),
      } as ChipsRow<unknown>,
      { kind: 'slider', label: 'Gęstość trawy', min: 0, max: 160_000, step: 10_000, format: v => (v ? `${thousands(v)} kępek` : 'Bez źdźbeł'), get: () => g().grassBlades, set: v => setG('grassBlades', v), def: () => defG('grassBlades') },
      { kind: 'slider', label: 'Zasięg trawy', min: 0, max: 34, step: 1, format: metres, get: () => g().grassRadius, set: v => setG('grassRadius', v), def: () => defG('grassRadius') },
      { kind: 'slider', label: 'Zasięg widzenia', min: 200, max: 600, step: 20, format: metres, get: () => g().viewDistance, set: v => setG('viewDistance', v), def: () => defG('viewDistance') },
      { kind: 'slider', label: 'Szczegóły z daleka', min: 0.5, max: 2, step: 0.1, format: pct, get: () => g().detailDistance, set: v => setG('detailDistance', v), def: () => defG('detailDistance') },
      { kind: 'slider', label: 'Drobinki w słońcu', min: 0, max: 800, step: 50, format: v => (v ? String(v) : 'Wyłączone'), get: () => g().dust, set: v => setG('dust', v), def: () => defG('dust') },
      { kind: 'slider', label: 'Krople deszczu', min: 1000, max: 9000, step: 500, format: thousands, get: () => g().rainDrops, set: v => setG('rainDrops', v), def: () => defG('rainDrops') },
      { kind: 'slider', label: 'Pole widzenia', min: 50, max: 90, step: 1, format: v => `${v}°`, get: () => g().fov, set: v => setG('fov', v), def: () => presetSettings(g().base).fov },
      { kind: 'slider', label: 'Gęstość lasu', hint: 'Przy następnym wejściu', min: 60, max: 300, step: 10, format: v => `${v} drzew`, get: () => g().forestTrees, set: v => setG('forestTrees', v), def: () => defG('forestTrees') },
      {
        kind: 'chips',
        label: 'Tekstury ziemi',
        hint: 'Przy następnym wejściu',
        options: [[512, 'Niskie'], [1024, 'Wysokie']],
        get: () => g().groundTextureSize,
        set: v => setG('groundTextureSize', v as GraphicsSettings['groundTextureSize']),
        def: () => defG('groundTextureSize'),
      } as ChipsRow<unknown>,
    ],
    controls: () => [
      { kind: 'slider', label: 'Czułość myszy', min: 0.3, max: 2.5, step: 0.1, format: v => `${v.toFixed(1)}×`, get: () => c().sensitivity, set: v => setC('sensitivity', v), def: () => DEFAULT_CONTROLS.sensitivity },
      { kind: 'switch', label: 'Odwróć mysz w pionie', get: () => c().invertY, set: v => setC('invertY', v), def: () => DEFAULT_CONTROLS.invertY },
      {
        kind: 'chips',
        label: 'Rozglądanie się',
        options: [['hold', 'Przytrzymaj mysz'], ['lock', 'Kliknij i schowaj kursor']],
        get: () => c().look,
        set: v => setC('look', v as ControlSettings['look']),
        def: () => DEFAULT_CONTROLS.look,
      } as ChipsRow<unknown>,
      { kind: 'slider', label: 'Odległość kamery', min: 1.4, max: 6, step: 0.1, format: v => `${v.toFixed(1)} m`, get: () => c().cameraDistance, set: v => setC('cameraDistance', v), def: () => DEFAULT_CONTROLS.cameraDistance },
    ],
    interface: () => [
      { kind: 'slider', label: 'Wielkość menu', min: 0.8, max: 1.4, step: 0.05, format: pct, get: () => u().scale, set: v => setU('scale', v), def: () => DEFAULT_INTERFACE.scale },
      { kind: 'switch', label: 'Podpowiedzi klawiszy', hint: 'Po wejściu do ogrodu', get: () => u().hints, set: v => setU('hints', v), def: () => DEFAULT_INTERFACE.hints },
      { kind: 'switch', label: 'Imiona nad głowami', get: () => u().nameTags, set: v => setU('nameTags', v), def: () => DEFAULT_INTERFACE.nameTags },
      { kind: 'switch', label: 'Moje imię też', hint: 'Nad Twoją postacią, gdy patrzysz zza niej', get: () => u().ownNameTag, set: v => setU('ownNameTag', v), def: () => DEFAULT_INTERFACE.ownNameTag },
      { kind: 'switch', label: 'Licznik klatek', get: () => u().fps, set: v => setU('fps', v), def: () => DEFAULT_INTERFACE.fps },
      { kind: 'switch', label: 'Ogranicz ruch w menu', hint: 'Bez przejść i wygaszeń', get: () => u().reducedMotion, set: v => setU('reducedMotion', v), def: () => DEFAULT_INTERFACE.reducedMotion },
    ],
  };

  let rowEls: { row: Row; reset: HTMLButtonElement; refresh: () => void }[] = [];

  const render = () => {
    body.replaceChildren();
    rowEls = [];
    for (const t of tabs) {
      const on = t.dataset.tab === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    for (const row of rows[tab]()) {
      const el = document.createElement('div');
      el.className = 'setting';
      const label = document.createElement('div');
      label.className = 'setting__label';
      label.textContent = row.label;
      if (row.hint) {
        const h = document.createElement('span');
        h.className = 'setting__hint';
        h.textContent = row.hint;
        label.append(h);
      }
      const control = document.createElement('div');
      control.className = 'setting__control';
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'setting__reset';
      reset.textContent = '↺';
      reset.title = 'Przywróć domyślne';
      reset.setAttribute('aria-label', `Przywróć domyślne: ${row.label}`);
      let refresh = () => undefined as void;
      if (row.kind === 'button') reset.style.visibility = 'hidden';

      if (row.kind === 'chips') {
        const group = document.createElement('div');
        group.className = 'chips';
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', row.label);
        const buttons = row.options.map(([value, text]) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'chip';
          b.setAttribute('role', 'radio');
          b.textContent = text;
          b.addEventListener('click', () => {
            row.set(value);
            refreshAll();
          });
          group.append(b);
          return { b, value };
        });
        control.append(group);
        refresh = () => {
          for (const { b, value } of buttons) b.setAttribute('aria-checked', String(value === row.get()));
        };
        reset.addEventListener('click', () => {
          row.set(row.def());
          refreshAll();
        });
      } else if (row.kind === 'slider') {
        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'slider';
        input.min = String(row.min);
        input.max = String(row.max);
        input.step = String(row.step);
        input.setAttribute('aria-label', row.label);
        const value = document.createElement('output');
        value.className = 'setting__value';
        input.addEventListener('input', () => {
          row.set(Number(input.value));
          value.textContent = row.format(Number(input.value));
          refreshResets();
        });
        input.addEventListener('change', () => refreshAll());
        control.append(input, value);
        refresh = () => {
          input.value = String(row.get());
          value.textContent = row.format(row.get());
        };
        reset.addEventListener('click', () => {
          row.set(row.def());
          refreshAll();
        });
      } else if (row.kind === 'button') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'button';
        b.textContent = row.text;
        b.addEventListener('click', () => row.run());
        control.append(b);
      } else {
        const wrap = document.createElement('label');
        wrap.className = 'switch';
        wrap.innerHTML = '<input type="checkbox" class="switch__input"><span class="switch__track" aria-hidden="true"><span class="switch__knob"></span></span>';
        const input = wrap.querySelector('input')!;
        input.setAttribute('aria-label', row.label);
        input.addEventListener('change', () => {
          row.set(input.checked);
          refreshAll();
        });
        control.append(wrap);
        refresh = () => {
          input.checked = row.get();
        };
        reset.addEventListener('click', () => {
          row.set(row.def());
          refreshAll();
        });
      }
      el.append(label, control, reset);
      body.append(el);
      rowEls.push({ row, reset, refresh });
    }
    refreshAll();
  };
  const refreshResets = () => {
    for (const { row, reset } of rowEls) {
      if (row.kind === 'button') continue;
      const differs = row.kind === 'slider' ? Math.abs(row.get() - row.def()) > 1e-6 : row.get() !== row.def();
      reset.toggleAttribute('data-shown', differs);
      reset.tabIndex = differs ? 0 : -1;
    }
  };
  const refreshAll = () => {
    for (const r of rowEls) r.refresh();
    refreshResets();
  };

  for (const t of tabs) {
    t.addEventListener('click', () => {
      tab = t.dataset.tab as Tab;
      render();
    });
  }
  root.querySelector('.tabs')!.addEventListener('keydown', e => {
    const ev = e as KeyboardEvent;
    const i = tabs.findIndex(t => t.dataset.tab === tab);
    const next = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : -99;
    if (next === -99) return;
    const t = tabs[(next + tabs.length) % tabs.length]!;
    tab = t.dataset.tab as Tab;
    render();
    t.focus();
  });
  root.querySelector('.settings__done')!.addEventListener('click', () => screen.close());
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      screen.close();
      e.preventDefault();
    }
    e.stopPropagation();
  });
  root.addEventListener('keyup', e => e.stopPropagation());

  let isOpen = false;
  const screen: SettingsScreen = {
    get isOpen() {
      return isOpen;
    },
    open() {
      if (isOpen) return;
      isOpen = true;
      note.textContent = '';
      render();
      root.hidden = false;
      requestAnimationFrame(() => root.setAttribute('data-shown', ''));
      tabs.find(t => t.dataset.tab === tab)?.focus();
    },
    hide() {
      if (!isOpen) return;
      isOpen = false;
      // Focus must not stay inside a closed overlay: its key handler would swallow the game's keys.
      if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      root.removeAttribute('data-shown');
      window.setTimeout(() => {
        if (!isOpen) root.hidden = true;
      }, 220);
    },
    close() {
      if (!isOpen) return;
      screen.hide();
      options.onClose();
    },
  };
  return screen;
}
