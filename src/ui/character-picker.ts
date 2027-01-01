/*
  "Wybierz postać": the character picker. Opens by itself on the first visit
  and with C at any time. The scene stays live behind it: the camera turns to
  face your character, and every click puts the new person in front of you at
  once, so you choose by seeing them in the garden, not by a thumbnail alone.

  Keyboard: arrows move between people, Enter or Space picks, Esc closes
  (when you already have a character).
*/
import type { Catalog, CatalogEntry, ClothesColours } from '../avatar/avatar.ts';

export interface CharacterPicker {
  /** Shows the current character and colours again (after a character has loaded). */
  refresh(): void;
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export interface PickerOptions {
  catalog: Catalog;
  current: () => string;
  /** Called when a person is clicked; the scene swaps the character. */
  onPick: (entry: CatalogEntry) => void;
  onOpenChange: (open: boolean) => void;
  currentClothes: () => ClothesColours;
  /** Called when a clothing colour is chosen; the scene recolours at once. */
  onClothes: (colours: ClothesColours) => void;
  /** Whether Esc may close it (not before the first choice). */
  canClose: () => boolean;
}

/** Calm, everyday clothing colours (no neon): name for screen readers, then the colour. */
const TOPS: [string, string][] = [
  ['kremowy', '#e6dfd1'],
  ['szary', '#8d8b86'],
  ['grafitowy', '#3a3936'],
  ['granatowy', '#2f3b57'],
  ['błękitny', '#7fa3c4'],
  ['butelkowa zieleń', '#3e5a40'],
  ['oliwkowy', '#77743f'],
  ['musztardowy', '#c39a3c'],
  ['ceglasty', '#a5533a'],
  ['bordowy', '#6c2a35'],
  ['pudrowy róż', '#cf98a0'],
  ['lawendowy', '#9c93b8'],
];
const BOTTOMS: [string, string][] = [
  ['dżinsowy', '#3d4f6d'],
  ['jasny dżins', '#7189a8'],
  ['czarny', '#262422'],
  ['grafitowy', '#48474a'],
  ['beżowy', '#b9a57f'],
  ['khaki', '#857750'],
  ['brązowy', '#5b4231'],
  ['granatowy', '#2a3350'],
  ['oliwkowy', '#5c5c37'],
  ['kremowy', '#ddd5c4'],
];

const SECTIONS: { sex: 'f' | 'm'; title: string }[] = [
  { sex: 'f', title: 'Kobiety' },
  { sex: 'm', title: 'Mężczyźni' },
];

export function createCharacterPicker(options: PickerOptions): CharacterPicker {
  const root = document.createElement('div');
  root.className = 'picker';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'picker-title');
  root.hidden = true;
  root.innerHTML = `
    <div class="picker__panel">
      <header class="picker__head">
        <h2 id="picker-title" class="picker__title">Wybierz postać</h2>
        <p class="picker__sub">Zmienisz ją w każdej chwili klawiszem <kbd>C</kbd>.</p>
      </header>
      <div class="picker__list" tabindex="-1"></div>
      <footer class="picker__foot">
        <div class="picker__colours">
          <div class="swatches" data-part="top"><span class="swatches__label">Góra</span><div class="swatches__row" role="radiogroup" aria-label="Kolor góry"></div></div>
          <div class="swatches" data-part="bottom"><span class="swatches__label">Dół</span><div class="swatches__row" role="radiogroup" aria-label="Kolor dołu"></div></div>
        </div>
        <button type="button" class="button button--main picker__done">Idę do ogrodu</button>
      </footer>
    </div>`;
  document.body.append(root);

  const list = root.querySelector<HTMLDivElement>('.picker__list')!;
  const done = root.querySelector<HTMLButtonElement>('.picker__done')!;
  const cards: HTMLButtonElement[] = [];

  for (const section of SECTIONS) {
    const people = options.catalog.avatars.filter(a => a.sex === section.sex);
    if (!people.length) continue;
    const title = document.createElement('h3');
    title.className = 'picker__section';
    title.textContent = section.title;
    const grid = document.createElement('div');
    grid.className = 'picker__grid';
    grid.setAttribute('role', 'listbox');
    grid.setAttribute('aria-label', section.title);
    for (const entry of people) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'picker__card';
      card.dataset.id = entry.id;
      card.setAttribute('role', 'option');
      card.innerHTML = `<img class="picker__img" alt="" loading="lazy" src="/assets/avatars/${entry.picture}"><span class="picker__label"></span>`;
      card.querySelector('.picker__label')!.textContent = entry.label;
      card.addEventListener('click', () => pick(entry));
      grid.append(card);
      cards.push(card);
    }
    list.append(title, grid);
  }

  // Clothing colours: "Własny" keeps the character's own colour, then the palette.
  const swatchRows = new Map<'top' | 'bottom', HTMLButtonElement[]>();
  for (const [part, palette] of [['top', TOPS], ['bottom', BOTTOMS]] as const) {
    const row = root.querySelector<HTMLDivElement>(`.swatches[data-part="${part}"] .swatches__row`)!;
    const buttons: HTMLButtonElement[] = [];
    for (const [name, hex] of [['własny kolor', ''] as [string, string], ...palette]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = hex ? 'swatch' : 'swatch swatch--own';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', name);
      b.title = name.charAt(0).toUpperCase() + name.slice(1);
      b.dataset.hex = hex;
      if (hex) b.style.setProperty('--swatch', hex);
      else b.textContent = 'Własny';
      b.addEventListener('click', () => {
        const next = { ...options.currentClothes(), [part]: hex || null };
        options.onClothes(next);
        markColours();
      });
      row.append(b);
      buttons.push(b);
    }
    swatchRows.set(part, buttons);
  }
  const markColours = () => {
    const now = options.currentClothes();
    for (const [part, buttons] of swatchRows) {
      const hex = now[part] ?? '';
      for (const b of buttons) b.setAttribute('aria-checked', String(b.dataset.hex === hex));
    }
  };

  const mark = () => {
    markColours();
    const id = options.current();
    for (const card of cards) {
      const selected = card.dataset.id === id;
      card.setAttribute('aria-selected', String(selected));
      card.tabIndex = selected ? 0 : -1;
    }
  };

  const pick = (entry: CatalogEntry) => {
    options.onPick(entry);
    mark();
  };


  // Arrow keys move through the grid as it is laid out on screen.
  const columns = () => {
    const first = cards[0];
    if (!first) return 1;
    const top = first.offsetTop;
    let n = 0;
    while (n < cards.length && cards[n]!.offsetTop === top && cards[n]!.parentElement === first.parentElement) n++;
    return Math.max(1, n);
  };
  root.addEventListener('keydown', e => {
    const index = cards.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowRight') next = index + 1;
    else if (e.key === 'ArrowLeft') next = index - 1;
    else if (e.key === 'ArrowDown') next = index + columns();
    else if (e.key === 'ArrowUp') next = index - columns();
    else if (e.key === 'Escape' && options.canClose()) {
      picker.close();
      e.preventDefault();
    }
    if (next !== -1 && index !== -1) {
      const card = cards[Math.max(0, Math.min(cards.length - 1, next))]!;
      card.focus();
      e.preventDefault();
    }
    // Keep the game's keys (walking, V, 1–4) from reaching it while choosing.
    e.stopPropagation();
  });
  root.addEventListener('keyup', e => e.stopPropagation());
  done.addEventListener('click', () => picker.close());

  let isOpen = false;
  const picker: CharacterPicker = {
    refresh() {
      mark();
    },
    get isOpen() {
      return isOpen;
    },
    open() {
      if (isOpen) return;
      isOpen = true;
      mark();
      root.hidden = false;
      // Let the display change land before fading in.
      requestAnimationFrame(() => root.setAttribute('data-shown', ''));
      options.onOpenChange(true);
      (cards.find(c => c.dataset.id === options.current()) ?? cards[0])?.focus({ preventScroll: false });
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      // Focus must not stay inside a closed overlay: its key handler would swallow the game's keys.
      if (root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      root.removeAttribute('data-shown');
      window.setTimeout(() => {
        if (!isOpen) root.hidden = true;
      }, 220);
      options.onOpenChange(false);
    },
  };

  window.addEventListener('keydown', e => {
    if (e.code === 'KeyC' && !e.repeat && !isOpen && !(e.target instanceof HTMLInputElement)) picker.open();
  });
  return picker;
}
