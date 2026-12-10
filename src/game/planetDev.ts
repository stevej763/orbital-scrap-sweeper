import { mulberry32 } from './fieldsave';
import { LAND_MIN, PLANET_MODEL_RADIUS, PLANET_TILT, planetLand } from './world';

/**
 * The colony on the planet: where every spaceport, building, street, highway, light and mountain
 * goes, and how far the planet has to have developed (0..1) before each one shows. Pure data, no
 * Three.js, so it can be tested. Points are unit directions from the planet's centre in the planet
 * model's own space (before its tilt and spin); planetView.ts puts them on the surface.
 *
 * Towns are laid out on a street grid: blocks of 3×3 plots between streets, each grid turned its
 * own way. A town fills in from its middle; when it becomes a city, towers go up downtown over
 * the older buildings. Spaceports start as a single launch pad and grow, in four tiers, into
 * complexes with three pads; each keeps a clear apron round it for its full size.
 *
 * Development comes from the share of the field's scrap the freighters have landed: see development().
 */

/**
 * How developed the planet is (0..1) once `delivered` of the field's `total` units have landed.
 * A power curve, so the colony visibly grows through the early game (0.1% delivered is 0.06,
 * 1% is 0.16: a town and a second port) and launches start only past half the field (0.8).
 */
export function development(delivered: number, total: number) {
  if (total <= 0) return 0;
  return Math.pow(Math.max(0, Math.min(1, delivered / total)), 0.4);
}

export type Dir = [number, number, number];

export interface Port {
  n: Dir;
  /** Development at which it is built. */
  t: number;
  /** Turn of the complex about the surface normal. */
  yaw: number;
  /** Landing pads: the main pad (at n) and one either side of it. Freighter slot k lands on pad k. */
  pads: Dir[];
  /** Development at which it grows to each tier (see portParts): tiers[0] is t. */
  tiers: number[];
}

/** Building shapes; planetView.ts has a model for each. */
export const KIND = { hut: 0, house: 1, block: 2, tower: 3, dome: 4, tank: 5, solar: 6 } as const;
export const KIND_COUNT = 7;

export interface Building {
  n: Dir;
  t: number;
  /** Footprint and height, in model units (the model is radius 70; ×2.57 for metres). */
  w: number;
  d: number;
  h: number;
  /** Turn about the surface normal. */
  yaw: number;
  /** Index into BUILDING_COLOURS: the walls. Roofs and trim come with the shape. */
  colour: number;
  /** Index into KIND. */
  kind: number;
  /** Development at which it is pulled down for what replaces it (Infinity if it stays). */
  until: number;
}

export interface Road {
  a: Dir;
  b: Dir;
  t: number;
  /** Highways between towns are wide with a centre line; town streets are narrow. */
  wide: boolean;
}

export interface Light {
  n: Dir;
  /** Height above the surface, model units. */
  up: number;
  t: number;
  /** Development at which it goes out (its mast comes down), if it does. */
  until?: number;
}

export interface Town {
  n: Dir;
  /** Founded at this development. */
  t: number;
  size: number;
}

export interface Peak {
  n: Dir;
  /** Base radius and height, model units. */
  r: number;
  h: number;
  yaw: number;
}

export interface Layout {
  ports: Port[];
  towns: Town[];
  /** Each list is sorted by t, so what shows at a development is a prefix: see revealed(). */
  buildings: Building[];
  roads: Road[];
  lights: Light[];
  /** Where the run monuments stand, beside the first port, in the order they are raised. */
  monuments: Dir[];
  /** Mountains on the high ground: always there. */
  peaks: Peak[];
}

/** Walls: metal, hull white, council orange, sign yellow, dark. */
export const BUILDING_COLOURS = ['#B9C4C8', '#F2F0E8', '#FF6A13', '#FFC51F', '#2B3338'] as const;

/** When each spaceport opens. */
export const PORT_T = [0, 0.15, 0.35, 0.55];

/** Named stages, for the milestone toasts. Sorted by `at`. */
export const STAGES = [
  { at: 0, name: 'outpost', say: '' },
  { at: 0.02, name: 'village', say: 'The scrap you send down built the colony its first village' },
  { at: 0.15, name: 'town', say: 'The colony has grown into a town, with a second spaceport' },
  { at: 0.5, name: 'city', say: 'The colony is a city now. Look for its lights on the night side' },
  { at: 0.8, name: 'launch', say: 'The colony has started launching its own rockets to the stars' },
] as const;

/**
 * Development at which the home port has its 1st, 2nd and 3rd landing pad. A freighter joins the
 * fleet with each (Freighters.countFor), so every ship always has a pad at home.
 */
export const PAD_T = [0, 0.3, 0.6];
/** Development after opening at which other ports reach each tier. */
const TIER_AFTER = [0, 0.04, 0.15, 0.3];
/** Pads at each port tier. */
const TIER_PADS = [1, 1, 2, 3];

/**
 * Floodlight masts at each port tier, [x, z] in the port model's frame (colonyParts.ts): a light
 * goes on each. The last two tiers share the masts on the +x corners.
 */
export const PORT_MASTS: [number, number][][] = [
  [[3.2, 3.2]],
  [
    [3.2, 3.2],
    [-3.2, -6.2],
  ],
  [
    [8.1, 4.0],
    [-4.3, 4.0],
    [8.1, -7.3],
    [-4.3, -7.3],
  ],
  [
    [8.1, 4.0],
    [-8.1, 4.0],
    [8.1, -7.3],
    [-8.1, -7.3],
  ],
];
/** Where the control tower stands (tiers 2 and 3), [x, z]; its beacon is lit. */
export const PORT_TOWER: [number, number] = [-3.6, -6.0];

/** A port's tier (0..3) at development d. */
export function portTier(p: Port, d: number) {
  let k = 0;
  for (let i = 1; i < p.tiers.length; i++) if (d >= p.tiers[i]) k = i;
  return k;
}

/** Landing pads a port has at development d (0 before it opens). */
export function padCount(p: Port, d: number) {
  return d >= p.t ? TIER_PADS[portTier(p, d)] : 0;
}

/** Development from which the colony launches rockets. */
export const LAUNCH_FROM = 0.8;

/** Spaceport sizes, model units: pads either side of the main one, and the apron kept clear of town. */
export const PAD_GAP = 4.4;
export const PORT_CLEAR = 11.5;
/** Above this the land is mountains: nothing is built there. */
export const PEAK_MIN = 2.2;

export function stageOf(d: number) {
  let k = 0;
  for (let i = 0; i < STAGES.length; i++) if (d >= STAGES[i].at) k = i;
  return k;
}

/** How many of a t-sorted list show at development d. */
export function revealed(list: { t: number }[], d: number) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const R = PLANET_MODEL_RADIUS;

const height = (n: Dir) => planetLand(n[0] * R, n[1] * R, n[2] * R);

/** Buildable: land, not mountains, not the ice caps. (Clouds float over it now.) */
export function isLand(n: Dir) {
  const h = height(n);
  return h > LAND_MIN && h < PEAK_MIN && !isIce(n);
}

/** The polar caps (the same test as the planet mesh's colours, in renderer.ts). */
export function isIce(n: Dir) {
  return Math.abs(n[1]) + 0.04 * Math.sin(n[0] * R * 0.3 + n[2] * R * 0.2) > 0.92;
}

const dot = (a: Dir, b: Dir) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angle = (a: Dir, b: Dir) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
function norm(v: Dir): Dir {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Two tangents at n, turned `yaw` about it. */
export function frame(n: Dir, yaw = 0): [Dir, Dir] {
  const ref: Dir = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u0 = norm([ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]]);
  const v0: Dir = [n[1] * u0[2] - n[2] * u0[1], n[2] * u0[0] - n[0] * u0[2], n[0] * u0[1] - n[1] * u0[0]];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [
    [u0[0] * c + v0[0] * s, u0[1] * c + v0[1] * s, u0[2] * c + v0[2] * s],
    [v0[0] * c - u0[0] * s, v0[1] * c - u0[1] * s, v0[2] * c - u0[2] * s],
  ];
}

/** The point x along u and y along v from n, in model units across the surface. */
export function at(n: Dir, u: Dir, v: Dir, x: number, y: number): Dir {
  return norm([n[0] + (u[0] * x + v[0] * y) / R, n[1] + (u[1] * x + v[1] * y) / R, n[2] + (u[2] * x + v[2] * y) / R]);
}

/** Step from n across the surface by `dist` (radians) in a direction picked by `a`. */
function offset(n: Dir, dist: number, a: number): Dir {
  const [u, v] = frame(n);
  const t = Math.tan(dist) * R;
  return at(n, u, v, Math.cos(a) * t, Math.sin(a) * t);
}

/** Spherical interpolation between two unit directions. */
export function slerpDir(a: Dir, b: Dir, k: number): Dir {
  const w = angle(a, b);
  if (w < 1e-6) return a;
  const s = Math.sin(w);
  const p = Math.sin((1 - k) * w) / s;
  const q = Math.sin(k * w) / s;
  return norm([a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q]);
}

/** Pick `n` points from `pool`, each as far as it can be from those already picked. */
function spread(pool: Dir[], n: number, first: Dir[] = []): Dir[] {
  const out = [...first];
  const near = pool.map((p) => (out.length ? Math.min(...out.map((q) => angle(p, q))) : Infinity));
  while (out.length < first.length + n && pool.length) {
    let best = 0;
    for (let i = 1; i < pool.length; i++) if (near[i] > near[best]) best = i;
    const p = pool[best];
    out.push(p);
    for (let i = 0; i < pool.length; i++) near[i] = Math.min(near[i], angle(pool[i], p));
  }
  return out.slice(first.length);
}

/**
 * The point on the planet model that faces the station (at the origin, looking down -z at the
 * planet) before the planet has turned: the station's direction taken back through the model's tilt.
 */
export function stationFacing(): Dir {
  // Undo three.js's Euler XYZ (R = Rx·Ry·Rz), so apply Rx⁻¹, then Ry⁻¹, then Rz⁻¹.
  const [ax, ay, az] = PLANET_TILT;
  let [x, y, z] = [0, 0.2, 1];
  [y, z] = [y * Math.cos(ax) + z * Math.sin(ax), -y * Math.sin(ax) + z * Math.cos(ax)];
  [x, z] = [x * Math.cos(ay) - z * Math.sin(ay), x * Math.sin(ay) + z * Math.cos(ay)];
  [x, y] = [x * Math.cos(az) + y * Math.sin(az), -x * Math.sin(az) + y * Math.cos(az)];
  return norm([x, y, z]);
}

/** Model units to radians of arc on the surface. */
const arc = (units: number) => units / R;

/** Street grid: blocks of 3×3 plots, PLOT units square, with STREET-wide streets between. */
const PLOT = 1.9;
const STREET = 0.8;
const PERIOD = 3 * PLOT + STREET;

/** Occupied ground, hashed in cells about one plot across, so towns that meet don't overlap. */
class Ground {
  private cells = new Map<string, Dir[]>();
  private key = (n: Dir, dx = 0, dy = 0, dz = 0) => `${Math.floor((n[0] * R) / 2) + dx},${Math.floor((n[1] * R) / 2) + dy},${Math.floor((n[2] * R) / 2) + dz}`;
  free(n: Dir, gap: number) {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) for (const m of this.cells.get(this.key(n, dx, dy, dz)) ?? []) if (angle(n, m) * R < gap) return false;
    return true;
  }
  take(n: Dir) {
    const k = this.key(n);
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k)!.push(n);
  }
}

/** Development at which each tier of building starts going up: huts, houses, blocks, tall blocks. */
const TIER_AT = [0, 0.15, 0.45, 0.75];
const tierOf = (t: number) => (t < TIER_AT[1] ? 0 : t < TIER_AT[2] ? 1 : t < TIER_AT[3] ? 2 : 3);

/** A building for a plot at tier `tier`, going up at t. */
function plotBuilding(tier: number, n: Dir, t: number, yaw: number, rand: () => number): Omit<Building, 'until'> {
  const r = rand();
  if (tier === 0) {
    if (r < 0.12) return { n, t, w: 1.0, d: 1.0, h: 0.8 + rand() * 0.4, yaw, colour: rand() < 0.5 ? 1 : 0, kind: KIND.tank };
    return { n, t, w: 1.1 + rand() * 0.3, d: 1.5 + rand() * 0.2, h: 0.7, yaw, colour: rand() < 0.7 ? 0 : 2, kind: KIND.hut };
  }
  if (r < 0.07) return { n, t, w: 1.75, d: 1.75, h: 0.25, yaw, colour: 0, kind: KIND.solar };
  if (r < 0.14 && tier >= 2) return { n, t, w: 1.5, d: 1.5, h: 1.0, yaw, colour: 1, kind: KIND.dome };
  if (tier === 1) return { n, t, w: 1.25 + rand() * 0.35, d: 1.25 + rand() * 0.35, h: 0.9 + rand() * 0.45, yaw, colour: rand() < 0.72 ? 1 : 2, kind: KIND.house };
  const c = rand();
  return {
    n,
    t,
    w: 1.4 + rand() * 0.3,
    d: 1.4 + rand() * 0.3,
    h: (tier === 2 ? 1.5 : 2.2) + rand() * 0.9,
    yaw,
    colour: c < 0.5 ? 1 : c < 0.75 ? 0 : c < 0.9 ? 3 : 2,
    kind: KIND.block,
  };
}

export function buildLayout(seed = 7): Layout {
  const rand = mulberry32(seed);
  const randDir = (): Dir => {
    // Uniform on the sphere.
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    return [r * Math.cos(a), z, r * Math.sin(a)];
  };
  const land: Dir[] = [];
  for (let i = 0; i < 6000; i++) {
    const n = randDir();
    // Keep well inside the coast so a town's edge doesn't spill straight into the sea.
    if (isLand(n) && isLand(offset(n, arc(2), 0)) && isLand(offset(n, arc(2), Math.PI))) land.push(n);
  }

  // How much land surrounds a point: towns go inland, where they have room to grow.
  const inland = (n: Dir) => {
    let k = 0;
    for (let j = 0; j < 8; j++) {
      if (isLand(offset(n, arc(5), (j * Math.PI) / 4))) k++;
      if (isLand(offset(n, arc(10), (j * Math.PI) / 4 + 0.4))) k++;
    }
    return k / 16;
  };
  const roomy = land.map((n) => ({ n, s: inland(n) })).filter((p) => p.s >= 0.6);
  roomy.sort((a, b) => b.s - a.s);
  const pool = roomy.map((p) => p.n);

  // Spaceports: the first in the middle of the biggest land, the rest as far apart as they can be.
  // A port needs its whole apron on land: try a few turns at each candidate.
  const portYaw = (n: Dir) => {
    for (let j = 0; j < 6; j++) {
      const yaw = (j * Math.PI) / 6;
      const [u, v] = frame(n, yaw);
      let ok = true;
      for (let x = -9; x <= 9 && ok; x += 3) for (let y = -5; y <= 8.5 && ok; y += 2.7) ok = isLand(at(n, u, v, x, y));
      if (ok) return yaw;
    }
    return -1;
  };
  const portPool = pool.filter((n) => portYaw(n) >= 0);
  // The home port goes on roomy land facing the station when a new game starts, so you can watch it grow.
  const facing = stationFacing();
  const home = portPool.find((n) => angle(n, facing) < 0.55) ?? portPool[0];
  const portDirs = [home, ...spread(portPool, PORT_T.length - 1, [home])];
  const ports: Port[] = portDirs.map((n, k) => {
    const yaw = portYaw(n);
    const [u, v] = frame(n, yaw);
    const t = PORT_T[k];
    const tiers = k === 0 ? [0, TIER_AFTER[1], PAD_T[1], PAD_T[2]] : TIER_AFTER.map((a) => t + a);
    return { n, t, yaw, tiers, pads: [n, at(n, u, v, PAD_GAP, 0), at(n, u, v, -PAD_GAP, 0)] };
  });
  const ground = new Ground();
  const lights: Light[] = [];
  // Floodlights on each tier's masts (out when the next tier moves them) and a beacon on the control tower.
  // The model's z runs along -v.
  for (const p of ports) {
    const [u, v] = frame(p.n, p.yaw);
    PORT_MASTS.forEach((list, k) => {
      for (const [x, z] of list) {
        // A mast that stays in the next tier keeps its light.
        let last = k;
        while (last + 1 < PORT_MASTS.length && PORT_MASTS[last + 1].some((m) => m[0] === x && m[1] === z)) last++;
        if (k > 0 && PORT_MASTS[k - 1].some((m) => m[0] === x && m[1] === z)) continue;
        const up = k < 2 ? 3.3 : 4.3;
        lights.push({ n: at(p.n, u, v, x, -z), up, t: p.tiers[k], until: last + 1 < PORT_MASTS.length ? p.tiers[last + 1] : undefined });
      }
    });
    lights.push({ n: at(p.n, u, v, PORT_TOWER[0], -PORT_TOWER[1]), up: 7.5, t: p.tiers[2] });
  }
  const nearPort = (n: Dir) => ports.some((p) => angle(n, p.n) * R < PORT_CLEAR);

  // Run monuments: a row on the first port's apron edge, away from town (reserved first).
  const [mu, mv] = frame(ports[0].n, ports[0].yaw);
  const monuments = Array.from({ length: 12 }, (_, k) => at(ports[0].n, mu, mv, -3.3 + (k % 6) * 1.3, -6.2 - Math.floor(k / 6) * 1.4));

  // Each port's town starts just off its apron, on the side with the most land.
  const portTown = ports.map((p) => {
    const [u, v] = frame(p.n, p.yaw);
    let best = at(p.n, u, v, 0, PORT_CLEAR + 4);
    let bestS = -1;
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4 + Math.PI / 2;
      const n = at(p.n, u, v, Math.cos(a) * (PORT_CLEAR + 4), Math.sin(a) * (PORT_CLEAR + 4));
      const s = isLand(n) ? inland(n) : -1;
      if (s > bestS) {
        bestS = s;
        best = n;
      }
    }
    return best;
  });

  // Town sites: spread over the rest of the land. Each is founded when the colony reaches it,
  // growing out from whichever open port is closest.
  const SITES = 64;
  const siteDirs = [...portTown, ...spread(pool, SITES - ports.length, portDirs).filter((n) => !nearPort(n))];
  const founded = siteDirs.map((n, i) => {
    if (i < ports.length) return ports[i].t;
    let best = Infinity;
    for (const p of ports) best = Math.min(best, p.t + 0.09 + angle(n, p.n) * 0.32);
    return best;
  });
  // Squash into 0.02..0.7 so the last towns are founded with room left to grow.
  const fMax = Math.max(...founded.slice(ports.length));
  const towns: Town[] = siteDirs.map((n, i) => ({
    n,
    // Biased early: most towns are founded in the first half, so the globe fills in.
    t: i < ports.length ? founded[i] : 0.02 + Math.pow((founded[i] - 0.09) / (fMax - 0.09), 1.4) * 0.68,
    // Bigger towns round the ports.
    size: i === 0 ? 2 : i < ports.length ? 1.6 : 0.7 + rand() * 0.6,
  }));

  const buildings: Building[] = [];
  const roads: Road[] = [];
  const addBuilding = (b: Omit<Building, 'yaw'> & { yaw?: number }) => {
    buildings.push({ yaw: rand() * Math.PI, ...b });
    // Most buildings put a light on; towers put two.
    if (b.kind !== KIND.solar && rand() < 0.75) lights.push({ n: b.n, up: b.h + 0.15, t: b.t });
    if (b.h > 3) lights.push({ n: b.n, up: b.h * 0.55, t: b.t });
  };
  const addRoad = (a: Dir, b: Dir, t: number, wide: boolean) => {
    const steps = Math.max(1, Math.ceil(angle(a, b) / arc(wide ? 1.6 : PERIOD)));
    let prev = a;
    for (let k = 1; k <= steps; k++) {
      const next = slerpDir(a, b, k / steps);
      // Built out from the older end; highway lights every other stretch.
      const tk = Math.min(1, t + (wide ? (k / steps) * 0.03 : 0));
      roads.push({ a: prev, b: next, t: tk, wide });
      if (wide && k % 2 === 0) lights.push({ n: next, up: 0.12, t: tk });
      prev = next;
    }
  };

  towns.forEach((s, i) => {
    // Grids run square to the port at port towns, any way elsewhere.
    const yaw = i < ports.length ? ports[i].yaw : rand() * Math.PI;
    const [u, v] = frame(s.n, yaw);
    const grow = 1 - s.t;
    // A town fills out over the next 0.4 of development (or what's left of it).
    // The home town fills out quicker, so the early game has something to watch.
    const window = Math.min(grow * 0.9, s.t === 0 ? 0.25 : 0.4);
    const radius = 4 + 7.5 * s.size;
    const wobble = rand() * Math.PI * 2;
    const reach = (x: number, y: number) => radius * (0.82 + 0.18 * Math.sin(Math.atan2(y, x) * 3 + wobble));
    const timeAt = (x: number, y: number) => s.t + Math.pow(Math.min(1, Math.hypot(x, y) / radius), s.t === 0 ? 1.6 : 1.3) * window;
    const B = Math.ceil(radius / PERIOD) + 1;

    // Streets first, so they are down before the plots beside them.
    for (let b = -B; b <= B; b++) {
      for (let c = -B; c < B; c++) {
        for (const [x0, y0, x1, y1] of [
          [b * PERIOD, c * PERIOD, b * PERIOD, (c + 1) * PERIOD],
          [c * PERIOD, b * PERIOD, (c + 1) * PERIOD, b * PERIOD],
        ]) {
          const mx = (x0 + x1) / 2;
          const my = (y0 + y1) / 2;
          if (Math.hypot(mx, my) > reach(mx, my) + 1) continue;
          const a = at(s.n, u, v, x0, y0);
          const e = at(s.n, u, v, x1, y1);
          if (!isLand(a) || !isLand(e) || nearPort(a) || nearPort(e)) continue;
          const t = Math.max(s.t, timeAt(mx, my) - 0.012);
          addRoad(a, e, Math.min(1, t), false);
          if (x0 !== x1 && Math.round(b + c) % 2 === 0) lights.push({ n: a, up: 0.12, t });
        }
      }
    }

    // Plots, nearest the middle first.
    const plots: { x: number; y: number; f: number }[] = [];
    for (let bx = -B; bx < B; bx++)
      for (let by = -B; by < B; by++)
        for (let kx = 0; kx < 3; kx++)
          for (let ky = 0; ky < 3; ky++) {
            const x = bx * PERIOD + STREET / 2 + PLOT * (kx + 0.5);
            const y = by * PERIOD + STREET / 2 + PLOT * (ky + 0.5);
            const r = Math.hypot(x, y);
            if (r <= reach(x, y)) plots.push({ x, y, f: r / radius });
          }
    plots.sort((a, b) => a.f - b.f);
    let first = s.t === 0 ? 5 : 0;
    for (const { x, y, f } of plots) {
      const n = at(s.n, u, v, x, y);
      if (!isLand(n) || nearPort(n) || !ground.free(n, PLOT * 0.9)) continue;
      ground.take(n);
      // The odd empty plot: yards and squares.
      if (f > 0.15 && rand() < 0.1) continue;
      let t0 = Math.min(1, timeAt(x, y) + rand() * 0.02);
      // The home town's first huts are there from the start.
      if (first > 0) {
        first--;
        t0 = 0;
      }
      const turn = yaw + Math.floor(rand() * 4) * (Math.PI / 2);
      // What stands on the plot over time: whatever it starts as, then (usually) rebuilt bigger
      // as the colony passes each tier, and downtown a tower at the end. Each replaces the last.
      const stages: Omit<Building, 'until'>[] = [];
      const first0 = tierOf(t0);
      stages.push(plotBuilding(first0, n, t0, turn, rand));
      // A solar array or a dome stays put, unless a tower comes.
      const keeps = stages[0].kind === KIND.solar || stages[0].kind === KIND.dome;
      for (let k = first0 + 1; k <= 3 && !keeps; k++) {
        if (rand() < 0.22) continue;
        const tk = Math.max(stages[stages.length - 1].t + 0.04, TIER_AT[k] + f * 0.12 + rand() * 0.06);
        if (tk >= 1) break;
        stages.push(plotBuilding(k, n, tk, turn, rand));
      }
      // Downtown: once the town is a city, towers go up over what was there.
      if (f < 0.38 && rand() < 0.28 + 0.2 * (s.size - 0.7)) {
        const tt = Math.max(0.45, s.t + 0.25, stages[stages.length - 1].t + 0.04) + rand() * (1 - Math.max(0.45, s.t + 0.25)) * 0.9;
        if (tt < 1) {
          while (stages.length > 1 && stages[stages.length - 1].t >= tt) stages.pop();
          const tall = 3.6 + rand() * 7 * (tt - 0.3) * (1.2 - f);
          const c = rand();
          stages.push({ n, t: tt, w: 1.72, d: 1.72, h: tall, yaw, colour: c < 0.35 ? 4 : c < 0.7 ? 1 : c < 0.9 ? 0 : 3, kind: KIND.tower });
        }
      }
      stages.forEach((b, k) => addBuilding({ ...b, until: k + 1 < stages.length ? stages[k + 1].t : Infinity }));
    }
  });

  // Highways: each town links to its nearest older town (a tree), plus some cross links later on,
  // and every port links to its own town.
  ports.forEach((p, k) => addRoad(p.n, towns[k].n, p.t, true));
  const byAge = towns.map((_, i) => i).sort((i, j) => towns[i].t - towns[j].t);
  for (let k = 1; k < byAge.length; k++) {
    const s = towns[byAge[k]];
    let best = byAge[0];
    for (let j = 0; j < k; j++) if (angle(s.n, towns[byAge[j]].n) < angle(s.n, towns[best].n)) best = byAge[j];
    // Long hops would be roads across the ocean: only the short ones get built.
    if (angle(s.n, towns[best].n) < 0.7) addRoad(towns[best].n, s.n, s.t, true);
  }
  for (let i = 0; i < towns.length; i++) {
    for (let j = i + 1; j < towns.length; j++) {
      const w = angle(towns[i].n, towns[j].n);
      if (w > 0.12 && w < 0.32 && rand() < 0.35) addRoad(towns[i].n, towns[j].n, Math.max(0.5, towns[i].t, towns[j].t) + rand() * 0.2, true);
    }
  }

  // Mountains on the high ground, clear of roads.
  const peaks: Peak[] = [];
  const clear = [...roads.filter((r) => r.wide).map((r) => slerpDir(r.a, r.b, 0.5)), ...buildings.map((b) => b.n), ...ports.map((p) => p.n)];
  for (let i = 0; i < 40000 && peaks.length < 260; i++) {
    const n = randDir();
    const h = height(n);
    if (h < PEAK_MIN + 0.05) continue;
    const k = Math.min(1, (h - PEAK_MIN) / 1.2);
    const r = 2.2 + rand() * 1.6 + k * 2.8;
    // Keep the foot clear of buildings and roads, and of the other peaks' middles.
    if (clear.some((m) => angle(m, n) * R < r + 1.2) || peaks.some((p) => angle(p.n, n) * R < Math.max(p.r, r) * 0.55)) continue;
    peaks.push({ n, r, h: 2.0 + k * 7 + rand() * 2, yaw: rand() * Math.PI });
  }

  const byT = (a: { t: number }, b: { t: number }) => a.t - b.t;
  buildings.sort(byT);
  roads.sort(byT);
  lights.sort(byT);
  return { ports, towns, buildings, roads, lights, monuments, peaks };
}
