import * as THREE from 'three';
import { COL, partsMesh } from '../engine/lowpoly';
import { box } from '../engine/shapes';
import { FREIGHTER_TOP, makeFreighter, type FreighterModel } from './freighterModel';
import type { PlanetView } from './planetView';
import { STATION } from './station';
import { PLANET } from './world';

/**
 * The colony freighters: every sale (dock, magnets, rockets) piles up as freight at the station's
 * freight port. A freighter lifts off from the planet's best-facing spaceport, docks under the
 * counter, loads the whole pile and flies it down. When it lands, the load counts as delivered
 * and the colony grows (main.ts adds it to state.delivered).
 *
 * Purely for show and not saved: `state.freight` holds everything sold but not yet delivered
 * (the pile plus whatever is in the air), so after a reload the ships start parked and the
 * lost cargo is simply back on the pile.
 */

/** Docked position: hatch up against the collar, nose along +x. */
const DOCKED = STATION.freight.clone().add(new THREE.Vector3(0, -0.15 - FREIGHTER_TOP, 0));
/** Where the final approach starts: off to port, level with the collar. */
const APPROACH = DOCKED.clone().add(new THREE.Vector3(-16, 0, 0));
/** Engine end to model origin: how high the ship stands on its pad. */
const STAND = 4.6;
const DOCK_TIME = 4;
const LOAD_TIME = 4.5;
const UNDOCK_TIME = 3;
/** Rest on the pad after landing before flying again. */
const TURNAROUND = 3;
/** Crates shown on the deck for a pile of n units: one up to 99, then one more per ×10, six from 1M. */
export const cratesFor = (n: number) => (n <= 0 ? 0 : Math.min(6, 1 + Math.max(0, Math.floor(Math.log10(n)) - 1)));

type Mode = 'parked' | 'up' | 'docking' | 'loading' | 'undocking' | 'down';

interface Ship {
  model: FreighterModel;
  mode: Mode;
  /** Seconds into the current mode. */
  t: number;
  /** Length of the current flight, in seconds. */
  dur: number;
  port: number;
  /** Side-by-side slot on the pad, so ships parked together don't overlap. */
  slot: number;
  load: number;
  /** Crates on the deck when loading began. */
  crates: number;
}

const _pos = new THREE.Vector3();
const _up = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _look = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

const smooth = (k: number) => k * k * (3 - 2 * k);

export class Freighters {
  /** A load landed on the planet at port k. */
  onDelivered: ((units: number, port: number) => void) | null = null;

  private ships: Ship[] = [];
  private crates: THREE.Mesh[] = [];
  /** Crates still drawn on the deck (eases down while loading). */
  private shownCrates = 0;
  private sliding: { mesh: THREE.Mesh; t: number; from: THREE.Vector3 }[] = [];

  constructor(
    private scene: THREE.Scene,
    private planet: PlanetView,
    /** Everything sold but not yet delivered (state.freight). */
    private freight: () => number,
  ) {
    const crateGeo = partsMesh([box(0.55, 0.45, 0.55, COL.trim), box(0.58, 0.08, 0.58, COL.ink, [0, 0.12, 0])]).geometry;
    const crateMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
    for (let k = 0; k < 6; k++) {
      const m = new THREE.Mesh(crateGeo, crateMat);
      // Two rows of three on the deck beside the collar.
      m.position.copy(STATION.freight).add(new THREE.Vector3(1.45 + (k % 3) * 0.65, 0.63 + Math.floor(k / 3) * 0.47, (k % 2 ? 0.32 : -0.32) * (k < 3 ? 1 : -1)));
      m.rotation.y = (k * 0.37) % 0.3;
      m.visible = false;
      this.scene.add(m);
      this.crates.push(m);
    }
  }

  /** Units on the pile at the port: freight not yet aboard a ship. */
  get pile() {
    return Math.max(0, this.freight() - this.ships.reduce((n, s) => n + s.load, 0));
  }

  /** Ships in service for a development level: one, a second at 0.3, a third at 0.6. */
  static countFor(d: number) {
    return 1 + (d >= 0.3 ? 1 : 0) + (d >= 0.6 ? 1 : 0);
  }

  update(dt: number, d: number) {
    while (this.ships.length < Freighters.countFor(d)) this.addShip();

    // One ship heads for the station at a time; it waits until there's something to fetch.
    const busy = this.ships.some((s) => s.mode === 'up' || s.mode === 'docking' || s.mode === 'loading');
    if (!busy && this.pile > 0) {
      const ready = this.ships.find((s) => s.mode === 'parked' && s.t >= TURNAROUND);
      if (ready) this.launch(ready);
    }

    for (const s of this.ships) this.step(s, dt);

    // Crates on the deck show the pile. While a ship loads they slide off into its hatch one by one.
    const loading = this.ships.find((s) => s.mode === 'loading');
    if (loading) {
      const target = Math.ceil(loading.crates * Math.max(0, 1 - loading.t / (LOAD_TIME * 0.8)));
      while (this.shownCrates > target) this.slide(this.crates[--this.shownCrates]);
    } else {
      this.shownCrates = cratesFor(this.pile);
    }
    this.crates.forEach((c, k) => (c.visible = k < this.shownCrates));
    this.updateSliding(dt);
  }

  private addShip() {
    const model = makeFreighter();
    this.scene.add(model.group);
    const ship: Ship = { model, mode: 'parked', t: TURNAROUND, dur: 0, port: 0, slot: this.ships.length, load: 0, crates: 0 };
    this.ships.push(ship);
    this.pose(ship);
  }

  private launch(s: Ship) {
    s.port = this.planet.bestPort(STATION.freight);
    s.mode = 'up';
    s.t = 0;
    s.dur = this.flightTime(s);
  }

  /** About 14 m/s along the path, kept between 20 and 45 seconds. */
  private flightTime(s: Ship) {
    let len = 0;
    const prev = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i <= 20; i++) {
      this.pathPoint(s, i / 20, p);
      if (i) len += p.distanceTo(prev);
      prev.copy(p);
    }
    return THREE.MathUtils.clamp(len / 14, 20, 45);
  }

  /** Where the ship stands on its pad, and the pad's up direction. */
  private padPoint(s: Ship, out: THREE.Vector3, up: THREE.Vector3) {
    this.planet.portWorld(s.port, out, up);
    // Slots step sideways across the pad.
    if (s.slot) {
      _d.crossVectors(up, Y).normalize();
      out.addScaledVector(_d, (s.slot % 2 ? 1 : -1) * 4.2 * Math.ceil(s.slot / 2));
    }
    return out.addScaledVector(up, STAND);
  }

  /** Point k (0 = pad, 1 = the approach point) on the flight path, kept clear of the planet. */
  private pathPoint(s: Ship, k: number, out: THREE.Vector3) {
    this.padPoint(s, _a, _up);
    _b.copy(_a).addScaledVector(_up, 70);
    _c.copy(APPROACH).add(_d.set(-60, -10, 0));
    // Cubic Bézier pad → straight up → round to the station's port side → approach point.
    const u = 1 - k;
    out
      .copy(_a)
      .multiplyScalar(u * u * u)
      .addScaledVector(_b, 3 * u * u * k)
      .addScaledVector(_c, 3 * u * k * k)
      .addScaledVector(APPROACH, k * k * k);
    // Never through the planet: a pad on the far side routes round it.
    const floor = PLANET.radius + STAND + 15 * smooth(Math.min(1, k / 0.12));
    _d.subVectors(out, PLANET.center);
    if (_d.length() < floor) out.copy(PLANET.center).addScaledVector(_d.normalize(), floor);
    return out;
  }

  private step(s: Ship, dt: number) {
    s.t += dt;
    const m = s.model;
    let thrust = 0;
    switch (s.mode) {
      case 'parked':
        break;
      case 'up':
        thrust = 1;
        if (s.t >= s.dur) this.next(s, 'docking');
        break;
      case 'docking':
        thrust = 0.2;
        if (s.t >= DOCK_TIME) {
          this.next(s, 'loading');
          s.load = this.pile;
          s.crates = this.shownCrates;
        }
        break;
      case 'loading':
        if (s.t >= LOAD_TIME) this.next(s, 'undocking');
        break;
      case 'undocking':
        thrust = 0.2;
        if (s.t >= UNDOCK_TIME) {
          this.next(s, 'down');
          s.dur = this.flightTime(s);
        }
        break;
      case 'down':
        thrust = 1;
        if (s.t >= s.dur) {
          this.next(s, 'parked');
          const load = s.load;
          s.load = 0;
          if (load > 0) this.onDelivered?.(load, s.port);
        }
        break;
    }
    // Hatch opens while docked.
    const open = s.mode === 'loading' ? Math.min(1, s.t / 0.6, (LOAD_TIME - s.t) / 0.6) : 0;
    m.hatch.rotation.x = -open * 1.2;
    m.flame.visible = thrust > 0;
    if (thrust > 0) m.flame.scale.set(1, 1, thrust * (0.8 + Math.random() * 0.4));
    this.pose(s, dt);
  }

  private next(s: Ship, mode: Mode) {
    s.mode = mode;
    s.t = 0;
  }

  /** Place and turn the ship for its mode. */
  private pose(s: Ship, dt = 0) {
    const g = s.model.group;
    let snap = dt === 0;
    if (s.mode === 'parked') {
      this.padPoint(s, _pos, _up);
      g.position.copy(_pos);
      // Standing on its tail, nose to the sky.
      lookAlong(_up, _q, perpTo(_up));
      snap = true;
    } else if (s.mode === 'up' || s.mode === 'down') {
      const k = s.mode === 'up' ? smooth(Math.min(1, s.t / s.dur)) : 1 - smooth(Math.min(1, s.t / s.dur));
      this.pathPoint(s, k, _pos);
      // Facing along the path, nose first going up; coming down it turns tail first for the landing.
      this.pathPoint(s, Math.min(1, Math.max(0, k + (s.mode === 'up' ? 0.01 : -0.01))), _e);
      _b.subVectors(_e, _pos);
      if (s.mode === 'down' && k < 0.3) {
        this.padPoint(s, _c, _up);
        _b.lerp(_up.clone().multiplyScalar(_b.length() || 1), smooth(1 - k / 0.3));
      }
      if (_b.lengthSq() < 1e-8) _b.set(1, 0, 0);
      g.position.copy(_pos);
      lookAlong(_b.normalize(), _q, Y);
    } else {
      // Docking, loading, undocking: level, nose along +x.
      const k = s.mode === 'docking' ? smooth(Math.min(1, s.t / DOCK_TIME)) : s.mode === 'undocking' ? 1 - smooth(Math.min(1, s.t / UNDOCK_TIME)) : 1;
      g.position.lerpVectors(APPROACH, DOCKED, k);
      lookAlong(_b.set(1, 0, 0), _q, Y);
    }
    if (snap) g.quaternion.copy(_q);
    else g.quaternion.slerp(_q, 1 - Math.exp(-3 * dt));
  }

  /** A crate leaving the deck: it slides over to the collar and drops into the hatch. */
  private slide(c: THREE.Mesh) {
    const mesh = new THREE.Mesh(c.geometry, c.material);
    mesh.position.copy(c.position);
    mesh.rotation.copy(c.rotation);
    this.scene.add(mesh);
    this.sliding.push({ mesh, t: 0, from: c.position.clone() });
  }

  private updateSliding(dt: number) {
    for (let i = this.sliding.length - 1; i >= 0; i--) {
      const s = this.sliding[i];
      s.t += dt / 0.7;
      const k = Math.min(1, s.t);
      // Across to the collar, then down.
      s.mesh.position.lerpVectors(s.from, STATION.freight, smooth(Math.min(1, k / 0.6)));
      s.mesh.position.y -= Math.max(0, (k - 0.6) / 0.4) * 1.4;
      s.mesh.scale.setScalar(1 - Math.max(0, (k - 0.75) / 0.25));
      if (s.t >= 1) {
        this.scene.remove(s.mesh);
        this.sliding.splice(i, 1);
      }
    }
  }
}

/** Something not parallel to v, for a stable roll when v is nearly vertical. */
function perpTo(v: THREE.Vector3) {
  return Math.abs(v.y) < 0.9 ? Y : new THREE.Vector3(1, 0, 0);
}

/** The rotation that points the model's nose (+z) along `dir`, with `up` as its rough up. */
function lookAlong(dir: THREE.Vector3, out: THREE.Quaternion, up: THREE.Vector3) {
  const u = Math.abs(dir.dot(up)) > 0.98 ? perpTo(dir) : up;
  // Matrix4.lookAt points -z at the target for cameras; flip so +z leads.
  _look.lookAt(_d.set(0, 0, 0), _c.copy(dir).negate(), u);
  return out.setFromRotationMatrix(_look);
}
