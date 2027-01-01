/*
  "Wybierz postać": the character picker. Opens by itself on the first visit
  and with C at any time. The scene stays live behind it: the camera turns to
  face your character, and every click puts the new person in front of you at
  once, so you choose by seeing them in the garden, not by a thumbnail alone.

  Keyboard: arrows move between people, Enter or Space picks, Esc closes
  (when you already have a character).
*/
import type { Catalog, CatalogEntry } from '../avatar/avatar.ts';

export interface CharacterPicker {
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
  /** Whether Esc may close it (not before the first choice). */
  canClose: () => boolean;
}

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

  const mark = () => {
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
