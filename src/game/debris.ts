import * as THREE from 'three';
import { ITEMS, ITEM_IDS, type ItemId } from './economy';
import { decodeBits, encodeBits, mulberry32, type FieldEvent, type FieldSave } from './fieldsave';
import { GOLD, makeBundleModels, makeModels, type ScrapModel } from './scrapModels';
import { COL } from '../engine/lowpoly';
import { DOT_SMALL_SIZE, DebrisPoints, MAX_CLUSTERS, WOBBLE } from './debrisPoints';
import { PLANET, RING_BANDS, SHIELD, STATION_ORBIT, shieldPush } from './world';

export const DEAD = 0;
export const FLOAT = 1;
/** Reserved (no longer used by anything but kept so saved states stay meaningful). */
export const CLAIMED = 3;

/** The one big field: clusters in Saturn-style rings around the planet (bands in world.ts). */
const LAYOUT = {
  /** Vertical spread (sigma) of cluster centres: the rings are thin. */
  height: 6,
  clusterRadius: [2, 5],
  clusterCount: [300, 600],
  /** Dense clouds of almost nothing but Stardust: most of the field's pieces live in these. */
  blobRadius: [6, 10],
  blobCount: [5000, 15000],
  /** Share of a blob's single pieces that are Nuts rather than Stardust. */
  blobNuts: 0.01,
  /** Single Stardust flecks laid out in blobs; the rest of the Stardust comes in Stardust Clusters. */
  blobSingles: 1_600_000,
  /** Stardust Clusters mixed into each blob. */
  blobBundles: [15, 40],
  /** Loose clouds made mostly of Stardust Clusters, with a sprinkle of single flecks. */
  cloudRadius: [4, 8],
  cloudBundles: [30, 80],
  cloudSingles: [100, 400],
  /** Wreck sites: tight piles of high-value scrap, laid out on top of the usual targets far from the station (RICH). */
  wreckSites: 200,
  wreckRadius: [1.38, 2.875],
  /** Pieces in a wreck site, from the near edge of RICH to its far edge. */
  wreckPieces: [50, 160],
  /** Satellite Cores at a wreck's heart: up to this many, more likely further out. */
  wreckCores: 1,
};

/**
 * Stardust Clusters are rare near the station and build up steadily further out, so the early
 * game is scrap and single flecks unless you fly a good way out. Measured from the station when
 * the field is laid out: `floor` of the usual density inside `inner` (m), rising along a curve
 * (`power` > 1 starts gently) to the full density at `outer`.
 */
export const QUIET = { inner: 150, outer: 900, floor: 0.01, power: 1.6 };
/** Share of the usual Stardust Clusters laid out at p. */
export function stardustDensity(p: THREE.Vector3) {
  const d = p.distanceTo(SHIELD.center);
  const k = Math.min(1, Math.max(0, (d - QUIET.inner) / (QUIET.outer - QUIET.inner)));
  return QUIET.floor + (1 - QUIET.floor) * k ** QUIET.power;
}

/**
 * Flying out pays: wreck sites (tight, high-value piles) and Satellite Cores lean away from the
 * station. Measured from the station when the field is laid out: none inside `inner` (m), rising
 * along a curve to the full rate at `outer`.
 */
export const RICH = { inner: 200, outer: 900, power: 1.4 };
/** How rich the field is at p, 0 (near the station) to 1 (far out). */
export function richness(p: THREE.Vector3) {
  const d = p.distanceTo(SHIELD.center);
  const k = Math.min(1, Math.max(0, (d - RICH.inner) / (RICH.outer - RICH.inner)));
  return k ** RICH.power;
}
const AXIS = PLANET.center;
const STATION_R = Math.hypot(AXIS.x, AXIS.z);
const BAND_AREA = RING_BANDS.map(([a, b]) => b * b - a * a);
const TOTAL_AREA = BAND_AREA.reduce((s, x) => s + x, 0);

/** Typical orbital speed (m/s) of scrap this far from the planet's axis (each cluster varies a little round it). */
export const scrapOrbitSpeed = (r: number) => STATION_ORBIT.speed * Math.sqrt(STATION_R / Math.max(r, 1));

/** Bump whenever the layout changes: a saved field only replays onto the layout it came from. */
const FIELD_VERSION = 9;

/**
 * Stardust Clusters (called bundles in the code, since "cluster" means a group of pieces here):
 * one piece holding many Stardust, taken a grab at a time. It shrinks as it empties.
 */
export const BUNDLE = {
  /** Stardust in a new one; skewed towards the small end. */
  load: [20, 500],
  /** Radius (m) = minR + k * cbrt(Stardust left). */
  minR: 0.12,
  k: 0.075,
  /** Most Stardust motes drawn flying out of one per grab. */
  motes: 6,
};
export const bundleRadius = (load: number) => BUNDLE.minR + BUNDLE.k * Math.cbrt(load);
const NEAR_BUNDLE_CAP = 8000;

/** Chance that a piece spawns as a gold variant, worth GOLD_MULT times as much. */
export const GOLD_RATE: Record<ItemId, number> = {
  dust: 1 / 1500,
  nut: 1 / 600,
  bolt: 1 / 600,
  can: 1 / 400,
  gear: 1 / 300,
  shard: 1 / 200,
  tank: 1 / 100,
  dish: 1 / 40,
  core: 1 / 20,
};
export const GOLD_MULT = 10;

/** Most bonus-scrap events a field can have (capacity is sized for this). */
export const MAX_EVENTS = 8;

/**
 * Near-mesh settings. Pieces within range of the camera are drawn as real models; everything
 * further out is a dot. Stardust flecks (tiny: a fleck and its dot look alike) only within
 * `radius`; anything bigger (nuts and up, gold, Stardust Clusters) within `bigRadius`. Each range
 * shrinks on its own if its meshes run out of room.
 */
export const NEAR = { radius: 14, bigRadius: 36 };
/** Pieces smaller than this (radius, m) count as small: Stardust flecks, and the smallest nuts. Mirrored in the dots' shader. */
export const SMALL_SIZE = DOT_SMALL_SIZE;
const NEAR_CAP: Record<ItemId, number> = {
  dust: 40000,
  nut: 40000,
  bolt: 40000,
  can: 16000,
  gear: 12000,
  shard: 8000,
  tank: 4000,
  dish: 1500,
  core: 400,
};
const GOLD_CAP = 2000;
/** Pieces flying into the hold at once (drawn as meshes). Beyond this they just vanish. */
const FLY_CAP = 4096;

const TYPE_COUNT = ITEM_IDS.length;
const CORE = ITEM_IDS.indexOf('core');
const DUST = ITEM_IDS.indexOf('dust');
const NUT = ITEM_IDS.indexOf('nut');
/** Everything except the jackpot core spawns in clusters; cores are placed singly. */
const SCATTER: number[] = ITEM_IDS.map((_, k) => k).filter((k) => k !== CORE);
const target = (k: number) => ITEMS[ITEM_IDS[k]].target;
/** Everything but dust and cores: the mixed clusters are laid out until these are all placed. */
const MIXED: number[] = SCATTER.filter((k) => k !== DUST);
const MIXED_TARGET = MIXED.reduce((s, k) => s + target(k), 0);
/** Mixed clusters are this share dust; the rest of the dust goes into blobs. */
const MIX_DUST = 0.6;
/** Type weights in a mixed cluster (and in event scrap). */
const MIX_WEIGHT: number[] = ITEM_IDS.map((_, k) => (k === CORE ? 0 : k === DUST ? (MIXED_TARGET * MIX_DUST) / (1 - MIX_DUST) : target(k)));
const MIX_TOTAL = MIX_WEIGHT.reduce((s, w) => s + w, 0);
/** Type weights in a wreck site: top-heavy, with a few cans for wreckage (cores are added at the heart). */
const WRECK_WEIGHT: Partial<Record<ItemId, number>> = { can: 20, gear: 30, shard: 30, tank: 20, dish: 4 };
const WRECK_TYPES = Object.keys(WRECK_WEIGHT).map((id) => ITEM_IDS.indexOf(id as ItemId));
const WRECK_TOTAL = Object.values(WRECK_WEIGHT).reduce((s, w) => s + w, 0);
/** Bonus scrap from events (recipe v2): wreck-mix pieces, plus jackpot cores and dishes. */
export const EVENT_SCRAP = {
  /** Meteor shower: this many clusters in a line, each of this many pieces. */
  meteorClusters: 5,
  meteorPieces: 30,
  /** Cores at the middle cluster of a shower. */
  meteorCores: 1,
  /** Satellite collision: one expanding cloud. */
  collisionPieces: 200,
  collisionCores: 6,
  collisionDishes: 4,
};
/** Pieces (not Stardust) the layout lays out: mixed clusters, blob flecks, and Stardust Clusters with their clouds. */
const MEAN_LOAD = BUNDLE.load[0] + (BUNDLE.load[1] - BUNDLE.load[0]) / 3;
const BUNDLES_EST = target(DUST) / MEAN_LOAD;
const CLOUDS_EST = BUNDLES_EST / ((LAYOUT.cloudBundles[0] + LAYOUT.cloudBundles[1]) / 2);
const PIECE_EST =
  MIXED_TARGET / (1 - MIX_DUST) + LAYOUT.blobSingles / (1 - LAYOUT.blobNuts) + BUNDLES_EST + CLOUDS_EST * LAYOUT.cloudSingles[1] + 200;
/** Room for the layout's overshoot (up to a blob, plus capped mixed types), the starter clusters and every event. */
export const CAP =
  Math.ceil(PIECE_EST * 1.08) + LAYOUT.blobCount[1] + 4000 + MAX_EVENTS * 600 + LAYOUT.wreckSites * (LAYOUT.wreckPieces[1] + LAYOUT.wreckCores);

const TAU = Math.PI * 2;
/** A fixed pseudo-random number in [0, 1) for piece i: looks (spin, tint) are worked out, not stored. */
function hash01(i: number, k: number) {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35);
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
/** Dust: some flecks are metal grey. */
const isTinted = (i: number) => hash01(i, 6) >= 0.7;

/** Seeded while generating; Math.random otherwise. */
let rand: () => number = Math.random;
const between = ([a, b]: number[]) => a + rand() * (b - a);

function gauss() {
  // Box-Muller
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

/** A piece, by index into the field's arrays. */
export type DebrisRef = number;

export interface Taken {
  count: number;
  /** Credits before any multiplier, gold bonus included. */
  value: number;
  byType: Partial<Record<ItemId, { n: number; gold: number }>>;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _p2 = new THREE.Vector3();
/** How many of the best-looking piles a sweeping Nav Computer looks at more closely. */
const SWEEP_CANDIDATES = 10;
/** A pile with this many pieces or fewer left counts as leftovers to a Sweeper Drone. */
export const STRAGGLER = 8;
const _topC = new Int32Array(SWEEP_CANDIDATES);
const _topS = new Float64Array(SWEEP_CANDIDATES);
/**
 * How much a sweeping rocket wants a pile at p (d from it) given the way it is going: full value
 * straight ahead, falling to a third directly behind, so it carries on rather than turning round.
 */
function aheadFactor(from: THREE.Vector3, p: THREE.Vector3, d: number, heading: THREE.Vector3 | null): number {
  if (!heading || d < 1e-3) return 1;
  const cos = ((p.x - from.x) * heading.x + (p.y - from.y) * heading.y + (p.z - from.z) * heading.z) / d;
  return 0.33 + 0.67 * ((1 + cos) / 2) ** 1.5;
}
const _c = new THREE.Color();
const _sphere = new THREE.Sphere();
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _dustCol = new THREE.Color(ITEMS.dust.color);
const _metalCol = new THREE.Color(COL.metal);

/**
 * The finite scrap field: about 2.7 million pieces holding about 14 million Stardust, most of it in
 * Stardust Clusters (one piece, many Stardust, drained a grab at a time) and dense blobs.
 *
 * Pieces live in flat typed arrays, grouped into clusters (each cluster is one contiguous index
 * range). A cluster's centre orbits the planet at a fixed radius, height and rate, and its pieces
 * turn with it, so every position is a closed-form function of time: nothing is simulated per
 * piece per frame. The GPU draws all pieces as dots from the same maths; only pieces near the
 * camera are built into real meshes on the CPU. Queries test cluster bounds first.
 *
 * Pieces are added in order and never reused, so a saved field replays exactly: the seed lays out
 * the same pieces, events add theirs after, then taken pieces are removed.
 */
export class DebrisField {
  seed = 0;
  /** Pieces this field has had in total (layout plus events); "% clear" is measured against it. */
  total = 0;
  /** Bonus-scrap events so far, replayed on load. */
  events: FieldEvent[] = [];
  /** Pieces in use. */
  count = 0;
  time = 0;
  /** For the debug panel. */
  readonly perf = { near: 0, nearRadius: NEAR.radius, bigRadius: NEAR.bigRadius, ms: 0 };

  // ---- per piece ----
  readonly type = new Uint8Array(CAP);
  readonly gold = new Uint8Array(CAP);
  readonly state = new Uint8Array(CAP);
  /** 1 once collected (saved). Doubles as the dots' visibility attribute. */
  readonly taken = new Uint8Array(CAP);
  readonly cluster = new Uint16Array(CAP);
  /** Offset from the cluster centre, in the cluster's own turning frame. */
  readonly off = new Float32Array(CAP * 3);
  readonly size = new Float32Array(CAP);
  /** Stardust Clusters: Stardust left in the piece (0 for an ordinary piece). */
  readonly load = new Uint16Array(CAP);
  /** Stardust Clusters: Stardust it started with (0 = not a Stardust Cluster). */
  readonly loadMax = new Uint16Array(CAP);
  /** Dot colour (rgb bytes). */
  private color = new Uint8Array(CAP * 3);

  // ---- per cluster ----
  private nClusters = 0;
  private cStart = new Uint32Array(MAX_CLUSTERS);
  private cEnd = new Uint32Array(MAX_CLUSTERS);
  private cRemaining = new Int32Array(MAX_CLUSTERS);
  /** Largest distance from the centre to a piece's edge, at full expansion. */
  private cBound = new Float32Array(MAX_CLUSTERS);
  /** cBound, plus room for the shield's push while the cluster is near the station. Use this in queries. */
  private cReach = new Float32Array(MAX_CLUSTERS);
  // orbit params live in the points' data textures: r, y, a0, omega / birth, expand
  private orbit: Float32Array;
  private extra: Float32Array;
  // cached each frame
  private cx = new Float32Array(MAX_CLUSTERS);
  private cy = new Float32Array(MAX_CLUSTERS);
  private cz = new Float32Array(MAX_CLUSTERS);
  private cCos = new Float32Array(MAX_CLUSTERS);
  private cSin = new Float32Array(MAX_CLUSTERS);
  private cScale = new Float32Array(MAX_CLUSTERS);

  /** Left in the field, by type. Stardust counts every fleck inside a Stardust Cluster. */
  private typeRemaining = new Int32Array(TYPE_COUNT);

  // ---- fliers: pieces (or Stardust drawn out of a Stardust Cluster) on their way into the hold ----
  private flyN = 0;
  /** Seed for the flier's look (its piece index, or a made-up one for a mote). */
  private flyIdx = new Int32Array(FLY_CAP);
  private flyType = new Uint8Array(FLY_CAP);
  private flyGold = new Uint8Array(FLY_CAP);
  private flySize = new Float32Array(FLY_CAP);
  private flyPos = new Float32Array(FLY_CAP * 3);
  private flySpeed = new Float32Array(FLY_CAP);
  /** Where each flier is heading: -1 = the player, otherwise an index into `sinks`. */
  private flyTo = new Int16Array(FLY_CAP);
  /** Other things pieces can fly into (orbital magnets). Positions are read every frame. */
  sinks: THREE.Vector3[] = [];

  // ---- rendering ----
  private dots: DebrisPoints;
  private models: Record<ItemId, ScrapModel>;
  private meshes: THREE.InstancedMesh[];
  private goldMeshes: THREE.InstancedMesh[];
  /** Stardust Clusters up close: full, broken, wisps. */
  private bundleMeshes: THREE.InstancedMesh[];
  private nearR = NEAR.radius;
  private bigR = NEAR.bigRadius;
  /**
   * Each layout cluster's pieces of SMALL_SIZE and up, as a range into bigIdx: far clusters only
   * need these, so the near-mesh pass skips their flecks. Sizes are fixed, except Stardust
   * Clusters, which shrink but never below SMALL_SIZE.
   */
  private bigIdx = new Uint32Array(0);
  private bigStart = new Uint32Array(MAX_CLUSTERS);
  private bigEnd = new Uint32Array(MAX_CLUSTERS);
  private dirtyAll = true;
  private addedFrom = -1;
  private takenMin = Infinity;
  private takenMax = -1;
  private sizeMin = Infinity;
  private sizeMax = -1;
  private moteSeed = 0;

  private candidates: { d: number; i: number }[] = [];
  private hits = new Int32Array(MAX_CLUSTERS);
  private nCand = 0;

  constructor(scene: THREE.Scene) {
    this.dots = new DebrisPoints(this.off, this.cluster, this.size, this.color, this.taken);
    this.orbit = this.dots.orbit.image.data as Float32Array;
    this.extra = this.dots.extra.image.data as Float32Array;
    scene.add(this.dots.points);
    this.models = makeModels();
    const mk = (id: ItemId, mat: THREE.Material, cap: number) => {
      const m = new THREE.InstancedMesh(this.models[id].geo, mat, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      if (this.models[id].tint) {
        m.setColorAt(0, _c.set(0xffffff));
        m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      }
      scene.add(m);
      return m;
    };
    this.meshes = ITEM_IDS.map((id) => mk(id, this.models[id].mat, NEAR_CAP[id]));
    this.goldMeshes = ITEM_IDS.map((id) => mk(id, this.models[id].goldMat, GOLD_CAP));
    this.bundleMeshes = makeBundleModels().map((m) => {
      const mesh = new THREE.InstancedMesh(m.geo, m.mat, NEAR_BUNDLE_CAP);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
  }

  /** A Stardust Cluster (many Stardust in one piece, taken a grab at a time). */
  isBundle(i: DebrisRef) {
    return this.loadMax[i] > 0;
  }

  get remaining() {
    let n = 0;
    for (let k = 0; k < TYPE_COUNT; k++) n += this.typeRemaining[k];
    return n;
  }

  /** Pieces of one type still out in the field. */
  remainingOf(id: ItemId) {
    return this.typeRemaining[ITEM_IDS.indexOf(id)];
  }

  get clearedFraction() {
    return this.total ? Math.max(0, Math.min(1, 1 - this.remaining / this.total)) : 0;
  }

  /** Every piece collected and nothing still flying in. */
  get allCollected() {
    return this.remaining === 0 && this.flyN === 0;
  }

  itemOf(i: DebrisRef): ItemId {
    return ITEM_IDS[this.type[i]];
  }

  // ---------- layout ----------

  private reset() {
    this.count = 0;
    this.nClusters = 0;
    this.flyN = 0;
    this.time = 0;
    this.events = [];
    this.typeRemaining.fill(0);
    this.taken.fill(0);
    this.state.fill(DEAD);
    this.dirtyAll = true;
    this.addedFrom = -1;
  }

  /**
   * Start a cluster centred at p, orbiting at `speed` m/s round the planet (0 = still beside the
   * station). Stored in the station's frame, so the station's own orbit is taken off. `birth` is
   * the field time it appears at p (the layout is at time 0; events come later).
   */
  private beginCluster(p: THREE.Vector3, speed: number, expand = 0, birth = 0) {
    const c = this.nClusters++;
    if (c >= MAX_CLUSTERS) throw new Error('debris: out of clusters');
    const r = Math.hypot(p.x - AXIS.x, p.z - AXIS.z);
    const c4 = c * 4;
    const omega = r > 1e-3 && speed !== 0 ? speed / r - STATION_ORBIT.omega : 0;
    this.orbit[c4] = r;
    this.orbit[c4 + 1] = p.y;
    this.orbit[c4 + 2] = Math.atan2(p.z - AXIS.z, p.x - AXIS.x) - omega * birth;
    this.orbit[c4 + 3] = omega;
    this.extra[c4] = birth;
    this.extra[c4 + 1] = expand;
    this.cStart[c] = this.count;
    this.cEnd[c] = this.count;
    this.cRemaining[c] = 0;
    this.cBound[c] = 0;
    this.cacheCluster(c);
    return c;
  }

  /**
   * Add one piece to the cluster being built. Returns its index, or -1 if the field is full.
   * `load` > 0 makes it a Stardust Cluster holding that much Stardust (t must be DUST).
   */
  private addPiece(c: number, t: number, ox: number, oy: number, oz: number, load = 0): number {
    if (this.count >= CAP) return -1;
    const i = this.count++;
    const i3 = i * 3;
    this.type[i] = t;
    this.cluster[i] = c;
    this.off[i3] = ox;
    this.off[i3 + 1] = oy;
    this.off[i3 + 2] = oz;
    const def = ITEMS[ITEM_IDS[t]];
    let size = def.size * (0.7 + rand() * 0.6);
    const gold = rand() < GOLD_RATE[def.id] && !load ? 1 : 0;
    if (gold) size *= 1.15;
    if (load) size = bundleRadius(load);
    this.size[i] = size;
    this.gold[i] = gold;
    this.load[i] = load;
    this.loadMax[i] = load;
    _c.set(gold ? GOLD : t === DUST && isTinted(i) ? COL.metal : def.color);
    this.color[i3] = Math.round(_c.r * 255);
    this.color[i3 + 1] = Math.round(_c.g * 255);
    this.color[i3 + 2] = Math.round(_c.b * 255);
    this.state[i] = FLOAT;
    this.taken[i] = 0;
    this.typeRemaining[t] += load || 1;
    this.cRemaining[c]++;
    this.cEnd[c] = this.count;
    const reach = Math.hypot(ox, oy, oz) * (1 + this.extra[c * 4 + 1]) + WOBBLE * 1.8 + size;
    if (reach > this.cBound[c]) {
      this.cBound[c] = reach;
      this.cReach[c] = reach + SHIELD.radius; // safe until the next cacheCluster
    }
    return i;
  }

  /** A type for a mixed cluster. */
  private pickType(): number {
    let r = rand() * MIX_TOTAL;
    for (const t of SCATTER) {
      r -= MIX_WEIGHT[t];
      if (r <= 0) return t;
    }
    return DUST;
  }

  /** A type for a wreck site (and event scrap): top-heavy, WRECK_WEIGHT. */
  private pickWreckType(): number {
    let r = rand() * WRECK_TOTAL;
    let t = WRECK_TYPES[0];
    for (const w of WRECK_TYPES) {
      t = w;
      r -= WRECK_WEIGHT[ITEM_IDS[w]]!;
      if (r <= 0) break;
    }
    return t;
  }

  /** Stardust in a new Stardust Cluster: mostly small, now and then a big one. */
  private bundleLoad() {
    const [a, b] = BUNDLE.load;
    return Math.round(a + (b - a) * rand() * rand());
  }

  /** A dense cloud of Stardust with a few Nuts and some Stardust Clusters. Returns single pieces added. */
  private spawnBlob(center: THREE.Vector3, radius: number, count: number, speed: number) {
    const c = this.beginCluster(center, speed);
    let added = 0;
    for (let k = 0; k < count; k++) {
      const t = rand() < LAYOUT.blobNuts ? NUT : DUST;
      if (this.addPiece(c, t, gauss() * radius, gauss() * radius * 0.7, gauss() * radius) >= 0) added++;
    }
    // Fewer Stardust Clusters near the station (QUIET).
    const nb = Math.round(between(LAYOUT.blobBundles) * stardustDensity(center));
    for (let k = 0; k < nb; k++) this.addPiece(c, DUST, gauss() * radius * 0.8, gauss() * radius * 0.55, gauss() * radius * 0.8, this.bundleLoad());
    return added;
  }

  /** A loose cloud of Stardust Clusters with a sprinkle of single flecks. */
  private spawnBundleCloud(center: THREE.Vector3, radius: number, speed: number) {
    const c = this.beginCluster(center, speed);
    // Near the station (QUIET) clouds are rarer (stardustFieldPoint) and also thinner and wider,
    // so the few clusters there are spread out rather than bunched. The two thinnings multiply to the density.
    const thin = Math.sqrt(stardustDensity(center));
    const nb = Math.max(1, Math.round(between(LAYOUT.cloudBundles) * thin));
    const wide = radius * Math.min(2.5, 1 / Math.sqrt(thin));
    for (let k = 0; k < nb; k++) this.addPiece(c, DUST, gauss() * wide, gauss() * wide * 0.6, gauss() * wide, this.bundleLoad());
    const ns = Math.floor(between(LAYOUT.cloudSingles));
    for (let k = 0; k < ns; k++) this.addPiece(c, DUST, gauss() * radius, gauss() * radius * 0.7, gauss() * radius);
  }

  /** A gaussian cloud of mixed scrap. `capped` stops types that already have plenty. Returns pieces added. */
  private spawnCluster(center: THREE.Vector3, radius: number, count: number, speed: number, capped = true, expand = 0, birth = 0) {
    const c = this.beginCluster(center, speed, expand, birth);
    let added = 0;
    for (let k = 0; k < count; k++) {
      const t = this.pickType();
      const ox = gauss() * radius;
      const oy = gauss() * radius * 0.8;
      const oz = gauss() * radius;
      if (capped && this.typeRemaining[t] >= target(t) * 1.2) continue;
      if (this.addPiece(c, t, ox, oy, oz) >= 0) added++;
    }
    return added;
  }

  /** A wreck site: a tight pile of high-value scrap, bigger and likelier to hold cores further out (RICH). */
  private spawnWreck(center: THREE.Vector3, speed: number) {
    const rich = richness(center);
    const c = this.beginCluster(center, speed);
    const radius = between(LAYOUT.wreckRadius);
    const [lo, hi] = LAYOUT.wreckPieces;
    const n = Math.round(lo + (hi - lo) * rich * (0.75 + rand() * 0.25));
    for (let k = 0; k < n; k++) {
      this.addPiece(c, this.pickWreckType(), gauss() * radius, gauss() * radius * 0.8, gauss() * radius);
    }
    for (let k = 0; k < LAYOUT.wreckCores; k++) {
      if (rand() < rich * 0.6) this.addPiece(c, CORE, gauss() * radius * 0.3, gauss() * radius * 0.3, gauss() * radius * 0.3);
    }
  }

  /** A centre far from the station: like randomFieldPoint, but weighted by richness (RICH). */
  private richFieldPoint(): THREE.Vector3 {
    let p = this.randomFieldPoint();
    for (let k = 0; k < 200 && rand() >= richness(p); k++) p = this.randomFieldPoint();
    return p;
  }

  /** A cluster centre somewhere in the rings, spread evenly by area. */
  private randomFieldPoint(): THREE.Vector3 {
    let pick = rand() * TOTAL_AREA;
    let band = 0;
    while (band < RING_BANDS.length - 1 && pick > BAND_AREA[band]) pick -= BAND_AREA[band++];
    const [r0, r1] = RING_BANDS[band];
    const r = Math.sqrt(r0 * r0 + rand() * (r1 * r1 - r0 * r0));
    const a = rand() * Math.PI * 2;
    return new THREE.Vector3(AXIS.x + Math.cos(a) * r, AXIS.y + gauss() * LAYOUT.height, AXIS.z + Math.sin(a) * r);
  }

  /** A centre for Stardust Clusters: like randomFieldPoint, but thinned out near the station (QUIET). */
  private stardustFieldPoint(): THREE.Vector3 {
    let p = this.randomFieldPoint();
    for (let k = 0; k < 200 && rand() >= Math.sqrt(stardustDensity(p)); k++) p = this.randomFieldPoint();
    return p;
  }

  /** Orbital speed (m/s) for a cluster at p: Kepler-ish, so inner rings overtake outer ones. */
  private orbitSpeed(p: THREE.Vector3) {
    const r = Math.max(1, Math.hypot(p.x - AXIS.x, p.z - AXIS.z));
    return scrapOrbitSpeed(r) * (0.97 + rand() * 0.06);
  }

  /** Lay out a fresh field. The same seed always gives the same field. */
  populate(seed: number) {
    this.reset();
    this.seed = seed;
    rand = mulberry32(seed);
    try {
      this.layout();
    } finally {
      rand = Math.random;
    }
    this.total = this.remaining;
    this.indexBig();
  }

  private layout() {
    // Starter clusters just outside the shield in front of the spawn point: a short flight out.
    const still = (x: number, y: number, z: number, r: number, n: number) => this.spawnCluster(new THREE.Vector3(x, y, z), r, n, 0);
    still(-5, 1.5, 24, 1.8, 150);
    still(5.5, -1, 27, 1.8, 150);
    still(0, -3.5, 31, 2.2, 200);
    still(-4, 4, 34, 2, 170);
    still(7, 3, 36, 2, 170);

    // Mixed clusters until every kind but dust is placed (types that have plenty are skipped)...
    const mixedLeft = () => MIXED.some((t) => this.typeRemaining[t] < target(t));
    let guard = 0;
    while (mixedLeft() && guard++ < 20000) {
      const p = this.randomFieldPoint();
      this.spawnCluster(p, between(LAYOUT.clusterRadius), Math.floor(between(LAYOUT.clusterCount)), this.orbitSpeed(p));
    }
    // ...then wreck sites far out, on top of the targets, so flying out pays...
    for (let k = 0; k < LAYOUT.wreckSites; k++) {
      const p = this.richFieldPoint();
      this.spawnWreck(p, this.orbitSpeed(p));
    }
    // ...then dense dust blobs (single flecks with some Stardust Clusters in them)...
    guard = 0;
    let singles = 0;
    while (singles < LAYOUT.blobSingles && guard++ < 5000) {
      const p = this.randomFieldPoint();
      const n = Math.min(Math.floor(between(LAYOUT.blobCount)), LAYOUT.blobSingles - singles + 200);
      singles += this.spawnBlob(p, between(LAYOUT.blobRadius), n, this.orbitSpeed(p));
    }
    // ...then loose clouds of Stardust Clusters make up the rest of the Stardust.
    guard = 0;
    while (this.typeRemaining[DUST] < target(DUST) && guard++ < 20000) {
      const p = this.stardustFieldPoint();
      this.spawnBundleCloud(p, between(LAYOUT.cloudRadius), this.orbitSpeed(p));
    }
    // Lone cores: half anywhere, half leaning far out.
    for (let k = 0; k < target(CORE); k++) {
      const p = rand() < 0.5 ? this.randomFieldPoint() : this.richFieldPoint();
      const c = this.beginCluster(p, this.orbitSpeed(p));
      this.addPiece(c, CORE, 0, 0, 0);
    }
  }

  /** The original, dust-heavy event scrap: kept so events in older saves replay piece for piece. */
  private addLegacyEvent(ev: FieldEvent, at: THREE.Vector3, birth: number): number {
    let added = 0;
    if (ev.kind === 'meteors') {
      const dir = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.3, rand() - 0.5).normalize();
      const speed = this.orbitSpeed(at);
      for (let k = -2; k <= 2; k++) added += this.spawnCluster(at.clone().addScaledVector(dir, k * 7), 1.4, 45, speed, false, 0, birth);
    } else {
      const c = this.beginCluster(at, this.orbitSpeed(at), 1.5, birth);
      for (let k = 0; k < 180; k++) {
        const t = this.pickType();
        if (this.addPiece(c, t, gauss() * 2.5, gauss() * 2, gauss() * 2.5) >= 0) added++;
      }
      for (let k = 0; k < 4; k++) {
        const o = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(4);
        if (this.addPiece(c, k < 3 ? CORE : ITEM_IDS.indexOf('dish'), o.x, o.y, o.z) >= 0) added++;
      }
    }
    return added;
  }

  /** Add a bonus-scrap event's pieces (seeded, so it replays on load). Returns pieces added. */
  addEvent(ev: FieldEvent, replay = false): number {
    const from = this.count;
    // When it happened (field time), so it replays at the same spot on load.
    if (ev.t === undefined) ev.t = replay ? 0 : this.time;
    // New events use the current recipe; events from older saves (no v) replay the original one.
    if (ev.v === undefined && !replay) ev.v = 2;
    const birth = ev.t;
    rand = mulberry32(ev.seed);
    let added = 0;
    try {
      const at = new THREE.Vector3(...ev.at);
      if (ev.v !== 2) added = this.addLegacyEvent(ev, at, birth);
      else if (ev.kind === 'meteors') {
        // A trail of rich clusters knocked loose along the shower's path, cores in the middle one.
        const E = EVENT_SCRAP;
        const dir = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.3, rand() - 0.5).normalize();
        const speed = this.orbitSpeed(at);
        const half = (E.meteorClusters - 1) / 2;
        for (let k = 0; k < E.meteorClusters; k++) {
          const c = this.beginCluster(at.clone().addScaledVector(dir, (k - half) * 7), speed, 0, birth);
          for (let j = 0; j < E.meteorPieces; j++) {
            if (this.addPiece(c, this.pickWreckType(), gauss() * 1.4, gauss() * 1.1, gauss() * 1.4) >= 0) added++;
          }
          if (k === Math.round(half)) {
            for (let j = 0; j < E.meteorCores; j++) {
              if (this.addPiece(c, CORE, gauss() * 0.4, gauss() * 0.4, gauss() * 0.4) >= 0) added++;
            }
          }
        }
      } else {
        // Two satellites collide: an expanding cloud of satellite parts with jackpot pieces in it.
        const E = EVENT_SCRAP;
        const c = this.beginCluster(at, this.orbitSpeed(at), 1.5, birth);
        for (let k = 0; k < E.collisionPieces; k++) {
          if (this.addPiece(c, this.pickWreckType(), gauss() * 2.5, gauss() * 2, gauss() * 2.5) >= 0) added++;
        }
        for (let k = 0; k < E.collisionCores + E.collisionDishes; k++) {
          const o = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(4);
          if (this.addPiece(c, k < E.collisionCores ? CORE : ITEM_IDS.indexOf('dish'), o.x, o.y, o.z) >= 0) added++;
        }
      }
    } finally {
      rand = Math.random;
    }
    this.events.push(ev);
    this.total += added;
    this.indexBig();
    if (!this.dirtyAll) this.addedFrom = this.addedFrom < 0 ? from : Math.min(this.addedFrom, from);
    return added;
  }

  /** A spot for an event: inside the field, a fair way from the player. */
  eventSpot(player: THREE.Vector3): [number, number, number] {
    // Somewhere in the rings that is a short flight away: not on top of you, not across the planet.
    let p = this.randomFieldPoint();
    for (let k = 0; k < 400; k++) {
      const d = p.distanceTo(player);
      if (d >= 40 && d <= 160 && p.distanceTo(SHIELD.center) > SHIELD.radius + 20) break;
      p = this.randomFieldPoint();
    }
    return [p.x, p.y, p.z];
  }

  // ---------- save ----------

  /** What to save: seed, events, which pieces are gone, and what is left in part-emptied Stardust Clusters. */
  serialize(): FieldSave {
    const loads: number[] = [];
    for (let i = 0; i < this.count; i++) {
      if (this.loadMax[i] && !this.taken[i] && this.load[i] < this.loadMax[i]) loads.push(i, this.load[i]);
    }
    return {
      v: FIELD_VERSION,
      seed: this.seed,
      time: this.time,
      events: [...this.events],
      taken: encodeBits(this.taken.subarray(0, this.count)),
      loads,
    };
  }

  /** Regenerate a saved field and remove what was already collected. False if the save is from an older layout. */
  restore(save: FieldSave): boolean {
    if (save.v !== FIELD_VERSION || typeof save.taken !== 'string') return false;
    this.populate(save.seed);
    for (const ev of save.events ?? []) this.addEvent(ev, true);
    const flags = decodeBits(save.taken, this.count);
    for (let i = 0; i < this.count; i++) if (flags[i]) this.kill(i);
    const loads = save.loads ?? [];
    for (let k = 0; k + 1 < loads.length; k += 2) {
      const i = loads[k];
      if (i >= 0 && i < this.count && this.loadMax[i]) this.extract(i, this.load[i] - loads[k + 1]);
    }
    // Carry on from where the orbits were, so beacons and magnets stay over the same piles.
    this.time = Number.isFinite(save.time) ? save.time! : 0;
    for (let c = 0; c < this.nClusters; c++) this.cacheCluster(c);
    this.dirtyAll = true;
    return true;
  }

  // ---------- taking ----------

  private markTaken(i: number) {
    if (this.taken[i]) return false;
    this.taken[i] = 1;
    this.state[i] = DEAD;
    this.typeRemaining[this.type[i]] -= this.loadMax[i] ? this.load[i] : 1;
    this.load[i] = 0;
    this.cRemaining[this.cluster[i]]--;
    if (i < this.takenMin) this.takenMin = i;
    if (i > this.takenMax) this.takenMax = i;
    return true;
  }

  /** Remove a piece for good (collected straight away: drones, offline work). A Stardust Cluster goes whole. */
  kill(i: DebrisRef) {
    this.markTaken(i);
  }

  /**
   * Take up to n Stardust out of a Stardust Cluster, straight away; it goes once it is empty.
   * Returns how much was taken (0 if it isn't one, or is gone).
   */
  extract(i: DebrisRef, n: number): number {
    if (this.taken[i] || !this.loadMax[i]) return 0;
    const k = Math.min(Math.floor(n), this.load[i]);
    if (k <= 0) return 0;
    if (k >= this.load[i]) {
      this.markTaken(i);
      return k;
    }
    this.load[i] -= k;
    this.typeRemaining[this.type[i]] -= k;
    this.size[i] = bundleRadius(this.load[i]);
    if (i < this.sizeMin) this.sizeMin = i;
    if (i > this.sizeMax) this.sizeMax = i;
    return k;
  }

  /**
   * Take up to `max` from a piece straight away, with nothing flying: a single piece gives 1, a
   * Stardust Cluster gives up to `max` Stardust. Returns how many.
   */
  takeNow(i: DebrisRef, max: number): number {
    if (this.loadMax[i]) return this.extract(i, max);
    return this.markTaken(i) ? 1 : 0;
  }

  /** Start pulling a piece in towards the player, or towards sinks[sink] (it is already counted where it is going). */
  startPull(i: DebrisRef, speed: number, sink = -1) {
    this.posInto(i, _p);
    if (!this.markTaken(i)) return false;
    this.launch(_p, this.type[i], this.gold[i], this.size[i], i, speed, sink);
    return true;
  }

  /**
   * Collect from a piece and send it flying to the player (or sinks[sink]): a single piece flies
   * in whole; a Stardust Cluster gives up to `max` Stardust, drawn as a few motes. Returns how many.
   */
  collect(i: DebrisRef, max: number, speed: number, sink = -1): number {
    if (!this.loadMax[i]) return this.startPull(i, speed, sink) ? 1 : 0;
    this.posInto(i, _p);
    const r = this.size[i];
    const k = this.extract(i, max);
    const motes = Math.min(k, BUNDLE.motes);
    const dust = ITEMS.dust.size;
    for (let m = 0; m < motes; m++) {
      const seed = (this.moteSeed = (this.moteSeed + 1) & 0x3fffffff);
      _s.set(hash01(seed, 7) - 0.5, hash01(seed, 8) - 0.5, hash01(seed, 9) - 0.5).multiplyScalar(r);
      _p2.copy(_p).add(_s);
      this.launch(_p2, DUST, 0, dust * (0.7 + hash01(seed, 10) * 0.6), CAP + seed, speed * (0.8 + hash01(seed, 11) * 0.4), sink);
    }
    return k;
  }

  /** Something flying in: drawn as a mesh of `type` until it arrives. `look` seeds its rotation and tint. */
  private launch(p: THREE.Vector3, type: number, gold: number, size: number, look: number, speed: number, sink: number) {
    if (this.flyN >= FLY_CAP) return;
    const f = this.flyN++;
    this.flyIdx[f] = look;
    this.flyType[f] = type;
    this.flyGold[f] = gold;
    this.flySize[f] = size;
    this.flyPos[f * 3] = p.x;
    this.flyPos[f * 3 + 1] = p.y;
    this.flyPos[f * 3 + 2] = p.z;
    this.flySpeed[f] = speed;
    this.flyTo[f] = sink;
  }

  /**
   * Remove up to n floating pieces, spread across types in proportion to what is left
   * (drones working while you were away; also the debug "leave 5" button).
   */
  takeSome(n: number): Taken {
    const out: Taken = { count: 0, value: 0, byType: {} };
    const left = this.remaining;
    if (left === 0 || n <= 0) return out;
    const quota = new Int32Array(TYPE_COUNT);
    for (let k = 0; k < TYPE_COUNT; k++) quota[k] = Math.min(this.typeRemaining[k], Math.round((n * this.typeRemaining[k]) / left));
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== FLOAT) continue;
      const t = this.type[i];
      if (quota[t] <= 0) continue;
      const g = this.gold[i];
      const k = this.takeNow(i, quota[t]);
      quota[t] -= k;
      const id = ITEM_IDS[t];
      out.count += k;
      out.value += ITEMS[id].value * k * (g ? GOLD_MULT : 1);
      const e = (out.byType[id] ??= { n: 0, gold: 0 });
      e.n += k;
      e.gold += g;
    }
    return out;
  }

  // ---------- positions ----------

  private cacheCluster(c: number) {
    const t = this.time;
    const c4 = c * 4;
    const r = this.orbit[c4];
    const ang = this.orbit[c4 + 2] + this.orbit[c4 + 3] * t;
    const spin = this.orbit[c4 + 3] * t;
    this.cx[c] = AXIS.x + r * Math.cos(ang);
    this.cy[c] = this.orbit[c4 + 1];
    this.cz[c] = AXIS.z + r * Math.sin(ang);
    this.cCos[c] = Math.cos(spin);
    this.cSin[c] = Math.sin(spin);
    const e = this.extra[c4 + 1];
    this.cScale[c] = e ? 1 + e * (1 - Math.exp(-Math.max(t - this.extra[c4], 0) * 0.5)) : 1;
    // The shield moves a piece out by at most its radius, and only within its reach.
    const b = this.cBound[c];
    const ds = Math.hypot(this.cx[c] - SHIELD.center.x, this.cy[c] - SHIELD.center.y, this.cz[c] - SHIELD.center.z);
    this.cReach[c] = ds < SHIELD.reach + b ? b + SHIELD.radius : b;
  }

  /** Where a piece is now. Mirrors the dots' vertex shader (debrisPoints.ts). */
  private posInto(i: number, out: THREE.Vector3) {
    const c = this.cluster[i];
    const t = this.time;
    const i3 = i * 3;
    const off = this.off;
    const s = this.cScale[c];
    const ox = off[i3] * s + WOBBLE * Math.sin(t * 0.7 + off[i3] * 5);
    const oy = off[i3 + 1] * s + WOBBLE * Math.sin(t * 0.6 + off[i3 + 1] * 5);
    const oz = off[i3 + 2] * s + WOBBLE * Math.sin(t * 0.8 + off[i3 + 2] * 5);
    const cs = this.cCos[c];
    const sn = this.cSin[c];
    out.set(this.cx[c] + ox * cs - oz * sn, this.cy[c] + oy, this.cz[c] + ox * sn + oz * cs);
    // Bent out around the station's shield.
    const S = SHIELD.center;
    const dx = out.x - S.x;
    const dy = out.y - S.y;
    const dz = out.z - S.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= SHIELD.reach) return out;
    if (d < 1e-4) return out.set(S.x, S.y + SHIELD.radius, S.z);
    const k = shieldPush(d) / d;
    return out.set(S.x + dx * k, S.y + dy * k, S.z + dz * k);
  }

  getPos(i: DebrisRef, out: THREE.Vector3) {
    return this.posInto(i, out);
  }

  // ---------- per frame ----------

  update(dt: number, camera: THREE.PerspectiveCamera, bufferHeight: number) {
    const t0 = performance.now();
    this.time += dt;
    for (let c = 0; c < this.nClusters; c++) this.cacheCluster(c);
    this.updateFliers(dt, camera.position);
    this.buildNear(camera);
    this.uploadDots(camera, bufferHeight);
    this.perf.ms = Math.round((performance.now() - t0) * 100) / 100;
  }

  private updateFliers(dt: number, player: THREE.Vector3) {
    const fp = this.flyPos;
    for (let f = 0; f < this.flyN; f++) {
      const f3 = f * 3;
      const sink = this.flyTo[f] >= 0 ? this.sinks[this.flyTo[f]] : undefined;
      const to = sink ?? player;
      const dx = to.x - fp[f3];
      const dy = to.y - (sink ? 0 : 0.25) - fp[f3 + 1];
      const dz = to.z - fp[f3 + 2];
      const d = Math.hypot(dx, dy, dz);
      this.flySpeed[f] += this.flySpeed[f] * 2.5 * dt;
      const step = this.flySpeed[f] * dt;
      if (d < 0.45 || step >= d) {
        // arrived: swap-remove
        const last = --this.flyN;
        this.flyIdx[f] = this.flyIdx[last];
        this.flyType[f] = this.flyType[last];
        this.flyGold[f] = this.flyGold[last];
        this.flySize[f] = this.flySize[last];
        this.flySpeed[f] = this.flySpeed[last];
        this.flyTo[f] = this.flyTo[last];
        fp[f3] = fp[last * 3];
        fp[f3 + 1] = fp[last * 3 + 1];
        fp[f3 + 2] = fp[last * 3 + 2];
        f--;
        continue;
      }
      fp[f3] += (dx / d) * step;
      fp[f3 + 1] += (dy / d) * step;
      fp[f3 + 2] += (dz / d) * step;
    }
  }

  /** Rebuild bigIdx (after a layout or an event). */
  private indexBig() {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.size[i] >= SMALL_SIZE) n++;
    if (this.bigIdx.length < n) this.bigIdx = new Uint32Array(Math.ceil(n * 1.1));
    let k = 0;
    for (let c = 0; c < this.nClusters; c++) {
      this.bigStart[c] = k;
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) if (this.size[i] >= SMALL_SIZE) this.bigIdx[k++] = i;
      this.bigEnd[c] = k;
    }
  }

  /** Rebuild the near meshes: every live piece within its near range, plus everything in flight. */
  private buildNear(camera: THREE.PerspectiveCamera) {
    for (const m of this.meshes) m.count = 0;
    for (const m of this.goldMeshes) m.count = 0;
    for (const m of this.bundleMeshes) m.count = 0;
    /** Ran out of room: for flecks (shrink the small range) or for anything bigger (shrink the big range). */
    let overflowSmall = false;
    let overflowBig = false;
    const pulse = 1 + 0.1 * Math.sin(this.time * 4);
    const t = this.time;
    const cam = camera.position;
    const R = this.nearR;
    const R2 = R * R;
    const RB = Math.max(R, this.bigR);
    const RB2 = RB * RB;
    camera.updateMatrixWorld();
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);

    /**
     * Draw one thing at _p. `i` seeds its rotation and tint; `bundle` is a Stardust Cluster stage (or -1);
     * `small`: a fleck, under the small range.
     */
    const add = (i: number, ty: number, gold: number, scale: number, bundle: number, small: boolean) => {
      const mesh = bundle >= 0 ? this.bundleMeshes[bundle] : gold ? this.goldMeshes[ty] : this.meshes[ty];
      const n = mesh.count;
      if (n >= mesh.instanceMatrix.count) {
        if (small) overflowSmall = true;
        else overflowBig = true;
        return;
      }
      // Rotation and spin are worked out from the piece's index (dust doesn't spin; Stardust Clusters turn slowly).
      const sp = bundle >= 0 ? t * 0.15 : ty === DUST ? 0 : t * 1.2;
      _e.set(hash01(i, 0) * TAU + (hash01(i, 3) - 0.5) * sp, hash01(i, 1) * TAU + (hash01(i, 4) - 0.5) * sp, hash01(i, 2) * TAU + (hash01(i, 5) - 0.5) * sp);
      _q.setFromEuler(_e);
      _m.compose(_p, _q, _s.setScalar(ty === CORE ? scale * pulse : scale));
      mesh.setMatrixAt(n, _m);
      if (mesh.instanceColor && !gold) mesh.setColorAt(n, isTinted(i) ? _metalCol : _dustCol);
      mesh.count = n + 1;
    };

    const draw = (i: number, small: boolean) => {
      if (this.loadMax[i]) {
        const left = this.load[i] / this.loadMax[i];
        add(i, DUST, 0, this.size[i], left > 2 / 3 ? 0 : left > 1 / 3 ? 1 : 2, false);
      } else add(i, this.type[i], this.gold[i], this.size[i], -1, small);
      near++;
    };
    let near = 0;
    for (let c = 0; c < this.nClusters; c++) {
      if (this.cRemaining[c] === 0) continue;
      const b = this.cReach[c];
      const dx = this.cx[c] - cam.x;
      const dy = this.cy[c] - cam.y;
      const dz = this.cz[c] - cam.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const lim = RB + b;
      if (d2 > lim * lim) continue;
      _sphere.center.set(this.cx[c], this.cy[c], this.cz[c]);
      _sphere.radius = b;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      const limS = R + b;
      if (d2 <= limS * limS) {
        // Close enough for its flecks too: every piece, each against its own range.
        for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
          if (this.taken[i]) continue;
          this.posInto(i, _p);
          const small = this.size[i] < SMALL_SIZE;
          if (_p.distanceToSquared(cam) >= (small ? R2 : RB2)) continue;
          draw(i, small);
        }
      } else {
        // Further out: only its bigger pieces.
        for (let k = this.bigStart[c], end = this.bigEnd[c]; k < end; k++) {
          const i = this.bigIdx[k];
          if (this.taken[i]) continue;
          this.posInto(i, _p);
          if (_p.distanceToSquared(cam) >= RB2) continue;
          draw(i, false);
        }
      }
    }
    for (let f = 0; f < this.flyN; f++) {
      _p.fromArray(this.flyPos, f * 3);
      // shrink as it gets sucked in
      add(this.flyIdx[f], this.flyType[f], this.flyGold[f], this.flySize[f] * Math.min(1, _p.distanceTo(cam) / 1.5), -1, this.flySize[f] < SMALL_SIZE);
    }
    for (const m of [...this.meshes, ...this.goldMeshes, ...this.bundleMeshes]) {
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, m.count * 16);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) {
        m.instanceColor.clearUpdateRanges();
        m.instanceColor.addUpdateRange(0, m.count * 3);
        m.instanceColor.needsUpdate = true;
      }
    }
    // Too much to draw: pull that range in; otherwise ease it back out.
    const ease = (r: number, want: number, over: boolean) =>
      over ? Math.max(3, r * 0.85) : r < want ? Math.min(want, r + 0.05 * Math.max(1, want / NEAR.radius)) : want;
    this.nearR = ease(this.nearR, NEAR.radius, overflowSmall);
    this.bigR = ease(this.bigR, NEAR.bigRadius, overflowBig);
    this.perf.near = near;
    this.perf.nearRadius = Math.round(R * 10) / 10;
    this.perf.bigRadius = Math.round(RB * 10) / 10;
    // The dots must hide exactly the pieces drawn as meshes this frame.
    const u = this.dots.material.uniforms;
    u.uNear.value = R;
    u.uNearBig.value = RB;
  }

  private uploadDots(camera: THREE.PerspectiveCamera, bufferHeight: number) {
    const u = this.dots.material.uniforms;
    u.uTime.value = this.time;
    u.uShield.value.w = SHIELD.radius;
    u.uShieldReach.value = SHIELD.reach;
    u.uScale.value = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (this.dirtyAll) {
      this.dots.refreshAll(this.count);
      this.dirtyAll = false;
      this.addedFrom = -1;
    } else {
      if (this.addedFrom >= 0) {
        this.dots.refreshRange(this.addedFrom, this.count);
        this.addedFrom = -1;
      }
      if (this.takenMax >= 0) {
        const a = this.dots.taken;
        a.addUpdateRange(this.takenMin, this.takenMax - this.takenMin + 1);
        a.needsUpdate = true;
      }
      if (this.sizeMax >= 0) {
        // Stardust Clusters shrink as they empty: their dots too.
        const a = this.dots.psize;
        a.addUpdateRange(this.sizeMin, this.sizeMax - this.sizeMin + 1);
        a.needsUpdate = true;
      }
    }
    this.takenMin = Infinity;
    this.takenMax = -1;
    this.sizeMin = Infinity;
    this.sizeMax = -1;
  }

  // ---------- queries ----------

  /** Clusters with live pieces whose bounds come within `r` of p. */
  private clustersNear(p: THREE.Vector3, r: number): Int32Array {
    let n = 0;
    const out = this.hits;
    for (let c = 0; c < this.nClusters; c++) {
      if (this.cRemaining[c] === 0) continue;
      const lim = r + this.cReach[c];
      const dx = this.cx[c] - p.x;
      const dy = this.cy[c] - p.y;
      const dz = this.cz[c] - p.z;
      if (dx * dx + dy * dy + dz * dz <= lim * lim) out[n++] = c;
    }
    return out.subarray(0, n);
  }

  /** Clusters with live pieces whose bounds touch a cone from origin along dir (unit). */
  private clustersInCone(origin: THREE.Vector3, dir: THREE.Vector3, range: number, halfAngle: number): Int32Array {
    let n = 0;
    const out = this.hits;
    for (let c = 0; c < this.nClusters; c++) {
      if (this.cRemaining[c] === 0) continue;
      const b = this.cReach[c];
      const dx = this.cx[c] - origin.x;
      const dy = this.cy[c] - origin.y;
      const dz = this.cz[c] - origin.z;
      const lim = range + b;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > lim * lim) continue;
      const d = Math.sqrt(d2);
      if (d > b) {
        // angle to the centre must be within the cone plus the cluster's angular radius
        const angle = Math.acos(Math.max(-1, Math.min(1, (dx * dir.x + dy * dir.y + dz * dir.z) / d)));
        if (angle > halfAngle + Math.asin(b / d)) continue;
      }
      out[n++] = c;
    }
    return out.subarray(0, n);
  }

  /**
   * The floating piece the player is aiming at: within reach and within an aim-assist angle of the
   * view direction (bigger/closer pieces get a larger allowance). Lowest angle wins.
   */
  findTarget(origin: THREE.Vector3, dir: THREE.Vector3, reach: number, assistRad: number): DebrisRef | null {
    let best: DebrisRef | null = null;
    let bestScore = Infinity;
    for (const c of this.clustersInCone(origin, dir, reach + 1, assistRad + 0.6)) {
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
        if (this.state[i] !== FLOAT) continue;
        this.posInto(i, _p);
        const dx = _p.x - origin.x;
        const dy = _p.y - origin.y;
        const dz = _p.z - origin.z;
        const size = this.size[i];
        const lim = reach + size;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > lim * lim) continue;
        const d = Math.sqrt(d2) || 1e-6;
        const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
        if (cos <= 0) continue;
        const angle = Math.acos(Math.min(1, cos));
        const sizeAngle = Math.atan(size / d);
        if (angle > assistRad + sizeAngle) continue;
        const score = angle - sizeAngle;
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
    }
    return best;
  }

  private pushCandidate(d: number, i: number) {
    const c = this.candidates;
    if (this.nCand < c.length) {
      c[this.nCand].d = d;
      c[this.nCand].i = i;
    } else c.push({ d, i });
    this.nCand++;
  }

  private takeNearest(max: number): DebrisRef[] {
    const live = this.candidates.slice(0, this.nCand).sort((a, b) => a.d - b.d);
    const out: DebrisRef[] = [];
    for (let k = 0; k < live.length && k < max; k++) out.push(live[k].i);
    return out;
  }

  /** Floating pieces within radius r of center, nearest first. */
  inSphere(center: THREE.Vector3, r: number, max: number): DebrisRef[] {
    this.nCand = 0;
    for (const c of this.clustersNear(center, r)) {
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
        if (this.state[i] !== FLOAT) continue;
        const d = this.posInto(i, _p).distanceTo(center);
        if (d <= r) this.pushCandidate(d, i);
      }
    }
    return this.takeNearest(max);
  }

  /** Stardust Clusters within radius r of center, nearest first (cheap even for big radii: only bigger pieces are checked). */
  bundlesInSphere(center: THREE.Vector3, r: number, max: number): DebrisRef[] {
    this.nCand = 0;
    for (const c of this.clustersNear(center, r)) {
      for (let k = this.bigStart[c], end = this.bigEnd[c]; k < end; k++) {
        const i = this.bigIdx[k];
        if (this.state[i] !== FLOAT || !this.loadMax[i]) continue;
        const d = this.posInto(i, _p).distanceTo(center);
        if (d <= r) this.pushCandidate(d, i);
      }
    }
    return this.takeNearest(max);
  }

  /**
   * Up to `max` floating pieces within radius r of center, in no particular order (cheap for big radii).
   * `singlesOnly` skips Stardust Clusters.
   */
  inSphereAny(center: THREE.Vector3, r: number, max: number, singlesOnly = false): DebrisRef[] {
    const out: DebrisRef[] = [];
    const r2 = r * r;
    for (const c of this.clustersNear(center, r)) {
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
        if (this.state[i] !== FLOAT) continue;
        if (singlesOnly && this.loadMax[i]) continue;
        if (this.posInto(i, _p).distanceToSquared(center) > r2) continue;
        out.push(i);
        if (out.length >= max) return out;
      }
    }
    return out;
  }

  /** Clusters with scrap left whose pieces may come within r of p, into `out` (for a cheap repeat query with inSphereOf). */
  clustersWithin(p: THREE.Vector3, r: number, out: number[]): number[] {
    out.length = 0;
    for (const c of this.clustersNear(p, r)) out.push(c);
    return out;
  }

  /**
   * Like inSphereAny, but only looks in the given clusters, and measures at most `scan` live pieces,
   * starting somewhere different in each cluster every call: repeated calls (a drone's magnet)
   * still cover a big loose cloud without measuring all of it each time.
   */
  inSphereOf(clusters: ArrayLike<number>, center: THREE.Vector3, r: number, max: number, scan = Infinity): DebrisRef[] {
    const out: DebrisRef[] = [];
    const r2 = r * r;
    let budget = scan;
    for (let k = 0; k < clusters.length && budget > 0; k++) {
      const c = clusters[k];
      if (this.cRemaining[c] === 0) continue;
      const lim = r + this.cReach[c];
      const dx = this.cx[c] - center.x;
      const dy = this.cy[c] - center.y;
      const dz = this.cz[c] - center.z;
      if (dx * dx + dy * dy + dz * dz > lim * lim) continue;
      const s0 = this.cStart[c];
      const len = this.cEnd[c] - s0;
      const from = scan < Infinity ? Math.floor(Math.random() * len) : 0;
      for (let j = 0; j < len && budget > 0; j++) {
        const i = s0 + ((from + j) % len);
        if (this.state[i] !== FLOAT) continue;
        budget--;
        if (this.posInto(i, _p).distanceToSquared(center) > r2) continue;
        out.push(i);
        if (out.length >= max) return out;
      }
    }
    return out;
  }

  /** Floating pieces inside a cone, nearest first. `only`: just single pieces, or just Stardust Clusters. */
  inCone(origin: THREE.Vector3, dir: THREE.Vector3, range: number, halfAngle: number, max: number, only?: 'singles' | 'bundles'): DebrisRef[] {
    this.nCand = 0;
    const cosLim = Math.cos(halfAngle);
    for (const c of this.clustersInCone(origin, dir, range, halfAngle)) {
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
        if (this.state[i] !== FLOAT) continue;
        if (only && (this.loadMax[i] > 0) !== (only === 'bundles')) continue;
        this.posInto(i, _p);
        const dx = _p.x - origin.x;
        const dy = _p.y - origin.y;
        const dz = _p.z - origin.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > range || d < 1e-4) continue;
        if ((dx * dir.x + dy * dir.y + dz * dir.z) / d < cosLim) continue;
        this.pushCandidate(d, i);
      }
    }
    return this.takeNearest(max);
  }

  /**
   * Which way the scrap around pos pulls, like gravity: each cluster within `range` tugs towards its
   * centre with a strength of (pieces left) / distance². Adds into `out` (not normalised).
   */
  scrapPull(pos: THREE.Vector3, range: number, out: THREE.Vector3): THREE.Vector3 {
    const r2 = range * range;
    for (let c = 0; c < this.nClusters; c++) {
      const n = this.cRemaining[c];
      if (n === 0) continue;
      const dx = this.cx[c] - pos.x;
      const dy = this.cy[c] - pos.y;
      const dz = this.cz[c] - pos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      const d = Math.sqrt(d2);
      // Soften up close so a pile the magnet is sitting in doesn't dominate wildly.
      const w = n / (Math.max(d, 8) ** 3);
      out.x += dx * w;
      out.y += dy * w;
      out.z += dz * w;
    }
    return out;
  }

  // ---------- rocket targeting ----------

  /** Where a layout cluster's centre is now, bent out round the shield like its pieces. */
  clusterPos(c: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(this.cx[c], this.cy[c], this.cz[c]);
    const S = SHIELD.center;
    const d = out.distanceTo(S);
    if (d >= SHIELD.reach || d < 1e-4) return out;
    return out.sub(S).multiplyScalar(shieldPush(d) / d).add(S);
  }

  /** How far a cluster's pieces lie from its centre, at most. */
  clusterBound(c: number): number {
    return c >= 0 && c < this.nClusters ? this.cReach[c] : 0;
  }

  /** Pieces left in a cluster (a Stardust Cluster counts once). */
  clusterLeft(c: number): number {
    return c >= 0 && c < this.nClusters ? this.cRemaining[c] : 0;
  }

  /** Credits' worth (before multipliers) left in a cluster, cached until it changes. */
  private cValue = new Float64Array(MAX_CLUSTERS);
  private cValueAt = new Int32Array(MAX_CLUSTERS).fill(-1);
  clusterValue(c: number): number {
    if (this.cValueAt[c] === this.cRemaining[c]) return this.cValue[c];
    let v = 0;
    for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
      if (this.state[i] !== FLOAT) continue;
      v += ITEMS[ITEM_IDS[this.type[i]]].value * (this.loadMax[i] > 0 ? this.load[i] : 1) * (this.gold[i] ? GOLD_MULT : 1);
    }
    this.cValue[c] = v;
    this.cValueAt[c] = this.cRemaining[c];
    return v;
  }

  /**
   * Somewhere for a rocket to work: a cluster with scrap left, within `maxDist` of `from`, not in
   * `exclude` (other rockets' targets), and inside `area` if given (a Fleet Beacon's reach).
   * `nav` (the Nav Computer level) decides what counts as best: 0 nearest; 1 most pieces for the
   * distance; 2 most value for the distance; 3 the same, looking further afield; 4 plots a sweep:
   * piles ahead of `sweep.heading` count for more than ones behind (no doubling back), and the
   * scrap its beams will pass within `sweep.reach` of on the way counts too, so it heads through
   * the thick of the field. Returns -1 if none.
   */
  pickCluster(
    from: THREE.Vector3,
    maxDist: number,
    nav: number,
    exclude: Set<number>,
    area?: { at: THREE.Vector3; r: number },
    sweep?: { heading: THREE.Vector3 | null; reach: number },
  ): number {
    const plot = nav >= 4 && sweep;
    let best = -1;
    let bestScore = -Infinity;
    // Small leftovers aren't worth a trip while there is anything bigger about.
    const minLeft = this.remaining > 2000 ? 4 : 1;
    const soften = nav >= 3 ? 120 : 30;
    const nTop = plot ? SWEEP_CANDIDATES : 0;
    let nTop0 = 0;
    for (let c = 0; c < this.nClusters; c++) {
      const left = this.cRemaining[c];
      if (left < minLeft || exclude.has(c)) continue;
      this.clusterPos(c, _p);
      const d = _p.distanceTo(from);
      if (d > maxDist) continue;
      if (area && _p.distanceTo(area.at) > area.r) continue;
      let score: number;
      if (nav <= 0) score = -d;
      else if (nav === 1) score = left / (d + soften);
      else score = (this.clusterValue(c) / (d + soften)) * (plot ? aheadFactor(from, _p, d, sweep.heading) : 1);
      if (plot) {
        // Keep the best few for the closer look below.
        if (nTop0 < nTop) {
          _topC[nTop0] = c;
          _topS[nTop0++] = score;
        } else {
          let w = 0;
          for (let k = 1; k < nTop; k++) if (_topS[k] < _topS[w]) w = k;
          if (score > _topS[w]) {
            _topC[w] = c;
            _topS[w] = score;
          }
        }
        continue;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!plot) return best;
    // The closer look: what lies along each leg as well as at its end.
    for (let k = 0; k < nTop0; k++) {
      const c = _topC[k];
      this.clusterPos(c, _p2);
      const d = _p2.distanceTo(from);
      const onWay = this.valueAlong(from, _p2, sweep.reach, c, exclude);
      const score = ((this.clusterValue(c) + onWay) / (d + soften)) * aheadFactor(from, _p2, d, sweep.heading);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  /**
   * Somewhere for a Sweeper Drone to go: the nearest cluster with scrap left, where small leftovers
   * (STRAGGLER pieces or fewer) count as three times closer than bigger piles, so drones go for what
   * everything else skips. Only clusters within `leash` of `home` count; if there are none there it
   * looks anywhere. `claimed` counts the drones already on each cluster: a pile takes no more drones
   * than it would take holds of size `hold` to empty. Returns -1 if the field is empty.
   */
  pickStraggler(from: THREE.Vector3, home: THREE.Vector3, leash: number, claimed: Map<number, number>, hold: number): number {
    const near = this.stragglerIn(from, home, leash, claimed, hold);
    return near >= 0 ? near : this.stragglerIn(from, home, Infinity, claimed, hold);
  }

  private stragglerIn(from: THREE.Vector3, home: THREE.Vector3, leash: number, claimed: Map<number, number>, hold: number): number {
    let best = -1;
    let bestScore = Infinity;
    const l2 = leash * leash;
    for (let c = 0; c < this.nClusters; c++) {
      const left = this.cRemaining[c];
      if (left === 0) continue;
      const on = claimed.get(c) ?? 0;
      if (on > 0 && on >= Math.ceil(left / Math.max(1, hold))) continue;
      this.clusterPos(c, _p);
      if (leash < Infinity && _p.distanceToSquared(home) > l2) continue;
      const score = _p.distanceTo(from) * (left <= STRAGGLER ? 1 : 3);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  /**
   * A floating piece of cluster c near pos, or -1: the nearest of the first `scan` live pieces, so
   * a drone working a dense blob of thousands doesn't measure them all after every grab.
   */
  nearestInCluster(c: number, pos: THREE.Vector3, scan = 256): DebrisRef {
    if (c < 0 || c >= this.nClusters || this.cRemaining[c] === 0) return -1;
    let best = -1;
    let bestD2 = Infinity;
    let left = scan;
    for (let i = this.cStart[c], end = this.cEnd[c]; i < end && left > 0; i++) {
      if (this.state[i] !== FLOAT) continue;
      left--;
      const d2 = this.posInto(i, _p).distanceToSquared(pos);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    }
    return best;
  }

  /** Which cluster a piece belongs to. */
  clusterOf(i: DebrisRef): number {
    return this.cluster[i];
  }

  /** Credits' worth in clusters (other than `skip` and `exclude`) within `reach` of the line a to b. */
  private valueAlong(a: THREE.Vector3, b: THREE.Vector3, reach: number, skip: number, exclude: Set<number>): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    if (len2 < 1e-6) return 0;
    // Cheap box first: only clusters near the segment are measured properly.
    const minX = Math.min(a.x, b.x) - reach;
    const maxX = Math.max(a.x, b.x) + reach;
    const minZ = Math.min(a.z, b.z) - reach;
    const maxZ = Math.max(a.z, b.z) + reach;
    let v = 0;
    for (let c = 0; c < this.nClusters; c++) {
      if (c === skip || this.cRemaining[c] === 0 || exclude.has(c)) continue;
      const x = this.cx[c];
      const z = this.cz[c];
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const y = this.cy[c];
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / len2));
      const dx = x - (a.x + abx * t);
      const dy = y - (a.y + aby * t);
      const dz = z - (a.z + abz * t);
      const r = reach + this.cBound[c];
      if (dx * dx + dy * dy + dz * dz < r * r) v += this.clusterValue(c);
    }
    return v;
  }

  /** Nearest floating piece to pos (the finder near the end). */
  nearest(pos: THREE.Vector3, maxDist: number): DebrisRef | null {
    let best: DebrisRef | null = null;
    let bestD2 = maxDist * maxDist;
    for (let c = 0; c < this.nClusters; c++) {
      if (this.cRemaining[c] === 0) continue;
      const dc = Math.hypot(this.cx[c] - pos.x, this.cy[c] - pos.y, this.cz[c] - pos.z) - this.cReach[c];
      if (dc > 0 && dc * dc >= bestD2) continue;
      for (let i = this.cStart[c], end = this.cEnd[c]; i < end; i++) {
        if (this.state[i] !== FLOAT) continue;
        const d2 = this.posInto(i, _p).distanceToSquared(pos);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
    }
    return best;
  }
}
