import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Hub, type Socket } from '../server/hub.ts';
import { RoomStore } from '../server/rooms.ts';
import { PROTOCOL, type ClientMessage, type Look, type ServerMessage } from '../src/net/protocol.ts';

/** A pretend connection: remembers what the hub sent it. */
class FakeSocket implements Socket {
  received: ServerMessage[] = [];
  closed = false;
  send(text: string): void {
    this.received.push(JSON.parse(text) as ServerMessage);
  }
  close(): void {
    this.closed = true;
  }
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    return [...this.received].reverse().find(m => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;
  }
}

const hubs: Hub[] = [];
after(() => hubs.forEach(h => h.stop()));

function setup() {
  const hub = new Hub(new RoomStore(null));
  hubs.push(hub);
  const connect = () => {
    const s = new FakeSocket();
    hub.open(s);
    hub.message(s, JSON.stringify({ t: 'hello', v: PROTOCOL }));
    return s;
  };
  const say = (s: FakeSocket, msg: ClientMessage) => hub.message(s, JSON.stringify(msg));
  return { hub, connect, say };
}

const look = (name: string): Look => ({ name, avatar: 'Female_Adult_01', top: '#aa3344', bottom: null });
const sky = { hour: 18.5, weather: 'clear' as const };

test('a room is created, joined with its key, and movement reaches the others', () => {
  const { connect, say } = setup();
  const michal = connect();
  say(michal, { t: 'create', name: 'Nasz ogród', capacity: 3, look: look('Michał'), sky });
  const created = michal.last('created');
  assert.ok(created);
  assert.equal(created.room.name, 'Nasz ogród');
  assert.match(created.room.key, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(michal.last('joined')?.founder, true);

  const ania = connect();
  say(ania, { t: 'join', key: created.room.key, look: look('Ania') });
  const joined = ania.last('joined');
  assert.ok(joined);
  assert.equal(joined.founder, false);
  assert.deepEqual(joined.sky, sky);
  assert.equal(joined.people.length, 1);
  assert.equal(joined.people[0]!.look.name, 'Michał');
  assert.equal(michal.last('enter')?.person.look.name, 'Ania');

  say(ania, { t: 'state', s: [1, 0.2, -3, 0.5, 1.3, 0] });
  assert.deepEqual(michal.last('state')?.s, [1, 0.2, -3, 0.5, 1.3, 0]);
  // Nobody hears their own movement back.
  assert.equal(ania.last('state'), undefined);
});

test('only the founder changes the time of day and the weather', () => {
  const { connect, say } = setup();
  const founder = connect();
  say(founder, { t: 'create', name: 'Ogród', capacity: 4, look: look('Michał'), sky });
  const { room, founder: token } = founder.last('created')!;

  const guest = connect();
  say(guest, { t: 'join', key: room.key, look: look('Kasia') });
  say(guest, { t: 'sky', sky: { hour: 3, weather: 'rain' } });
  assert.equal(guest.last('error')?.code, 'not-founder');
  assert.equal(founder.last('sky'), undefined);

  say(founder, { t: 'sky', sky: { hour: 21, weather: 'fog' } });
  assert.deepEqual(guest.last('sky')?.sky, { hour: 21, weather: 'fog' });

  // The founder token works from another device too; a wrong one does not.
  const laptop = connect();
  say(laptop, { t: 'join', key: room.key, founder: token, look: look('Michał') });
  assert.equal(laptop.last('joined')?.founder, true);
  const impostor = connect();
  say(impostor, { t: 'join', key: room.key, founder: 'x'.repeat(22), look: look('Ktoś') });
  assert.equal(impostor.last('joined')?.founder, false);
});

test('a full room turns new people away, and a place frees up when someone leaves', () => {
  const { connect, say } = setup();
  const a = connect();
  say(a, { t: 'create', name: 'Dwoje', capacity: 2, look: look('A'), sky });
  const key = a.last('created')!.room.key;
  const b = connect();
  say(b, { t: 'join', key, look: look('B') });
  const c = connect();
  say(c, { t: 'join', key, look: look('C') });
  assert.equal(c.last('error')?.code, 'full');
  say(b, { t: 'leave' });
  assert.equal(a.last('exit')?.id !== undefined, true);
  say(c, { t: 'join', key, look: look('C') });
  assert.ok(c.last('joined'));
});

test('room info tells names and how many are inside, only for known keys', () => {
  const { connect, say } = setup();
  const a = connect();
  say(a, { t: 'create', name: 'Ogród A', capacity: 5, look: look('A'), sky });
  const key = a.last('created')!.room.key;
  const b = connect();
  say(b, { t: 'info', keys: [key, 'y'.repeat(22), 'not a key'] });
  const info = b.last('info')!;
  assert.equal(info.rooms.length, 1);
  assert.deepEqual(info.rooms[0], { key, name: 'Ogród A', capacity: 5, present: 1 });
});

test('bad input is refused and never passed on', () => {
  const { hub, connect, say } = setup();
  const a = connect();
  say(a, { t: 'create', name: 'X', capacity: 40, look: look('A'), sky });
  assert.equal(a.last('error')?.code, 'invalid');
  say(a, { t: 'create', name: '<b>X</b>\u0000\n', capacity: 2, look: look('A'), sky });
  const key = a.last('created')!.room.key;
  assert.equal(a.last('created')!.room.name, '<b>X</b>');
  const b = connect();
  say(b, { t: 'join', key, look: { ...look('B'), top: 'red; background:url(x)' } });
  assert.equal(b.last('error')?.code, 'invalid');
  say(b, { t: 'join', key, look: look('B') });
  const before = a.received.length;
  say(b, { t: 'state', s: [1e9, 0, 0, 0, 0, 0] });
  say(b, { t: 'state', s: [1, 0, 0, 0, Number.NaN, 0] as never });
  hub.message(b, 'not json');
  assert.equal(a.received.filter(m => m.t === 'state').length, 0);
  assert.equal(a.received.length, before);
});

test('a client on another protocol version is told so and closed', () => {
  const hub = new Hub(new RoomStore(null));
  hubs.push(hub);
  const s = new FakeSocket();
  hub.open(s);
  hub.message(s, JSON.stringify({ t: 'hello', v: PROTOCOL + 1 }));
  assert.equal(s.last('error')?.code, 'version');
  assert.equal(s.closed, true);
});
