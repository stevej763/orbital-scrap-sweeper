import * as THREE from 'three';
import { COL, flatMat, merge, part, partsMesh } from '../engine/lowpoly';
import { ball, box, cylY, cylZ, type Geo, type V3 } from '../engine/shapes';

/**
 * The colony freighter: a council skip carrier about 13 m long. Six freight skips ride in an open
 * cargo well under clamshell doors. Nose along +z (so Object3D.lookAt points it), cargo well on top
 * (+y), three gimballed engines at the back and four landing legs that fold flat along the tail.
 * It lands standing on its tail, so the legs reach back past the engines.
 */
export interface FreighterModel {
  group: THREE.Group;
  /** Engine flames, 0 off to 1 full. `time` makes them flicker and the bells gimbal. */
  setThrust(k: number, time: number): void;
  /** 0 folded flat for flight, 1 out for landing. */
  setLegs(k: number): void;
  /** 0 shut, 1 open. */
  setDoors(k: number): void;
  /** Skips aboard, 0 to 6, filled in slot order. `lift` raises the last one out (unloading), 0 to 1. */
  setCargo(n: number, lift?: number): void;
  /** Steering jets: the way the ship is being pushed, in its own frame. Zero for none. */
  setRcs(dir: THREE.Vector3, time: number): void;
  /** Beacons and the cab lights. */
  tick(time: number): void;
  /** Skip slots in the ship's own frame, in loading order. */
  slots: THREE.Vector3[];
}

/** Engine exit to model origin, along the hull. */
export const ENGINE_END = 5.9;
/** Feet to model origin when the legs are out: how high the ship stands on its tail. */
export const FREIGHTER_STAND = 6.75;
/** Half the hull's width: the side that comes against the wharf. */
export const FREIGHTER_HALF_WIDTH = 1.85;
/** Where the docking clamps take hold, in the ship's own frame (both sides). */
export const HARDPOINTS: V3[] = [
  [1.9, 1.15, 3.0],
  [1.9, 1.15, -3.0],
];

const R = Math.PI / 2;
const DIAG = [R / 2, R / 2 + R, R / 2 + 2 * R, R / 2 + 3 * R];
const SKIP_COLOURS = [COL.trim, COL.yellow, COL.hull, COL.solar, COL.trim, COL.yellow];

/** A freight skip: 1.45 wide, 1.0 tall, 1.75 long, sitting on its base. Shared with the wharf. */
export function skipParts(i: number): Geo[] {
  const c = SKIP_COLOURS[i % SKIP_COLOURS.length];
  const line = c === COL.hull || c === COL.yellow ? COL.ink : COL.hull;
  return [
    box(1.45, 0.92, 1.75, c, [0, 0.5, 0]),
    box(1.5, 0.08, 1.8, COL.dark, [0, 0.04, 0]),
    // corner posts, top rails and lifting eyes for the crane
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.1, 1.0, 0.1, COL.dark, [sx * 0.7, 0.5, sz * 0.85]))),
    box(1.5, 0.08, 0.1, COL.dark, [0, 0.96, 0.85]),
    box(1.5, 0.08, 0.1, COL.dark, [0, 0.96, -0.85]),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.14, 0.06, 0.14, COL.yellow, [sx * 0.62, 1.01, sz * 0.75]))),
    // ribs and a council stripe
    ...[-0.45, 0, 0.45].flatMap((z) => [box(0.04, 0.7, 0.08, COL.dark, [0.74, 0.5, z]), box(0.04, 0.7, 0.08, COL.dark, [-0.74, 0.5, z])]),
    box(0.03, 0.14, 1.2, line, [0.745, 0.7, 0]),
    box(0.03, 0.14, 1.2, line, [-0.745, 0.7, 0]),
  ];
}

export function skipMesh(i: number) {
  return partsMesh(skipParts(i));
}

// ---------- the hull ----------

function cab(): Geo[] {
  const p: Geo[] = [
    cylZ(1.85, 1.55, 2.1, COL.hull, [0, 0, 4.25], 8),
    cylZ(1.55, 0.7, 1.3, COL.trim, [0, 0, 5.95], 8),
    cylZ(0.7, 0.45, 0.35, COL.ink, [0, 0, 6.75], 8),
    cylZ(0.18, 0.18, 0.5, COL.metal, [0, 0, 7.1], 6),
    cylZ(1.9, 1.9, 0.12, COL.ink, [0, 0, 3.2], 8),
    cylZ(1.62, 1.62, 0.16, COL.cuff, [0, 0, 5.25], 8),
    // windscreen: four panes in a dark frame, looking ahead and up
    box(2.3, 0.7, 0.9, COL.ink, [0, 1.05, 4.75], [0.55, 0, 0]),
    ...[-0.85, -0.29, 0.29, 0.85].map((x) => box(0.5, 0.52, 0.08, COL.solar, [x, 1.22, 5.08], [-0.9, 0, 0])),
    box(0.1, 0.45, 1.0, COL.solar, [-1.7, 0.6, 4.4]),
    box(0.1, 0.45, 1.0, COL.solar, [1.7, 0.6, 4.4]),
    // beacon bar and roof vents
    box(1.6, 0.14, 0.3, COL.dark, [0, 1.62, 3.85]),
    ...[-0.3, 0, 0.3].map((x) => box(0.16, 0.08, 0.5, COL.metal, [x, 1.62, 3.4])),
    // headlamps and a hazard-striped bumper under the nose
    ...[-0.9, 0.9].map((x) => cylZ(0.18, 0.18, 0.12, COL.yellow, [x, -0.85, 5.35], 8)),
    ...Array.from({ length: 6 }, (_, i) => box(0.42, 0.3, 0.2, i % 2 ? COL.ink : COL.yellow, [-1.05 + i * 0.42, -1.2, 5.1])),
  ];
  return p;
}

function well(): Geo[] {
  const p: Geo[] = [
    // belly with a tiled heat shield underneath (it lands tail first, but comes in belly first)
    box(3.6, 1.25, 6.3, COL.hull, [0, -0.85, 0.1]),
    box(3.4, 0.14, 6.1, COL.dark, [0, -1.52, 0.1]),
    ...[-2.2, -1.1, 0, 1.1, 2.2].map((z) => box(3.42, 0.15, 0.04, COL.ink, [0, -1.52, z + 0.1])),
    ...[-0.85, 0, 0.85].map((x) => box(0.04, 0.15, 6.12, COL.ink, [x, -1.52, 0.1])),
    // side walls with ribs, an orange band and a reflective stripe
    ...[-1, 1].flatMap((s) => [
      box(0.18, 1.75, 6.3, COL.hull, [s * 1.76, 0.55, 0.1]),
      box(0.2, 0.34, 6.32, COL.trim, [s * 1.78, -0.25, 0.1]),
      box(0.21, 0.08, 6.32, COL.cuff, [s * 1.78, -0.25, 0.1]),
      ...[-2.9, -0.95, 1.05, 3.05].map((z) => box(0.24, 1.8, 0.14, COL.metal, [s * 1.79, 0.5, z])),
      box(0.22, 0.12, 6.34, COL.yellow, [s * 1.78, 1.4, 0.1]),
    ]),
    // floor and skip guides
    box(3.3, 0.1, 6.1, COL.ink, [0, 0.19, 0.1]),
    ...[-1, 1].flatMap((s) => [-1.95, 0.1, 2.15].map((z) => box(0.08, 0.2, 1.9, COL.yellow, [s * 1.58, 0.3, z]))),
    box(0.1, 0.2, 6.1, COL.yellow, [0, 0.3, 0.1]),
    // bulkheads at each end, with chevrons
    box(3.6, 1.4, 0.22, COL.yellow, [0, 0.75, 3.15]),
    box(3.6, 1.4, 0.22, COL.yellow, [0, 0.75, -3.05]),
    ...[-1.2, -0.4, 0.4, 1.2].map((x) => box(0.3, 1.0, 0.24, COL.ink, [x, 0.75, -3.05], [0, 0, 0.5])),
  ];
  // docking hardpoints, both sides
  for (const [x, y, z] of HARDPOINTS) for (const s of [-1, 1]) p.push(box(0.2, 0.42, 0.5, COL.ink, [s * x, y, z]), box(0.22, 0.2, 0.28, COL.yellow, [s * (x + 0.02), y, z]));
  // number plate on each side
  for (const s of [-1, 1]) p.push(box(0.05, 0.46, 1.3, COL.yellow, [s * 1.88, 0.55, -1.95]), ...[0, 1, 2].map((k) => box(0.06, 0.3, 0.18, COL.ink, [s * 1.89, 0.55, -2.35 + k * 0.32])));
  return p;
}

function tail(): Geo[] {
  const p: Geo[] = [
    cylZ(1.45, 1.85, 1.6, COL.hull, [0, 0, -3.95], 8),
    cylZ(1.5, 1.5, 0.18, COL.dark, [0, 0, -4.82], 8),
    cylZ(1.25, 1.25, 0.1, COL.ink, [0, 0, -4.95], 8),
  ];
  // hazard band round the tail
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    p.push(box(0.6, 0.06, 0.4, i % 2 ? COL.ink : COL.yellow, [0, 1.73, -3.5]).rotateZ(a));
  }
  // four fins on the diagonals, carrying the legs
  for (const a of DIAG) {
    const fin: Geo[] = [
      box(0.14, 0.85, 1.7, COL.trim, [0, 2.15, -3.9]),
      box(0.16, 0.12, 1.72, COL.ink, [0, 2.58, -3.9]),
      box(0.4, 0.35, 0.5, COL.dark, [0, 1.95, -4.55]),
    ];
    p.push(...fin.map((g) => g.rotateZ(a - R)));
  }
  // steering-jet blocks at the tail and behind the cab
  return p;
}

/** Steering jets: [position, outward direction]. Four round the cab, four round the tail. */
const JETS: [V3, V3][] = [];
for (const z of [3.6, -3.4]) {
  JETS.push([[1.95, 0.8, z], [1, 0, 0]], [[-1.95, 0.8, z], [-1, 0, 0]], [[0, 1.75, z], [0, 1, 0]], [[0, -1.65, z], [0, -1, 0]]);
}

// ---------- the ship ----------

export function makeFreighter(): FreighterModel {
  const group = new THREE.Group();
  group.add(partsMesh([...cab(), ...well(), ...tail()]));

  // Steering jet blocks with their puffs
  const puffMat = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.75, depthWrite: false });
  const jets = JETS.map(([p, n]) => {
    const o = new THREE.Group();
    o.position.set(...p);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n));
    o.add(partsMesh([box(0.36, 0.2, 0.36, COL.dark), ...[-0.1, 0.1].map((x) => cylY(0.05, 0.07, 0.1, COL.metal, [x, 0.14, 0], 6))]));
    const puff = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.9, 6).rotateX(Math.PI).translate(0, 0.62, 0), puffMat);
    puff.visible = false;
    o.add(puff);
    group.add(o);
    return { n: new THREE.Vector3(...n), puff };
  });

  // Three engines on gimbals, each with its own flame
  const flameMat = new THREE.MeshBasicMaterial({ color: COL.yellow });
  const coreMat = new THREE.MeshBasicMaterial({ color: COL.beam });
  const engines = ([
    [-0.7, -0.45, 0.46],
    [0.7, -0.45, 0.46],
    [0, 0.6, 0.56],
  ] as const).map(([x, y, r]) => {
    const g = new THREE.Group();
    g.position.set(x, y, -5.0);
    g.add(
      partsMesh([
        ball(0.2, COL.dark, [0, 0, 0.02], 0),
        cylZ(r, r * 0.45, 0.9, COL.dark, [0, 0, -0.45], 10),
        cylZ(r * 0.5, r * 0.5, 0.08, COL.trim, [0, 0, -0.08], 10),
        cylZ(r * 0.92, r * 0.92, 0.02, COL.ink, [0, 0, -0.89], 10),
      ]),
    );
    const flame = new THREE.Group();
    flame.position.z = -0.9;
    const cone = (rr: number, len: number, m: THREE.Material) => new THREE.Mesh(new THREE.ConeGeometry(rr, len, 8).rotateX(-R).translate(0, 0, -len / 2), m);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.05, r * 0.9, 0.5, 8, 1, true).rotateX(R).translate(0, 0, -0.25), new THREE.MeshBasicMaterial({ color: COL.trim, side: THREE.DoubleSide }));
    flame.add(collar, cone(r * 0.85, 2.6, flameMat), cone(r * 0.45, 3.4, coreMat));
    flame.visible = false;
    g.add(flame);
    group.add(g);
    return { g, flame };
  });

  // Landing legs: hinged at the tail, folded forward along the hull, swinging back and out to land
  const legs = DIAG.map((a) => {
    const base = new THREE.Group();
    base.position.set(Math.cos(a) * 2.6, Math.sin(a) * 2.6, -4.4);
    base.rotation.z = a - R; // local +y points straight out from the hull
    const leg = new THREE.Group();
    leg.add(
      partsMesh([
        box(0.5, 0.36, 0.5, COL.dark, [0, 0, 0]),
        box(0.22, 0.18, 3.5, COL.hull, [0, 0.12, 1.85]),
        box(0.24, 0.06, 3.0, COL.trim, [0, 0.23, 1.7]),
        box(0.16, 0.14, 2.2, COL.metal, [0, -0.02, 1.4]),
        cylZ(0.12, 0.12, 0.6, COL.ink, [0, 0.12, 0.7], 6),
      ]),
    );
    const foot = new THREE.Group();
    foot.position.set(0, 0.12, 3.6);
    foot.add(partsMesh([ball(0.14, COL.dark, [0, 0, 0], 0), cylZ(0.42, 0.5, 0.14, COL.yellow, [0, 0, -0.2], 8), cylZ(0.5, 0.5, 0.06, COL.ink, [0, 0, -0.3], 8)]));
    leg.add(foot);
    base.add(leg);
    group.add(base);
    return { leg, foot };
  });

  // Clamshell doors over the well, hinged along the top of each side wall
  const doorParts = (s: number): Geo[] => [
    box(1.78, 0.1, 6.15, COL.metal, [-s * 0.89, 0, 0]),
    ...[-2.2, -0.75, 0.75, 2.2].map((z) => box(1.7, 0.12, 0.12, COL.dark, [-s * 0.89, 0.06, z])),
    box(0.12, 0.13, 6.15, COL.yellow, [-s * 1.72, 0.03, 0]),
    ...Array.from({ length: 8 }, (_, i) => box(0.2, 0.135, 0.38, i % 2 ? COL.ink : COL.yellow, [-s * 1.66, 0.04, -2.7 + i * 0.77])),
    cylZ(0.09, 0.09, 6.15, COL.dark, [0, 0, 0], 6),
  ];
  const doors = [1, -1].map((s) => {
    const d = new THREE.Group();
    d.position.set(s * 1.72, 1.52, 0.1);
    d.add(partsMesh(doorParts(s)));
    group.add(d);
    return { d, s };
  });

  // The skips
  const slots = [2.15, 0.1, -1.95].flatMap((z) => [new THREE.Vector3(0.78, 0.24, z), new THREE.Vector3(-0.78, 0.24, z)]);
  const skips = slots.map((p, i) => {
    const m = skipMesh(i);
    m.position.copy(p);
    m.visible = false;
    group.add(m);
    return m;
  });

  // Beacons on the cab bar and tail fin tips
  const on = new THREE.MeshBasicMaterial({ color: COL.yellow });
  const off = new THREE.MeshBasicMaterial({ color: COL.trim });
  const lamps = [
    ...[-0.55, 0.55].map((x) => new THREE.Vector3(x, 1.76, 3.85)),
    ...DIAG.map((a) => new THREE.Vector3(Math.cos(a) * 1.95, Math.sin(a) * 1.95, -4.85)),
  ].map((p) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), off);
    m.position.copy(p);
    group.add(m);
    return m;
  });
  const heads = new THREE.Mesh(merge([-0.9, 0.9].map((x) => part(new THREE.CircleGeometry(0.14, 8), '#FFFFFF', [x, -0.85, 5.42]))), new THREE.MeshBasicMaterial({ color: COL.beam }));
  group.add(heads);

  const api: FreighterModel = {
    group,
    slots,
    setThrust(k, time) {
      engines.forEach(({ g, flame }, i) => {
        flame.visible = k > 0.02;
        const f = k * (0.85 + 0.15 * Math.sin(time * 41 + i * 2.1));
        flame.scale.set(0.75 + 0.25 * k, 0.75 + 0.25 * k, f);
        // A little gimbal hunt while the engines run
        g.rotation.set(k * 0.05 * Math.sin(time * 1.7 + i), k * 0.05 * Math.sin(time * 1.3 + i * 2), 0);
      });
    },
    setLegs(k) {
      const e = k * k * (3 - 2 * k);
      for (const { leg, foot } of legs) {
        leg.rotation.x = -2.3 * e;
        foot.rotation.x = 2.3 * e; // keeps the pads flat to the ground
      }
    },
    setDoors(k) {
      const e = k * k * (3 - 2 * k);
      // Both fold right out over the hull sides; berthed, the wharf-side one reaches back over the deck edge.
      for (const { d, s } of doors) d.rotation.z = -s * e * 2.6;
    },
    setCargo(n, lift = 0) {
      skips.forEach((m, i) => {
        m.visible = i < n;
        m.position.y = slots[i].y + (i === n - 1 ? lift * 2.4 : 0);
        m.scale.setScalar(i === n - 1 ? 1 - Math.max(0, lift - 0.6) / 0.4 : 1);
      });
    },
    setRcs(dir, time) {
      const len = dir.length();
      jets.forEach(({ n, puff }, i) => {
        // A jet pushes the ship away from the way it points.
        const fire = len > 0.01 && -n.dot(dir) / len > 0.5;
        puff.visible = fire && Math.sin(time * 30 + i * 1.7) > -0.6;
        if (puff.visible) puff.scale.setScalar(0.7 + 0.3 * Math.sin(time * 23 + i));
      });
    },
    tick(time) {
      lamps.forEach((m, i) => (m.material = Math.sin(time * 4 + (i < 2 ? i * Math.PI : 1)) > 0.3 ? on : off));
    },
  };
  api.setLegs(0);
  api.setDoors(0);
  api.setCargo(0);
  return api;
}

/** Ring of dust thrown across a pad by the engines, in the pad's own frame (y up). */
export function dustRing() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#E9E2D2', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.28, 5, 24).rotateX(R), mat);
  g.add(ring);
  const puffGeo = new THREE.IcosahedronGeometry(1, 0);
  const puffs = Array.from({ length: 14 }, (_, i) => {
    const m = new THREE.Mesh(puffGeo, mat);
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.3;
    m.userData.dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    m.userData.speed = 0.75 + ((i * 7) % 5) / 10;
    g.add(m);
    return m;
  });
  /** k: 0 just started, 1 gone. strength: how hard the engines are blowing. */
  const set = (k: number, strength = 1) => {
    g.visible = k < 1 && strength > 0.01;
    const r = 2 + k * 10 * strength;
    ring.scale.set(r, 1 + k * 2, r);
    mat.opacity = 0.8 * (1 - k) * Math.min(1, strength * 1.5);
    for (const m of puffs) {
      const d = (2.5 + k * 11 * strength) * m.userData.speed;
      m.position.copy(m.userData.dir).multiplyScalar(d).setY(0.4 + k * 1.5);
      m.scale.setScalar(0.5 + k * 1.4);
    }
  };
  set(1);
  return { group: g, set, mat };
}

export { flatMat };
