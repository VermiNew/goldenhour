/*
  Rooms that outlast the people in them: the same invite link works tomorrow.

  Saved as JSON in the data folder (see server/main.ts). A room is found by its
  key; the founder token is never stored, only its SHA-256, so the file alone
  does not let anyone act as a founder.
*/
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ROOM_NAME_LIMIT, checkCapacity, checkSky, cleanText, type RoomInfo, type Sky } from '../src/net/protocol.ts';

export interface StoredRoom {
  key: string;
  name: string;
  capacity: number;
  /** SHA-256 (hex) of the founder token. */
  founderHash: string;
  sky: Sky;
  created: string;
  lastUsed: string;
}

/** More rooms than a group of friends will ever make; a limit against a script filling the disk. */
export const MAX_ROOMS = 500;

/** 22 characters of base64url: 128 random bits. */
export const newSecret = () => randomBytes(16).toString('base64url');

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class RoomStore {
  private readonly rooms = new Map<string, StoredRoom>();
  private readonly file: string | null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  /** `file` null keeps rooms in memory only (tests). */
  constructor(file: string | null) {
    this.file = file;
    if (!file) return;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as { rooms?: unknown[] };
      for (const raw of data.rooms ?? []) {
        const room = readRoom(raw);
        if (room) this.rooms.set(room.key, room);
      }
    } catch {
      // No file yet (first start) or unreadable: start empty; the next save writes a fresh one.
    }
  }

  get size(): number {
    return this.rooms.size;
  }

  create(name: string, capacity: number, sky: Sky): { room: StoredRoom; founder: string } | null {
    if (this.rooms.size >= MAX_ROOMS || !checkCapacity(capacity)) return null;
    const founder = newSecret();
    const now = new Date().toISOString();
    const room: StoredRoom = {
      key: newSecret(),
      name: cleanText(name, ROOM_NAME_LIMIT) || 'Ogród',
      capacity,
      founderHash: hash(founder),
      sky: { ...sky },
      created: now,
      lastUsed: now,
    };
    this.rooms.set(room.key, room);
    this.save();
    return { room, founder };
  }

  get(key: string): StoredRoom | undefined {
    return this.rooms.get(key);
  }

  isFounder(room: StoredRoom, token: string | undefined): boolean {
    if (!token) return false;
    const a = Buffer.from(hash(token), 'hex');
    const b = Buffer.from(room.founderHash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  setSky(room: StoredRoom, sky: Sky): void {
    room.sky = { ...sky };
    this.save();
  }

  touch(room: StoredRoom): void {
    room.lastUsed = new Date().toISOString();
    this.save();
  }

  info(room: StoredRoom, present: number): RoomInfo {
    return { key: room.key, name: room.name, capacity: room.capacity, present };
  }

  /** Written a second after the last change, to a temporary file first, so a crash never leaves half a file. */
  save(): void {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 1000);
  }

  flush(): void {
    if (!this.file) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: 1, rooms: [...this.rooms.values()] }, null, 2));
    renameSync(temp, this.file);
  }
}

function readRoom(raw: unknown): StoredRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sky = checkSky(r.sky);
  if (typeof r.key !== 'string' || typeof r.founderHash !== 'string' || !/^[0-9a-f]{64}$/.test(r.founderHash)) return null;
  if (!checkCapacity(r.capacity) || !sky) return null;
  return {
    key: r.key,
    name: cleanText(r.name, ROOM_NAME_LIMIT) || 'Ogród',
    capacity: r.capacity,
    founderHash: r.founderHash,
    sky,
    created: typeof r.created === 'string' ? r.created : new Date().toISOString(),
    lastUsed: typeof r.lastUsed === 'string' ? r.lastUsed : new Date().toISOString(),
  };
}
