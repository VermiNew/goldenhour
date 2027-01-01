/*
  The other people in the garden. Each one's game sends where they are 15
  times a second; here their characters are drawn a tenth of a second behind
  the newest news, smoothly between the last two updates, so a late or lost
  update never makes anyone jump. Walking, running, sitting and jumping are
  played by the same animation code as your own character, from speed and
  posture, so their steps are just as smooth.
*/
import * as THREE from 'three';
import { loadAvatar, type Avatar, type Catalog } from '../avatar/avatar.ts';
import type { NameTags } from '../ui/nametags.ts';
import type { GestureName, Look, Person, State } from './protocol.ts';

export interface RemotePeople {
  add(person: Person): void;
  remove(id: number): void;
  state(id: number, s: State): void;
  look(id: number, look: Look): void;
  gesture(id: number, g: GestureName): void;
  clear(): void;
  update(dt: number, viewer: THREE.Vector3): void;
  /** How many people are here besides you. */
  readonly count: number;
}

/** How far behind the newest update others are drawn (s): room for one late update at 15 per second. */
const DELAY = 0.1;
/** Past the newest update, keep going the same way for at most this long (s), then wait. */
const EXTRAPOLATE = 0.25;

interface Sample {
  at: number;
  s: State;
}

interface Remote {
  person: Person;
  avatar: Avatar | null;
  loading: number;
  samples: Sample[];
  facing: number;
  posture: 0 | 1 | 2;
}

export function createRemotePeople(scene: THREE.Scene, catalog: Catalog, tags: NameTags, ground: (x: number, z: number) => number): RemotePeople {
  const people = new Map<number, Remote>();
  const spare = new THREE.Vector3();
  const now = () => performance.now() / 1000;

  const load = (r: Remote) => {
    const entry = catalog.avatars.find(a => a.id === r.person.look.avatar) ?? catalog.avatars[0]!;
    if (r.avatar?.entry.id === entry.id) {
      r.avatar.setClothes({ top: r.person.look.top, bottom: r.person.look.bottom });
      return;
    }
    const ticket = ++r.loading;
    void loadAvatar(entry, catalog).then(avatar => {
      if (ticket !== r.loading || !people.has(r.person.id)) {
        avatar.dispose();
        return;
      }
      avatar.setGround(ground);
      avatar.setClothes({ top: r.person.look.top, bottom: r.person.look.bottom });
      if (r.avatar) {
        avatar.root.position.copy(r.avatar.root.position);
        avatar.root.rotation.copy(r.avatar.root.rotation);
        scene.remove(r.avatar.root);
        r.avatar.dispose();
      }
      r.avatar = avatar;
      r.posture = 0;
      scene.add(avatar.root);
      // Hidden until the first position arrives, so nobody appears at the centre of the garden.
      avatar.root.visible = r.samples.length > 0;
    });
  };

  const tag = (r: Remote) =>
    tags.set(`p${r.person.id}`, r.person.look.name || 'Ktoś', out => {
      if (!r.avatar || !r.avatar.root.visible) return false;
      r.avatar.head.getWorldPosition(out);
      out.y += 0.3;
      return true;
    });

  /** Where someone is at time `t`, between the samples around it. */
  const sampleAt = (r: Remote, t: number): { x: number; y: number; z: number; facing: number; speed: number; posture: 0 | 1 | 2 } | null => {
    const list = r.samples;
    if (!list.length) return null;
    const last = list[list.length - 1]!;
    if (t >= last.at) {
      const prev = list[list.length - 2];
      const ahead = Math.min(t - last.at, EXTRAPOLATE);
      if (!prev || ahead <= 0 || last.s[5] !== 0) return { x: last.s[0], y: last.s[1], z: last.s[2], facing: last.s[3], speed: last.s[4], posture: last.s[5] };
      const span = Math.max(1e-3, last.at - prev.at);
      const k = ahead / span;
      return {
        x: last.s[0] + (last.s[0] - prev.s[0]) * k,
        y: last.s[1],
        z: last.s[2] + (last.s[2] - prev.s[2]) * k,
        facing: last.s[3],
        // Extrapolated too far: the steps slow down instead of running on the spot.
        speed: t - last.at > EXTRAPOLATE ? 0 : last.s[4],
        posture: 0,
      };
    }
    let i = list.length - 1;
    while (i > 0 && list[i - 1]!.at > t) i--;
    const b = list[i]!;
    const a = list[i - 1] ?? b;
    const k = b.at > a.at ? THREE.MathUtils.clamp((t - a.at) / (b.at - a.at), 0, 1) : 1;
    const turn = ((((b.s[3] - a.s[3]) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return {
      x: a.s[0] + (b.s[0] - a.s[0]) * k,
      y: a.s[1] + (b.s[1] - a.s[1]) * k,
      z: a.s[2] + (b.s[2] - a.s[2]) * k,
      facing: a.s[3] + turn * k,
      speed: a.s[4] + (b.s[4] - a.s[4]) * k,
      posture: k < 0.5 ? a.s[5] : b.s[5],
    };
  };

  return {
    get count() {
      return people.size;
    },
    add(person) {
      if (people.has(person.id)) return;
      const r: Remote = { person, avatar: null, loading: 0, samples: [], facing: 0, posture: 0 };
      people.set(person.id, r);
      if (person.state) r.samples.push({ at: now(), s: person.state });
      load(r);
      tag(r);
    },
    remove(id) {
      const r = people.get(id);
      if (!r) return;
      people.delete(id);
      tags.remove(`p${id}`);
      r.loading++;
      if (r.avatar) {
        scene.remove(r.avatar.root);
        r.avatar.dispose();
      }
    },
    state(id, s) {
      const r = people.get(id);
      if (!r) return;
      r.samples.push({ at: now(), s });
      // A second of history is plenty.
      while (r.samples.length > 20) r.samples.shift();
      if (r.avatar && !r.avatar.root.visible) r.avatar.root.visible = true;
    },
    look(id, look) {
      const r = people.get(id);
      if (!r) return;
      r.person.look = look;
      load(r);
      tag(r);
    },
    gesture(id, g) {
      const a = people.get(id)?.avatar;
      if (!a) return;
      if (g === 'wave') a.wave();
      else a.gesture(g);
    },
    clear() {
      for (const id of [...people.keys()]) this.remove(id);
    },
    update(dt, viewer) {
      const t = now() - DELAY;
      for (const r of people.values()) {
        const a = r.avatar;
        if (!a) continue;
        const p = sampleAt(r, t);
        if (!p) continue;
        a.root.position.set(p.x, p.y, p.z);
        a.root.rotation.y = p.facing;
        const turned = ((((p.facing - r.facing) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        r.facing = p.facing;
        a.setTurnRate(dt > 0 ? turned / dt : 0);
        a.setSpeed(p.posture === 0 ? p.speed : 0);
        // Sitting down and standing up play the same recordings as for you; their movement comes
        // from the positions that arrive, so the recordings' own movement is dropped.
        if (p.posture !== r.posture) {
          if (p.posture !== 0 && a.posture === 'stand') void a.sit();
          else if (p.posture === 0 && a.posture !== 'stand') void a.standUp();
          r.posture = p.posture;
        }
        a.takeRootMotion(spare);
        const air = p.posture === 0 && p.y - ground(p.x, p.z) > 0.06;
        a.setJump(0, air ? 0.14 : 0, air);
        // Someone near you turns their head and eyes towards you (within natural limits).
        if (a.root.position.distanceToSquared(viewer) < 36) a.lookAt(viewer);
        else a.lookAt(null);
        a.root.updateMatrixWorld();
        a.update(dt);
      }
    },
  };
}
