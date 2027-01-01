/*
  What the game and the server say to each other over the WebSocket (`/ws`).
  Shared by both sides: the server (server/) imports this file too, so it
  must stay plain TypeScript without DOM or Node imports.

  Every message is JSON with a `t` (type). Movement goes as a short array,
  15 times a second; everything else only when it happens.

  Rooms are found by their key, a long random string in the invite link
  (`#pokoj=<key>`). There are no accounts: the person who creates a room gets a
  second secret, the founder token, which their browser keeps. Whoever joins
  with it may change the room's time of day and weather.
*/

export const PROTOCOL = 1;

/** People in a room: chosen when it is created. */
export const ROOM_MIN = 2;
export const ROOM_MAX = 16;
export const ROOM_DEFAULT = 3;
export const ROOM_NAME_LIMIT = 40;

/** How often each player sends where they are. */
export const STATE_HZ = 15;

/** Room keys and founder tokens: 22 characters of base64url (128 random bits). */
export const KEY_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export type WeatherName = 'clear' | 'cloudy' | 'rain' | 'fog';
export const WEATHER_NAMES: readonly WeatherName[] = ['clear', 'cloudy', 'rain', 'fog'];

export type GestureName = 'wave' | 'clap' | 'cheer' | 'invite';
export const GESTURE_NAMES: readonly GestureName[] = ['wave', 'clap', 'cheer', 'invite'];

/** How someone looks: their name, character and clothing colours. */
export interface Look {
  name: string;
  avatar: string;
  top: string | null;
  bottom: string | null;
}

/** 0 standing or walking, 1 sitting down or standing up, 2 seated. */
export type PostureCode = 0 | 1 | 2;

/**
  Where someone is, as a compact array: x, y, z (metres, y is the feet, including a jump),
  facing (radians), speed over the ground (m/s), posture.
*/
export type State = [x: number, y: number, z: number, facing: number, speed: number, posture: PostureCode];

export interface Sky {
  hour: number;
  weather: WeatherName;
}

export interface RoomInfo {
  key: string;
  name: string;
  capacity: number;
  /** People in it right now. */
  present: number;
}

export interface Person {
  id: number;
  look: Look;
  state: State | null;
  founder: boolean;
}

// ------------------------------------------------------------------ game → server

export type ClientMessage =
  | { t: 'hello'; v: number }
  | { t: 'create'; name: string; capacity: number; look: Look; sky: Sky }
  | { t: 'join'; key: string; founder?: string; look: Look }
  | { t: 'leave' }
  | { t: 'info'; keys: string[] }
  | { t: 'state'; s: State }
  | { t: 'look'; look: Look }
  | { t: 'gesture'; g: GestureName }
  | { t: 'sky'; sky: Sky };

// ------------------------------------------------------------------ server → game

export type ErrorCode = 'version' | 'no-room' | 'full' | 'invalid' | 'busy' | 'not-founder';

export type ServerMessage =
  | { t: 'welcome'; v: number }
  | { t: 'created'; room: RoomInfo; founder: string }
  | { t: 'joined'; you: number; room: RoomInfo; founder: boolean; sky: Sky; people: Person[] }
  | { t: 'info'; rooms: RoomInfo[] }
  | { t: 'enter'; person: Person }
  | { t: 'exit'; id: number }
  | { t: 'state'; id: number; s: State }
  | { t: 'look'; id: number; look: Look }
  | { t: 'gesture'; id: number; g: GestureName }
  | { t: 'sky'; sky: Sky }
  | { t: 'error'; code: ErrorCode };

// ------------------------------------------------------------------ checking what arrives

const NAME_LIMIT = 24;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const AVATAR_ID = /^[A-Za-z0-9_]{1,48}$/;

/** One line of text: no control characters, single spaces, trimmed, at most `limit` characters. */
export function cleanText(raw: unknown, limit: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function checkLook(raw: unknown): Look | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  const colour = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'string' && COLOUR.test(v) ? v : undefined);
  const top = colour(l.top);
  const bottom = colour(l.bottom);
  if (typeof l.avatar !== 'string' || !AVATAR_ID.test(l.avatar) || top === undefined || bottom === undefined) return null;
  return { name: cleanText(l.name, NAME_LIMIT), avatar: l.avatar, top, bottom };
}

/** The garden is about 400 m across with the hill under 20 m high: anything far outside is not a place. */
export function checkState(raw: unknown): State | null {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const [x, y, z, facing, speed, posture] = raw as unknown[];
  if (!finite(x, -400, 400) || !finite(y, -20, 60) || !finite(z, -400, 400)) return null;
  if (!finite(facing, -1e4, 1e4) || !finite(speed, 0, 20)) return null;
  if (posture !== 0 && posture !== 1 && posture !== 2) return null;
  return [x, y, z, facing, speed, posture];
}

export function checkSky(raw: unknown): Sky | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (!finite(s.hour, 0, 24) || !WEATHER_NAMES.includes(s.weather as WeatherName)) return null;
  return { hour: s.hour, weather: s.weather as WeatherName };
}

export const checkKey = (raw: unknown): raw is string => typeof raw === 'string' && KEY_PATTERN.test(raw);

export const checkCapacity = (raw: unknown): raw is number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= ROOM_MIN && raw <= ROOM_MAX;
