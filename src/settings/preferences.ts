/*
  Everything the player can set that is not graphics: how the mouse looks
  around, and how the interface behaves. Saved in the browser like the
  graphics settings.
*/
export interface ControlSettings {
  /** Mouse look speed, 1 = default. */
  sensitivity: number;
  invertY: boolean;
  /** 'hold': look while a mouse button is held. 'lock': click once, the cursor hides, move to look, Esc to free it. */
  look: 'hold' | 'lock';
  /** Default third-person camera distance, metres. */
  cameraDistance: number;
}

export interface InterfaceSettings {
  /** Frames per second in the corner. */
  fps: boolean;
  /** The key hints when entering the garden. */
  hints: boolean;
  /** Size of menus and panels, 1 = default. */
  scale: number;
  /** No fades or glides in the interface (also follows the system setting). */
  reducedMotion: boolean;
}

export const DEFAULT_CONTROLS: ControlSettings = { sensitivity: 1, invertY: false, look: 'hold', cameraDistance: 3.1 };
export const DEFAULT_INTERFACE: InterfaceSettings = { fps: false, hints: true, scale: 1, reducedMotion: false };

function load<T extends object>(key: string, defaults: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...defaults, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    // Unavailable or unreadable storage: defaults.
  }
  return { ...defaults };
}

function save(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not fatal: lasts for this visit.
  }
}

export const loadControls = () => load('goldenhour.controls', DEFAULT_CONTROLS);
export const saveControls = (c: ControlSettings) => save('goldenhour.controls', c);
export const loadInterface = () => load('goldenhour.interface', DEFAULT_INTERFACE);
export const saveInterface = (i: InterfaceSettings) => save('goldenhour.interface', i);
