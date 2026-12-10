import * as THREE from 'three';
import { partsMesh } from '../engine/lowpoly';
import { FREIGHTER_STAND, dustRing, makeFreighter, skipMesh, type FreighterModel } from './freighterModel';
import type { PlanetView } from './planetView';
import { STATION } from './station';
import { WHARF, clampArm, craneFrame, craneSpreader, craneTrolley } from './stationParts';
import { PLANET } from './world';

/**
 * The colony freighters: every sale (dock, magnets, rockets) is packed into skips at the station's
 * Freight Wharf. A freighter lifts off from the planet's best-facing spaceport, berths alongside the
 * wharf, and the gantry crane swings the skips into its cargo well. It flies them down and lands on
 * its tail; on touchdown the load counts as delivered and the colony grows (main.ts adds it to
 * state.delivered), then the skips are lifted out on the pad.
 *
 * Purely for show and not saved: `state.freight` holds everything sold but not yet delivered
 * (the pile plus whatever is in the air), so after a reload the ships start parked and the
 * lost cargo is simply back on the pile.
 */

/** Berthed: ship centre, level, nose along +x, its side against the wharf's outer edge. */
const BERTH = STATION.freight.clone();
/** Held off the berth before the last sideways push. */
const STANDOFF = BERTH.clone().add(new THREE.Vector3(0, 0, 3.2));
/** Where the final approach starts: off to port and out from the wharf. */
const APPROACH = BERTH.clone().add(new THREE.Vector3(-20, 1, 3.2));
/** Engine end to model origin when standing on its legs. */
const STAND = FREIGHTER_STAND;

/** Engines run up on the pad before the ship lifts. */
const IGNITE = 2;
/** Glide in from the approach point to the standoff, then the sideways push onto the berth. */
const GLIDE = 4.5;
const DOCK_TIME = 7;
const UNDOCK_TIME = 4.5;
/** Loading: clamps, doors, a crane cycle per skip, doors, clamps. */
const CLAMP = 1;
const DOORS = 1.2;
const PER_SKIP = 2.4;
const loadTime = (n: number) => CLAMP + DOORS + n * PER_SKIP + DOORS + CLAMP * 0.8;
/** The landing burn: engines to full for the last few seconds of the descent. */
const BURN = 5;
/** Unloading on the pad: engines spool down, doors open, a skip out every 0.8 s, doors shut. */
const SPOOL = 1.2;
const UNLOAD_EACH = 0.8;
const TURNAROUND = 3;
const turnaround = (n: number) => (n ? SPOOL + DOORS + n * UNLOAD_EACH + DOORS + 0.6 : TURNAROUND);
/** Skips arriving from the baler slide to their spot in this long. */
const BALE_TIME = 1.2;

/** Skips on the deck for a pile of n units: one up to 99, then one more per ×10, six from 1M. */
export const cratesFor = (n: number) => (n <= 0 ? 0 : Math.min(6, 1 + Math.max(0, Math.floor(Math.log10(n)) - 1)));

type Mode = 'parked' | 'up' | 'docking' | 'loading' | 'undocking' | 'down';

interface Ship {
  model: FreighterModel;
  dust: ReturnType<typeof dustRing>;
  mode: Mode;
  /** Seconds into the current mode. */
  t: number;
  /** Length of the current flight, in seconds (not counting the run-up on the pad). */
  dur: number;
  port: number;
  /** Side-by-side slot on the pad, so ships parked together don't overlap. */
  slot: number;
  load: number;
  /** Skips aboard (or being loaded). */
  crates: number;
  /** Skips to lift out after the last landing. */
  unload: number;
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
const _qi = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const smooth = (k: number) => {
  k = clamp01(k);
  return k * k * (3 - 2 * k);
};
/** 0 → 1 across [a, b]. */
const span = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

/** A skip on the deck rests with its base at the deck; aboard, on the well floor. */
const HIGH = WHARF.beamY - 0.6;
/** Spreader origin above a skip's base when gripping it. */
const GRIP = 1.3;
const IDLE = new THREE.Vector3(-6.5, HIGH, 3.8);

export class Freighters {
  /** A load landed on the planet at port k. */
  onDelivered: ((units: number, port: number) => void) | null = null;

  private ships: Ship[] = [];
  private time = 0;
  /** Skips on the deck, one per spot. */
  private skips: THREE.Mesh[] = [];
  /** Seconds since each spot's skip came out of the baler (≥ BALE_TIME once it has arrived). */
  private baled: number[] = [];
  private shown = 0;
  /** The wharf crane: gantry (moves in x), trolley (z), spreader (y), and the cables. */
  private gantry = new THREE.Group();
  private trolley = new THREE.Group();
  private spreader = new THREE.Group();
  private cables: THREE.Mesh;
  private hook = IDLE.clone();
  private clamps: THREE.Group[] = [];
  private clampK = 0;

  constructor(
    private scene: THREE.Scene,
    private planet: PlanetView,
    /** Everything sold but not yet delivered (state.freight). */
    private freight: () => number,
  ) {
    WHARF.spots.forEach(([x, z], k) => {
      const m = skipMesh(k);
      m.position.set(x, WHARF.deckY, z);
      m.rotation.y = Math.PI / 2;
      m.visible = false;
      scene.add(m);
      this.skips.push(m);
      this.baled.push(BALE_TIME);
    });

    this.gantry.add(partsMesh(craneFrame()));
    this.trolley.add(partsMesh(craneTrolley()));
    this.trolley.position.y = WHARF.beamY - 0.1;
    this.spreader.add(partsMesh(craneSpreader()));
    this.cables = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1, 0.04).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#15191B' }));
    const c2 = this.cables.clone();
    this.cables.position.x = -0.18;
    c2.position.x = 0.18;
    this.trolley.add(this.cables, c2);
    this.gantry.add(this.trolley, this.spreader);
    scene.add(this.gantry);

    for (const x of [-11.6, -5.6]) {
      const arm = new THREE.Group();
      arm.add(partsMesh(clampArm()));
      arm.position.set(x, WHARF.deckY + 0.35, WHARF.z1 - 0.3);
      scene.add(arm);
      this.clamps.push(arm);
    }
    this.poseCrane();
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
    this.time += dt;
    while (this.ships.length < Freighters.countFor(d)) this.addShip();

    // One ship heads for the station at a time; it waits until there's something to fetch.
    const busy = this.ships.some((s) => s.mode === 'up' || s.mode === 'docking' || s.mode === 'loading');
    if (!busy && this.pile > 0) {
      const ready = this.ships.find((s) => s.mode === 'parked' && s.t >= turnaround(s.unload));
      if (ready) this.launch(ready);
    }

    for (const s of this.ships) this.step(s, dt);
    this.updateWharf(dt);
  }

  private addShip() {
    const model = makeFreighter();
    const dust = dustRing();
    this.scene.add(model.group, dust.group);
    const ship: Ship = { model, dust, mode: 'parked', t: 99, dur: 0, port: 0, slot: this.ships.length, load: 0, crates: 0, unload: 0 };
    this.ships.push(ship);
    model.setLegs(1);
    this.pose(ship);
  }

  private launch(s: Ship) {
    s.port = this.planet.bestPort(STATION.freight);
    s.mode = 'up';
    s.t = 0;
    s.unload = 0;
    s.model.setCargo(0);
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

  /** The pad spot (on the ground) and the pad's up direction. */
  private groundPoint(s: Ship, out: THREE.Vector3, up: THREE.Vector3) {
    this.planet.portWorld(s.port, out, up);
    // Slots step sideways across the pad; legs out, a ship needs about 11 m.
    if (s.slot) {
      _d.crossVectors(up, Math.abs(up.y) < 0.9 ? Y : _e.set(1, 0, 0)).normalize();
      out.addScaledVector(_d, (s.slot % 2 ? 1 : -1) * 11 * Math.ceil(s.slot / 2));
    }
    return out;
  }

  /** Where the ship stands on its pad. */
  private padPoint(s: Ship, out: THREE.Vector3, up: THREE.Vector3) {
    return this.groundPoint(s, out, up).addScaledVector(up, STAND);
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
    const floor = PLANET.radius + STAND + 15 * smooth(k / 0.12);
    _d.subVectors(out, PLANET.center);
    if (_d.length() < floor) out.copy(PLANET.center).addScaledVector(_d.normalize(), floor);
    return out;
  }

  private step(s: Ship, dt: number) {
    s.t += dt;
    const m = s.model;
    const t = s.t;
    let thrust = 0;
    let legs = 0;
    let doors = 0;
    _e.set(0, 0, 0); // RCS push, world space
    switch (s.mode) {
      case 'parked': {
        legs = 1;
        // Just landed: engines spool down, then the skips come out.
        thrust = s.unload ? 0.6 * (1 - span(t, 0, SPOOL * 0.7)) : 0;
        if (s.unload) {
          const out = SPOOL + DOORS;
          const shut = out + s.unload * UNLOAD_EACH;
          doors = span(t, SPOOL, out) * (1 - span(t, shut, shut + DOORS));
          const gone = Math.floor(clamp01((t - out) / (s.unload * UNLOAD_EACH)) * s.unload);
          const left = s.unload - gone;
          const lift = left > 0 && t > out ? ((t - out) % UNLOAD_EACH) / UNLOAD_EACH : 0;
          m.setCargo(t < out ? s.unload : left, lift);
        }
        break;
      }
      case 'up':
        thrust = t < IGNITE ? 0.3 + 0.6 * (t / IGNITE) : 1;
        legs = 1 - span(t, IGNITE + 1.2, IGNITE + 3.5);
        if (t >= IGNITE + s.dur) this.next(s, 'docking');
        break;
      case 'docking':
        if (t > GLIDE) _e.set(0, 0, -1);
        else if (t > GLIDE - 1.5) _e.set(-1, 0, 0);
        if (t >= DOCK_TIME) {
          this.next(s, 'loading');
          s.load = this.pile;
          s.crates = cratesFor(s.load);
        }
        break;
      case 'loading': {
        const open = CLAMP + DOORS;
        const end = loadTime(s.crates);
        doors = span(t, CLAMP, open) * (1 - span(t, end - CLAMP * 0.8 - DOORS, end - CLAMP * 0.8));
        m.setCargo(this.loaded(s));
        if (t >= end) this.next(s, 'undocking');
        break;
      }
      case 'undocking':
        if (t < 2) _e.set(0, 0, 1);
        else if (t > 2.5) _e.set(-1, 0, 0);
        if (t >= UNDOCK_TIME) {
          this.next(s, 'down');
          s.dur = this.flightTime(s);
        }
        break;
      case 'down': {
        const left = s.dur - t;
        thrust = left < BURN ? 1 : 0.35;
        legs = span(t, s.dur - 4.5, s.dur - 2);
        if (t >= s.dur) {
          this.next(s, 'parked');
          s.unload = s.crates;
          s.crates = 0;
          const load = s.load;
          s.load = 0;
          if (load > 0) this.onDelivered?.(load, s.port);
        }
        break;
      }
    }
    m.setThrust(thrust, this.time);
    m.setLegs(legs);
    m.setDoors(doors);
    m.tick(this.time);
    this.pose(s, dt);
    // Steering jets: turn the world-space push into the ship's frame.
    _qi.copy(m.group.quaternion).invert();
    m.setRcs(_e.applyQuaternion(_qi), this.time);
    this.dust(s, thrust);
  }

  /** Dust thrown across the pad while the engines run close to the ground. */
  private dust(s: Ship, thrust: number) {
    const near = s.mode === 'parked' || s.mode === 'up' || s.mode === 'down';
    if (!near || thrust < 0.02) {
      s.dust.set(1, 0);
      return;
    }
    this.groundPoint(s, _a, _up);
    const h = s.model.group.position.distanceTo(_a) - STAND;
    const strength = thrust * clamp01(1 - h / 22);
    s.dust.group.position.copy(_a);
    s.dust.group.quaternion.setFromUnitVectors(Y, _up);
    s.dust.set((this.time * 0.7) % 1, strength);
  }

  /** Skips in the ship's well so far while loading. */
  private loaded(s: Ship) {
    if (s.mode !== 'loading') return s.mode === 'undocking' || s.mode === 'down' ? s.crates : 0;
    const u = s.t - CLAMP - DOORS;
    return Math.max(0, Math.min(s.crates, Math.floor(u / PER_SKIP + (1 - 0.9))));
  }

  private next(s: Ship, mode: Mode) {
    s.mode = mode;
    s.t = 0;
  }

  /** Place and turn the ship for its mode. */
  private pose(s: Ship, dt = 0) {
    const g = s.model.group;
    let snap = dt === 0;
    if (s.mode === 'parked' || (s.mode === 'up' && s.t < IGNITE)) {
      this.padPoint(s, _pos, _up);
      // A shudder as the engines run up
      if (s.mode === 'up') _pos.addScaledVector(_up, 0.03 * Math.sin(this.time * 47));
      g.position.copy(_pos);
      // Standing on its tail, nose to the sky.
      lookAlong(_up, _q, perpTo(_up));
      snap = true;
    } else if (s.mode === 'up' || s.mode === 'down') {
      const u = s.mode === 'up' ? (s.t - IGNITE) / s.dur : s.t / s.dur;
      const k = s.mode === 'up' ? smooth(u) : 1 - smooth(u);
      this.pathPoint(s, k, _pos);
      // Facing along the path, nose first going up; coming down it turns tail first for the landing.
      this.pathPoint(s, clamp01(k + (s.mode === 'up' ? 0.01 : -0.01)), _e);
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
      if (s.mode === 'docking') {
        if (s.t < GLIDE) g.position.lerpVectors(APPROACH, STANDOFF, easeOut(s.t / GLIDE));
        else g.position.lerpVectors(STANDOFF, BERTH, smooth((s.t - GLIDE) / (DOCK_TIME - GLIDE)));
      } else if (s.mode === 'undocking') {
        if (s.t < 2) g.position.lerpVectors(BERTH, STANDOFF, smooth(s.t / 2));
        else g.position.lerpVectors(STANDOFF, APPROACH, smooth((s.t - 2) / (UNDOCK_TIME - 2)) ** 1.5);
      } else g.position.copy(BERTH);
      lookAlong(_b.set(1, 0, 0), _q, Y);
    }
    if (snap) g.quaternion.copy(_q);
    else g.quaternion.slerp(_q, 1 - Math.exp(-3 * dt));
  }

  // ---------- the wharf: skips on the deck, the crane and the berth clamps ----------

  private updateWharf(dt: number) {
    const s = this.ships.find((x) => x.mode === 'loading');
    // Clamps swing down onto the hardpoints once the ship is alongside.
    const want = s ? (s.t < loadTime(s.crates) - CLAMP * 0.8 ? 1 : 0) : 0;
    this.clampK += Math.sign(want - this.clampK) * Math.min(Math.abs(want - this.clampK), dt / CLAMP);
    const e = smooth(this.clampK);
    for (const c of this.clamps) c.rotation.x = -1.3 + e * 1.53;

    let carried = -1;
    if (s) {
      // Spots still waiting on the deck; one may be riding the crane.
      const u = s.t - CLAMP - DOORS;
      const k = Math.floor(u / PER_SKIP);
      const f = u / PER_SKIP - k;
      if (u >= 0 && k < s.crates) {
        this.cycle(k, f);
        if (f > 0.37 && f < 0.9) carried = k;
      } else this.hook.lerp(IDLE, 1 - Math.exp(-2 * dt));
      const done = this.loaded(s);
      this.skips.forEach((m, i) => {
        m.visible = i >= done && i < s.crates;
        if (i !== carried) m.position.set(WHARF.spots[i][0], WHARF.deckY, WHARF.spots[i][1]);
      });
      if (carried >= 0) this.skips[carried].position.copy(this.hook).y -= GRIP;
      this.shown = 0;
    } else {
      this.hook.lerp(IDLE, 1 - Math.exp(-2 * dt));
      // New skips come out of the baler and roll to their spot.
      const n = cratesFor(this.pile);
      while (this.shown < n) this.baled[this.shown++] = 0;
      this.shown = Math.min(this.shown, n);
      this.skips.forEach((m, i) => {
        m.visible = i < this.shown;
        this.baled[i] += dt;
        const k = smooth(this.baled[i] / BALE_TIME);
        const [x, z] = WHARF.spots[i];
        const [bx, bz] = WHARF.balerDoor;
        // Out of the door, then across the deck to the spot.
        m.position.set(THREE.MathUtils.lerp(bx - 0.9, x, k), WHARF.deckY, THREE.MathUtils.lerp(bz, z, smooth((k - 0.3) / 0.7)));
        m.scale.setScalar(Math.min(1, 0.3 + this.baled[i] / (BALE_TIME * 0.3)));
      });
    }
    this.poseCrane();
  }

  /** The crane's hook for skip k at fraction f of its cycle: deck spot k → ship slot k. */
  private cycle(k: number, f: number) {
    const [sx, sz] = WHARF.spots[k];
    const from = k ? this.slotWorld(k - 1, _a).setY(HIGH) : _a.copy(IDLE);
    const deck = _b.set(sx, WHARF.deckY + GRIP, sz);
    const ship = this.slotWorld(k, _c).setY(BERTH.y + 0.24 + GRIP);
    const h = this.hook;
    if (f < 0.22) h.lerpVectors(from, _d.copy(deck).setY(HIGH), smooth(f / 0.22));
    else if (f < 0.34) h.copy(deck).setY(THREE.MathUtils.lerp(HIGH, deck.y, smooth((f - 0.22) / 0.12)));
    else if (f < 0.4) h.copy(deck);
    else if (f < 0.52) h.copy(deck).setY(THREE.MathUtils.lerp(deck.y, HIGH, smooth((f - 0.4) / 0.12)));
    else if (f < 0.76) h.lerpVectors(_d.copy(deck).setY(HIGH), _e.copy(ship).setY(HIGH), smooth((f - 0.52) / 0.24));
    else if (f < 0.88) h.copy(ship).setY(THREE.MathUtils.lerp(HIGH, ship.y, smooth((f - 0.76) / 0.12)));
    else if (f < 0.92) h.copy(ship);
    else h.copy(ship).setY(THREE.MathUtils.lerp(ship.y, HIGH, smooth((f - 0.92) / 0.08)));
  }

  /** Ship slot k in station space while berthed (nose +x, so the model's +x faces -z). */
  private slotWorld(k: number, out: THREE.Vector3) {
    const p = this.ships[0]?.model.slots[k] ?? new THREE.Vector3();
    return out.set(BERTH.x + p.z, BERTH.y + p.y, BERTH.z - p.x);
  }

  private poseCrane() {
    const h = this.hook;
    this.gantry.position.x = h.x;
    this.trolley.position.z = h.z;
    this.spreader.position.set(0, h.y, h.z);
    const len = Math.max(0.1, this.trolley.position.y - 0.35 - h.y);
    this.trolley.children.forEach((c) => {
      if (c === this.cables || (c as THREE.Mesh).geometry === this.cables.geometry) {
        c.position.y = -0.35;
        c.scale.y = len;
      }
    });
  }
}

const easeOut = (k: number) => 1 - (1 - clamp01(k)) ** 3;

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
