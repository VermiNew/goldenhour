/*
  "Pora dnia i pogoda": a small panel (key T) to choose the hour, the weather,
  and whether time flows. Choices glide in the scene over a few seconds rather
  than switching at once.
*/
export type WeatherName = 'clear' | 'cloudy' | 'rain' | 'fog';

export interface SkyPanelOptions {
  hour: () => number;
  weather: () => WeatherName;
  flowing: () => boolean;
  onHour: (hours: number, dragging: boolean) => void;
  onWeather: (weather: WeatherName) => void;
  onFlowing: (flowing: boolean) => void;
  onOpenChange: (open: boolean) => void;
}

export interface SkyPanel {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  /** Keeps the clock on screen in step while time flows. */
  refresh(): void;
  /** In someone else's room: the panel only shows, with `note` saying why; null unlocks it. */
  setLocked(note: string | null): void;
}

const MOMENTS: [string, number][] = [
  ['Świt', 5],
  ['Rano', 7.5],
  ['Południe', 12.5],
  ['Popołudnie', 16],
  ['Złota godzina', 18.5],
  ['Zmierzch', 20.5],
  ['Noc', 23.5],
];

const WEATHERS: [WeatherName, string][] = [
  ['clear', 'Pogodnie'],
  ['cloudy', 'Pochmurno'],
  ['rain', 'Deszcz'],
  ['fog', 'Mgła'],
];

export const clock = (hours: number) => {
  const h = ((hours % 24) + 24) % 24;
  const minutes = Math.round(h * 60) % (24 * 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

export function createSkyPanel(options: SkyPanelOptions): SkyPanel {
  const root = document.createElement('div');
  root.className = 'skypanel';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-labelledby', 'skypanel-title');
  root.hidden = true;
  root.innerHTML = `
    <div class="skypanel__head">
      <h2 id="skypanel-title" class="skypanel__title">Pora dnia i pogoda</h2>
      <output class="skypanel__clock" aria-live="off"></output>
    </div>
    <p class="skypanel__note" hidden></p>
    <input class="slider skypanel__slider" type="range" min="0" max="24" step="0.25" aria-label="Godzina">
    <div class="chips skypanel__moments" role="group" aria-label="Pora dnia"></div>
    <div class="chips skypanel__weather" role="group" aria-label="Pogoda"></div>
    <label class="switch">
      <input type="checkbox" class="switch__input">
      <span class="switch__track" aria-hidden="true"><span class="switch__knob"></span></span>
      <span class="switch__label">Czas płynie <span class="switch__hint">(godzina w dwie minuty)</span></span>
    </label>
    <div class="skypanel__foot"><button type="button" class="button skypanel__close">Zamknij</button></div>`;
  document.body.append(root);

  const clockOut = root.querySelector<HTMLOutputElement>('.skypanel__clock')!;
  const slider = root.querySelector<HTMLInputElement>('.skypanel__slider')!;
  const moments = root.querySelector<HTMLDivElement>('.skypanel__moments')!;
  const weatherRow = root.querySelector<HTMLDivElement>('.skypanel__weather')!;
  const flow = root.querySelector<HTMLInputElement>('.switch__input')!;
  const note = root.querySelector<HTMLParagraphElement>('.skypanel__note')!;

  for (const [label, hour] of MOMENTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = label;
    b.addEventListener('click', () => {
      options.onHour(hour, false);
      refresh(hour);
    });
    moments.append(b);
  }
  const weatherButtons = WEATHERS.map(([name, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = label;
    b.dataset.weather = name;
    b.addEventListener('click', () => {
      options.onWeather(name);
      refresh();
    });
    weatherRow.append(b);
    return b;
  });

  let dragging = false;
  slider.addEventListener('input', () => {
    dragging = true;
    options.onHour(Number(slider.value), true);
    clockOut.textContent = clock(Number(slider.value));
  });
  slider.addEventListener('change', () => {
    dragging = false;
  });
  flow.addEventListener('change', () => options.onFlowing(flow.checked));
  root.querySelector('.skypanel__close')!.addEventListener('click', () => panel.close());

  const refresh = (hour = options.hour()) => {
    if (!dragging) slider.value = String(Math.round(hour * 4) / 4);
    clockOut.textContent = clock(hour);
    const w = options.weather();
    for (const b of weatherButtons) b.setAttribute('aria-pressed', String(b.dataset.weather === w));
    flow.checked = options.flowing();
  };

  // Game keys stay quiet while the panel has focus; Esc closes it.
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') panel.close();
    e.stopPropagation();
  });
  root.addEventListener('keyup', e => e.stopPropagation());

  let isOpen = false;
  const panel: SkyPanel = {
    get isOpen() {
      return isOpen;
    },
    open() {
      if (isOpen) return;
      isOpen = true;
      refresh();
      root.hidden = false;
      requestAnimationFrame(() => root.setAttribute('data-shown', ''));
      options.onOpenChange(true);
      slider.focus();
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      root.removeAttribute('data-shown');
      window.setTimeout(() => {
        if (!isOpen) root.hidden = true;
      }, 220);
      (document.activeElement as HTMLElement | null)?.blur();
      options.onOpenChange(false);
    },
    refresh() {
      if (isOpen) refresh();
    },
    setLocked(text) {
      note.textContent = text ?? '';
      note.hidden = !text;
      for (const el of root.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, .chip')) el.disabled = !!text;
    },
  };
  window.addEventListener('keydown', e => {
    if (e.code !== 'KeyT' || e.repeat || e.target instanceof HTMLInputElement) return;
    if (isOpen) panel.close();
    else panel.open();
  });
  return panel;
}
