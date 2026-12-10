import { mulberry32 } from './fieldsave';
import { LAND_MIN, PLANET_MODEL_RADIUS, planetCloud, planetLand } from './world';

/**
 * The colony on the planet: where every spaceport, building, road and light goes, and how far
 * the planet has to have developed (0..1) before each one shows. Pure data, no Three.js, so it
 * can be tested. Points are unit directions from the planet's centre in the planet model's own
 * space (before its tilt and spin); planetView.ts puts them on the surface.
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
}

export interface Building {
  n: Dir;
  t: number;
  /** Footprint and height, in model units (the model is radius 70; ×2.57 for metres). */
  w: number;
  d: number;
  h: number;
  /** Turn about the surface normal. */
  yaw: number;
  /** Index into BUILDING_COLOURS. */
  colour: number;
}

export interface Road {
  a: Dir;
  b: Dir;
  t: number;
}

export interface Light {
  n: Dir;
  /** Height above the surface, model units. */
  up: number;
  t: number;
}

export interface Layout {
  ports: Port[];
  /** Each list is sorted by t, so what shows at a development is a prefix: see revealed(). */
  buildings: Building[];
  roads: Road[];
  lights: Light[];
  /** Where the run monuments stand, beside the first port, in the order they are raised. */
  monuments: Dir[];
}

/** Walls by tier: metal sheds, white houses, then blocks with some in sign yellow, then dark towers. */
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

/** Development from which the colony launches rockets. */
export const LAUNCH_FROM = 0.8;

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

/** Buildable: land, not under a cloud. */
export function isLand(n: Dir) {
  const x = n[0] * R;
  const y = n[1] * R;
  const z = n[2] * R;
  return planetLand(x, y, z) > LAND_MIN && !planetCloud(x, y, z);
}

const dot = (a: Dir, b: Dir) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angle = (a: Dir, b: Dir) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
function norm(v: Dir): Dir {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Step from n across the surface by `dist` (radians) in a direction picked by `a`. */
function offset(n: Dir, dist: number, a: number): Dir {
  // Two tangents at n.
  const ref: Dir = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm([ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]]);
  const v: Dir = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = Math.tan(dist);
  return norm([n[0] + (u[0] * c + v[0] * s) * t, n[1] + (u[1] * c + v[1] * s) * t, n[2] + (u[2] * c + v[2] * s) * t]);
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

/** Model units to radians of arc on the surface. */
const arc = (units: number) => units / R;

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
  const portDirs = [pool[0], ...spread(pool, PORT_T.length - 1, [pool[0]])];
  const ports: Port[] = portDirs.map((n, k) => ({ n, t: PORT_T[k] }));

  // Town sites: spread over the rest of the land. Each is founded when the colony reaches it,
  // growing out from whichever open port is closest.
  const SITES = 70;
  const siteDirs = [...portDirs, ...spread(pool, SITES - portDirs.length, portDirs)];
  const founded = siteDirs.map((n, i) => {
    if (i < ports.length) return ports[i].t;
    let best = Infinity;
    for (const p of ports) best = Math.min(best, p.t + 0.09 + angle(n, p.n) * 0.32);
    return best;
  });
  // Squash into 0.02..0.7 so the last towns are founded with room left to grow.
  const fMax = Math.max(...founded.slice(ports.length));
  const sites = siteDirs.map((n, i) => ({
    n,
    // Biased early: most towns are founded in the first half, so the globe fills in.
    t: i < ports.length ? founded[i] : 0.02 + Math.pow((founded[i] - 0.09) / (fMax - 0.09), 1.4) * 0.68,
    // Bigger towns round the ports.
    size: i === 0 ? 2 : i < ports.length ? 1.6 : 0.7 + rand() * 0.6,
  }));

  const buildings: Building[] = [];
  const lights: Light[] = [];
  const addBuilding = (n: Dir, t: number, w: number, d: number, h: number, colour: number) => {
    buildings.push({ n, t, w, d, h, yaw: rand() * Math.PI, colour });
    // Most buildings put a light on; towers put two.
    if (rand() < 0.8) lights.push({ n, up: h + 0.15, t });
    if (h > 3) lights.push({ n, up: h * 0.55, t });
  };

  for (const s of sites) {
    const grow = 1 - s.t;
    // Low buildings spreading outwards as the town grows, getting bigger the later they go up.
    const count = Math.round(100 * s.size);
    for (let k = 0; k < count; k++) {
      const f = Math.sqrt(rand()); // 0 at the middle, 1 at the edge
      const n = offset(s.n, arc(1.2 + f * 9 * s.size), rand() * Math.PI * 2);
      if (!isLand(n)) continue;
      // A town fills out over the next 0.4 of development (or what's left of it).
      // The home town (the first port's) fills out quicker, so the early game has something to watch.
      const t = s.t + Math.pow(f, 1.3) * Math.min(grow * 0.9, s.t === 0 ? 0.25 : 0.4) + rand() * 0.02;
      const tier = t < 0.15 ? 0 : t < 0.45 ? 1 : t < 0.75 ? 2 : 3;
      const h = [0.6, 1.1, 1.8, 2.5][tier] * (0.7 + rand() * 0.6);
      const colour = tier === 0 ? 0 : tier === 1 ? (rand() < 0.75 ? 1 : 2) : rand() < 0.6 ? 1 : rand() < 0.5 ? 0 : 3;
      addBuilding(n, Math.min(1, t), 0.8 + rand() * 0.7, 0.8 + rand() * 0.7, h, colour);
    }
    // Towers in the middle once the town is a city.
    const towers = Math.round(14 * s.size);
    for (let k = 0; k < towers; k++) {
      const n = offset(s.n, arc(0.8 + Math.sqrt(rand()) * 4 * s.size), rand() * Math.PI * 2);
      if (!isLand(n)) continue;
      const t = Math.max(0.45, s.t + 0.25) + rand() * (1 - Math.max(0.45, s.t + 0.25)) * 0.9;
      addBuilding(n, Math.min(1, t), 1 + rand() * 0.6, 1 + rand() * 0.6, 3.5 + rand() * 6 * (t - 0.3), rand() < 0.3 ? 4 : rand() < 0.5 ? 0 : 1);
    }
  }
  // Every port starts with a couple of huts.
  for (const p of ports) {
    for (let k = 0, placed = 0; k < 12 && placed < 2; k++) {
      const n = offset(p.n, arc(4.4), 0.6 + k * 0.55);
      if (isLand(n)) {
        addBuilding(n, p.t, 1.1, 0.9, 0.7, 0);
        placed++;
      }
    }
  }

  // Roads: each town links to its nearest older town (a tree), plus some cross links later on.
  const roads: Road[] = [];
  const addRoad = (a: Dir, b: Dir, t: number) => {
    const steps = Math.max(1, Math.ceil(angle(a, b) / arc(1.6)));
    let prev = a;
    for (let k = 1; k <= steps; k++) {
      const next = slerpDir(a, b, k / steps);
      // Built out from the older end; road lights every other stretch.
      const tk = Math.min(1, t + (k / steps) * 0.03);
      roads.push({ a: prev, b: next, t: tk });
      if (k % 2 === 0) lights.push({ n: next, up: 0.12, t: tk });
      prev = next;
    }
  };
  const byAge = sites.map((_, i) => i).sort((i, j) => sites[i].t - sites[j].t);
  for (let k = 1; k < byAge.length; k++) {
    const s = sites[byAge[k]];
    let best = byAge[0];
    for (let j = 0; j < k; j++) if (angle(s.n, sites[byAge[j]].n) < angle(s.n, sites[best].n)) best = byAge[j];
    // Long hops would be roads across the ocean: only the short ones get built.
    if (angle(s.n, sites[best].n) < 0.7) addRoad(sites[best].n, s.n, s.t);
  }
  for (let i = 0; i < sites.length; i++) {
    for (let j = i + 1; j < sites.length; j++) {
      const w = angle(sites[i].n, sites[j].n);
      if (w > 0.12 && w < 0.32 && rand() < 0.35) addRoad(sites[i].n, sites[j].n, Math.max(0.5, sites[i].t, sites[j].t) + rand() * 0.2);
    }
  }

  const monuments = Array.from({ length: 12 }, (_, k) => offset(ports[0].n, arc(6 + Math.floor(k / 6) * 1.6), Math.PI + (k % 6) * 0.22));

  const byT = (a: { t: number }, b: { t: number }) => a.t - b.t;
  buildings.sort(byT);
  roads.sort(byT);
  lights.sort(byT);
  return { ports, buildings, roads, lights, monuments };
}
