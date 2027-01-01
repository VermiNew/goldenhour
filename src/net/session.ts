/*
  Being in a room: joining and leaving, sending where you are, and turning what
  the server passes on into other people in the garden.

  Your position goes out 15 times a second while something changes (walking,
  turning, sitting down), and twice a second while you stand still, so a room of
  sixteen people standing and talking costs almost nothing.

  After a dropped connection the session joins the same room again by itself.
*/
import type { Avatar } from '../avatar/avatar.ts';
import { connect, type ConnectionStatus } from './connection.ts';
import { founderToken, rememberRoom, showRoomInAddress } from './known-rooms.ts';
import {
  STATE_HZ,
  type ErrorCode,
  type GestureName,
  type Look,
  type Person,
  type PostureCode,
  type RoomInfo,
  type ServerMessage,
  type Sky,
  type State,
} from './protocol.ts';
import type { RemotePeople } from './remote.ts';

export interface PersonListEntry {
  id: number;
  name: string;
  founder: boolean;
  you: boolean;
}

export interface SessionEvents {
  /** The room, the people in it or the connection changed: redraw what shows them. */
  change(): void;
  /** Time of day and weather from the room (on joining, and when the founder changes them). */
  sky(sky: Sky, immediately: boolean): void;
  /** Someone came in or went out (not you). */
  arrival(name: string, entered: boolean): void;
  /** Rooms this browser knows, with who is in them now. */
  info(rooms: RoomInfo[]): void;
  error(code: ErrorCode): void;
  /** You created a room: its founder token is remembered already. */
  created(room: RoomInfo): void;
}

export interface Session {
  readonly status: ConnectionStatus;
  /** A server answered: playing together is possible here. */
  readonly available: boolean;
  readonly room: RoomInfo | null;
  readonly founder: boolean;
  people(): PersonListEntry[];
  create(name: string, capacity: number, sky: Sky): void;
  join(key: string): void;
  leave(): void;
  askInfo(keys: string[]): void;
  /** Your name, character or clothes changed. */
  lookChanged(): void;
  gesture(g: GestureName): void;
  /** The founder's time of day and weather, for everyone. */
  setSky(sky: Sky): void;
  update(dt: number): void;
}

export function createSession(options: {
  look: () => Look;
  avatar: () => Avatar;
  remote: RemotePeople;
  events: SessionEvents;
}): Session {
  const { remote, events } = options;
  const conn = connect();
  let room: RoomInfo | null = null;
  let founder = false;
  let you = 0;
  let wanted: string | null = null;
  const others = new Map<number, Person>();

  // Sending your position.
  let sendTimer = 0;
  let stillTimer = 0;
  let last: State | null = null;
  const lastPos = { x: 0, z: 0, ready: false };

  const reset = () => {
    room = null;
    founder = false;
    others.clear();
    remote.clear();
    last = null;
  };

  conn.onStatus(status => {
    if (status === 'online') {
      // Back after a drop (or first contact with an invitation waiting): into the room again.
      if (wanted) join(wanted);
    } else if (room) reset();
    events.change();
  });

  conn.onMessage((msg: ServerMessage) => {
    switch (msg.t) {
      case 'created':
        rememberRoom({ key: msg.room.key, name: msg.room.name, founder: msg.founder });
        wanted = msg.room.key;
        events.created(msg.room);
        return;
      case 'joined':
        reset();
        room = msg.room;
        founder = msg.founder;
        you = msg.you;
        rememberRoom({ key: room.key, name: room.name });
        showRoomInAddress(room.key);
        for (const p of msg.people) {
          others.set(p.id, p);
          remote.add(p);
        }
        events.sky(msg.sky, true);
        events.change();
        return;
      case 'enter':
        others.set(msg.person.id, msg.person);
        remote.add(msg.person);
        if (room) room.present = others.size + 1;
        events.arrival(msg.person.look.name || 'Ktoś', true);
        events.change();
        return;
      case 'exit': {
        const p = others.get(msg.id);
        others.delete(msg.id);
        remote.remove(msg.id);
        if (room) room.present = others.size + 1;
        if (p) events.arrival(p.look.name || 'Ktoś', false);
        events.change();
        return;
      }
      case 'state':
        remote.state(msg.id, msg.s);
        return;
      case 'look': {
        const p = others.get(msg.id);
        if (p) p.look = msg.look;
        remote.look(msg.id, msg.look);
        events.change();
        return;
      }
      case 'gesture':
        remote.gesture(msg.id, msg.g);
        return;
      case 'sky':
        events.sky(msg.sky, false);
        return;
      case 'info':
        events.info(msg.rooms);
        return;
      case 'error':
        // A room that no longer exists or is full: stop trying to get back into it.
        if (msg.code === 'no-room' || msg.code === 'full') {
          wanted = null;
          showRoomInAddress(null);
        }
        events.error(msg.code);
        return;
      default:
    }
  });

  const join = (key: string) => {
    wanted = key;
    const token = founderToken(key);
    conn.send({ t: 'join', key, look: options.look(), ...(token ? { founder: token } : {}) });
  };

  const currentState = (dt: number): State => {
    const a = options.avatar();
    const p = a.root.position;
    let speed = 0;
    if (lastPos.ready && dt > 0) speed = Math.hypot(p.x - lastPos.x, p.z - lastPos.z) / dt;
    lastPos.x = p.x;
    lastPos.z = p.z;
    lastPos.ready = true;
    const posture: PostureCode = a.posture === 'stand' ? 0 : a.posture === 'sitting' ? 1 : 2;
    const round = (v: number, step: number) => Math.round(v / step) * step;
    return [round(p.x, 0.01), round(p.y, 0.01), round(p.z, 0.01), round(a.root.rotation.y, 0.001), round(Math.min(speed, 19), 0.01), posture];
  };

  const changed = (a: State, b: State | null) =>
    !b || Math.abs(a[0] - b[0]) > 0.005 || Math.abs(a[1] - b[1]) > 0.005 || Math.abs(a[2] - b[2]) > 0.005 || Math.abs(a[3] - b[3]) > 0.002 || a[4] !== b[4] || a[5] !== b[5];

  let sinceSend = 0;
  let pendingSky: Sky | null = null;
  let skyTimer = 0;
  return {
    get status() {
      return conn.status;
    },
    get available() {
      return conn.everOnline;
    },
    get room() {
      return room;
    },
    get founder() {
      return founder;
    },
    people() {
      const list: PersonListEntry[] = [];
      if (room) list.push({ id: you, name: options.look().name || 'Ty', founder, you: true });
      for (const p of others.values()) list.push({ id: p.id, name: p.look.name || 'Ktoś', founder: p.founder, you: false });
      return list;
    },
    create(name, capacity, sky) {
      conn.send({ t: 'create', name, capacity, look: options.look(), sky });
    },
    join,
    leave() {
      wanted = null;
      if (room) conn.send({ t: 'leave' });
      reset();
      showRoomInAddress(null);
      events.change();
    },
    askInfo(keys) {
      if (keys.length) conn.send({ t: 'info', keys });
    },
    lookChanged() {
      if (room) conn.send({ t: 'look', look: options.look() });
    },
    gesture(g) {
      if (room) conn.send({ t: 'gesture', g });
    },
    setSky(sky) {
      // Dragging the hour slider sends many changes: passed on at most five times a second.
      if (room && founder) pendingSky = sky;
    },
    update(dt) {
      if (!room) return;
      skyTimer -= dt;
      if (pendingSky && skyTimer <= 0) {
        conn.send({ t: 'sky', sky: pendingSky });
        pendingSky = null;
        skyTimer = 0.2;
      }
      sinceSend += dt;
      sendTimer -= dt;
      if (sendTimer > 0) return;
      sendTimer = 1 / STATE_HZ;
      const s = currentState(sinceSend);
      sinceSend = 0;
      const moving = changed(s, last);
      stillTimer = moving ? 0 : stillTimer + 1 / STATE_HZ;
      // Standing still: twice a second is enough to keep everyone in step.
      if (!moving && stillTimer < 0.5 && last) return;
      if (!moving) stillTimer = 0;
      conn.send({ t: 'state', s });
      last = s;
    },
  };
}
