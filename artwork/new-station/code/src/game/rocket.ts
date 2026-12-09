import * as THREE from 'three';
import type { Input } from '../engine/input';
import { COL } from '../engine/lowpoly';
import { ITEMS, TUNING, emitterDirs, rocketHoldUsed, type ItemId, type Levels, type Stats } from './economy';
import { GOLD_MULT, type DebrisField, type DebrisRef } from './debris';
import { collideWorld } from './collide';
import { MAX_MAGNETS } from './magnets';
import { STATION } from './station';
import type { RocketSave } from './state';
import { buildRocket, type PodId, type RocketModel } from './rocketModel';

/** The rocket's slot in field.sinks (after the orbital magnets'). */
export const ROCKET_SINK = MAX_MAGNETS;
/** Press F this close to the rocket to climb in. */
export const BOARD_RANGE = 7;
/** The rocket sells its hold when it gets this close to the dock (it is bigger than you). */
export const ROCKET_DOCK_RADIUS = STATION.dockRadius + 3;

const PAD = 1.6;
const R = Math.PI / 2;
/** Order the emitter pods appear in, matching emitterDirs(). */
const POD_ORDER: PodId[] = ['nose', 'port', 'starboard', 'rear', 'top', 'bottom'];

const _f = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _back = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();

export interface RocketHooks {
  /** A piece is on its way into the rocket hold (already counted there). */
  onPull(type: ItemId, gold: boolean, at: THREE.Vector3): void;
  onFull(): void;
}

/**
 * The Salvage Rocket: you climb in (F) and fly it with a chase camera. Its tractor beams are always
 * on, pulling scrap into its own hold, which sells when it flies into the dock. Parked, it keeps
 * pulling in whatever drifts into its beams.
 */
export class Rocket {
  readonly pos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  thrusting = false;
  private model: RocketModel;
  private cones: THREE.Mesh[] = [];
  private sphere: THREE.Mesh;
  private budget = 0;
  private queryTimer = 0;
  private time = 0;
  private sink = new THREE.Vector3();
  /** Smoothed chase-camera offset, so the camera trails a little behind turns. */
  private camOffset = new THREE.Vector3();
  private flame = 0;

  constructor(
    private scene: THREE.Scene,
    private field: DebrisField,
    readonly data: RocketSave,
    private hooks: RocketHooks,
  ) {
    this.model = buildRocket();
    scene.add(this.model.group);
    this.pos.fromArray(data.pos);
    this.quat.fromArray(data.quat);
    field.sinks[ROCKET_SINK] = this.sink;

    // One translucent cone per emitter direction (apex at the rocket, opening along -z), plus a
    // faint sphere for the all-round level. Scaled to the beam reach each frame.
    const mat = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false });
    const geo = new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0).rotateX(R);
    for (let k = 0; k < POD_ORDER.length; k++) {
      const c = new THREE.Mesh(geo, mat);
      c.visible = false;
      this.model.group.add(c);
      this.cones.push(c);
    }
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), mat.clone());
    (this.sphere.material as THREE.MeshBasicMaterial).opacity = 0.03;
    this.sphere.visible = false;
    this.model.group.add(this.sphere);
    this.place();
  }

  /** Bolt on the parts for the rocket upgrades owned. */
  setLevels(levels: Levels) {
    this.model.setLevels(levels);
  }

  get boarded() {
    return this.data.boarded;
  }

  /** How full the hold is, with compacted pieces counted at their reduced room. */
  holdUsed(stats: Stats) {
    return rocketHoldUsed(this.data.cargo, stats.compactLevel);
  }

  hasRoom(stats: Stats) {
    return this.holdUsed(stats) < stats.rocketCap;
  }

  /** Climb in: the camera turns to face where the rocket points. */
  board(camera: THREE.PerspectiveCamera) {
    this.data.boarded = true;
    camera.quaternion.copy(this.quat);
    this.camOffset.set(0, 0, 0);
  }

  /** Climb out beside the rocket, keeping a little of its speed. */
  leave(camera: THREE.PerspectiveCamera, playerVel: THREE.Vector3) {
    this.data.boarded = false;
    camera.position.copy(this.pos).add(_p.set(2.6, 0.6, 0).applyQuaternion(this.quat));
    playerVel.copy(this.velocity).multiplyScalar(0.3);
    this.velocity.set(0, 0, 0);
    this.thrusting = false;
  }

  /** Fly (when boarded and `enabled`), pull scrap, and place the chase camera. */
  update(dt: number, input: Input, stats: Stats, camera: THREE.PerspectiveCamera, enabled: boolean) {
    this.time += dt;
    if (this.boarded) this.fly(dt, input, stats, camera, enabled);
    else {
      // Parked: coast to a stop.
      this.velocity.multiplyScalar(Math.exp(-2 * dt));
      this.pos.addScaledVector(this.velocity, dt);
      this.thrusting = false;
    }
    collideWorld(this.pos, this.velocity, PAD);
    this.sink.copy(this.pos);
    this.beam(dt, stats);
    this.place(stats, dt);
    if (this.boarded) this.placeCamera(dt, camera);
  }

  private fly(dt: number, input: Input, stats: Stats, camera: THREE.PerspectiveCamera, enabled: boolean) {
    // The mouse turns the camera (pointer lock); the rocket swings round to follow it.
    this.quat.slerp(camera.quaternion, 1 - Math.exp(-5 * dt));
    _dir.set(0, 0, 0);
    if (enabled) {
      if (input.isDown('KeyW')) _dir.z -= 1;
      if (input.isDown('KeyS')) _dir.z += 1;
      if (input.isDown('KeyD')) _dir.x += 1;
      if (input.isDown('KeyA')) _dir.x -= 1;
      if (input.isDown('Space')) _dir.y += 1;
      if (input.isDown('KeyC')) _dir.y -= 1;
    }
    this.thrusting = _dir.lengthSq() > 0;
    const boost = enabled && input.isDown('ShiftLeft') ? 1.6 : 1;
    if (this.thrusting) this.velocity.addScaledVector(_dir.normalize().applyQuaternion(this.quat), stats.rocketAccel * boost * dt);
    this.velocity.multiplyScalar(Math.exp(-(this.thrusting ? 0.5 : 1.2) * dt));
    const max = stats.rocketSpeed * boost;
    if (this.velocity.length() > max) this.velocity.setLength(max);
    this.pos.addScaledVector(this.velocity, dt);
  }

  /** Chase camera: behind and a little above, along the way you are looking. */
  private placeCamera(dt: number, camera: THREE.PerspectiveCamera) {
    _back.set(0, 0, 1).applyQuaternion(camera.quaternion);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _p.copy(_back).multiplyScalar(TUNING.rocketChase).addScaledVector(_up, TUNING.rocketChase * 0.22);
    if (this.camOffset.lengthSq() === 0) this.camOffset.copy(_p);
    else this.camOffset.lerp(_p, 1 - Math.exp(-10 * dt));
    camera.position.copy(this.pos).add(this.camOffset);
  }

  /** Always-on tractor beams: share a pull budget between the emitters, a few times a second. */
  private beam(dt: number, stats: Stats) {
    const dirs = emitterDirs(stats.emitterLevel);
    const nEmit = dirs === 'sphere' ? POD_ORDER.length : dirs.length;
    this.budget = Math.min(this.budget + stats.rocketRate * nEmit * dt, stats.rocketRate * nEmit * 0.5 + 1);
    this.queryTimer -= dt;
    if (this.queryTimer > 0) return;
    this.queryTimer = 0.1;
    let n = Math.floor(this.budget);
    if (n <= 0) return;
    if (!this.hasRoom(stats)) {
      if (this.boarded) this.hooks.onFull();
      return;
    }
    if (dirs === 'sphere') {
      for (const ref of this.field.inSphere(this.pos, stats.rocketRange, n)) if (!this.take(ref, stats)) break;
      return;
    }
    // Each emitter gets an even share, nose first.
    const share = Math.max(1, Math.ceil(n / dirs.length));
    for (const d of dirs) {
      if (n <= 0) break;
      _f.fromArray(d).applyQuaternion(this.quat);
      for (const ref of this.field.inCone(this.pos, _f, stats.rocketRange, stats.rocketHalfAngle, Math.min(share, n))) {
        if (!this.take(ref, stats)) return;
        n--;
      }
    }
  }

  private take(ref: DebrisRef, stats: Stats): boolean {
    if (!this.hasRoom(stats)) return false;
    const type = this.field.itemOf(ref);
    const gold = this.field.gold[ref] === 1;
    this.data.cargo[type]++;
    if (gold) this.data.cargoGold += ITEMS[type].value * (GOLD_MULT - 1);
    this.budget--;
    this.field.getPos(ref, _p);
    // Far pieces set off faster, so everything arrives within a couple of seconds.
    const dist = _p.distanceTo(this.pos);
    this.field.startPull(ref, Math.max(stats.rocketPullSpeed, dist / 1.5) * (0.85 + Math.random() * 0.3), ROCKET_SINK);
    this.hooks.onPull(type, gold, _p);
    return true;
  }

  /** Move the model, show the unlocked emitter pods and beam cones, and the engine flame. */
  private place(stats?: Stats, dt = 0) {
    const g = this.model.group;
    g.position.copy(this.pos);
    g.quaternion.copy(this.quat);
    this.flame += ((this.thrusting ? 1 : 0) - this.flame) * (1 - Math.exp(-12 * dt));
    this.model.tick(this.time);
    this.model.flame.visible = this.flame > 0.02;
    this.model.flame.scale.set(1, 1, 0.3 + this.flame * (0.8 + 0.2 * Math.sin(this.time * 40)));
    if (!stats) return;
    const dirs = emitterDirs(stats.emitterLevel);
    const sphere = dirs === 'sphere';
    const nDirs = sphere ? POD_ORDER.length : dirs.length;
    const full = !this.hasRoom(stats);
    const r = Math.tan(stats.rocketHalfAngle) * stats.rocketRange;
    POD_ORDER.forEach((id, k) => {
      this.model.pods[id].visible = k < nDirs;
      const c = this.cones[k];
      c.visible = !sphere && !full && k < nDirs;
      if (!c.visible) return;
      _f.fromArray((dirs as [number, number, number][])[k]);
      c.quaternion.copy(_q.setFromUnitVectors(_dir.set(0, 0, -1), _f));
      c.scale.set(r, r, stats.rocketRange);
    });
    this.model.pods.ring.visible = sphere;
    this.sphere.visible = sphere && !full;
    this.sphere.scale.setScalar(stats.rocketRange);
  }

  /** Write position and rotation back into the save data. */
  store() {
    this.pos.toArray(this.data.pos);
    this.quat.toArray(this.data.quat);
  }

  /** Empty the hold (after selling it). */
  emptyHold() {
    for (const id of Object.keys(this.data.cargo) as ItemId[]) this.data.cargo[id] = 0;
    this.data.cargoGold = 0;
  }

  dispose() {
    this.scene.remove(this.model.group);
  }
}

/** Save data for a freshly built rocket, sitting on the landing pad with its nose pointing away from the station. */
export function newRocketSave(cargo: RocketSave['cargo']): RocketSave {
  return {
    pos: STATION.rocketPark.toArray() as [number, number, number],
    quat: [0, 0, 0, 1], // nose along -z, out from the back of the station
    cargo,
    cargoGold: 0,
    boarded: false,
  };
}
