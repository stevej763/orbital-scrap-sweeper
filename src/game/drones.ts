import * as THREE from 'three';
import { COL, partsMesh } from '../engine/lowpoly';
import { ball, box, cylY, cylZ, rod } from '../engine/shapes';
import { ITEMS, MAX_DEPOTS, MAX_DRONES, MAX_ROCKETS, cargoCount, emptyCargo, type Cargo, type DroneStats, type ItemId } from './economy';
import { FLOAT, GOLD_MULT, type DebrisField } from './debris';
import { MAX_MAGNETS } from './magnets';
import { STATION, signTexture } from './station';
import { HOPPER_MOUTH, droneHopper } from './stationParts';
import type { DroneSave, GameState } from './state';
import { PLANET } from './world';

/** Drone k's slot in field.sinks (after the orbital magnets' and the rockets'). */
export const droneSink = (k: number) => MAX_MAGNETS + MAX_ROCKETS + k;
/** A drone hunts within this far of its home drop-off before looking anywhere at all (m). */
export const LEASH = 350;
/** A drone grabs a piece this close (m). */
const GRAB_RANGE = 1.5;
/** At most this many drones look for somewhere new each frame, so a big swarm stays cheap. */
const PICKS_PER_FRAME = 4;
/** How often a drone's magnet pulls (s). */
const MAGNET_EVERY = 0.25;
/** How often a drone with a magnet refreshes its list of nearby piles (s): the magnet only looks in those. */
const NEAR_EVERY = 1.5;
/** Pieces a drone's magnet measures each pull, at most. */
const MAGNET_SCAN = 300;
/** Depots are scaled up from the station's hopper so they read from a distance. */
const DEPOT_SCALE = 1.8;

const AXIS = PLANET.center;
/** The station's distance from the planet's axis, and its angle round it: depots share its orbit. */
const RING_R = Math.hypot(-AXIS.x, -AXIS.z);
const STATION_ANGLE = Math.atan2(-AXIS.z, -AXIS.x);

/** Where depot k (1 to MAX_DEPOTS) sits: evenly round the station's ring, so it stays put in the station's frame. */
export function depotPos(k: number, out = new THREE.Vector3()): THREE.Vector3 {
  const a = STATION_ANGLE + (k * Math.PI * 2) / (MAX_DEPOTS + 1);
  return out.set(AXIS.x + Math.cos(a) * RING_R, 0, AXIS.z + Math.sin(a) * RING_R);
}

/** Drop-off k's mouth, where drones tip their loads: 0 is the station's, then the depots. */
export function dropPoint(k: number, out = new THREE.Vector3()): THREE.Vector3 {
  if (k === 0) return out.copy(STATION.droneDrop).setY(STATION.droneDrop.y + HOPPER_MOUTH);
  return depotPos(k, out).setY(HOPPER_MOUTH * DEPOT_SCALE);
}

type Mode = 'idle' | 'hunting' | 'returning';

interface Drone {
  data: DroneSave;
  index: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  mode: Mode;
  /** Cluster it is working, or -1. */
  cluster: number;
  /** Piece it is heading for, or -1. */
  piece: number;
  grabT: number;
  magnetT: number;
  /** Seconds before it may look for somewhere new again. */
  pickT: number;
  /** Which drop-off it works round. */
  home: number;
  /** Turning, for the idle bob. */
  phase: number;
  /** Which way it faces (its eye looks along +z). */
  quat: THREE.Quaternion;
  /** Piles near enough for its magnet to reach before the list is next refreshed. */
  near: number[];
  nearT: number;
}

export interface DroneHooks {
  /** A piece is on its way into a drone (already in its hold). */
  onPull(type: ItemId, gold: boolean, n: number): void;
  /** A drone tipped its load into a drop-off: sell it. `units`: pieces (Stardust counts one each). */
  onDeliver(cargo: Cargo, cargoGold: number, units: number, at: THREE.Vector3): void;
}

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const FORWARD = new THREE.Vector3(0, 0, 1);

/**
 * Sweeper Drones: a swarm of little drones (one per level of `drones`) that hunt down stray scrap
 * and small leftover piles, the ones rockets and magnets pass over. Each carries a small hold home
 * to the nearest drop-off (the station's hopper, or a Drone Depot round the ring), where it is sold.
 * They don't work while you are away.
 */
export class Drones {
  readonly drones: Drone[] = [];
  /** A solar storm: the drones hold position. */
  hold = false;
  private mesh: THREE.InstancedMesh;
  private depots: THREE.Group[] = [];
  private depotLights: THREE.Mesh[] = [];
  private lightOn = new THREE.MeshBasicMaterial({ color: COL.yellow });
  private lightOff = new THREE.MeshBasicMaterial({ color: COL.trim });
  private claims = new Map<number, number>();
  private drops: THREE.Vector3[] = [dropPoint(0)];
  private time = 0;
  private nextPick = 0;

  constructor(
    private scene: THREE.Scene,
    private field: DebrisField,
    private state: GameState,
    private hooks: DroneHooks,
  ) {
    // Matches artwork/gear/drone.png: white ball, dark eye with a yellow centre (facing +z), orange side pads, antenna.
    const model = partsMesh([
      ball(0.36, COL.hull, [0, 0, 0], 1),
      cylZ(0.24, 0.24, 0.12, COL.dark, [0, 0, 0.32], 10),
      cylZ(0.12, 0.12, 0.08, COL.yellow, [0, 0, 0.39], 8),
      rod([0.3, 0.05, 0], [0.62, 0.12, 0], 0.04, COL.dark, 4),
      rod([-0.3, 0.05, 0], [-0.62, 0.12, 0], 0.04, COL.dark, 4),
      cylY(0.24, 0.24, 0.07, COL.trim, [0.78, 0.14, 0], 8),
      cylY(0.24, 0.24, 0.07, COL.trim, [-0.78, 0.14, 0], 8),
      rod([0, 0.3, 0], [0, 0.62, 0], 0.025, COL.dark, 4),
      ball(0.07, COL.trim, [0, 0.66, 0], 0),
      box(0.06, 0.26, 0.06, COL.metal, [0.14, -0.4, 0], [0, 0, 0.2]),
      box(0.06, 0.26, 0.06, COL.metal, [-0.14, -0.4, 0], [0, 0, -0.2]),
    ]);
    this.mesh = new THREE.InstancedMesh(model.geometry, model.material, MAX_DRONES);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.sync();
  }

  /** Build any drones and depots bought but not built yet. */
  sync() {
    const levels = this.state.levels;
    while (this.depots.length < Math.min(levels.droneDepot, MAX_DEPOTS)) this.buildDepot(this.depots.length + 1);
    this.drops.length = 1 + this.depots.length;
    while (this.drones.length < Math.min(levels.drones, MAX_DRONES)) {
      const k = this.drones.length;
      const data: DroneSave = this.state.drones[k] ?? {
        pos: dropPoint(0, _p).add(_d.set((Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2)).toArray() as [number, number, number],
        cargo: emptyCargo(),
        cargoGold: 0,
      };
      this.state.drones[k] = data;
      const d: Drone = {
        data,
        index: k,
        pos: new THREE.Vector3(...data.pos),
        vel: new THREE.Vector3(),
        mode: cargoCount(data.cargo) > 0 ? 'returning' : 'idle',
        cluster: -1,
        piece: -1,
        grabT: 0,
        magnetT: Math.random() * MAGNET_EVERY,
        pickT: Math.random(),
        home: 0,
        phase: Math.random() * 6,
        quat: new THREE.Quaternion(),
        near: [],
        nearT: Math.random() * NEAR_EVERY,
      };
      this.drones.push(d);
      this.field.sinks[droneSink(k)] = d.pos;
    }
    this.state.drones.length = this.drones.length;
    // Spread the swarm round the drop-offs.
    for (const d of this.drones) d.home = d.index % this.drops.length;
    this.mesh.count = this.drones.length;
  }

  private buildDepot(k: number) {
    const g = new THREE.Group();
    g.add(
      partsMesh([
        ...droneHopper(),
        // A solar wing either side and a mast with a beacon light.
        box(2.6, 0.06, 1.0, COL.solar, [-2.2, -0.55, 0]),
        box(2.6, 0.06, 1.0, COL.solar, [2.2, -0.55, 0]),
        box(0.08, 0.08, 1.04, COL.trim, [-2.2, -0.5, 0]),
        box(0.08, 0.08, 1.04, COL.trim, [2.2, -0.5, 0]),
        rod([-0.65, -0.55, 0], [-3.5, -0.55, 0], 0.05, COL.metal, 4),
        rod([0.65, -0.55, 0], [3.5, -0.55, 0], 0.05, COL.metal, 4),
        rod([0.55, -0.2, -0.55], [0.55, 2.0, -0.55], 0.05, COL.metal, 5),
      ]),
    );
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 5), this.lightOff);
    light.position.set(0.55, 2.1, -0.55);
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`Depot ${k}`, COL.yellow, COL.ink) }));
    sign.scale.set(2.2, 0.96, 1);
    sign.position.set(0, HOPPER_MOUTH + 1.4, 0);
    g.add(light, sign);
    g.scale.setScalar(DEPOT_SCALE);
    depotPos(k, g.position);
    // Face the planet's axis so every depot looks alike.
    g.rotation.y = Math.atan2(AXIS.x - g.position.x, AXIS.z - g.position.z);
    this.scene.add(g);
    this.depots.push(g);
    this.depotLights.push(light);
    this.drops.push(dropPoint(k));
  }

  /** Where each depot is, for the HUD. */
  depotPositions(): THREE.Vector3[] {
    return this.depots.map((g) => g.position);
  }

  /** Pieces in every drone's hold. */
  held(): number {
    let n = 0;
    for (const d of this.drones) n += cargoCount(d.data.cargo);
    return n;
  }

  update(dt: number, s: DroneStats) {
    this.time += dt;
    const on = Math.sin(this.time * 3) > 0;
    for (const l of this.depotLights) l.material = on ? this.lightOn : this.lightOff;
    let picks = PICKS_PER_FRAME;
    const n = this.drones.length;
    // Take turns at looking for somewhere to go, starting where the last frame's picks left off.
    const start = this.nextPick;
    for (let j = 0; j < n; j++) {
      const d = this.drones[(start + j) % n];
      if (this.hold) {
        d.vel.multiplyScalar(Math.exp(-2 * dt));
        d.pos.addScaledVector(d.vel, dt);
        continue;
      }
      d.grabT -= dt;
      d.pickT -= dt;
      const used = cargoCount(d.data.cargo);
      const room = s.hold - used;
      if (d.mode === 'idle' && d.pickT <= 0 && picks > 0) {
        picks--;
        this.nextPick = (d.index + 1) % n;
        this.pick(d, s, used);
      }
      if (d.mode === 'hunting') this.hunt(d, s, room, dt);
      else if (d.mode === 'returning') this.goHome(d, s, dt);
      else this.loiter(d, s, dt);
      if (d.mode !== 'returning' && s.magnetRadius > 0) this.magnet(d, s, s.hold - cargoCount(d.data.cargo), dt);
    }
    this.draw();
  }

  /** Somewhere new to work: a pile no other drone has covered, or home if the field has nothing for it. */
  private pick(d: Drone, s: DroneStats, used: number) {
    this.claims.clear();
    for (const o of this.drones) if (o !== d && o.mode === 'hunting' && o.cluster >= 0) this.claims.set(o.cluster, (this.claims.get(o.cluster) ?? 0) + 1);
    const c = this.field.pickStraggler(d.pos, this.drops[d.home], LEASH, this.claims, s.hold);
    if (c < 0) {
      d.pickT = 3;
      if (used > 0) d.mode = 'returning';
      return;
    }
    d.cluster = c;
    d.piece = -1;
    d.mode = 'hunting';
  }

  private hunt(d: Drone, s: DroneStats, room: number, dt: number) {
    const f = this.field;
    if (room <= 0) {
      d.mode = 'returning';
      return;
    }
    // The piece it was after is gone (or was never chosen): the next nearest in the same pile.
    if (d.piece < 0 || f.state[d.piece] !== FLOAT) {
      d.piece = f.nearestInCluster(d.cluster, d.pos);
      if (d.piece < 0) {
        // Pile empty: carry on hunting from here, or go home with what it has once nothing is left.
        d.cluster = -1;
        d.mode = 'idle';
        d.pickT = 0;
        return;
      }
    }
    f.getPos(d.piece, _p);
    const dist = this.steer(d, _p, s.speed, dt, 0.6);
    if (dist > GRAB_RANGE || d.grabT > 0) return;
    d.grabT = s.grabEvery;
    this.take(d, d.piece, Math.min(s.take, room), s.speed);
  }

  /** Take up to `max` from a piece into drone d's hold. */
  private take(d: Drone, ref: number, max: number, speed: number): number {
    const f = this.field;
    const type = f.itemOf(ref);
    const gold = f.gold[ref] === 1;
    const n = f.collect(ref, max, Math.max(6, speed * 1.5), droneSink(d.index));
    if (n <= 0) return 0;
    d.data.cargo[type] += n;
    if (gold) d.data.cargoGold += ITEMS[type].value * n * (GOLD_MULT - 1);
    this.hooks.onPull(type, gold, n);
    return n;
  }

  /** Drone Magnet: stray pieces round the drone fly into its hold as it goes. */
  private magnet(d: Drone, s: DroneStats, room: number, dt: number) {
    d.magnetT -= dt;
    d.nearT -= dt;
    if (d.magnetT > 0 || room <= 0) return;
    d.magnetT = MAGNET_EVERY;
    // Only the piles it can reach before the next refresh, rather than the whole field every pull.
    if (d.nearT <= 0) {
      d.nearT = NEAR_EVERY;
      this.field.clustersWithin(d.pos, s.magnetRadius + s.speed * NEAR_EVERY, d.near);
    }
    // Stardust Clusters give up to a grab's worth each pull.
    for (const ref of this.field.inSphereOf(d.near, d.pos, s.magnetRadius, room, MAGNET_SCAN)) {
      if (room <= 0) break;
      room -= this.take(d, ref, Math.min(s.take, room), s.speed);
    }
    if (room <= 0 && d.mode === 'hunting') d.mode = 'returning';
  }

  private goHome(d: Drone, s: DroneStats, dt: number) {
    const k = this.nearestDrop(d.pos);
    const at = this.drops[k];
    const dist = this.steer(d, at, s.speed, dt, 0.3);
    if (dist > 0.6) return;
    const units = cargoCount(d.data.cargo);
    if (units > 0) this.hooks.onDeliver(d.data.cargo, d.data.cargoGold, units, at);
    d.data.cargo = emptyCargo();
    d.data.cargoGold = 0;
    d.mode = 'idle';
    d.pickT = 0.5;
    d.cluster = -1;
    d.piece = -1;
    // Bounce back up out of the hopper.
    d.vel.set(0, s.speed * 0.4, 0);
  }

  /** Nothing to do: hover round its home drop-off. */
  private loiter(d: Drone, s: DroneStats, dt: number) {
    d.phase += dt * 0.6;
    const home = this.drops[d.home];
    _d.set(Math.cos(d.phase + d.index) * 3, 2 + Math.sin(d.phase * 1.3 + d.index) * 0.8, Math.sin(d.phase + d.index) * 3);
    this.steer(d, _p.copy(home).add(_d), s.speed * 0.5, dt, 1);
  }

  private nearestDrop(p: THREE.Vector3): number {
    let best = 0;
    let bestD = Infinity;
    this.drops.forEach((q, k) => {
      const dd = q.distanceToSquared(p);
      if (dd < bestD) {
        bestD = dd;
        best = k;
      }
    });
    return best;
  }

  /** Fly towards `to` at up to `speed`, easing in over the last stretch. Returns the distance left. */
  private steer(d: Drone, to: THREE.Vector3, speed: number, dt: number, stopAt: number): number {
    _d.subVectors(to, d.pos);
    const dist = _d.length();
    const want = Math.min(speed, Math.max(0, dist - stopAt) * 1.5);
    if (dist > 1e-4) _d.multiplyScalar(want / dist);
    else _d.set(0, 0, 0);
    d.vel.lerp(_d, 1 - Math.exp(-4 * dt));
    d.pos.addScaledVector(d.vel, dt);
    return d.pos.distanceTo(to);
  }

  private draw() {
    for (const d of this.drones) {
      const v = d.vel.length();
      // The eye looks the way it is going; idle drones keep their last heading.
      if (v > 0.2) d.quat.slerp(_q.setFromUnitVectors(FORWARD, _p.copy(d.vel).divideScalar(v)), 0.2);
      _m.compose(_p.copy(d.pos).setY(d.pos.y + Math.sin(this.time * 2 + d.index) * 0.05), d.quat, _s);
      this.mesh.setMatrixAt(d.index, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Write positions back into the save data. */
  store() {
    for (const d of this.drones) d.data.pos = d.pos.toArray() as [number, number, number];
  }
}
