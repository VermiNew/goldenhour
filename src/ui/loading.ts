/*
  The loading screen: the game's name, a thin bar that only moves forward and a
  plain sentence about what is being prepared. It fades out once the first
  frames of the garden are ready, so nothing pops in afterwards.
*/
import type { Progress } from '../core/progress.ts';

export interface LoadingScreen {
  done(): void;
  fail(message: string): void;
}

export function showLoading(progress: Progress): LoadingScreen {
  const root = document.createElement('div');
  root.className = 'loading';
  root.setAttribute('role', 'status');
  root.innerHTML = `
    <div class="loading__card">
      <h1 class="loading__title">Goldenhour</h1>
      <div class="loading__bar" aria-hidden="true"><div class="loading__fill"></div></div>
      <p class="loading__label">Przygotowuję ogród…</p>
    </div>`;
  document.body.append(root);
  const fill = root.querySelector<HTMLElement>('.loading__fill')!;
  const label = root.querySelector<HTMLElement>('.loading__label')!;

  progress.onChange((fraction, text) => {
    fill.style.width = `${Math.round(fraction * 100)}%`;
    if (text) label.textContent = text;
  });

  return {
    done() {
      fill.style.width = '100%';
      root.dataset.done = '';
      window.setTimeout(() => root.remove(), 1200);
    },
    fail(message) {
      const error = document.createElement('p');
      error.className = 'loading__error';
      error.textContent = message;
      root.querySelector('.loading__card')!.append(error);
    },
  };
}
