/*
  The garden plan: where the paths, the pond, the hill, the grove, the benches
  and the trees are. Pure data plus a few helpers, no Three.js, so it can be
  unit-tested and read like a map.

  Coordinates are metres. x grows to the east, z to the south, y is up. The
  visitor arrives from the south at (0, 46) and looks north into the garden.

      hill (NW)             plaza + pond (NE)
            \                  /
        grove (W) ---- lawn with the big oak ---- flowerbeds
                             |
                          entrance (S)
*/
import { fbm, rng } from './noise.ts';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Path {
  /** Dense polyline along the centre of the path. */
  points: Vec2[];
  width: number;
}

export interface Placement {
  model: string;
  x: number;
  z: number;
  /** Rotation around the vertical axis, radians. 0 faces +z (south). */
  yaw: number;
  scale: number;
}

export interface TreeSpot {
  x: number;
  z: number;
  preset: 'Oak Large' | 'Oak Medium' | 'Ash Large' | 'Ash Medium' | 'Aspen Medium' | 'Aspen Large' | 'Bush 1' | 'Bush 2';
  /** Metres from the ground to the top of the crown, roughly. */
  height: number;
  seed: number;
}

export const SPAWN = { x: 0, z: 46, yaw: 0 };

/** Area the garden's detail (grass, path and plaza masks) covers: a square centred on the origin. */
export const DETAIL_SIZE = 192;
/** Whole terrain: a larger square, the outer part is meadow and hills that fade into haze. */
export const TERRAIN_SIZE = 480;

export const POND = { x: 21, z: -20, rx: 9.5, rz: 6.5, rotation: 0.35, depth: 1.4, level: -0.35 };
export const PLAZA = { x: 5, z: -26, radius: 5.2 };
export const HILL = { x: -36, z: -36, radius: 24, height: 7.5 };
export const GROVE = { x: -38, z: 14, radius: 13 };
export const LAWN = { x: 0, z: 2, rx: 21, rz: 16 };

/**
  Direction the low sun should come from, seen from the garden: north-west, above
  the hill. Measured like Math.atan2(z, x), so the sun sits at (cos, sin) * far.
*/
export const SUN_AZIMUTH_TARGET = Math.atan2(-0.66, -0.75);

/**
  Where the forest ring begins, metres from the centre, in the direction `angle` (atan2(z, x)):
  70 m, and up to 140 m towards the low sun, so it still shines over the trees (see trees.ts).
*/
export function forestEdge(angle: number): number {
  return 70 + Math.max(0, Math.cos(angle - SUN_AZIMUTH_TARGET)) * 70;
}

/**
  Whether a point is inside the garden's clearing, where people may walk: a few metres short of the
  forest ring. Further out the forest is made for being seen from the garden (simple trees, then
  pictures of trees), not for walking in, and the ground's detail ends.
*/
export function walkable(x: number, z: number): boolean {
  return Math.hypot(x, z) < Math.min(forestEdge(Math.atan2(z, x)) - 6, DETAIL_SIZE / 2 - 8);
}

// ---------------------------------------------------------------- Paths

function catmullRom(control: Vec2[], closed: boolean, spacing: number): Vec2[] {
  const out: Vec2[] = [];
  const n = control.length;
  const count = closed ? n : n - 1;
  const at = (i: number) => control[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  for (let i = 0; i < count; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const length = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(2, Math.ceil(length / spacing));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  if (closed) out.push({ ...out[0]! });
  else out.push({ ...control[n - 1]! });
  return out;
}

/** The loop around the lawn, with a gentle hand-made wobble. */
function loopControl(): Vec2[] {
  const pts: Vec2[] = [];
  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const wobble = 1 + 0.08 * fbm(Math.cos(a) * 2 + 3, Math.sin(a) * 2 + 7, 2, 11);
    pts.push({ x: LAWN.x + Math.cos(a) * (LAWN.rx + 2.5) * wobble, z: LAWN.z + Math.sin(a) * (LAWN.rz + 2.5) * wobble });
  }
  return pts;
}

export const LOOP = catmullRom(loopControl(), true, 0.6);

export const PATHS: Path[] = [
  { points: LOOP, width: 2.4 },
  // Entrance from the south.
  { points: catmullRom([{ x: 0.5, z: 70 }, { x: -1.2, z: 52 }, { x: 0.8, z: 36 }, { x: 0, z: 23 }], false, 0.6), width: 2.6 },
  // Loop to the plaza and on around the pond.
  {
    points: catmullRom(
      [{ x: -1, z: -17 }, { x: 1.5, z: -21.5 }, { x: 5, z: -26 }, { x: 11, z: -29.5 }, { x: 19, z: -29.5 }, { x: 29, z: -25 }, { x: 32.5, z: -17 }, { x: 28, z: -10 }, { x: 19, z: -9.5 }, { x: 15, z: -12.5 }],
      false,
      0.6,
    ),
    width: 2.0,
  },
  // Up the hill, winding, to the bench at the top.
  {
    points: catmullRom(
      [{ x: -17, z: -12 }, { x: -22, z: -17 }, { x: -24, z: -25 }, { x: -30, z: -28 }, { x: -33.5, z: -33 }],
      false,
      0.6,
    ),
    width: 1.8,
  },
  // To the grove and the fire pit.
  { points: catmullRom([{ x: -23.5, z: 3 }, { x: -29, z: 7 }, { x: -34, z: 11.5 }], false, 0.6), width: 1.8 },
];

// ---------------------------------------------------------------- Distances

/** Distance from (x, z) to the nearest path centre line, and that path's width. */
export function nearestPath(x: number, z: number): { distance: number; width: number } {
  let best = Infinity;
  let width = 2;
  for (const path of PATHS) {
    const pts = path.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
      const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
      if (d < best) {
        best = d;
        width = path.width;
      }
    }
  }
  return { distance: best, width };
}

/** Signed distance to the pond's edge in metres: negative inside the water. */
export function pondDistance(x: number, z: number): number {
  const c = Math.cos(-POND.rotation);
  const s = Math.sin(-POND.rotation);
  const lx = (x - POND.x) * c - (z - POND.z) * s;
  const lz = (x - POND.x) * s + (z - POND.z) * c;
  const wobble = 0.5 * fbm(x * 0.25, z * 0.25, 2, 5);
  const r = Math.hypot(lx / POND.rx, lz / POND.rz);
  return (r - 1) * Math.min(POND.rx, POND.rz) + wobble;
}

// ---------------------------------------------------------------- Placements

const at = (model: string, x: number, z: number, yaw: number, scale = 1): Placement => ({ model, x, z, yaw, scale });
const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** Point on the loop at fraction `t` (0..1) and the outward direction there. */
export function loopPoint(t: number): { x: number; z: number; outX: number; outZ: number } {
  const i = Math.floor(t * (LOOP.length - 1));
  const p = LOOP[i]!;
  const q = LOOP[Math.min(LOOP.length - 1, i + 1)]!;
  const tx = q.x - p.x;
  const tz = q.z - p.z;
  const len = Math.hypot(tx, tz) || 1;
  // Perpendicular to the path; flip it if it points towards the lawn's centre.
  let ox = tz / len;
  let oz = -tx / len;
  if ((p.x + ox - LAWN.x) ** 2 + (p.z + oz - LAWN.z) ** 2 < (p.x - LAWN.x) ** 2 + (p.z - LAWN.z) ** 2) {
    ox = -ox;
    oz = -oz;
  }
  return { x: p.x, z: p.z, outX: ox, outZ: oz };
}

function benches(): Placement[] {
  const list: Placement[] = [];
  // Along the loop, on the outer side, looking over the lawn.
  for (const t of [0.08, 0.37, 0.56, 0.9]) {
    const p = loopPoint(t);
    const x = p.x + p.outX * 2.6;
    const z = p.z + p.outZ * 2.6;
    list.push(at('modular_street_seating', x, z, facing(x, z, LAWN.x, LAWN.z)));
  }
  // By the pond, looking at the water.
  list.push(at('modular_street_seating', 12.5, -14.5, facing(12.5, -14.5, POND.x, POND.z)));
  // Under the big oak.
  list.push(at('modular_street_seating', 5.5, 8.8, facing(5.5, 8.8, -4, 14)));
  // On top of the hill, looking out towards the sun.
  list.push(at('modular_street_seating', -34.5, -34.5, Math.atan2(Math.cos(SUN_AZIMUTH_TARGET), Math.sin(SUN_AZIMUTH_TARGET))));
  return list;
}

function lanterns(): Placement[] {
  const list: Placement[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const p = loopPoint((i + 0.25) / count);
    list.push(at('street_lamp_01', p.x + p.outX * 1.7, p.z + p.outZ * 1.7, facing(p.x, p.z, LAWN.x, LAWN.z)));
  }
  for (const z of [30, 40]) list.push(at('street_lamp_01', 2.2, z, -Math.PI / 2));
  return list;
}

function pondStones(): Placement[] {
  const list: Placement[] = [];
  const r = rng(41);
  const count = 16;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + r() * 0.2;
    // Skip the side where the path meets the water.
    if ((a > 2.6 && a < 3.4) || r() < 0.25) continue;
    const c = Math.cos(POND.rotation);
    const s = Math.sin(POND.rotation);
    const lx = Math.cos(a) * (POND.rx + 0.6);
    const lz = Math.sin(a) * (POND.rz + 0.6);
    list.push(at(r() < 0.8 ? 'rock_moss_set_01' : 'rock_07', POND.x + lx * c - lz * s, POND.z + lx * s + lz * c, r() * Math.PI * 2, 0.3 + r() * 0.22));
  }
  return list;
}

/** A flowerbed: plants scattered in an ellipse, taller ones in the middle. */
function flowerbed(cx: number, cz: number, rx: number, rz: number, seed: number, mix: string[]): Placement[] {
  const list: Placement[] = [];
  const r = rng(seed);
  const count = Math.round(rx * rz * 2.2);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const x = cx + Math.cos(a) * rx * d;
    const z = cz + Math.sin(a) * rz * d;
    const model = mix[Math.floor(r() * mix.length)]!;
    list.push(at(model, x, z, r() * Math.PI * 2, 0.8 + r() * 0.45));
  }
  return list;
}

export const FLOWERBEDS = [
  { x: -12, z: -6, rx: 3.2, rz: 1.8, seed: 7, mix: ['shrub_sorrel_01', 'periwinkle_plant', 'shrub_02', 'shrub_04'] },
  { x: 13, z: 11, rx: 3.6, rz: 2, seed: 8, mix: ['periwinkle_plant', 'shrub_sorrel_01', 'shrub_03', 'shrub_01'] },
  { x: -3, z: 25, rx: 1.6, rz: 4, seed: 9, mix: ['periwinkle_plant', 'shrub_sorrel_01', 'dandelion_01'] },
  { x: 3.5, z: 25, rx: 1.6, rz: 4, seed: 10, mix: ['periwinkle_plant', 'shrub_sorrel_01', 'dandelion_01'] },
  { x: -1, z: -31, rx: 2.4, rz: 1.5, seed: 12, mix: ['shrub_02', 'shrub_04', 'periwinkle_plant'] },
];

export function placements(): Placement[] {
  const r = rng(99);
  const list: Placement[] = [
    ...benches(),
    ...lanterns(),
    ...pondStones(),
    // Plaza by the pond: a table with chairs, pots at the edge.
    at('outdoor_table_chair_set_01', PLAZA.x + 0.6, PLAZA.z - 0.4, 0.5),
    at('potted_plant_01', PLAZA.x - 3.9, PLAZA.z - 2.6, 0),
    at('potted_plant_01', PLAZA.x + 3.6, PLAZA.z - 3.1, 1.2, 0.9),
    at('planter_box_01', PLAZA.x - 4.6, PLAZA.z + 1.4, 1.4),
    at('planter_box_01', PLAZA.x - 4.2, PLAZA.z + 3.0, 1.55),
    at('watering_can_metal_01', PLAZA.x - 3.6, PLAZA.z + 2.1, 2.4),
    // The cat watches over a flowerbed.
    at('concrete_cat_statue', 13.4, 10.2, -0.6),
    // Picnic table on the lawn.
    at('wooden_picnic_table', -8, 9, 0.4),
    // Grove: fire pit with stumps around it.
    at('stone_fire_pit', GROVE.x + 1.5, GROVE.z - 1.5, 0),
    at('tree_stump_01', GROVE.x + 4.2, GROVE.z - 0.4, 1.1, 0.8),
    at('tree_stump_01', GROVE.x - 0.8, GROVE.z + 1.5, 2.3, 0.75),
    at('tree_stump_01', GROVE.x + 1.2, GROVE.z - 4.6, 0.2, 0.8),
    // Hill: a boulder on the slope and rocks.
    at('boulder_01', HILL.x + 9, HILL.z + 4, 0.7, 0.9),
    at('rock_09', HILL.x - 6, HILL.z + 8, 1.9, 0.9),
    at('rock_07', GROVE.x - 7, GROVE.z + 5, 0.4, 0.8),
    at('rock_09', 36, 8, 2.2, 1.1),
    // Ferns in the shade of the grove.
    ...Array.from({ length: 26 }, () => {
      const a = r() * Math.PI * 2;
      const d = 3 + r() * (GROVE.radius - 2);
      return at('fern_02', GROVE.x + Math.cos(a) * d, GROVE.z + Math.sin(a) * d, r() * 6.28, 0.8 + r() * 0.5);
    }),
    // Dandelions scattered over the meadow south-east.
    ...Array.from({ length: 30 }, () => at('dandelion_01', 14 + r() * 22, 18 + r() * 20, r() * 6.28, 0.8 + r() * 0.4)),
  ];
  for (const bed of FLOWERBEDS) list.push(...flowerbed(bed.x, bed.z, bed.rx, bed.rz, bed.seed, bed.mix));
  return list;
}

// ---------------------------------------------------------------- Trees

export function trees(): TreeSpot[] {
  const r = rng(2027);
  const spots: TreeSpot[] = [
    // The big oak in the lawn, the heart of the garden.
    { x: 7.5, z: 4.5, preset: 'Oak Large', height: 15, seed: 11 },
    // Aspens by the pond.
    { x: 31, z: -27, preset: 'Aspen Medium', height: 13, seed: 21 },
    { x: 33, z: -15, preset: 'Aspen Large', height: 15, seed: 22 },
    { x: 24, z: -31, preset: 'Aspen Medium', height: 12, seed: 23 },
  ];
  // The grove.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.4;
    const d = 6 + r() * 6;
    spots.push({ x: GROVE.x + Math.cos(a) * d, z: GROVE.z + Math.sin(a) * d, preset: r() < 0.5 ? 'Ash Large' : 'Oak Medium', height: 13 + r() * 5, seed: 100 + i });
  }
  // A loose ring of trees around the garden; the north-west stays open towards the sun.
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + r() * 0.15;
    const sunSide = Math.cos(a - SUN_AZIMUTH_TARGET) > 0.82;
    if (sunSide) continue;
    const d = 44 + r() * 18;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    if (Math.abs(x) < 6 && z > 30) continue; // keep the entrance clear
    const pick = r();
    const preset = pick < 0.35 ? 'Oak Large' : pick < 0.6 ? 'Ash Large' : pick < 0.85 ? 'Aspen Large' : 'Oak Medium';
    spots.push({ x, z, preset, height: 14 + r() * 7, seed: 200 + i });
  }
  // Bushes along the outer edge of the loop.
  for (let i = 0; i < 12; i++) {
    const p = loopPoint((i + 0.6) / 12);
    if (p.z > 16 && Math.abs(p.x) < 8) continue;
    spots.push({ x: p.x + p.outX * 4.5, z: p.z + p.outZ * 4.5, preset: r() < 0.5 ? 'Bush 1' : 'Bush 2', height: 2.2 + r() * 0.8, seed: 300 + i });
  }
  return spots;
}

// ---------------------------------------------------------------- Seats

export interface Seat {
  /** Where the sitter's hips end up, on the ground plan. */
  x: number;
  z: number;
  /** Direction the sitter faces (0 = +z), like a placement's yaw. */
  facing: number;
  /** Height of the seat surface above the ground the bench stands on. */
  height: number;
  /** The spot whose ground height the bench stands on. */
  baseX: number;
  baseZ: number;
}

/**
  Places to sit: two on every bench (the two-seat bench from the kit, see
  KIT_PARTS in props.ts: seat top 0.51 m, measured on the model's seat planks,
  backrest at the back edge).
*/
export function seats(): Seat[] {
  const list: Seat[] = [];
  for (const p of placements()) {
    if (p.model !== 'modular_street_seating') continue;
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    for (const lx of [-0.45, 0.45]) {
      // Hips over the middle of the 0.62 m deep seat: the recorded sitting pose has short thighs
      // (knees 0.36 m in front of the hips), so further back the shins went through the seat's front.
      const lz = 0.0;
      list.push({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c, facing: p.yaw, height: 0.51 * p.scale, baseX: p.x, baseZ: p.z });
    }
  }
  return list;
}
