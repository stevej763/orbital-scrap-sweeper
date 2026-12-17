import * as THREE from 'three';
import { COL, flatMat, merge, part, partsMesh } from '../engine/lowpoly';
import { ball, box, cylY, hoopY, rod, type Geo, type V3 } from '../engine/shapes';
import type { Levels } from './economy';
import { BERTH_ANGLES, BERTH_RING, DECK, berthDeck, gantry, landingPad, teleporter } from './padParts';
import { SALE_SPEED, SaleBelt } from './saleBelt';
import * as P from './stationParts';
import { SHIELD, setShieldRadius } from './world';

/** Room between the furthest part of the station and the shield. */
const SHIELD_MARGIN = 3;
const _corner = new THREE.Vector3();
/** Furthest corner of a box from the shield's centre. */
function boxReach(box: THREE.Box3, at?: THREE.Vector3) {
  let r = 0;
  for (let k = 0; k < 8; k++) {
    _corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
    if (at) _corner.add(at);
    r = Math.max(r, _corner.distanceTo(SHIELD.center));
  }
  return r;
}

export const STATION = {
  dock: new THREE.Vector3(0, 0, 7.5),
  dockRadius: 2.8,
  /** Tool locker, where tools are swapped: a small ring off the hub's front right corner, up over the counter. */
  locker: new THREE.Vector3(2.7, 4.4, 3.4),
  lockerRadius: 1.8,
  /** Just inside the smallest shield, facing the dock. */
  spawn: new THREE.Vector3(0, 0.5, 12),
  /** Teleporter pad (once built): hangs well under the station on a long mast. Where you appear, standing over it. */
  pad: new THREE.Vector3(0, -12, 0),
  padArrive: new THREE.Vector3(0, -10.3, 0.6),
  /** Where a piloted rocket appears when it teleports in: below and in front of the pad. */
  padArriveRocket: new THREE.Vector3(0, -15, 7),
  /** Landing pad (once built): a deck at the end of a long walkway behind the station, where the rocket is built and lands. */
  landingPad: new THREE.Vector3(0, -1.4, -18),
  /** Where the first rocket sits on the landing pad, nose pointing away from the station (-z). */
  rocketPark: new THREE.Vector3(0, -0.1, -18),
  /** Sweeper Drone drop-off (once bought): a hopper hanging off the hub's front right corner, below the counter. */
  droneDrop: new THREE.Vector3(4.2, -4.2, 3.8),
  /** The freight wharf's berth, out to port in front of the hub: where the colony freighter's centre sits when clamped alongside. */
  freight: new THREE.Vector3(...P.FREIGHT_COLLAR),
};

/** Where rocket k sits on its berth: the first on the main pad, the rest on decks round it. */
export const BERTHS: THREE.Vector3[] = [
  STATION.rocketPark.clone(),
  ...BERTH_ANGLES.map((a) => STATION.rocketPark.clone().add(new THREE.Vector3(Math.sin(a) * BERTH_RING, 0, -Math.cos(a) * BERTH_RING))),
];
export const berthPos = (k: number) => BERTHS[Math.min(k, BERTHS.length - 1)];

/** Solid parts of the station as it stands now. collide.ts keeps the player and the rocket out of these. */
export const SOLID = {
  boxes: [] as THREE.Box3[],
  /** Height of the crew ring, or null before it is built. */
  ringY: null as number | null,
};

// ---------- what the station looks like at a set of upgrade levels ----------

/** How many of `steps` a level has reached. */
const reached = (level: number, steps: number[]) => steps.filter((s) => level >= s).length;

export interface StationPlan {
  lamps: number;
  bottles: number;
  containers: number;
  refinery: number;
  panels: number;
  workshop: 0 | 1 | 2;
  crane: number;
  coils: number;
  /** Fleet hangar modules, one more for most rockets built. */
  hangar: number;
  /** Rocket berths on the landing pad. */
  berths: number;
  control: number;
  crew: boolean;
  teleporter: boolean;
  landingPad: boolean;
  gantry: boolean;
  /** Where you swap tools: built with the first tool after the hand. */
  locker: boolean;
  /** The Sweeper Drones' drop-off hopper. */
  droneDrop: boolean;
}

/** The one place that decides which purchase builds what. */
export function planStation(l: Levels): StationPlan {
  const plan = {
    lamps: 1 + reached(l.quickHands, [1, 3, 6, 10, 15]),
    bottles: reached(l.thrusters, [1, 3, 5, 8, 11, 15]),
    containers: reached(l.cargo, [1, 2, 4, 6, 8, 11, 14, 18, 22, 27, 33, 40]),
    refinery: reached(l.refinery, [1, 4, 8, 13, 20]),
    workshop: (l.scoop > 0 ? 2 : l.claw > 0 ? 1 : 0) as 0 | 1 | 2,
    crane: l.claw > 0 ? 1 + reached(l.clawReach, [2, 5, 8]) : 0,
    coils: l.beam > 0 || l.magnet > 0 ? 2 + reached(l.magnet, [1, 4, 8, 12]) : 0,
    hangar: reached(l.rocket, [1, 2, 3, 4, 6, 8]),
    control: l.orbMagnet > 0 ? 1 + reached(l.orbRadius + l.orbPull, [4, 12, 24]) : 0,
    crew: l.rocket > 0,
    teleporter: l.teleporter > 0,
    landingPad: l.landingPad > 0,
    berths: Math.max(1, l.rocket),
    gantry: l.rocket > 0,
    locker: true,
    droneDrop: l.drones > 0,
  };
  // Every big addition needs more power.
  const big = [plan.refinery > 0, plan.workshop > 0, plan.coils > 0, plan.teleporter, plan.hangar > 0, plan.control > 0, plan.landingPad, plan.crew, plan.droneDrop].filter(Boolean).length;
  return { ...plan, panels: 1 + Math.floor(big / 2) };
}

// ---------- the station itself ----------

interface Section {
  key: string;
  obj: THREE.Object3D;
  target: THREE.Vector3;
  /** 0 to 1 as it pops into place. */
  t: number;
  /** Its bounds around its own position, for sizing the shield. */
  box: THREE.Box3;
}

const _v = new THREE.Vector3();

/** The parts counter. It starts as a kiosk and grows with every upgrade: call setLevels() after each purchase. */
export class Station {
  readonly group = new THREE.Group();
  private sections = new Map<string, Section>();
  private ringYellow = flatMat(COL.yellow);
  private blink = new THREE.MeshBasicMaterial({ color: COL.yellow });
  private glow = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.7 });
  private fire = new THREE.MeshBasicMaterial({ color: COL.trim });
  private hoops = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.9, depthWrite: false });
  private column = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  private clerk = partsMesh(P.clerk());
  private belt = new THREE.Group();
  /** Sold parts riding the conveyor into the counter. */
  readonly sale = new SaleBelt();
  private beltRun = 0;
  private time = 0;
  private beamT = 1;
  /** How far the always-there parts (hub, counter, dock) reach. */
  private baseReach = 0;
  private lockerBuilt = false;
  /** The shield radius the station grows it towards. */
  shieldTarget = SHIELD.minRadius;

  constructor(scene: THREE.Scene) {
    this.group.add(partsMesh([...P.hub(), ...P.counter(), ...P.dockArm(), ...P.freightPort()]));
    this.clerk.position.set(0, -1.1, 2.62);
    this.group.add(this.clerk);

    // Conveyor slats, running from the dock to the counter.
    const slat = new THREE.BoxGeometry(0.5, 0.04, 0.12);
    for (let i = 0; i < 10; i++) this.belt.add(new THREE.Mesh(slat, flatMat(COL.yellow)));
    this.belt.position.y = -2.05;
    this.group.add(this.belt, this.sale.group);

    // Dock ring: 16 segments of hazard tape. The yellow ones flash when the hold is full.
    const r = STATION.dockRadius * 0.8;
    const arc = (Math.PI * 2) / 16;
    const yellow: Geo[] = [];
    const ink: Geo[] = [];
    for (let k = 0; k < 16; k++) (k % 2 ? ink : yellow).push(part(new THREE.TorusGeometry(r, 0.2, 6, 3, arc), '#FFFFFF', [0, 0, 0], [0, 0, k * arc]));
    const dock = new THREE.Group();
    dock.add(new THREE.Mesh(merge(yellow), this.ringYellow), new THREE.Mesh(merge(ink), flatMat(COL.ink)), partsMesh(P.dockClamps(r)));
    dock.position.copy(STATION.dock);
    this.group.add(dock);

    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('Dock', COL.way, '#FFFFFF') }));
    label.scale.set(2.4, 1.05, 1);
    label.position.copy(STATION.dock).add(_v.set(0, r + 1.1, 0));
    this.group.add(label);

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.92), new THREE.MeshBasicMaterial({ map: signTexture('Parts', COL.yellow, COL.ink), transparent: true }));
    sign.position.set(0, 2.02, 2.98);
    this.group.add(sign, partsMesh([rod([-0.7, 1.5, 2.8], [-0.7, 2.1, 2.92], 0.05, COL.dark), rod([0.7, 1.5, 2.8], [0.7, 2.1, 2.92], 0.05, COL.dark)]));

    // Freight wharf sign, on a frame over the baler
    const fsign = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.85), new THREE.MeshBasicMaterial({ map: signTexture('Freight', COL.yellow, COL.ink), transparent: true }));
    fsign.position.set(-3.2, -0.25, 4.95);
    this.group.add(fsign, partsMesh([rod([-4.0, -1.3, 4.85], [-4.0, -0.2, 4.9], 0.05, COL.dark), rod([-2.4, -1.3, 4.85], [-2.4, -0.2, 4.9], 0.05, COL.dark)]));

    scene.add(this.group);
    this.baseReach = boxReach(new THREE.Box3().setFromObject(this.group));
  }

  /** Build whatever these upgrade levels call for. New sections pop into place unless `instant`. */
  setLevels(levels: Levels, instant = false) {
    const p = planStation(levels);
    const keep = new Set<string>();
    const boxes: THREE.Box3[] = [];
    const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => boxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
    /** Add or keep a section. `key` changes when its shape does. */
    const put = (id: string, key: string | number | boolean, at: V3, build: () => THREE.Object3D) => {
      keep.add(id);
      const old = this.sections.get(id);
      const k = String(key);
      if (old?.key === k) {
        old.target.set(...at);
        if (instant) old.obj.position.copy(old.target);
        return;
      }
      if (old) this.drop(old);
      const obj = build();
      const box = new THREE.Box3().setFromObject(obj);
      obj.position.set(...at);
      this.group.add(obj);
      this.sections.set(id, { key: k, obj, target: new THREE.Vector3(...at), t: instant ? 1 : 0, box });
      if (!instant) obj.scale.setScalar(0.01);
    };

    solid(-1.85, -1.8, 0, 1.85, 1.55, 2.95); // counter booth
    solid(P.WHARF.x0, P.WHARF.deckY - 0.65, P.WHARF.z0, P.WHARF.x1, P.WHARF.deckY, P.WHARF.z1); // freight wharf deck
    solid(-3.7, P.WHARF.deckY, 2.7, -2.1, P.WHARF.deckY + 2.1, 4.9); // baler

    put('lamps', p.lamps, [0, 0, 0], () => this.buildLamps(p.lamps));
    if (p.bottles) put('bottles', p.bottles, [0, 0, 0], () => partsMesh(P.bottles(p.bottles)));

    // Sideways: cargo to port, refinery to starboard, solar wings outside both.
    const END = 3.3;
    const rack = p.containers ? Math.ceil(p.containers / 4) * P.RACK_COLUMN + 0.3 : 0;
    if (p.containers) {
      put('cargo', p.containers, [-END, 0, 0], () => partsMesh(P.cargoRack(p.containers)));
      solid(-END - rack, -1.8, -1.6, -END, 1.8, 1.6);
    }
    const ref = p.refinery ? P.refineryLength(p.refinery) : 0;
    if (p.refinery) {
      put('refinery', p.refinery, [END, 0, 0], () => this.buildRefinery(p.refinery));
      solid(END, p.refinery >= 5 ? -2.6 : -1.4, -1.35, END + ref, 2.6, 1.35);
      if (p.refinery >= 4) solid(END + 5.2, 2.6, -0.7, END + 6.3, 5.3, 0.7);
    }
    for (const s of [-1, 1]) {
      const x = END + (s < 0 ? rack : ref);
      put(`wing${s}`, p.panels, [s * x, 0, 0], () => {
        const m = partsMesh(P.wing(p.panels));
        m.rotation.z = s < 0 ? Math.PI : 0; // turned, not mirrored, so the cells still face front
        return m;
      });
      const a = s * (x + 0.75);
      const b = s * (x + 0.75 + p.panels * 2.45);
      solid(Math.min(a, b), -3.3, -0.1, Math.max(a, b), 3.3, 0.1);
    }

    // Upwards: each section stands on the last.
    const base = 2.15;
    let y = base;
    if (p.workshop) {
      put('workshop', p.workshop, [0, y, 0], () => partsMesh(P.workshop(p.workshop === 2)));
      put('crane', p.crane, [-1.95, y + 0.5, 0.9], () => buildCrane(p.crane));
      solid(-1.7, y, -1.4, p.workshop === 2 ? 3.1 : 1.7, y + P.WORKSHOP_HEIGHT, 1.4);
      y += P.WORKSHOP_HEIGHT - 0.2;
    }
    const tower = y;
    if (p.coils) {
      put('coils', p.coils, [0, y, 0], () => partsMesh(P.coils(p.coils)));
      y += P.COIL_HEIGHT;
    }
    if (p.hangar) {
      put('hangar', p.hangar, [0, y, 0], () => partsMesh(P.hangar(p.hangar)));
      y += P.HANGAR_HEIGHT;
    }
    SOLID.ringY = null;
    if (p.crew) {
      put('crew', true, [0, y, 0], buildCrew);
      SOLID.ringY = y + P.CREW_HEIGHT / 2;
      y += P.CREW_HEIGHT;
    }
    if (p.control) {
      put('control', p.control, [0, y, 0], () => this.buildControl(p.control));
      y += P.CONTROL_HEIGHT;
    }
    if (y > tower) solid(-1.8, tower, -1.8, 1.8, y, 1.8);
    put('mast', p.control > 0, [0, y, 0], () => this.buildMast(p.control > 0));

    // The locker hangs in front of the workshop (the first thing on top of the hub), or off the hub before that.
    this.lockerBuilt = p.locker;
    if (p.locker) put('locker', p.workshop > 0 ? 2 : 1, STATION.locker.toArray() as V3, () => this.buildLocker(p.workshop > 0));

    // The two pads stay put: teleports and the parked rocket depend on where they are.
    if (p.teleporter) put('teleporter', true, STATION.pad.toArray() as V3, () => this.buildTeleporter());
    if (p.landingPad) put('landingPad', p.berths, STATION.landingPad.toArray() as V3, () => this.buildLandingPad(p.berths));
    if (p.gantry) put('gantry', true, STATION.landingPad.toArray() as V3, () => partsMesh(gantry()));
    if (p.droneDrop) put('droneDrop', true, STATION.droneDrop.toArray() as V3, () => this.buildDroneDrop());

    for (const [id, s] of this.sections) {
      if (keep.has(id)) continue;
      this.drop(s);
      this.sections.delete(id);
    }
    SOLID.boxes = boxes;

    // The shield covers everything built, with a little room to spare.
    let reach = this.baseReach;
    for (const s of this.sections.values()) reach = Math.max(reach, boxReach(s.box, s.target));
    this.shieldTarget = Math.max(SHIELD.minRadius, reach + SHIELD_MARGIN);
    if (instant) setShieldRadius(this.shieldTarget);
  }

  /** A column of light and rising hoops over the pad: someone just teleported in. */
  padFlash() {
    this.beamT = 0;
  }

  isDocked(p: THREE.Vector3) {
    return p.distanceTo(STATION.dock) < STATION.dockRadius;
  }

  /** At the tool locker (and it is built). */
  isAtLocker(p: THREE.Vector3) {
    return this.lockerBuilt && p.distanceTo(STATION.locker) < STATION.lockerRadius;
  }

  update(dt: number, docked: boolean, cargoFull: boolean) {
    this.time += dt;
    // The shield swells (or shrinks) to its new size over a couple of seconds, sweeping scrap out.
    if (SHIELD.radius !== this.shieldTarget) {
      const r = SHIELD.radius + (this.shieldTarget - SHIELD.radius) * (1 - Math.exp(-1.5 * dt));
      setShieldRadius(Math.abs(r - this.shieldTarget) < 0.01 ? this.shieldTarget : r);
    }
    const t = this.time;
    // Hold full: the yellow tape flashes white.
    this.ringYellow.color.set(cargoFull && Math.sin(t * 10) > 0 ? COL.white : COL.yellow);
    this.blink.color.set(Math.sin(t * 3) > 0 ? COL.yellow : COL.dark);
    this.fire.color.set(Math.sin(t * 5) + Math.sin(t * 7.3) > 0 ? COL.trim : COL.yellow);

    // The clerk bobs, and leans out when you dock. The belt speeds up too.
    this.clerk.position.y = -1.1 + Math.sin(t * 2) * 0.03;
    this.clerk.rotation.set(docked ? 0.18 : 0, Math.sin(t * 0.6) * (docked ? 0.08 : 0.5), 0);
    // While a sale rides the belt it runs at the sale's speed, so the parts move with the slats.
    const speed = this.sale.busy ? SALE_SPEED : docked ? 1.6 : 0.35;
    this.beltRun += dt * speed;
    const run = this.beltRun;
    this.belt.children.forEach((c, i) => (c.position.z = 7.2 - ((((run + i * 0.42) % 4.2) + 4.2) % 4.2)));
    this.sale.update(dt, speed);

    for (const [id, s] of this.sections) {
      if (s.t < 1) {
        // Pop in with a little overshoot.
        s.t = Math.min(1, s.t + dt / 0.6);
        const k = s.t - 1;
        s.obj.scale.setScalar(1 + 2.7 * k * k * k + 1.7 * k * k);
      }
      s.obj.position.lerp(s.target, 1 - Math.exp(-6 * dt));
      if (id === 'crew') s.obj.children[1].rotation.y += dt * 0.12;
      if (id === 'mast' || id === 'control') s.obj.getObjectByName('turn')?.rotateY(dt * 0.4);
      if (id === 'crane') poseCrane(s.obj, t);
      if (id === 'teleporter') this.poseTeleporter(s.obj, dt);
    }
  }

  private drop(s: Section) {
    this.group.remove(s.obj);
    s.obj.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }

  /** Lamps strung across the counter. */
  private buildLamps(n: number) {
    const g = new THREE.Group();
    const bulbs: Geo[] = [];
    for (let i = 0; i < n; i++) bulbs.push(ball(0.1, '#FFFFFF', [(i - (n - 1) / 2) * 0.6, 0.74, 3.7]));
    g.add(new THREE.Mesh(merge(bulbs), new THREE.MeshBasicMaterial({ color: COL.beam })), partsMesh([rod([-1.9, 0.86, 3.7], [1.9, 0.86, 3.7], 0.02, COL.ink, 4)]));
    return g;
  }

  private buildRefinery(size: number) {
    const g = new THREE.Group();
    g.add(partsMesh(P.refinery(size)), new THREE.Mesh(merge([0, 1, 2].map((i) => box(0.18, 0.56, 0.06, '#FFFFFF', [1.5 + i * 0.25, 0.65, 0.98]))), this.fire));
    return g;
  }

  /** Control room with a turning dish that grows as the magnets are upgraded. */
  private buildControl(size: number) {
    const g = new THREE.Group();
    const turn = partsMesh(P.dish(0.9 + size * 0.28));
    turn.name = 'turn';
    turn.position.set(0, P.CONTROL_HEIGHT - 0.1, 0);
    g.add(partsMesh(P.controlRoom()), turn);
    return g;
  }

  private buildMast(high: boolean) {
    const g = new THREE.Group();
    const a = partsMesh(P.antennas());
    if (high) a.position.set(-1.1, -0.25, -0.6);
    const lamp = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), this.blink);
    lamp.position.set(0.35, 3.0, -0.2).add(a.position);
    g.add(a, lamp);
    if (!high) {
      const d = partsMesh(P.dish(0.75));
      d.name = 'turn';
      d.position.set(-0.1, 0.2, 0.3);
      g.add(d);
    }
    return g;
  }

  /** A small hazard-tape ring with a Tools sign, braced to the workshop's front corner (or the hub's). Origin at the ring's centre. */
  private buildLocker(workshop: boolean) {
    const g = new THREE.Group();
    const r = 1.25;
    const arc = (Math.PI * 2) / 12;
    const tape: Geo[] = [];
    for (let k = 0; k < 12; k++) tape.push(part(new THREE.TorusGeometry(r, 0.15, 6, 3, arc), k % 2 ? COL.ink : COL.yellow, [0, 0, 0], [0, 0, k * arc]));
    // The workshop's front left corner, in the ring's own frame.
    const wx = 1.6 - STATION.locker.x;
    const wz = 1.3 - STATION.locker.z;
    const d = r * Math.SQRT1_2;
    g.add(
      partsMesh([
        ...tape,
        ...P.dockClamps(r),
        rod([-d, -d, 0], [wx, (workshop ? 3.0 : 2.15) - STATION.locker.y, wz], 0.08, COL.dark),
        rod([-r, 0.2, 0], [wx, (workshop ? 3.9 : 2.15) - STATION.locker.y, wz], 0.08, COL.dark),
        // a shelf of spare tools under the ring: a glove, a claw, a scoop
        rod([0, -r, 0], [0, -r - 0.5, 0], 0.05, COL.dark),
        box(1.3, 0.08, 0.5, COL.metal, [0, -r - 0.55, 0]),
        box(0.26, 0.3, 0.2, COL.trim, [-0.4, -r - 0.36, 0]),
        box(0.12, 0.34, 0.12, COL.yellow, [0, -r - 0.34, 0]),
        cylY(0.18, 0.12, 0.2, COL.cuff, [0.4, -r - 0.41, 0], 8),
      ]),
    );
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('Tools', COL.yellow, COL.ink) }));
    label.scale.set(1.9, 0.83, 1);
    label.position.set(0, r + 0.85, 0);
    g.add(label);
    return g;
  }

  private buildDroneDrop() {
    const g = new THREE.Group();
    // Braced back to the hub's lower front corner.
    const strut = _v.set(1.6, -1.6, 1.8).sub(STATION.droneDrop).toArray() as V3;
    g.add(partsMesh(P.droneHopper(strut)));
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture('Drones', COL.yellow, COL.ink) }));
    sign.scale.set(2.0, 0.88, 1);
    sign.position.set(0, P.HOPPER_MOUTH + 1.1, 0);
    g.add(sign);
    return g;
  }

  private buildTeleporter() {
    const g = new THREE.Group();
    g.add(partsMesh(teleporter(-2.0 - STATION.pad.y)));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24).rotateX(-Math.PI / 2), this.glow);
    glow.position.y = 0.26;
    // A slotted ring that turns on the plate
    const dial = partsMesh([hoopY(1.35, 0.05, COL.dark, undefined, 24, 4), hoopY(0.6, 0.04, COL.dark, undefined, 16, 4), ...Array.from({ length: 6 }, (_, i) => box(0.12, 0.05, 0.5, COL.trim, [0, 0, 1.0]).rotateY((i * Math.PI) / 3))]);
    dial.name = 'dial';
    dial.position.y = 0.3;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 3, 16, 1, true).translate(0, 1.5, 0), this.column);
    column.name = 'column';
    column.position.y = 0.25;
    const hoops = new THREE.Group();
    hoops.name = 'hoops';
    const geo = new THREE.TorusGeometry(1.75, 0.05, 5, 32).rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) hoops.add(new THREE.Mesh(geo, this.hoops));
    g.add(glow, dial, column, hoops);
    return g;
  }

  private poseTeleporter(g: THREE.Object3D, dt: number) {
    this.beamT = Math.min(1, this.beamT + dt / 0.9);
    const b = this.beamT;
    const live = b < 1;
    this.glow.opacity = live ? 1 : 0.55 + 0.25 * Math.sin(this.time * 2.5);
    g.getObjectByName('dial')!.rotation.y += dt * (live ? 9 : 0.5);
    const c = g.getObjectByName('column')!;
    c.visible = live;
    c.scale.set(1 - 0.4 * b, 0.3 + b * 1.2, 1 - 0.4 * b);
    this.column.opacity = 0.7 * (1 - b);
    const hoops = g.getObjectByName('hoops')!;
    hoops.visible = live;
    this.hoops.opacity = 1 - b * b;
    hoops.children.forEach((h, i) => (h.position.y = 0.35 + Math.max(0, b * 1.5 - i * 0.22) * 2.6));
  }

  /** The main pad, plus a smaller deck round it for each rocket after the first, each with its number. */
  private buildLandingPad(berths: number) {
    const g = new THREE.Group();
    const posts: Geo[] = [];
    const bulbs: Geo[] = [];
    const extra: Geo[] = [];
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const p: V3 = [Math.sin(a) * (DECK + 0.02), 0, Math.cos(a) * (DECK + 0.02)];
      posts.push(cylY(0.1, 0.14, 0.34, COL.dark, [p[0], 0.3, p[2]], 6));
      bulbs.push(ball(0.14, '#FFFFFF', [p[0], 0.54, p[2]], 0));
    }
    const plates: { at: V3; n: number }[] = [{ at: [-2.3, 2.0, -2.3], n: 1 }];
    for (let k = 1; k < berths; k++) {
      const a = BERTH_ANGLES[k - 1];
      const c: V3 = [Math.sin(a) * BERTH_RING, 0, -Math.cos(a) * BERTH_RING];
      for (const geo of berthDeck([-c[0], 0, -c[2]])) extra.push(geo.translate(c[0], c[1], c[2]));
      // A post with a light on the far side of the deck, and the berth's number over it.
      const ox = Math.sin(a) * 2.5;
      const oz = -Math.cos(a) * 2.5;
      extra.push(cylY(0.07, 0.09, 1.2, COL.dark, [c[0] + ox, 0.75, c[2] + oz], 6));
      bulbs.push(ball(0.13, '#FFFFFF', [c[0] + ox, 1.42, c[2] + oz], 0));
      plates.push({ at: [c[0] + ox, 2.0, c[2] + oz], n: k + 1 });
    }
    extra.push(cylY(0.07, 0.09, 1.2, COL.dark, [-2.3, 0.75, -2.3], 6));
    g.add(partsMesh([...landingPad(-2.0 - STATION.landingPad.z), ...posts, ...extra]), new THREE.Mesh(merge(bulbs), this.blink));
    for (const p of plates) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(String(p.n), COL.yellow, COL.ink) }));
      s.scale.set(1.3, 0.57, 1);
      s.position.set(...p.at);
      g.add(s);
    }
    return g;
  }
}

// ---------- moving sections ----------

/** Yard crane on the workshop's corner. Longer with Claw Reach. */
function buildCrane(size: number) {
  const g = new THREE.Group();
  const l1 = 1.3 + size * 0.3;
  const l2 = 1.1 + size * 0.28;
  g.add(partsMesh([cylY(0.34, 0.42, 0.5, COL.dark, [0, 0, 0], 8), cylY(0.4, 0.4, 0.14, COL.yellow, [0, 0.3, 0], 8)]));
  const turret = new THREE.Group();
  turret.name = 'turret';
  turret.position.y = 0.45;
  // Booms run along -x
  const b1 = new THREE.Group();
  b1.name = 'b1';
  b1.add(partsMesh([box(l1, 0.26, 0.24, COL.yellow, [-l1 / 2, 0, 0]), box(l1 * 0.6, 0.12, 0.28, COL.ink, [-l1 / 2, 0, 0]), rod([-0.2, -0.22, 0.2], [-l1 * 0.7, -0.14, 0.2], 0.05, COL.metal), ball(0.22, COL.dark)]));
  const b2 = new THREE.Group();
  b2.name = 'b2';
  b2.position.x = -l1;
  b2.add(partsMesh([box(l2, 0.2, 0.18, COL.trim, [-l2 / 2, 0, 0]), ball(0.19, COL.dark)]));
  const claw: Geo[] = [cylY(0.12, 0.16, 0.24, COL.dark, [-l2, -0.12, 0], 8)];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3;
    const c = Math.cos(a);
    const s = Math.sin(a);
    claw.push(rod([-l2 + c * 0.1, -0.2, s * 0.1], [-l2 + c * 0.34, -0.45, s * 0.34], 0.045, COL.dark), rod([-l2 + c * 0.34, -0.45, s * 0.34], [-l2 + c * 0.16, -0.74, s * 0.16], 0.045, COL.yellow));
  }
  b2.add(partsMesh(claw));
  b1.add(b2);
  turret.add(b1);
  g.add(turret);
  poseCrane(g, 0);
  return g;
}

function poseCrane(g: THREE.Object3D, t: number) {
  g.getObjectByName('turret')!.rotation.y = 0.35 + Math.sin(t * 0.23) * 0.4;
  g.getObjectByName('b1')!.rotation.z = -0.62 + Math.sin(t * 0.31) * 0.1;
  g.getObjectByName('b2')!.rotation.z = 0.75 + Math.sin(t * 0.4) * 0.15;
}

/** children[1] is the part that spins. */
function buildCrew() {
  const g = new THREE.Group();
  const ring = partsMesh(P.crewRing());
  ring.position.y = P.CREW_HEIGHT / 2;
  g.add(partsMesh(P.crewCore()), ring);
  return g;
}

/** A road sign drawn on a canvas, once the font is ready. */
export function signTexture(text: string, bg: string, fg: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
    const ctx = canvas.getContext('2d')!;
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    ctx.clearRect(0, 0, 256, 112);
    ctx.fillStyle = bg;
    rr(0, 0, 256, 112, 22);
    ctx.fill();
    ctx.strokeStyle = fg;
    ctx.lineWidth = 6;
    rr(11, 11, 234, 90, 13);
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = '800 56px Overpass';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 62); // Overpass sits high; nudge down
    tex.needsUpdate = true;
  };
  document.fonts.load('800 56px Overpass').then(draw, draw);
  return tex;
}
