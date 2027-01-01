/*
  The live side of rooms: who is connected, who is in which room, and passing
  each player's movement and gestures on to the others in the same room.

  The server only relays. Each game moves its own character and sends where it
  is; here every message is checked (shape, ranges, rate) before anyone else
  sees it, so a broken or hostile client cannot upset the others.

  Works on any socket with send() and close(), so tests can drive it without a network.
*/
import {
  PROTOCOL,
  checkCapacity,
  checkKey,
  checkLook,
  checkSky,
  checkState,
  GESTURE_NAMES,
  type ClientMessage,
  type ErrorCode,
  type GestureName,
  type Look,
  type Person,
  type ServerMessage,
  type State,
} from '../src/net/protocol.ts';
import type { RoomStore, StoredRoom } from './rooms.ts';

export interface Socket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

interface Conn {
  id: number;
  socket: Socket;
  greeted: boolean;
  room: Live | null;
  look: Look | null;
  state: State | null;
  founder: boolean;
  /** Messages allowed this second, refilled every second (see tick). */
  budget: number;
  /** Rooms created in the last minute. */
  created: number;
}

interface Live {
  stored: StoredRoom;
  people: Map<number, Conn>;
}

/** Per connection: most messages per second (movement comes 15 times a second), rooms per minute. */
const MESSAGES_PER_SECOND = 60;
const ROOMS_PER_MINUTE = 5;
const INFO_KEYS = 50;

export class Hub {
  private readonly store: RoomStore;
  private readonly conns = new Map<Socket, Conn>();
  private readonly live = new Map<string, Live>();
  private nextId = 1;
  private readonly timers: ReturnType<typeof setInterval>[] = [];

  constructor(store: RoomStore) {
    this.store = store;
    this.timers.push(setInterval(() => this.tick(), 1000));
    this.timers.push(
      setInterval(() => {
        for (const c of this.conns.values()) c.created = 0;
      }, 60_000),
    );
  }

  /** People connected, and in rooms (for the server's own log). */
  get counts(): { connected: number; inRooms: number; rooms: number } {
    let inRooms = 0;
    for (const l of this.live.values()) inRooms += l.people.size;
    return { connected: this.conns.size, inRooms, rooms: this.live.size };
  }

  open(socket: Socket): void {
    this.conns.set(socket, {
      id: this.nextId++,
      socket,
      greeted: false,
      room: null,
      look: null,
      state: null,
      founder: false,
      budget: MESSAGES_PER_SECOND,
      created: 0,
    });
  }

  close(socket: Socket): void {
    const c = this.conns.get(socket);
    if (!c) return;
    this.leave(c);
    this.conns.delete(socket);
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
  }

  message(socket: Socket, text: string): void {
    const c = this.conns.get(socket);
    if (!c) return;
    if (--c.budget < 0) {
      // Far too many messages: drop them; a client that keeps this up is closed.
      if (c.budget < -MESSAGES_PER_SECOND * 3) socket.close(1008, 'too many messages');
      return;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      return this.fail(c, 'invalid');
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return this.fail(c, 'invalid');
    if (msg.t === 'hello') {
      if (msg.v !== PROTOCOL) {
        this.send(c, { t: 'error', code: 'version' });
        return socket.close(1008, 'protocol version');
      }
      c.greeted = true;
      return this.send(c, { t: 'welcome', v: PROTOCOL });
    }
    if (!c.greeted) return this.fail(c, 'invalid');

    switch (msg.t) {
      case 'create': {
        const look = checkLook(msg.look);
        const sky = checkSky(msg.sky);
        if (!look || !sky || !checkCapacity(msg.capacity)) return this.fail(c, 'invalid');
        if (++c.created > ROOMS_PER_MINUTE) return this.fail(c, 'busy');
        const made = this.store.create(typeof msg.name === 'string' ? msg.name : '', msg.capacity, sky);
        if (!made) return this.fail(c, 'busy');
        this.send(c, { t: 'created', room: this.store.info(made.room, 0), founder: made.founder });
        return this.join(c, made.room, look, true);
      }
      case 'join': {
        const look = checkLook(msg.look);
        if (!look || !checkKey(msg.key)) return this.fail(c, 'invalid');
        const room = this.store.get(msg.key);
        if (!room) return this.fail(c, 'no-room');
        const founder = typeof msg.founder === 'string' && this.store.isFounder(room, msg.founder);
        return this.join(c, room, look, founder);
      }
      case 'leave':
        return this.leave(c);
      case 'info': {
        if (!Array.isArray(msg.keys)) return this.fail(c, 'invalid');
        const rooms = msg.keys
          .slice(0, INFO_KEYS)
          .filter(checkKey)
          .map(k => this.store.get(k))
          .filter((r): r is StoredRoom => !!r)
          .map(r => this.store.info(r, this.live.get(r.key)?.people.size ?? 0));
        return this.send(c, { t: 'info', rooms });
      }
      case 'state': {
        if (!c.room) return;
        const s = checkState(msg.s);
        if (!s) return this.fail(c, 'invalid');
        c.state = s;
        return this.others(c, { t: 'state', id: c.id, s });
      }
      case 'look': {
        if (!c.room) return;
        const look = checkLook(msg.look);
        if (!look) return this.fail(c, 'invalid');
        c.look = look;
        return this.others(c, { t: 'look', id: c.id, look });
      }
      case 'gesture': {
        if (!c.room || !GESTURE_NAMES.includes(msg.g)) return;
        return this.others(c, { t: 'gesture', id: c.id, g: msg.g as GestureName });
      }
      case 'sky': {
        if (!c.room) return;
        if (!c.founder) return this.fail(c, 'not-founder');
        const sky = checkSky(msg.sky);
        if (!sky) return this.fail(c, 'invalid');
        this.store.setSky(c.room.stored, sky);
        return this.others(c, { t: 'sky', sky });
      }
      default:
        return this.fail(c, 'invalid');
    }
  }

  private join(c: Conn, room: StoredRoom, look: Look, founder: boolean): void {
    this.leave(c);
    let live = this.live.get(room.key);
    if (live && live.people.size >= room.capacity) return this.fail(c, 'full');
    if (!live) {
      live = { stored: room, people: new Map() };
      this.live.set(room.key, live);
    }
    c.room = live;
    c.look = look;
    c.state = null;
    c.founder = founder;
    const people: Person[] = [...live.people.values()].map(p => this.person(p));
    live.people.set(c.id, c);
    this.store.touch(room);
    this.send(c, {
      t: 'joined',
      you: c.id,
      room: this.store.info(room, live.people.size),
      founder,
      sky: room.sky,
      people,
    });
    this.others(c, { t: 'enter', person: this.person(c) });
  }

  private leave(c: Conn): void {
    const live = c.room;
    if (!live) return;
    live.people.delete(c.id);
    c.room = null;
    c.founder = false;
    for (const p of live.people.values()) this.send(p, { t: 'exit', id: c.id });
    if (live.people.size === 0) this.live.delete(live.stored.key);
  }

  private person(c: Conn): Person {
    return { id: c.id, look: c.look!, state: c.state, founder: c.founder };
  }

  private others(c: Conn, msg: ServerMessage): void {
    if (!c.room) return;
    const text = JSON.stringify(msg);
    for (const p of c.room.people.values()) if (p !== c) p.socket.send(text);
  }

  private send(c: Conn, msg: ServerMessage): void {
    c.socket.send(JSON.stringify(msg));
  }

  private fail(c: Conn, code: ErrorCode): void {
    this.send(c, { t: 'error', code });
  }

  private tick(): void {
    for (const c of this.conns.values()) c.budget = Math.min(MESSAGES_PER_SECOND, Math.max(c.budget, 0) + MESSAGES_PER_SECOND);
  }
}
