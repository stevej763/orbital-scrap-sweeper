import * as THREE from 'three';
import { COL, flatMat, merge, part, partsMesh } from '../engine/lowpoly';
import { ball, box, cylY, hoopY, rod, type Geo, type V3 } from '../engine/shapes';
import type { Levels } from './economy';
import { DECK, gantry, landingPad, teleporter } from './padParts';
import * as P from './stationParts';

export const STATION = {
  dock: new THREE.Vector3(0, 0, 7.5),
  dockRadius: 2.8,
  spawn: new THREE.Vector3(0, 0.5, 30),
  /** Teleporter pad (once built): hangs under the station. Where you appear, standing over it. */
  pad: new THREE.Vector3(0, -7, 0),
  padArrive: new THREE.Vector3(0, -5.3, 0.6),
  /** Where a piloted rocket appears when it teleports in: below and in front of the pad. */
  padArriveRocket: new THREE.Vector3(0, -10, 7),
  /** Landing pad (once built): a deck on a walkway out behind the station, where the rocket is built and parked. */
  landingPad: new THREE.Vector3(0, -1.4, -10),
  /** Where the rocket sits on the landing pad, nose pointing away from the station (-z). */
  rocketPark: new THREE.Vector3(0, -0.1, -10),
};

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
  droneBays: number;
  control: number;
  crew: boolean;
  teleporter: boolean;
  landingPad: boolean;
  gantry: boolean;
}

/** The one place that decides which purchase builds what. */
export function planStation(l: Levels): StationPlan {
  const plan = {
    lamps: 1 + reached(l.quickHands, [1, 3, 6, 10, 15]),
    bottles: reached(l.thrusters, [1, 3, 5, 8, 11, 15]),
    containers: reached(l.cargo, [1, 2, 4, 6, 8, 11, 14, 18, 22, 27, 33, 40]),
    refinery: reached(l.refinery, [1, 4, 8, 13, 20]),
    workshop: (l.scoop > 0 ? 2 : l.claw > 0 ? 1 : 0) as 0 | 1 | 2,
    crane: l.claw > 0 ? 1 + reached(l.longArm, [2, 5, 8]) : 0,
    coils: l.beam > 0 ? 2 + reached(l.magnet, [1, 4, 8, 12]) : 0,
    droneBays: reached(l.drone, [1, 2, 4, 7, 11, 16]),
    control: l.orbMagnet > 0 ? 1 + reached(l.orbRadius + l.orbPull, [4, 12, 24]) : 0,
    crew: l.rocket > 0,
    teleporter: l.teleporter > 0,
    landingPad: l.landingPad > 0,
    gantry: l.rocket > 0,
  };
  // Every big addition needs more power.
  const big = [plan.refinery > 0, plan.workshop > 0, plan.coils > 0, plan.teleporter, plan.droneBays > 0, plan.control > 0, plan.landingPad, plan.crew].filter(Boolean).length;
  return { ...plan, panels: 1 + Math.floor(big / 2) };
}

// ---------- the station itself ----------

interface Section {
  key: string;
  obj: THREE.Object3D;
  target: THREE.Vector3;
  /** 0 to 1 as it pops into place. */
  t: number;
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
  private time = 0;
  private beamT = 1;

  constructor(scene: THREE.Scene) {
    this.group.add(partsMesh([...P.hub(), ...P.counter(), ...P.dockArm()]));
    this.clerk.position.set(0, -1.1, 2.62);
    this.group.add(this.clerk);

    // Conveyor slats, running from the dock to the counter.
    const slat = new THREE.BoxGeometry(0.5, 0.04, 0.12);
    for (let i = 0; i < 10; i++) this.belt.add(new THREE.Mesh(slat, flatMat(COL.yellow)));
    this.belt.position.y = -2.05;
    this.group.add(this.belt);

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

    scene.add(this.group);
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
      obj.position.set(...at);
      this.group.add(obj);
      this.sections.set(id, { key: k, obj, target: new THREE.Vector3(...at), t: instant ? 1 : 0 });
      if (!instant) obj.scale.setScalar(0.01);
    };

    solid(-1.85, -1.8, 0, 1.85, 1.55, 2.95); // counter booth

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
    if (p.droneBays) {
      put('hangar', p.droneBays, [0, y, 0], () => partsMesh(P.hangar(p.droneBays)));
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

    // The two pads stay put: teleports and the parked rocket depend on where they are.
    if (p.teleporter) put('teleporter', true, STATION.pad.toArray() as V3, () => this.buildTeleporter());
    if (p.landingPad) put('landingPad', true, STATION.landingPad.toArray() as V3, () => this.buildLandingPad());
    if (p.gantry) put('gantry', true, STATION.landingPad.toArray() as V3, () => partsMesh(gantry()));

    for (const [id, s] of this.sections) {
      if (keep.has(id)) continue;
      this.drop(s);
      this.sections.delete(id);
    }
    SOLID.boxes = boxes;
  }

  /** A column of light and rising hoops over the pad: someone just teleported in. */
  padFlash() {
    this.beamT = 0;
  }

  isDocked(p: THREE.Vector3) {
    return p.distanceTo(STATION.dock) < STATION.dockRadius;
  }

  update(dt: number, docked: boolean, cargoFull: boolean) {
    this.time += dt;
    const t = this.time;
    // Hold full: the yellow tape flashes white.
    this.ringYellow.color.set(cargoFull && Math.sin(t * 10) > 0 ? COL.white : COL.yellow);
    this.blink.color.set(Math.sin(t * 3) > 0 ? COL.yellow : COL.dark);
    this.fire.color.set(Math.sin(t * 5) + Math.sin(t * 7.3) > 0 ? COL.trim : COL.yellow);

    // The clerk bobs, and leans out when you dock. The belt speeds up too.
    this.clerk.position.y = -1.1 + Math.sin(t * 2) * 0.03;
    this.clerk.rotation.set(docked ? 0.18 : 0, Math.sin(t * 0.6) * (docked ? 0.08 : 0.5), 0);
    const run = t * (docked ? 1.6 : 0.35);
    this.belt.children.forEach((c, i) => (c.position.z = 7.2 - ((((run + i * 0.42) % 4.2) + 4.2) % 4.2)));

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

  private buildLandingPad() {
    const g = new THREE.Group();
    const posts: Geo[] = [];
    const bulbs: Geo[] = [];
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const p: V3 = [Math.sin(a) * (DECK + 0.02), 0, Math.cos(a) * (DECK + 0.02)];
      posts.push(cylY(0.1, 0.14, 0.34, COL.dark, [p[0], 0.3, p[2]], 6));
      bulbs.push(ball(0.14, '#FFFFFF', [p[0], 0.54, p[2]], 0));
    }
    g.add(partsMesh([...landingPad(-2.0 - STATION.landingPad.z), ...posts]), new THREE.Mesh(merge(bulbs), this.blink));
    return g;
  }
}

// ---------- moving sections ----------

/** Yard crane on the workshop's corner. Longer with Long Arm. */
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
function signTexture(text: string, bg: string, fg: string) {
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
