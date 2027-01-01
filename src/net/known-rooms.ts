/*
  Rooms this browser has been in, kept in localStorage, so a room is one click
  away even when the server's address changes (pinggy gives a new one for every
  tunnel). The founder token of rooms created here is kept with them.

  Invite links carry the room key after `#` (never sent to any server with the page):
    #pokoj=<key>                      an invitation
    #pokoj=<key>&zalozyciel=<token>   the founder's own link, for their other devices
*/
import { KEY_PATTERN } from './protocol.ts';

export interface KnownRoom {
  key: string;
  name: string;
  founder?: string;
  lastVisit: number;
}

const STORAGE = 'goldenhour.rooms';
const LIMIT = 20;

export function loadKnownRooms(): KnownRoom[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r): r is KnownRoom => !!r && typeof r.key === 'string' && KEY_PATTERN.test(r.key) && typeof r.name === 'string')
      .map(r => ({ key: r.key, name: r.name.slice(0, 40), lastVisit: Number(r.lastVisit) || 0, ...(typeof r.founder === 'string' && KEY_PATTERN.test(r.founder) ? { founder: r.founder } : {}) }))
      .sort((a, b) => b.lastVisit - a.lastVisit);
  } catch {
    return [];
  }
}

function saveKnownRooms(rooms: KnownRoom[]): void {
  try {
    localStorage.setItem(STORAGE, JSON.stringify(rooms.slice(0, LIMIT)));
  } catch {
    // Not fatal: the room is just not remembered.
  }
}

/** Adds or updates a room (name, founder token, time of visit). */
export function rememberRoom(room: { key: string; name: string; founder?: string | undefined }): void {
  const rooms = loadKnownRooms().filter(r => r.key !== room.key);
  const old = loadKnownRooms().find(r => r.key === room.key);
  const founder = room.founder ?? old?.founder;
  rooms.unshift({ key: room.key, name: room.name, lastVisit: Date.now(), ...(founder ? { founder } : {}) });
  saveKnownRooms(rooms);
}

export function forgetRoom(key: string): void {
  saveKnownRooms(loadKnownRooms().filter(r => r.key !== key));
}

export function founderToken(key: string): string | undefined {
  return loadKnownRooms().find(r => r.key === key)?.founder;
}

/** The room in the page's address (an invitation), if any; a founder token there is remembered. */
export function invitation(): string | null {
  const params = new URLSearchParams(location.hash.slice(1));
  const key = params.get('pokoj');
  if (!key || !KEY_PATTERN.test(key)) return null;
  const founder = params.get('zalozyciel');
  if (founder && KEY_PATTERN.test(founder)) {
    const known = loadKnownRooms().find(r => r.key === key);
    rememberRoom({ key, name: known?.name ?? 'Ogród', founder });
    // The founder token does not stay in the address bar (screenshots, screen sharing).
    history.replaceState(null, '', `${location.pathname}${location.search}#pokoj=${key}`);
  }
  return key;
}

/** Shows the room in the address bar, so a refresh comes back to it; null clears it. */
export function showRoomInAddress(key: string | null): void {
  history.replaceState(null, '', `${location.pathname}${location.search}${key ? `#pokoj=${key}` : ''}`);
}

export const inviteLink = (key: string) => `${location.origin}${location.pathname}#pokoj=${key}`;
export const founderLink = (key: string, founder: string) => `${location.origin}${location.pathname}#pokoj=${key}&zalozyciel=${founder}`;
