/*
  The interface for being together: the "Razem" part of the start screen, the
  "Nowy pokój" dialog, the "Pokój" screen with the invitation link, the list of
  people on the left, and short notes at the top ("Ania przychodzi do ogrodu").
*/
import { ROOM_DEFAULT, ROOM_MAX, ROOM_MIN, ROOM_NAME_LIMIT, type RoomInfo } from '../net/protocol.ts';
import type { PersonListEntry } from '../net/session.ts';
import { makeScreen, type Screen } from './menus.ts';

/** "1 osoba", "2 osoby", "5 osób": Polish plural. */
export function people(n: number): string {
  if (n === 1) return '1 osoba';
  const last = n % 10;
  const tens = n % 100;
  return `${n} ${last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? 'osoby' : 'osób'}`;
}

const esc = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ------------------------------------------------------------------ start screen: Razem

export interface TogetherSection {
  /** `invite`: the room from the link the page was opened with; `rooms`: rooms this browser knows. */
  show(state: { available: boolean; invite: RoomInfo | 'unknown' | null; rooms: RoomInfo[]; busy: string | null }): void;
}

export function createTogetherSection(container: HTMLElement, actions: { join: (key: string) => void; create: () => void }): TogetherSection {
  container.classList.add('together');
  container.innerHTML = `
    <h2 class="together__title">Razem</h2>
    <div class="together__list"></div>
    <p class="together__busy" hidden></p>
    <button type="button" class="button button--wide together__create">Stwórz pokój</button>`;
  const list = container.querySelector<HTMLDivElement>('.together__list')!;
  const busy = container.querySelector<HTMLParagraphElement>('.together__busy')!;
  container.querySelector('.together__create')!.addEventListener('click', () => actions.create());
  list.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-key]');
    if (b && !b.disabled) actions.join(b.dataset.key!);
  });
  return {
    show({ available, invite, rooms, busy: note }) {
      container.hidden = !available;
      if (!available) return;
      const rows: string[] = [];
      if (invite === 'unknown') rows.push(`<p class="together__empty">Sprawdzam zaproszenie…</p>`);
      else if (invite) {
        const full = invite.present >= invite.capacity;
        rows.push(
          `<button type="button" class="button button--main button--wide room" data-key="${esc(invite.key)}"${full ? ' disabled' : ''}>
            <span class="room__name">Dołącz: ${esc(invite.name)}</span>
            <span class="room__count">${full ? 'pełny' : `${invite.present} z ${invite.capacity}`}</span>
          </button>`,
        );
      }
      for (const r of rooms) {
        if (invite && invite !== 'unknown' && r.key === invite.key) continue;
        const full = r.present >= r.capacity;
        rows.push(
          `<button type="button" class="button button--wide room" data-key="${esc(r.key)}"${full ? ' disabled' : ''}>
            <span class="room__name">${esc(r.name)}</span>
            <span class="room__count">${r.present ? `${people(r.present)} w ogrodzie` : 'pusto'}${full ? ', pełny' : ''}</span>
          </button>`,
        );
      }
      list.innerHTML = rows.join('');
      busy.textContent = note ?? '';
      busy.hidden = !note;
      for (const b of container.querySelectorAll<HTMLButtonElement>('button')) if (note) b.disabled = true;
    },
  };
}

// ------------------------------------------------------------------ Nowy pokój

export interface CreateRoomScreen extends Screen {
  openWith(defaultName: string): void;
}

export function createCreateRoomScreen(actions: { create: (name: string, capacity: number) => void; close: () => void }): CreateRoomScreen {
  const screen = makeScreen(
    'menu menu--settings',
    `<div class="menu__panel menu__panel--narrow newroom">
      <h2 class="menu__title">Nowy pokój</h2>
      <label class="field">
        <span class="field__label">Nazwa</span>
        <input class="field__input newroom__name" type="text" maxlength="${ROOM_NAME_LIMIT}" spellcheck="false" data-autofocus />
      </label>
      <label class="field">
        <span class="field__label">Ile osób może wejść: <output class="newroom__count"></output></span>
        <input class="slider newroom__capacity" type="range" min="${ROOM_MIN}" max="${ROOM_MAX}" step="1" value="${ROOM_DEFAULT}" />
      </label>
      <p class="bench__text bench__dim">Link do pokoju będzie stały. Porę dnia i pogodę ustawiasz Ty, jako założyciel.</p>
      <div class="menu__foot"><button type="button" class="button" data-act="close">Anuluj</button> <button type="button" class="button button--main" data-act="create">Stwórz</button></div>
    </div>`,
    () => actions.close(),
    'Nowy pokój',
  );
  const q = <T extends HTMLElement>(sel: string) => screen.root.querySelector<T>(sel)!;
  const name = q<HTMLInputElement>('.newroom__name');
  const capacity = q<HTMLInputElement>('.newroom__capacity');
  const count = q<HTMLOutputElement>('.newroom__count');
  const showCount = () => {
    count.textContent = people(Number(capacity.value));
  };
  capacity.addEventListener('input', showCount);
  const create = () => actions.create(name.value, Number(capacity.value));
  q('[data-act="create"]').addEventListener('click', create);
  q('[data-act="close"]').addEventListener('click', () => actions.close());
  name.addEventListener('keydown', e => {
    if (e.key === 'Enter') create();
  });
  return {
    ...screen,
    get isOpen() {
      return screen.isOpen;
    },
    openWith(defaultName) {
      name.value = defaultName;
      capacity.value = String(ROOM_DEFAULT);
      showCount();
      screen.open();
      name.select();
    },
  };
}

// ------------------------------------------------------------------ Pokój (invitation)

export interface RoomScreen extends Screen {
  show(room: RoomInfo, invite: string, founderLink: string | null): void;
}

export function createRoomScreen(actions: { leave: () => void; close: () => void }): RoomScreen {
  const screen = makeScreen(
    'menu menu--settings',
    `<div class="menu__panel roomscreen">
      <h2 class="menu__title roomscreen__title"></h2>
      <p class="bench__text bench__dim roomscreen__count"></p>
      <label class="field">
        <span class="field__label">Link do zaproszenia</span>
        <span class="linkrow"><input class="field__input linkrow__input roomscreen__invite" type="text" readonly /><button type="button" class="button" data-copy="invite">Kopiuj</button></span>
      </label>
      <p class="bench__text bench__dim">Każdy nowy tunel pinggy ma nowy adres: wtedy wyślij link jeszcze raz. Kto już tu był, znajdzie ten pokój w części „Razem” na ekranie startowym.</p>
      <div class="roomscreen__founder">
        <label class="field">
          <span class="field__label">Twój link założyciela</span>
          <span class="linkrow"><input class="field__input linkrow__input roomscreen__founderlink" type="password" readonly /><button type="button" class="button" data-copy="founder">Kopiuj</button></span>
        </label>
        <p class="bench__text bench__dim">Tylko dla Ciebie: otwórz go na swoim drugim komputerze, żeby tam też ustawiać porę dnia i pogodę. Nie wysyłaj go innym.</p>
      </div>
      <div class="menu__foot"><button type="button" class="button" data-act="leave">Wyjdź z pokoju</button> <button type="button" class="button button--main" data-act="close" data-autofocus>Zamknij</button></div>
    </div>`,
    () => actions.close(),
    'Pokój',
  );
  const q = <T extends HTMLElement>(sel: string) => screen.root.querySelector<T>(sel)!;
  q('[data-act="leave"]').addEventListener('click', () => actions.leave());
  q('[data-act="close"]').addEventListener('click', () => actions.close());
  for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    b.addEventListener('click', () => {
      const input = q<HTMLInputElement>(b.dataset.copy === 'invite' ? '.roomscreen__invite' : '.roomscreen__founderlink');
      void navigator.clipboard?.writeText(input.value).then(
        () => (b.textContent = 'Skopiowane'),
        () => {
          // No clipboard (plain http on another computer): select it for Ctrl+C.
          input.type = 'text';
          input.select();
        },
      );
    });
  }
  return {
    ...screen,
    get isOpen() {
      return screen.isOpen;
    },
    show(room, invite, founderLink) {
      q('.roomscreen__title').textContent = room.name;
      q('.roomscreen__count').textContent = `W ogrodzie: ${people(room.present)} z ${room.capacity}.`;
      q<HTMLInputElement>('.roomscreen__invite').value = invite;
      q('.roomscreen__founder').hidden = !founderLink;
      const f = q<HTMLInputElement>('.roomscreen__founderlink');
      f.value = founderLink ?? '';
      f.type = 'password';
      for (const b of screen.root.querySelectorAll<HTMLButtonElement>('[data-copy]')) b.textContent = 'Kopiuj';
      screen.open();
    },
  };
}

// ------------------------------------------------------------------ people on the left

export interface PeoplePanel {
  show(room: RoomInfo | null, list: PersonListEntry[]): void;
  setVisible(on: boolean): void;
}

export function createPeoplePanel(): PeoplePanel {
  const el = document.createElement('aside');
  el.className = 'people';
  el.setAttribute('aria-label', 'Osoby w ogrodzie');
  el.hidden = true;
  document.body.append(el);
  let visible = true;
  let inRoom = false;
  return {
    show(room, list) {
      inRoom = !!room;
      el.hidden = !inRoom || !visible;
      if (!room) return;
      el.innerHTML = `
        <h2 class="people__title"><span>${esc(room.name)}</span><span class="people__count">${list.length}/${room.capacity}</span></h2>
        <ul class="people__list">${list
          .map(
            p => `<li class="people__row${p.you ? ' people__row--you' : ''}">
              <span class="people__badge" aria-hidden="true">${esc((p.name.trim()[0] ?? '?').toUpperCase())}</span>
              <span class="people__name">${esc(p.name)}${p.you ? ' <span class="people__tag">(Ty)</span>' : ''}</span>
              ${p.founder ? '<span class="people__tag">założyciel</span>' : ''}
            </li>`,
          )
          .join('')}</ul>`;
    },
    setVisible(on) {
      visible = on;
      el.hidden = !inRoom || !visible;
    },
  };
}

// ------------------------------------------------------------------ short notes

export function createToasts(): { show(text: string): void } {
  const stack = document.createElement('div');
  stack.className = 'toasts';
  stack.setAttribute('aria-live', 'polite');
  document.body.append(stack);
  return {
    show(text) {
      const t = document.createElement('div');
      t.className = 'toast';
      t.textContent = text;
      stack.append(t);
      requestAnimationFrame(() => t.setAttribute('data-shown', ''));
      window.setTimeout(() => t.removeAttribute('data-shown'), 4500);
      window.setTimeout(() => t.remove(), 5000);
      while (stack.children.length > 4) stack.firstElementChild!.remove();
    },
  };
}
