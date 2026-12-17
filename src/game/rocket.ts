import * as THREE from 'three';
import { SHIELD, insideShield } from './world';
import type { Input } from '../engine/input';
import { COL } from '../engine/lowpoly';
import {
  COMPACTED,
  ITEMS,
  TUNING,
  compactRoom,
  computeRocketStats,
  emitterDirs,
  emitterPull,
  emptyLevels,
  fuelToReturn,
  rocketHoldUsed,
  withRocketLevels,
  type Cargo,
  type ItemId,
  type RocketStats,
} from './economy';
import { GOLD_MULT, type DebrisField, type DebrisRef } from './debris';
import { collideWorld } from './collide';
import { MAX_MAGNETS } from './magnets';
import { berthPos, signTexture } from './station';
import type { RocketSave } from './state';
import { buildRocket, type PodId, type RocketModel } from './rocketModel';

/** Rocket k's slot in field.sinks (after the orbital magnets'). */
export const rocketSink = (k: number) => MAX_MAGNETS + k;
/** Press F this close to a rocket to climb in. */
export const BOARD_RANGE = 7;
/** Press F this close to your rocket's berth, while flying, to land on it. */
export const LAND_RANGE = 14;
/** Below this share of a full tank, flying by hand gets a warning. */
export const LOW_FUEL = 0.25;
/** With an empty tank, reserve thrusters give this share of top speed. */
const RESERVE = 0.25;
const LEVEL = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

const PAD = 1.6;
const THRUST_KEYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyC'];
const R = Math.PI / 2;
/** Order the emitter pods appear in, matching emitterDirs(). */
const POD_ORDER: PodId[] = ['nose', 'port', 'starboard', 'rear', 'top', 'bottom'];
/** How often a collecting rocket checks whether its pile is still worth staying for (s). */
const WATCH = 3;
/**
 * A sweeping rocket (Nav Computer 4) only flies through a pile if it can go at least this fast
 * (m/s) and still empty it on the way past; slower than that, it stops and works the pile.
 */
const SWEEP_MIN = 4;

const _f = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _back = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
const _g = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export interface RocketHooks {
  /** A piece is on its way into this rocket's hold (already counted there). n: how many (more than 1 from a Stardust Cluster). */
  onPull(rocket: Rocket, type: ItemId, gold: boolean, at: THREE.Vector3, n: number): void;
  /** The hold is full while you fly it. */
  onFull(rocket: Rocket): void;
  /** Fuel ran low (or out) while you fly it. */
  onLowFuel(rocket: Rocket, empty: boolean): void;
  /** Touched down on its berth: sell the hold. */
  onLanded(rocket: Rocket): void;
  /** Somewhere for the autopilot to work: a cluster index, or -1 if there is nowhere. */
  pickTarget(rocket: Rocket): number;
}

/** What the fleet board shows for each autopilot state. */
export const MODE_NAMES = {
  docked: 'On its berth',
  outbound: 'Flying out',
  collecting: 'Collecting',
  sweeping: 'Sweeping',
  returning: 'Heading home',
  landing: 'Landing',
} as const;

/**
 * A Salvage Rocket. It flies itself: out to a pile of scrap, its tractor beams always on, then home
 * to its own berth when the hold is full or the fuel is down to what it needs to get back. Landing
 * sells the hold and refuels it, and after a short turnaround it goes out again. You can climb into
 * any rocket (F) and fly it yourself with a chase camera; when you climb out, its autopilot takes over.
 */
export class Rocket {
  readonly pos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  thrusting = false;
  stats: RocketStats;
  /** The cluster the autopilot is working, or -1. */
  target = -1;
  /** Piles it gave up on (nothing it could pull), and until when (its own clock): not picked again till then. */
  readonly spurned = new Map<number, number>();
  private model: RocketModel;
  private plate: THREE.Sprite;
  private cones: THREE.Mesh[] = [];
  private sphere: THREE.Mesh;
  private budget = 0;
  private queryTimer = 0;
  time = 0;
  private sink = new THREE.Vector3();
  /** Smoothed chase-camera offset, so the camera trails a little behind turns. */
  private camOffset = new THREE.Vector3();
  private flame = 0;
  /** Gliding down onto the berth. */
  private landingNow = false;
  /** Seconds left on the berth before the next trip. */
  private turnaround = 0;
  /** Pieces pulled since the last check on the pile, and time to that check. */
  private pulled = 0;
  private watch = WATCH;
  /** Climbing clear of the pad after take-off. */
  private climbing = false;
  private warnedFuel = false;

  constructor(
    private scene: THREE.Scene,
    private field: DebrisField,
    readonly data: RocketSave,
    /** Its berth and its number (from 0). */
    readonly index: number,
    private hooks: RocketHooks,
  ) {
    this.stats = computeRocketStats(data.levels);
    this.model = buildRocket();
    scene.add(this.model.group);
    this.pos.fromArray(data.pos);
    this.quat.fromArray(data.quat);
    if (!(data.fuel >= 0)) data.fuel = this.stats.fuelCap;
    data.fuel = Math.min(data.fuel, this.stats.fuelCap);
    if (data.landed) this.settle();
    field.sinks[rocketSink(index)] = this.sink;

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

    // Its number on a road-sign plate, floating over it.
    this.plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(String(index + 1), COL.yellow, COL.ink) }));
    this.plate.scale.set(1.3, 0.57, 1);
    scene.add(this.plate);
    this.setLevels();
    this.place();
  }

  /** Its name on signs and the board. */
  get name() {
    return `Rocket ${this.index + 1}`;
  }

  get home() {
    return berthPos(this.index);
  }

  /** Recompute its numbers and bolt on parts after one of its upgrades is bought. */
  setLevels() {
    this.stats = computeRocketStats(this.data.levels);
    this.model.setLevels(withRocketLevels(emptyLevels(), this.data.levels));
  }

  get boarded() {
    return this.data.boarded;
  }

  /** Sitting on its berth. */
  get landed() {
    return !!this.data.landed;
  }

  get landing() {
    return this.landingNow;
  }

  get fuelShare() {
    return this.stats.fuelCap > 0 ? this.data.fuel / this.stats.fuelCap : 0;
  }

  /** Flying, and close enough to its berth to land. */
  canLand() {
    return this.boarded && !this.landed && !this.landingNow && this.pos.distanceTo(this.home) < LAND_RANGE;
  }

  /** Start gliding down onto the berth. */
  land() {
    if (this.landed || this.landingNow) return;
    this.landingNow = true;
    this.data.mode = 'landing';
    this.velocity.set(0, 0, 0);
  }

  /** Put the rocket somewhere else (a teleport), flying. */
  moveTo(p: THREE.Vector3) {
    this.pos.copy(p);
    this.velocity.set(0, 0, 0);
    this.landingNow = false;
    this.data.landed = false;
  }

  /** Exactly on the berth, nose out. */
  private settle() {
    this.pos.copy(this.home);
    this.quat.identity();
    this.velocity.set(0, 0, 0);
  }

  /** How full the hold is, with compacted pieces counted at their reduced room. */
  holdUsed() {
    return rocketHoldUsed(this.data.cargo, this.stats.compactLevel);
  }

  hasRoom() {
    return this.holdUsed() < this.stats.cap;
  }

  /** Climb in: the camera turns to face where the rocket points. The autopilot lets go. */
  board(camera: THREE.PerspectiveCamera) {
    this.data.boarded = true;
    this.target = -1;
    this.climbing = false;
    this.warnedFuel = false;
    camera.quaternion.copy(this.quat);
    this.camOffset.set(0, 0, 0);
  }

  /** Climb out beside the rocket, keeping a little of its speed. The autopilot takes over. */
  leave(camera: THREE.PerspectiveCamera, playerVel: THREE.Vector3) {
    this.data.boarded = false;
    camera.position.copy(this.pos).add(_p.set(2.6, 0.6, 0).applyQuaternion(this.quat));
    playerVel.copy(this.velocity).multiplyScalar(0.3);
    this.velocity.set(0, 0, 0);
    this.thrusting = false;
    if (this.landed) {
      this.data.mode = 'docked';
      this.turnaround = TUNING.rocketTurnaround * 2;
    } else if (!this.landingNow) this.data.mode = 'outbound';
  }

  /**
   * Fly it (when boarded and `enabled`) or let the autopilot fly it, pull scrap, and place the
   * chase camera. `hold`: a solar storm; the autopilot stays put.
   */
  update(dt: number, input: Input, camera: THREE.PerspectiveCamera, enabled: boolean, hold: boolean) {
    this.time += dt;
    if (this.landingNow) this.glideDown(dt);
    else if (this.landed) {
      this.thrusting = false;
      this.data.fuel = this.stats.fuelCap;
      if (this.boarded) {
        // Any thrust key takes off again.
        if (enabled && THRUST_KEYS.some((k) => input.isDown(k))) this.takeOff(2);
      } else if (!hold) this.waitOnBerth(dt);
    } else if (this.boarded) this.fly(dt, input, camera, enabled);
    else this.autopilot(dt, hold);
    if (!this.landingNow && !this.landed) {
      collideWorld(this.pos, this.velocity, PAD);
      const burn = (this.thrusting ? 1 : TUNING.rocketIdleBurn) * dt;
      this.data.fuel = Math.max(0, this.data.fuel - burn);
      if (this.boarded) this.fuelWarning();
    }
    this.sink.copy(this.pos);
    this.beam(dt);
    this.place(dt);
    if (this.boarded) this.placeCamera(dt, camera);
  }

  private fuelWarning() {
    const share = this.fuelShare;
    if (share > LOW_FUEL + 0.02) this.warnedFuel = false;
    else if (!this.warnedFuel || share === 0) {
      this.warnedFuel = true;
      this.hooks.onLowFuel(this, share === 0);
    }
  }

  private takeOff(up: number) {
    this.data.landed = false;
    this.velocity.set(0, up, 0);
    this.climbing = true;
    this.data.mode = 'outbound';
  }

  /** On the berth: refuelled, waiting out the turnaround, then off to the next pile. */
  private waitOnBerth(dt: number) {
    this.data.mode = 'docked';
    this.turnaround -= dt;
    if (this.turnaround > 0) return;
    this.target = this.hooks.pickTarget(this);
    if (this.target < 0) {
      this.turnaround = 5; // nowhere to go: look again in a bit
      return;
    }
    this.takeOff(4);
    this.watch = WATCH;
    this.pulled = 0;
  }

  /** Ease onto the berth and turn nose-out, then touch down. Slows near the end but never crawls. */
  private glideDown(dt: number) {
    const k = 1 - Math.exp(-2.5 * dt);
    const home = this.home;
    _p.subVectors(home, this.pos);
    const d = _p.length();
    const step = Math.max(d * k, 1.5 * dt);
    if (step >= d) this.pos.copy(home);
    else this.pos.addScaledVector(_p, step / d);
    this.quat.rotateTowards(LEVEL, Math.max(this.quat.angleTo(LEVEL) * k, 0.8 * dt));
    this.thrusting = true;
    if (this.pos.equals(home) && this.quat.angleTo(LEVEL) < 1e-3) {
      this.settle();
      this.landingNow = false;
      this.data.landed = true;
      this.data.mode = 'docked';
      this.data.fuel = this.stats.fuelCap;
      this.thrusting = false;
      this.turnaround = TUNING.rocketTurnaround;
      this.hooks.onLanded(this);
    }
  }

  private fly(dt: number, input: Input, camera: THREE.PerspectiveCamera, enabled: boolean) {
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
    // An empty tank leaves only the reserve thrusters: enough to limp home.
    const reserve = this.data.fuel > 0 ? 1 : RESERVE;
    const boost = enabled && input.isDown('ShiftLeft') && reserve === 1 ? 1.6 : 1;
    if (this.thrusting) this.velocity.addScaledVector(_dir.normalize().applyQuaternion(this.quat), this.stats.accel * boost * reserve * dt);
    this.velocity.multiplyScalar(Math.exp(-(this.thrusting ? 0.5 : 1.2) * dt));
    const max = this.stats.speed * boost * reserve;
    if (this.velocity.length() > max) this.velocity.setLength(max);
    this.pos.addScaledVector(this.velocity, dt);
  }

  // ---------- autopilot ----------

  private autopilot(dt: number, hold: boolean) {
    if (hold) {
      // Solar storm: hold position.
      this.velocity.multiplyScalar(Math.exp(-2 * dt));
      this.pos.addScaledVector(this.velocity, dt);
      this.thrusting = false;
      return;
    }
    const s = this.stats;
    const home = this.home;
    const toHome = this.pos.distanceTo(home);
    const empty = this.data.fuel <= 0;
    if (this.data.mode !== 'returning' && (!this.hasRoom() || this.data.fuel <= fuelToReturn(toHome, s.speed))) {
      this.data.mode = 'returning';
      this.target = -1;
    }
    const speed = s.speed * (empty ? RESERVE : 1);

    if (this.climbing) {
      // Straight up off the berth first, clear of the pad and its neighbours.
      _g.copy(home).y += 7;
      this.steer(dt, _g, speed * 0.6, false);
      if (this.pos.y > home.y + 5.5) this.climbing = false;
      return;
    }

    if (this.data.mode === 'returning') {
      // Come in from above and outside the pad, then glide down onto the berth.
      _w.set(home.x, 0, home.z).normalize();
      _g.copy(home).addScaledVector(_w, 6).y += 8;
      if (this.pos.distanceTo(_g) < 3 || toHome < 9) {
        this.land();
        return;
      }
      // Coming from the far side of the station: first round to a point out beyond the pad.
      if (this.passesStation(_g)) _g.copy(_w).multiplyScalar(SHIELD.radius + 10).y = home.y + 10;
      this.steer(dt, _g, speed, true);
      return;
    }

    // Out to work: keep a pile to head for.
    if (this.target < 0 || this.field.clusterLeft(this.target) === 0) {
      this.target = this.hooks.pickTarget(this);
      this.data.mode = 'outbound';
      this.watch = WATCH;
      this.pulled = 0;
      if (this.target < 0) {
        this.data.mode = 'returning';
        return;
      }
    }
    this.field.clusterPos(this.target, _g);
    const d = this.pos.distanceTo(_g);
    if (s.navLevel >= 4 && this.data.mode !== 'collecting') {
      this.sweep(dt, _g, d, speed);
      return;
    }
    if (this.data.mode === 'outbound') {
      this.steer(dt, _g, speed, true);
      if (d < Math.max(5, s.range * 0.4)) {
        this.data.mode = 'collecting';
        this.watch = WATCH;
        this.pulled = 0;
      }
      return;
    }

    // Collecting: hang about in the pile, drifting with it, and turn slowly so every emitter sweeps.
    this.steer(dt, _g, Math.min(speed, 2.5), false);
    if (s.emitterLevel > 0 && s.emitterLevel < 4) {
      _q.setFromAxisAngle(UP, 0.35 * dt);
      this.quat.premultiply(_q);
    } else this.face(dt, _f.subVectors(_g, this.pos), 2);
    // A sweeper stops only while the pile is too much to take in passing: once it isn't, sweep on.
    if (s.navLevel >= 4 && this.passSpeed(speed) >= SWEEP_MIN * 2) {
      this.plotOn();
      return;
    }
    this.watch -= dt;
    if (this.watch <= 0) {
      // Barely pulling anything any more: the pile is spent, or out of reach. Find another.
      const enough = s.rate * WATCH * 0.15;
      if (this.pulled < enough) {
        this.spurned.set(this.target, this.time + 90);
        this.target = -1;
        this.data.mode = 'outbound';
      }
      this.watch = WATCH;
      this.pulled = 0;
    }
  }

  /**
   * Nav Computer 4: fly through the pile rather than stopping in it, easing off only as much as
   * the beams need to empty it on the way past, and plot on to the next one from the middle of it,
   * leaving the beams to take what is left as it goes. A pile too big (or beams too weak) to take
   * in passing gets the usual stop.
   */
  private sweep(dt: number, goal: THREE.Vector3, d: number, speed: number) {
    const s = this.stats;
    const pass = this.passSpeed(speed);
    if (pass < SWEEP_MIN) {
      this.data.mode = 'outbound';
      this.steer(dt, goal, speed, true);
      if (d < Math.max(5, s.range * 0.4)) {
        this.data.mode = 'collecting';
        this.watch = WATCH;
        this.pulled = 0;
      }
      return;
    }
    this.data.mode = d < s.range * 2 ? 'sweeping' : 'outbound';
    // Brake only enough to be down to the pass speed as the pile comes into reach.
    const out = Math.max(0, d - s.range);
    const want = Math.min(speed, Math.sqrt(pass * pass + 2 * s.accel * 0.5 * out));
    this.steer(dt, goal, want, true, false);
    // Through the middle, or past it: on to the next.
    const through = d < Math.max(3, this.field.clusterBound(this.target) * 0.6);
    const past = d < s.range * 0.5 && _p.subVectors(goal, this.pos).dot(this.velocity) < 0;
    if (through || past) this.plotOn();
  }

  /**
   * How fast it could fly through its pile and still empty it on the way past: the pile is in
   * reach for about twice the beam reach, and the beams only cover part of the space round it
   * until they pull from all round. Capped at `max`.
   */
  private passSpeed(max: number): number {
    const s = this.stats;
    const dirs = emitterDirs(s.emitterLevel);
    const cover = dirs === 'sphere' ? 1 : (dirs.length / 6) * 0.7;
    const pull = s.rate * emitterPull(s.emitterLevel) * cover;
    const load = Math.max(1, Math.min(this.field.clusterLeft(this.target), s.cap - this.holdUsed()));
    return Math.min(max, (2 * s.range * pull) / load);
  }

  /** Leave this pile to the beams and pick the next from here, the way it is going. */
  private plotOn() {
    // Not straight back to it if there's some left: carry on, and come round later if it's worth it.
    if (this.field.clusterLeft(this.target) > 0) this.spurned.set(this.target, this.time + 8);
    this.target = this.hooks.pickTarget(this);
    this.watch = WATCH;
    this.pulled = 0;
    this.data.mode = this.target < 0 ? 'returning' : 'sweeping';
  }

  /**
   * Accelerate towards `goal` (slowing to arrive, unless `arrive` is off: then it flies on through
   * at `speed`), going round the station's shield rather than through it, and turn the nose along
   * the way when `face` is set.
   */
  private steer(dt: number, goal: THREE.Vector3, speed: number, face: boolean, arrive = true) {
    const aim = this.avoidStation(goal);
    _dir.subVectors(aim, this.pos);
    const d = _dir.length();
    const want = arrive ? Math.min(speed, d * 0.7) : speed;
    if (d > 1e-3) _dir.multiplyScalar(want / d);
    else _dir.set(0, 0, 0);
    _p.subVectors(_dir, this.velocity);
    const dv = _p.length();
    const maxDv = this.stats.accel * dt;
    if (dv > maxDv) _p.multiplyScalar(maxDv / dv);
    this.velocity.add(_p);
    this.pos.addScaledVector(this.velocity, dt);
    this.thrusting = want > 1 || dv > 0.5;
    if (face && this.velocity.lengthSq() > 1) this.face(dt, this.velocity, 3);
  }

  /** Turn the nose (-z) towards a direction. */
  private face(dt: number, dir: THREE.Vector3, rate: number) {
    if (dir.lengthSq() < 1e-6) return;
    _f.copy(dir).normalize();
    if (Math.abs(_f.y) > 0.97) return; // straight up or down: no sensible roll
    _m.lookAt(_up.set(0, 0, 0), _f, UP);
    _q.setFromRotationMatrix(_m);
    this.quat.slerp(_q, 1 - Math.exp(-rate * dt));
  }

  /** Whether the straight way to `goal` passes close by the station itself. */
  private passesStation(goal: THREE.Vector3): boolean {
    const C = SHIELD.center;
    _back.subVectors(goal, this.pos);
    const len = _back.length();
    if (len < 1e-3) return false;
    _back.divideScalar(len);
    const t = Math.max(0, Math.min(len, _p.subVectors(C, this.pos).dot(_back)));
    return _p.copy(this.pos).addScaledVector(_back, t).distanceTo(C) < 12;
  }

  /** If the straight way to `goal` passes through the shield, aim past its edge instead. */
  private avoidStation(goal: THREE.Vector3): THREE.Vector3 {
    const C = SHIELD.center;
    const clear = SHIELD.radius + 6;
    _back.subVectors(goal, this.pos);
    const len = _back.length();
    if (len < 1e-3) return goal;
    _back.divideScalar(len);
    const t = Math.max(0, Math.min(len, _w.subVectors(C, this.pos).dot(_back)));
    _w.copy(this.pos).addScaledVector(_back, t);
    const miss = _w.distanceTo(C);
    // Clear, or already at the goal end (the pad is inside the shield: the last stretch is allowed).
    if (miss >= clear || goal.distanceTo(C) < clear) return goal;
    if (miss < 1e-3) _w.add(_up.set(0, 1, 0));
    return _w.sub(C).setLength(clear + 2).add(C);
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
  private beam(dt: number) {
    // No collecting from inside the station's shield.
    if (insideShield(this.pos)) return;
    const s = this.stats;
    const dirs = emitterDirs(s.emitterLevel);
    const nEmit = emitterPull(s.emitterLevel);
    this.budget = Math.min(this.budget + s.rate * nEmit * dt, s.rate * nEmit * 0.5 + 1);
    this.queryTimer -= dt;
    if (this.queryTimer > 0) return;
    this.queryTimer = 0.1;
    let n = Math.floor(this.budget);
    if (n <= 0) return;
    if (!this.hasRoom()) {
      if (this.boarded) this.hooks.onFull(this);
      return;
    }
    // The budget is in Stardust: a Stardust Cluster gives up a chunk of it at a time.
    const chunk = Math.max(1, Math.ceil(s.rate * 0.25));
    if (dirs === 'sphere') {
      for (const ref of this.field.inSphere(this.pos, s.range, n)) {
        if (n <= 0 || !this.hasRoom()) break;
        n -= this.take(ref, Math.min(chunk, n));
      }
      return;
    }
    // Each emitter gets an even share, nose first.
    const share = Math.max(1, Math.ceil(n / dirs.length));
    for (const d of dirs) {
      if (n <= 0) break;
      _f.fromArray(d).applyQuaternion(this.quat);
      for (const ref of this.field.inCone(this.pos, _f, s.range, s.halfAngle, Math.min(share, n))) {
        if (n <= 0 || !this.hasRoom()) return;
        n -= this.take(ref, Math.min(chunk, n));
      }
    }
  }

  /** Pull from a piece: a single piece whole, or up to `max` Stardust from a Stardust Cluster. Returns how many. */
  private take(ref: DebrisRef, max = 1): number {
    if (!this.hasRoom()) return 0;
    const s = this.stats;
    const type = this.field.itemOf(ref);
    const gold = this.field.gold[ref] === 1;
    // Stardust takes less room with the compactor: fit as much as the hold has space for.
    const per = COMPACTED.includes(type) ? compactRoom(s.compactLevel) : 1;
    const fits = Math.max(1, Math.ceil((s.cap - this.holdUsed()) / per));
    this.field.getPos(ref, _p);
    // Far pieces set off faster, so everything arrives within a couple of seconds.
    const dist = _p.distanceTo(this.pos);
    const n = this.field.collect(ref, Math.min(max, fits), Math.max(s.pullSpeed, dist / 1.5) * (0.85 + Math.random() * 0.3), rocketSink(this.index));
    if (n <= 0) return 0;
    this.data.cargo[type] += n;
    if (gold) this.data.cargoGold += ITEMS[type].value * (GOLD_MULT - 1);
    this.budget -= n;
    this.pulled += n;
    this.hooks.onPull(this, type, gold, _p, n);
    return n;
  }

  /** Move the model, show the unlocked emitter pods and beam cones, and the engine flame. */
  private place(dt = 0) {
    const g = this.model.group;
    g.position.copy(this.pos);
    g.quaternion.copy(this.quat);
    this.plate.position.copy(this.pos).y += 2.6;
    this.plate.visible = !this.boarded;
    this.flame += ((this.thrusting ? 1 : 0) - this.flame) * (1 - Math.exp(-12 * dt));
    this.model.tick(this.time);
    this.model.flame.visible = this.flame > 0.02;
    this.model.flame.scale.set(1, 1, 0.3 + this.flame * (0.8 + 0.2 * Math.sin(this.time * 40)));
    const s = this.stats;
    const dirs = emitterDirs(s.emitterLevel);
    const sphere = dirs === 'sphere';
    const nDirs = sphere ? POD_ORDER.length : dirs.length;
    const full = !this.hasRoom();
    const r = Math.tan(s.halfAngle) * s.range;
    POD_ORDER.forEach((id, k) => {
      this.model.pods[id].visible = k < nDirs;
      const c = this.cones[k];
      c.visible = TUNING.rocketShowBeams && !sphere && !full && k < nDirs;
      if (!c.visible) return;
      _f.fromArray((dirs as [number, number, number][])[k]);
      c.quaternion.copy(_q.setFromUnitVectors(_dir.set(0, 0, -1), _f));
      c.scale.set(r, r, s.range);
    });
    this.model.pods.ring.visible = sphere;
    this.sphere.visible = TUNING.rocketShowBeams && sphere && !full;
    this.sphere.scale.setScalar(s.range);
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
    this.scene.remove(this.model.group, this.plate);
  }
}

/** Save data for a freshly built rocket, sitting on berth k with its nose pointing away from the station. */
export function newRocketSave(k: number, cargo: Cargo): RocketSave {
  return {
    pos: berthPos(k).toArray() as [number, number, number],
    quat: [0, 0, 0, 1], // nose along -z, out from the back of the station
    cargo,
    cargoGold: 0,
    boarded: false,
    landed: true,
    levels: {},
    fuel: Infinity,
    mode: 'docked',
    beacon: null,
    haul: 0,
  };
}
