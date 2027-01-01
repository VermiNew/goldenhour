/*
  The game's menus: the start screen over the live garden, the menu on Esc,
  the list of keys, the gestures (G) and the frame counter. Settings have their
  own file (settings-screen.ts); the character picker and the time-of-day panel
  too.

  All follow docs/design-system.md: warm panels over the scene, one honey main
  action per screen, opacity and colour changes only, our own controls, full
  keyboard use (Tab, arrows, Enter, Esc).
*/
import { GESTURES, type Gesture } from '../avatar/avatar.ts';
import { FRAME_BUDGET_MS, PART_LABELS, describe, type BenchmarkResult, type Part } from '../render/benchmark.ts';
import { PRESET_LABELS, type PresetName } from '../settings/graphics.ts';
import { NAME_LIMIT, cleanName } from '../settings/preferences.ts';

export interface Screen {
  root: HTMLElement;
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

/** A fading overlay that keeps game keys away while it has focus; `onEscape` decides what Esc does. */
export function makeScreen(className: string, html: string, onEscape: (() => void) | null, label: string): Screen {
  const root = document.createElement('div');
  root.className = className;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', label);
  root.hidden = true;
  root.innerHTML = html;
  document.body.append(root);
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && onEscape) {
      onEscape();
      e.preventDefault();
    }
    // Arrow keys move between the buttons of a vertical menu.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const buttons = [...root.querySelectorAll<HTMLButtonElement>('.menu__buttons .button:not([disabled])')];
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (i !== -1) {
        buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]!.focus();
        e.preventDefault();
      }
    }
    e.stopPropagation();
  });
  root.addEventListener('keyup', e => e.stopPropagation());
  let isOpen = false;
  return {
    root,
    get isOpen() {
      return isOpen;
    },
    open() {
      if (isOpen) return;
      isOpen = true;
      root.hidden = false;
      requestAnimationFrame(() => root.setAttribute('data-shown', ''));
      root.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      // Focus must not stay inside a closed overlay: its key handler would swallow the game's keys.
      if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      root.removeAttribute('data-shown');
      window.setTimeout(() => {
        if (!isOpen) root.hidden = true;
      }, 240);
    },
  };
}

export interface StartActions {
  /** The name typed in "Twoje imię" (saved by the caller). */
  name: (name: string) => void;
  enter: () => void;
  character: () => void;
  sky: () => void;
  settings: () => void;
  controls: () => void;
}

/** The start screen: the garden plays behind, the camera drifts slowly over it. */
export function createStartScreen(actions: StartActions, version: string, name: string): Screen {
  const screen = makeScreen(
    'menu menu--start',
    `<div class="start">
      <h1 class="start__title">Goldenhour</h1>
      <p class="start__sub">Ogród, w którym możecie się spotkać, nawet z daleka.</p>
      <label class="field">
        <span class="field__label">Twoje imię</span>
        <input class="field__input" type="text" maxlength="${NAME_LIMIT}" autocomplete="nickname" spellcheck="false" placeholder="Jak masz na imię?" />
      </label>
      <nav class="menu__buttons" aria-label="Menu główne">
        <button type="button" class="button button--main button--wide" data-action="enter" data-autofocus>Wejdź do ogrodu</button>
        <button type="button" class="button button--wide" data-action="character">Postać</button>
        <button type="button" class="button button--wide" data-action="sky">Pora dnia i pogoda</button>
        <button type="button" class="button button--wide" data-action="settings">Ustawienia</button>
        <button type="button" class="button button--wide" data-action="controls">Sterowanie</button>
      </nav>
      <p class="start__foot"><span>Spotkania we dwoje i we troje są w przygotowaniu.</span><span class="start__version">${version}</span></p>
    </div>`,
    null,
    'Menu główne',
  );
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    b.addEventListener('click', () => (actions[b.dataset.action as Exclude<keyof StartActions, 'name'>] as () => void)());
  }
  const input = screen.root.querySelector<HTMLInputElement>('.field__input')!;
  input.value = name;
  input.addEventListener('input', () => actions.name(cleanName(input.value)));
  // Enter in the name field walks into the garden.
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      input.blur();
      actions.enter();
    }
  });
  return screen;
}

export interface PauseActions {
  resume: () => void;
  character: () => void;
  sky: () => void;
  settings: () => void;
  controls: () => void;
  mainMenu: () => void;
}

/** Esc in the garden. The garden does not stop: others may be there with you. */
export function createPauseMenu(actions: PauseActions): Screen {
  const screen = makeScreen(
    'menu menu--pause',
    `<div class="menu__panel menu__panel--narrow">
      <h2 class="menu__title">Menu</h2>
      <nav class="menu__buttons">
        <button type="button" class="button button--main button--wide" data-action="resume" data-autofocus>Wróć do ogrodu</button>
        <button type="button" class="button button--wide" data-action="character">Postać <kbd>C</kbd></button>
        <button type="button" class="button button--wide" data-action="sky">Pora dnia i pogoda <kbd>T</kbd></button>
        <button type="button" class="button button--wide" data-action="settings">Ustawienia</button>
        <button type="button" class="button button--wide" data-action="controls">Sterowanie</button>
        <button type="button" class="button button--wide" data-action="mainMenu">Menu główne</button>
      </nav>
    </div>`,
    () => actions.resume(),
    'Menu',
  );
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    b.addEventListener('click', () => actions[b.dataset.action as keyof PauseActions]());
  }
  return screen;
}

/** Every key, in groups; shown by Sterowanie and by ? (Shift + /) anywhere in the garden. */
const KEY_GROUPS: [string, [string, string][]][] = [
  [
    'Chodzenie',
    [
      ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> lub strzałki', 'chodzenie'],
      ['<kbd>Shift</kbd>', 'bieg'],
      ['<kbd>Ctrl</kbd>', 'wolny spacer'],
      ['<kbd>Spacja</kbd>', 'skok'],
    ],
  ],
  [
    'Kamera',
    [
      ['mysz', 'rozglądanie się (przytrzymaj przycisk albo kliknij, zależnie od ustawień)'],
      ['kółko myszy', 'bliżej albo dalej'],
      ['<kbd>V</kbd>', 'widok z oczu postaci'],
    ],
  ],
  [
    'Ty',
    [
      ['<kbd>E</kbd>', 'usiądź na ławce, wstań'],
      ['<kbd>Q</kbd>', 'pomachaj'],
      ['<kbd>G</kbd>', 'gesty (potem cyfra)'],
      ['<kbd>C</kbd>', 'postać i kolory ubrań'],
    ],
  ],
  [
    'Ogród',
    [
      ['<kbd>T</kbd>', 'pora dnia i pogoda'],
      ['<kbd>?</kbd>', 'ta pomoc, czyli <kbd>Shift</kbd> + <kbd>/</kbd>'],
      ['<kbd>Esc</kbd>', 'menu'],
    ],
  ],
];

export function createControlsScreen(onClose: () => void): Screen {
  const screen = makeScreen(
    'menu menu--controls',
    `<div class="menu__panel menu__panel--wide">
      <h2 class="menu__title">Sterowanie</h2>
      <div class="keygroups">
        ${KEY_GROUPS.map(
          ([title, keys]) => `<section class="keygroup">
            <h3 class="keygroup__title">${title}</h3>
            <dl class="keys">${keys.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
          </section>`,
        ).join('')}
      </div>
      <div class="menu__foot"><button type="button" class="button button--main" data-autofocus>Gotowe</button></div>
    </div>`,
    () => onClose(),
    'Sterowanie',
  );
  screen.root.querySelector('button')!.addEventListener('click', () => onClose());
  return screen;
}

/** G: a small row of gestures at the bottom; a number key or a click plays one. */
export function createGestureMenu(onGesture: (g: Gesture) => void, onClose: () => void): Screen {
  const screen = makeScreen(
    'gestures',
    `<div class="gestures__panel">
      ${GESTURES.map((g, i) => `<button type="button" class="chip gestures__item" data-gesture="${g.name}"${i === 0 ? ' data-autofocus' : ''}><kbd>${i + 1}</kbd> ${g.label}</button>`).join('')}
    </div>`,
    () => onClose(),
    'Gesty',
  );
  const play = (name: Gesture) => {
    onGesture(name);
    onClose();
  };
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-gesture]')) {
    b.addEventListener('click', () => play(b.dataset.gesture as Gesture));
  }
  screen.root.addEventListener('keydown', e => {
    const n = Number(e.key);
    if (n >= 1 && n <= GESTURES.length) play(GESTURES[n - 1]!.name);
    if (e.key === 'g' || e.key === 'G') onClose();
  });
  return screen;
}

/** Frames per second, top left, averaged over half a second. */
export function createFpsCounter(): { setVisible(on: boolean): void; frame(dt: number): void } {
  const el = document.createElement('div');
  el.className = 'fps';
  el.hidden = true;
  document.body.append(el);
  let frames = 0;
  let time = 0;
  return {
    setVisible(on) {
      el.hidden = !on;
    },
    frame(dt) {
      if (el.hidden) return;
      frames++;
      time += dt;
      if (time >= 0.5) {
        el.textContent = `${Math.round(frames / time)} kl./s`;
        frames = 0;
        time = 0;
      }
    },
  };
}

export interface BenchmarkScreen extends Screen {
  /** Shows progress while the test runs. */
  progress(label: string, fraction: number): void;
  /** Shows the results, or the intro again when null. */
  show(result: BenchmarkResult | null): void;
}

/** "Test wydajności": what it does, progress while it runs, then the numbers and a recommendation. */
export function createBenchmarkScreen(actions: { run: () => void; apply: (preset: PresetName) => void; close: () => void }): BenchmarkScreen {
  const screen = makeScreen(
    'menu menu--settings',
    `<div class="menu__panel bench">
      <h2 class="menu__title">Test wydajności</h2>
      <div class="bench__intro">
        <p class="bench__text">Przez około pół minuty ogród narysuje się w każdej jakości i bez każdej z cięższych części. Zmierzę, ile milisekund Twój komputer naprawdę potrzebuje na jedną klatkę.</p>
        <p class="bench__text bench__dim">Na czas testu zamknij inne gry i filmy. Obraz może się w tym czasie przycinać.</p>
        <div class="menu__foot"><button type="button" class="button" data-act="close">Anuluj</button> <button type="button" class="button button--main" data-act="run" data-autofocus>Zacznij test</button></div>
      </div>
      <div class="bench__progress" hidden>
        <p class="bench__text bench__label"></p>
        <div class="bar"><div class="bar__fill"></div></div>
      </div>
      <div class="bench__result" hidden>
        <table class="bench__table"><tbody></tbody></table>
        <p class="bench__text bench__advice"></p>
        <div class="menu__foot"><button type="button" class="button" data-act="copy">Kopiuj wyniki</button> <button type="button" class="button" data-act="close">Zamknij</button> <button type="button" class="button button--main" data-act="apply">Użyj zalecanej</button></div>
      </div>
    </div>`,
    () => actions.close(),
    'Test wydajności',
  );
  const q = <T extends HTMLElement>(sel: string) => screen.root.querySelector<T>(sel)!;
  const intro = q('.bench__intro');
  const prog = q('.bench__progress');
  const result = q('.bench__result');
  let last: BenchmarkResult | null = null;
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-act]')) {
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'run') actions.run();
      else if (act === 'close') actions.close();
      else if (act === 'apply' && last) actions.apply(last.recommended);
      else if (act === 'copy' && last) {
        void navigator.clipboard?.writeText(describe(last)).then(() => (b.textContent = 'Skopiowane'));
      }
    });
  }
  const verdict = (ms: number) => (ms <= FRAME_BUDGET_MS ? 'z zapasem' : ms <= 16.7 ? 'bez zapasu' : 'za ciężko na 60 kl./s');
  return {
    ...screen,
    get isOpen() {
      return screen.isOpen;
    },
    progress(label, fraction) {
      intro.hidden = true;
      result.hidden = true;
      prog.hidden = false;
      q('.bench__label').textContent = `Sprawdzam… ${label}`;
      q<HTMLDivElement>('.bar__fill').style.width = `${Math.round(fraction * 100)}%`;
    },
    show(r) {
      last = r;
      prog.hidden = true;
      intro.hidden = !!r;
      result.hidden = !r;
      if (!r) return;
      const rows: string[] = [];
      for (const [name, ms] of Object.entries(r.presets)) {
        rows.push(`<tr><th>${PRESET_LABELS[name as PresetName]}</th><td>${ms.toFixed(1).replace('.', ',')}&nbsp;ms</td><td>${verdict(ms)}</td></tr>`);
      }
      const parts = Object.entries(r.parts);
      if (parts.length) {
        rows.push(`<tr class="bench__sub"><th colspan="3">Ile kosztuje każda część (${PRESET_LABELS[r.partsOf]})</th></tr>`);
        for (const [part, ms] of parts) rows.push(`<tr><th>${PART_LABELS[part as Part]}</th><td>${ms.toFixed(1).replace('.', ',')}&nbsp;ms</td><td></td></tr>`);
      }
      q('.bench__table tbody').innerHTML = rows.join('');
      q('.bench__advice').textContent = `Zalecam: ${PRESET_LABELS[r.recommended]}. Tak ogród zostawia zapas na kamerę, głos i przeglądarkę (do ${FRAME_BUDGET_MS} ms z 16,7 ms na klatkę). Karta: ${r.gpu}, obraz ${r.resolution}.`;
      q<HTMLButtonElement>('[data-act="apply"]').focus();
    },
  };
}
