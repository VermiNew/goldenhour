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

export interface Screen {
  root: HTMLElement;
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

/** A fading overlay that keeps game keys away while it has focus; `onEscape` decides what Esc does. */
function makeScreen(className: string, html: string, onEscape: (() => void) | null, label: string): Screen {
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
  enter: () => void;
  character: () => void;
  sky: () => void;
  settings: () => void;
  controls: () => void;
}

/** The start screen: the garden plays behind, the camera drifts slowly over it. */
export function createStartScreen(actions: StartActions, version: string): Screen {
  const screen = makeScreen(
    'menu menu--start',
    `<div class="start">
      <h1 class="start__title">Goldenhour</h1>
      <p class="start__sub">Ogród, w którym możecie się spotkać, nawet z daleka.</p>
      <nav class="menu__buttons" aria-label="Menu główne">
        <button type="button" class="button button--main button--wide" data-action="enter" data-autofocus>Wejdź do ogrodu</button>
        <button type="button" class="button button--wide" data-action="character">Postać</button>
        <button type="button" class="button button--wide" data-action="sky">Pora dnia i pogoda</button>
        <button type="button" class="button button--wide" data-action="settings">Ustawienia</button>
        <button type="button" class="button button--wide" data-action="controls">Sterowanie</button>
      </nav>
      <p class="start__foot">Gra we dwoje i we troje jest w przygotowaniu. <span class="start__version">${version}</span></p>
    </div>`,
    null,
    'Menu główne',
  );
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    b.addEventListener('click', () => actions[b.dataset.action as keyof StartActions]());
  }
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

const KEYS: [string, string][] = [
  ['<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> lub strzałki', 'chodzenie'],
  ['<kbd>Shift</kbd>', 'bieg'],
  ['<kbd>Ctrl</kbd>', 'wolny spacer'],
  ['mysz', 'rozglądanie się (przytrzymaj albo kliknij, zależnie od ustawień)'],
  ['kółko myszy', 'odległość kamery'],
  ['<kbd>V</kbd>', 'widok z oczu postaci'],
  ['<kbd>E</kbd>', 'usiądź na ławce, wstań'],
  ['<kbd>Q</kbd>', 'pomachaj'],
  ['<kbd>G</kbd>', 'gesty'],
  ['<kbd>C</kbd>', 'wybór postaci i kolorów'],
  ['<kbd>T</kbd>', 'pora dnia i pogoda'],
  ['<kbd>Esc</kbd>', 'menu'],
];

export function createControlsScreen(onClose: () => void): Screen {
  const screen = makeScreen(
    'menu menu--controls',
    `<div class="menu__panel">
      <h2 class="menu__title">Sterowanie</h2>
      <dl class="keys">${KEYS.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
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
