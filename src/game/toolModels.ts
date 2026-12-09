import * as THREE from 'three';
import type { ToolId } from './economy';
import { COL, flatMat, part, partsMesh } from '../engine/lowpoly';

/** What the models need to know each frame. */
export interface ToolPose {
  /** 0 open, 1 fully closed. Peaks halfway through a grab. */
  grab: number;
  /** 0 idle, 1 beam fully on. Eased. */
  fire: number;
  /** Seconds. */
  time: number;
  dt: number;
}

export interface ToolModel {
  group: THREE.Group;
  /** Moves every jointed part. Call once a frame while the tool is showing. */
  pose(p: ToolPose): void;
  /** Lights the wrist gauge. 0 to 1. */
  setHold(fraction: number): void;
  /** Shift from the shared viewmodel position, so each tool frames well. */
  offset: THREE.Vector3;
  /** Beam muzzle in the tool's local space. */
  muzzle?: THREE.Vector3;
  /** Where the wrist is, in the tool's local space. */
  wrist: THREE.Vector3;
  /** A second grip for the left hand, on two-handed tools. */
  frontGrip?: THREE.Vector3;
}

type V3 = [number, number, number];
type Geo = THREE.BufferGeometry;
const R = Math.PI / 2;
const EMPTY = '#3A4246';

// ---------- shape helpers ----------

const box = (w: number, h: number, d: number, c: string, p?: V3, r?: V3) => part(new THREE.BoxGeometry(w, h, d), c, p, r);

/** Cylinder along z. `back` is the radius nearest the player. */
const tube = (front: number, back: number, len: number, c: string, p?: V3, sides = 10) =>
  part(new THREE.CylinderGeometry(back, front, len, sides), c, p, [R, 0, 0]);

/** Box with its four long edges (along z) cut off. */
function cham(w: number, h: number, d: number, cut: number, c: string, p?: V3, r?: V3) {
  const x = w / 2;
  const y = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + cut, -y);
  s.lineTo(x - cut, -y);
  s.lineTo(x, -y + cut);
  s.lineTo(x, y - cut);
  s.lineTo(x - cut, y);
  s.lineTo(-x + cut, y);
  s.lineTo(-x, y - cut);
  s.lineTo(-x, -y + cut);
  s.closePath();
  return part(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), c, p, r);
}

/** Straight rod between two points. */
function rod(a: V3, b: V3, radius: number, c: string, sides = 6) {
  const va = new THREE.Vector3(...a);
  const d = new THREE.Vector3(...b).sub(va);
  const g = new THREE.CylinderGeometry(radius, radius, d.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return part(g, c, va.addScaledVector(d, 0.5).toArray() as V3);
}

/** Bent hose through a list of points. */
const hose = (pts: V3[], radius: number, c: string) =>
  part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 10, radius, 6), c);

const shift = (gs: Geo[], x: number, y: number, z: number) => gs.map((g) => g.translate(x, y, z));

function pivot(parent: THREE.Object3D, p: V3, parts: Geo[] = []) {
  const o = new THREE.Object3D();
  o.position.set(...p);
  if (parts.length) o.add(partsMesh(parts));
  parent.add(o);
  return o;
}

// ---------- arm, shared by every tool ----------

/** Cuff, bellows, sleeve and wrist gauge, running back (+z) from the wrist at the origin. */
function buildArm(parent: THREE.Object3D, at: V3 = [0, 0, 0]) {
  const g = new THREE.Group();
  g.position.set(...at);
  const p: Geo[] = [
    // locking cuff
    tube(0.056, 0.066, 0.02, COL.dark, [0, 0, 0.066]),
    tube(0.069, 0.071, 0.046, COL.cuff, [0, 0, 0.098]),
    tube(0.074, 0.074, 0.01, COL.dark, [0, 0, 0.125]),
    // bellows
    tube(0.062, 0.062, 0.06, COL.dark, [0, 0, 0.155]),
    ...[0.14, 0.157, 0.174].map((z) => tube(0.072, 0.072, 0.009, COL.hull, [0, 0, z])),
    // sleeve with hi-vis band
    tube(0.075, 0.088, 0.38, COL.hull, [0, 0, 0.375]),
    tube(0.087, 0.089, 0.062, COL.trim, [0, 0, 0.335]),
    tube(0.0905, 0.0905, 0.016, COL.cuff, [0, 0, 0.335]),
    // gauge strap and housing
    tube(0.081, 0.081, 0.03, COL.dark, [0, 0, 0.23]),
    cham(0.086, 0.026, 0.066, 0.008, COL.yellow, [-0.012, 0.083, 0.232], [0.16, 0, 0.12]),
    cham(0.072, 0.008, 0.05, 0.003, COL.ink, [-0.014, 0.098, 0.235], [0.16, 0, 0.12]),
    // air hose down the near side
    hose([[-0.06, 0.036, 0.11], [-0.086, 0.044, 0.15], [-0.088, 0.04, 0.21], [-0.084, 0.034, 0.27]], 0.0085, COL.trim),
    tube(0.013, 0.013, 0.018, COL.metal, [-0.061, 0.037, 0.107], 6),
    box(0.02, 0.028, 0.026, COL.dark, [-0.082, 0.034, 0.275]),
  ];
  // cuff latches
  for (const a of [0.5, 2.1, 3.7, 5.3]) p.push(box(0.022, 0.012, 0.034, COL.metal, [0, 0.073, 0.1], [0, 0, a]));
  // part() rotates before it moves, so swing the latches round by hand
  p.slice(-4).forEach((geo, i) => {
    const a = [0.5, 2.1, 3.7, 5.3][i];
    geo.translate(-Math.sin(a) * 0.073, Math.cos(a) * 0.073 - 0.073, 0);
  });
  g.add(partsMesh(p));

  const lamps: THREE.Mesh[] = [];
  const on = new THREE.MeshBasicMaterial({ color: COL.trim });
  const off = new THREE.MeshBasicMaterial({ color: EMPTY });
  const panel = new THREE.Object3D();
  panel.position.set(-0.0145, 0.1025, 0.2355);
  panel.rotation.set(0.16, 0, 0.12);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.0095, 0.003, 0.034), off);
    m.position.x = (i - 2) * 0.0128;
    panel.add(m);
    lamps.push(m);
  }
  g.add(panel);
  parent.add(g);
  return (f: number) => lamps.forEach((m, i) => (m.material = f > 0 && f * 5 > i + 0.001 ? on : off));
}

// ---------- gloves ----------

interface Joint {
  obj: THREE.Object3D;
  axis: 'x' | 'y';
  open: number;
  shut: number;
}
const bend = (js: Joint[], k: number) => js.forEach((j) => (j.obj.rotation[j.axis] = j.open + (j.shut - j.open) * k));

/** Open glove, palm down, fingers towards -z. Every finger has two joints. */
function buildGlove(parent: THREE.Object3D): Joint[] {
  const p: Geo[] = [
    cham(0.122, 0.05, 0.085, 0.014, COL.glove, [0, 0, -0.018]),
    cham(0.1, 0.054, 0.05, 0.016, COL.glove, [0, 0, 0.042]),
    cham(0.094, 0.008, 0.08, 0.003, COL.dark, [0, -0.027, -0.01]),
    // back-of-hand plate
    cham(0.088, 0.013, 0.066, 0.005, COL.hull, [0.003, 0.029, -0.006]),
    box(0.06, 0.004, 0.009, COL.dark, [0.003, 0.0365, 0.008]),
    box(0.06, 0.004, 0.009, COL.dark, [0.003, 0.0365, -0.008]),
  ];
  for (const x of [-0.034, 0.04]) for (const z of [-0.031, 0.019]) p.push(part(new THREE.CylinderGeometry(0.0042, 0.0042, 0.005, 6), COL.metal, [x, 0.037, z]));
  parent.add(partsMesh(p));

  const joints: Joint[] = [];
  const addFinger = (at: V3, w: number, l1: number, l2: number) => {
    const a = pivot(parent, at, [
      part(new THREE.CylinderGeometry(0.0145, 0.0145, w * 0.9, 8), COL.dark, [0, 0, 0], [0, 0, R]),
      cham(w, 0.029, l1, 0.006, COL.glove, [0, 0, -l1 / 2 - 0.004]),
      cham(w * 0.82, 0.009, l1 * 0.62, 0.003, COL.hull, [0, 0.0165, -l1 / 2 - 0.003]),
    ]);
    const b = pivot(a, [0, 0, -l1 - 0.006], [
      part(new THREE.CylinderGeometry(0.0125, 0.0125, w * 0.86, 8), COL.dark, [0, 0, 0], [0, 0, R]),
      cham(w * 0.94, 0.026, l2, 0.006, COL.glove, [0, 0, -l2 / 2 - 0.003]),
      cham(w * 0.97, 0.027, 0.013, 0.007, COL.dark, [0, -0.0005, -l2 - 0.006]),
    ]);
    return [a, b];
  };
  const lens = [0.95, 1.08, 1, 0.82]; // index to little finger
  lens.forEach((s, i) => {
    const [a, b] = addFinger([-0.045 + i * 0.0302, 0, -0.064], 0.0262, 0.042 * s, 0.034 * s);
    a.rotation.y = 0.1 - i * 0.065; // slight natural spread
    joints.push({ obj: a, axis: 'x', open: -0.1 - i * 0.05, shut: -1.15 }, { obj: b, axis: 'x', open: -0.28 - i * 0.05, shut: -1.5 });
  });
  const [t1, t2] = addFinger([-0.062, -0.008, 0.006], 0.029, 0.036, 0.03);
  joints.push({ obj: t1, axis: 'y', open: 0.75, shut: 0.1 }, { obj: t2, axis: 'y', open: -0.25, shut: -0.8 });
  return joints;
}

/** Glove closed round an upright grip at the origin. `from` = 1 leaves the index finger off, for a trigger. */
function fist(from = 0): Geo[] {
  const p: Geo[] = [
    cham(0.05, 0.1, 0.09, 0.012, COL.glove, [0.036, 0, 0.004]),
    cham(0.096, 0.096, 0.048, 0.018, COL.glove, [0.004, 0, 0.05]),
    box(0.012, 0.066, 0.06, COL.hull, [0.064, 0.002, 0.006]),
    // thumb along the near side
    rod([-0.034, 0.03, 0.05], [-0.046, 0.044, 0.012], 0.0165, COL.glove, 8),
    rod([-0.046, 0.044, 0.012], [-0.043, 0.046, -0.026], 0.0145, COL.glove, 8),
    part(new THREE.IcosahedronGeometry(0.0165, 0), COL.dark, [-0.046, 0.044, 0.012]),
  ];
  for (let i = from; i < 4; i++) {
    const y = 0.0375 - i * 0.0252;
    const w = i === 3 ? 0.076 : 0.086;
    p.push(
      box(w, 0.0235, 0.027, COL.glove, [0.056 - w / 2, y, -0.053]),
      box(0.027, 0.0235, 0.046, COL.glove, [0.056 - w - 0.006, y, -0.03]),
      box(0.029, 0.018, 0.012, COL.dark, [0.056 - w - 0.006, y, -0.005]),
      box(0.034, 0.017, 0.008, COL.hull, [0.02, y, -0.069]),
      box(0.01, 0.0245, 0.028, COL.dark, [0.056 - w + 0.011, y, -0.053]),
    );
  }
  return p;
}

// ---------- 1. Gloved Hand ----------

function buildHand(): ToolModel {
  const group = new THREE.Group();
  const setHold = armFor(group);
  const joints = buildGlove(group);
  return { group, setHold, wrist: new THREE.Vector3(0, 0, 0), offset: new THREE.Vector3(-0.01, 0.025, 0), pose: ({ grab }) => bend(joints, grab) };
}

// ---------- 2. Grabber Claw: a council litter picker ----------

function buildClaw(): ToolModel {
  const group = new THREE.Group();
  const setHold = armFor(group);
  const Y = 0.105; // pole height
  const p: Geo[] = [
    ...fist(1),
    cham(0.042, 0.13, 0.05, 0.01, COL.ink, [0, 0.005, -0.012], [0, 0, 0]),
    box(0.05, 0.012, 0.062, COL.yellow, [0, -0.064, -0.012]),
    // housing
    cham(0.064, 0.062, 0.17, 0.014, COL.yellow, [0, Y - 0.004, -0.03]),
    cham(0.054, 0.052, 0.012, 0.012, COL.ink, [0, Y - 0.004, 0.06]),
    tube(0.017, 0.017, 0.016, COL.trim, [0, Y - 0.004, 0.072], 8),
    cham(0.036, 0.008, 0.09, 0.003, COL.ink, [0, Y + 0.029, -0.02]),
    ...[-0.05, -0.028, -0.006].map((z) => box(0.028, 0.004, 0.009, COL.yellow, [0, Y + 0.0345, z])),
    // trigger guard
    rod([0, 0.07, -0.1], [0, 0.018, -0.098], 0.005, COL.ink),
    rod([0, 0.018, -0.098], [0, 0.012, -0.07], 0.005, COL.ink),
    // cable drum on the near side
    part(new THREE.CylinderGeometry(0.031, 0.031, 0.008, 10), COL.ink, [-0.036, Y - 0.002, -0.055], [0, 0, R]),
    part(new THREE.CylinderGeometry(0.023, 0.023, 0.014, 10), COL.metal, [-0.045, Y - 0.002, -0.055], [0, 0, R]),
    part(new THREE.CylinderGeometry(0.031, 0.031, 0.006, 10), COL.ink, [-0.054, Y - 0.002, -0.055], [0, 0, R]),
    part(new THREE.CylinderGeometry(0.01, 0.01, 0.008, 6), COL.trim, [-0.06, Y - 0.002, -0.055], [0, 0, R]),
    // telescopic pole
    tube(0.033, 0.033, 0.026, COL.ink, [0, Y, -0.125]),
    tube(0.026, 0.026, 0.23, COL.hull, [0, Y, -0.25]),
    ...[-0.17, -0.2, -0.23].map((z) => tube(0.0272, 0.0272, 0.014, COL.trim, [0, Y, z])),
    tube(0.034, 0.034, 0.034, COL.yellow, [0, Y, -0.365]),
    box(0.014, 0.018, 0.026, COL.ink, [0, Y + 0.038, -0.365]),
    tube(0.018, 0.018, 0.09, COL.metal, [0, Y, -0.42]),
    // cable eyelets
    ...[-0.2, -0.3, -0.42].map((z) => box(0.018, 0.012, 0.01, COL.ink, [-0.03, Y + 0.004, z])),
    rod([-0.042, Y + 0.018, -0.07], [-0.036, Y + 0.006, -0.2], 0.0035, COL.ink),
    rod([-0.036, Y + 0.006, -0.2], [-0.028, Y + 0.004, -0.45], 0.0035, COL.ink),
    // head
    tube(0.044, 0.026, 0.03, COL.yellow, [0, Y, -0.465]),
    tube(0.05, 0.05, 0.018, COL.ink, [0, Y, -0.487]),
    tube(0.02, 0.034, 0.02, COL.trim, [0, Y, -0.505]),
  ];
  group.add(partsMesh(p));

  const trigger = pivot(group, [0, 0.066, -0.052], [
    box(0.014, 0.042, 0.012, COL.trim, [0, -0.022, -0.014], [0.2, 0, 0]),
    // index finger rides on the trigger
    box(0.07, 0.023, 0.025, COL.glove, [0.017, -0.026, -0.033]),
    box(0.026, 0.022, 0.034, COL.glove, [-0.027, -0.026, -0.022]),
    box(0.028, 0.017, 0.01, COL.dark, [-0.027, -0.026, -0.003]),
    box(0.034, 0.016, 0.008, COL.hull, [0.02, -0.026, -0.049]),
  ]);

  const joints: Joint[] = [];
  for (let k = 0; k < 3; k++) {
    const base = pivot(group, [0, Y, -0.49]);
    base.rotation.z = (k / 3) * Math.PI * 2;
    const a = pivot(base, [0, 0.042, 0], [
      part(new THREE.CylinderGeometry(0.013, 0.013, 0.032, 8), COL.metal, [0, 0, 0], [0, 0, R]),
      box(0.009, 0.018, 0.085, COL.dark, [-0.009, 0, -0.042]),
      box(0.009, 0.018, 0.085, COL.dark, [0.009, 0, -0.042]),
    ]);
    const b = pivot(a, [0, 0, -0.084], [
      part(new THREE.CylinderGeometry(0.013, 0.013, 0.034, 8), COL.yellow, [0, 0, 0], [0, 0, R]),
      box(0.017, 0.017, 0.07, COL.dark, [0, 0, -0.035]),
      box(0.03, 0.012, 0.046, COL.trim, [0, -0.011, -0.056]),
      box(0.026, 0.024, 0.014, COL.yellow, [0, 0, -0.074]),
    ]);
    joints.push({ obj: a, axis: 'x', open: 0.85, shut: 0.35 }, { obj: b, axis: 'x', open: -0.95, shut: -1.25 });
  }
  return {
    group,
    setHold,
    wrist: new THREE.Vector3(0, 0, 0),
    offset: new THREE.Vector3(0.035, -0.04, 0.02),
    pose: ({ grab }) => {
      bend(joints, grab);
      trigger.position.z = -0.052 + grab * 0.016;
    },
  };
}

// ---------- 3. Scoop Glove: a hydraulic clamshell bucket ----------

/** One bucket half, hinged at its local origin. side = -1 left, 1 right. Closed shape is a half circle. */
function bucketHalf(side: number): Geo[] {
  const r = 0.105;
  const h = 0.12;
  const n = 6;
  const p: Geo[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI; // 0 = back at the hinge, PI = front lip
    const x = side * Math.sin(a) * r;
    const z = -r + Math.cos(a) * r;
    const len = 2 * r * Math.sin(Math.PI / n / 2) + 0.006;
    const turn = -side * a;
    p.push(box(len, h, 0.009, COL.yellow, [x, 0, z], [0, -turn, 0]));
    p.push(box(len, 0.024, 0.016, i % 2 ? COL.ink : COL.trim, [x * 1.02, 0, z], [0, -turn, 0]));
  }
  // top and bottom cheeks, cut away in the middle so you can see in
  const s = new THREE.Shape();
  s.absarc(0, 0, r + 0.003, -R, R, false);
  s.absarc(0, 0, r * 0.62, R, -R, true);
  for (const y of [-h / 2, h / 2]) {
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.009, bevelEnabled: false, curveSegments: 7 }).translate(0, 0, -0.0045);
    if (side < 0) g.rotateZ(Math.PI);
    p.push(part(g, COL.yellow, [0, y, -r], [R, 0, 0]));
  }
  // cutting edge and teeth
  p.push(box(0.012, h + 0.014, 0.03, COL.metal, [side * 0.012, 0, -2 * r + 0.004]));
  for (let i = 0; i < 4; i++) {
    const y = (i - 1.5) * 0.032 + side * 0.004;
    p.push(part(new THREE.ConeGeometry(0.012, 0.036, 4), COL.dark, [side * 0.004, y, -2 * r - 0.018], [-R, 0, 0]));
  }
  // ram lug
  p.push(box(0.018, 0.03, 0.03, COL.ink, [side * (r + 0.008), 0.036, -r * 0.72]));
  return p;
}

function buildScoop(): ToolModel {
  const group = new THREE.Group();
  const setHold = armFor(group);
  bend(buildGlove(group), 0.82); // closed round the crossbar

  const p: Geo[] = [
    rod([-0.1, -0.036, -0.088], [0.1, -0.036, -0.088], 0.014, COL.ink, 8),
    // clamp round the cuff
    tube(0.08, 0.08, 0.022, COL.yellow, [0, 0, 0.1]),
    // crosshead
    cham(0.228, 0.056, 0.032, 0.01, COL.yellow, [0, -0.005, -0.168]),
    ...[-0.084, -0.042, 0, 0.042, 0.084].map((x) => box(0.016, 0.004, 0.034, COL.ink, [x, 0.0235, -0.168], [0, 0.5, 0])),
    part(new THREE.CylinderGeometry(0.017, 0.017, 0.1, 8), COL.metal, [-0.022, -0.005, -0.196]),
    part(new THREE.CylinderGeometry(0.017, 0.017, 0.1, 8), COL.metal, [0.022, -0.005, -0.196]),
    part(new THREE.CylinderGeometry(0.011, 0.011, 0.112, 6), COL.trim, [-0.022, -0.005, -0.196]),
    part(new THREE.CylinderGeometry(0.011, 0.011, 0.112, 6), COL.trim, [0.022, -0.005, -0.196]),
  ];
  for (const s of [-1, 1]) {
    p.push(
      box(0.016, 0.032, 0.27, COL.hull, [s * 0.1, -0.012, -0.03]),
      box(0.02, 0.012, 0.05, COL.ink, [s * 0.1, -0.012, 0.03]),
      box(0.034, 0.038, 0.018, COL.ink, [s * 0.09, -0.012, 0.094]), // rail to cuff clamp
      box(0.022, 0.04, 0.026, COL.ink, [s * 0.107, 0.014, -0.002]),
      hose([[s * 0.104, 0.034, 0.002], [s * 0.112, 0.062, 0.05], [s * 0.084, 0.06, 0.11], [s * 0.062, 0.058, 0.228]], 0.006, COL.trim),
    );
  }
  group.add(partsMesh(p));

  // Hydraulic rams: a fixed barrel and a rod, both re-aimed as the bucket swings.
  const halves = [-1, 1].map((s) => {
    const hinge = pivot(group, [s * 0.022, -0.005, -0.196], bucketHalf(s));
    const lug = pivot(hinge, [s * 0.117, 0.04, -0.076]);
    const base = new THREE.Vector3(s * 0.118, 0.03, -0.008);
    const barrel = partsMesh([tube(0.0125, 0.0125, 0.085, COL.dark, [0, 0, -0.042], 8), tube(0.015, 0.015, 0.01, COL.yellow, [0, 0, -0.083], 8)]);
    const piston = partsMesh([tube(0.0065, 0.0065, 1, COL.metal, [0, 0, -0.5], 6)]);
    barrel.position.copy(base);
    piston.position.copy(base);
    group.add(barrel, piston);
    return { s, hinge, lug, base, barrel, piston };
  });
  const tip = new THREE.Vector3();
  const fwd = new THREE.Vector3(0, 0, -1);
  return {
    group,
    setHold,
    wrist: new THREE.Vector3(0, 0, 0),
    offset: new THREE.Vector3(0.0, 0.0, -0.02),
    pose: ({ grab }) => {
      for (const { s, hinge, lug, base, barrel, piston } of halves) {
        hinge.rotation.y = s * (0.105 - 0.725 * (1 - grab)); // the last 0.105 brings the lips together
        hinge.updateMatrix();
        tip.copy(lug.position).applyMatrix4(hinge.matrix).sub(base);
        const len = tip.length();
        barrel.quaternion.setFromUnitVectors(fwd, tip.divideScalar(len));
        piston.quaternion.copy(barrel.quaternion);
        piston.scale.z = len;
      }
    },
  };
}

// ---------- 4. Tractor Beam ----------

function buildBeam(): ToolModel {
  const group = new THREE.Group();
  // Right hand on the rear grip, as before
  const setHold = armFor(group, [0, -0.1, 0.05]);
  const Y = 0.04; // the bore's height
  const G: V3 = [-0.175, Y - 0.07, -0.245]; // side grip, for the left hand
  const p: Geo[] = [
    ...shift(fist(1), 0, -0.1, 0.05),
    cham(0.046, 0.13, 0.056, 0.01, COL.ink, [0, -0.075, 0.04]),
    box(0.05, 0.014, 0.064, COL.yellow, [0, -0.145, 0.04]),
    // trigger guard
    rod([0, -0.03, -0.06], [0, -0.1, -0.052], 0.006, COL.ink),
    rod([0, -0.1, -0.052], [0, -0.11, -0.02], 0.006, COL.ink),
    // main drum with hazard band and end caps
    tube(0.105, 0.105, 0.3, COL.yellow, [0, Y, -0.02], 12),
    tube(0.112, 0.112, 0.022, COL.ink, [0, Y, 0.12], 12),
    tube(0.112, 0.112, 0.022, COL.ink, [0, Y, -0.165], 12),
    // side plates and vents
    ...[-1, 1].flatMap((s) => [
      cham(0.03, 0.12, 0.2, 0.01, COL.hull, [s * 0.105, Y - 0.005, -0.02]),
      ...[0, 1, 2, 3].map((i) => box(0.006, 0.08, 0.012, COL.ink, [s * 0.121, Y - 0.005, -0.085 + i * 0.03])),
    ]),
    // power cell facing the player
    tube(0.08, 0.08, 0.06, COL.hull, [0, Y, 0.16], 12),
    tube(0.086, 0.086, 0.018, COL.trim, [0, Y, 0.15], 12),
    tube(0.07, 0.07, 0.012, COL.ink, [0, Y, 0.193], 12),
    // carry handle over the top
    rod([0, Y + 0.1, 0.08], [0, Y + 0.17, 0.06], 0.012, COL.ink),
    rod([0, Y + 0.17, 0.06], [0, Y + 0.17, -0.1], 0.014, COL.ink),
    rod([0, Y + 0.17, -0.1], [0, Y + 0.1, -0.12], 0.012, COL.ink),
    box(0.03, 0.012, 0.1, COL.yellow, [0, Y + 0.183, -0.02]),
    // dial on the near side of the handle, tilted at the player
    part(new THREE.CylinderGeometry(0.034, 0.036, 0.02, 12), COL.metal, [-0.06, Y + 0.115, 0.06], [0.6, 0, 0.3]),
    part(new THREE.CylinderGeometry(0.029, 0.029, 0.004, 12), COL.hull, [-0.063, Y + 0.126, 0.066], [0.6, 0, 0.3]),
    // coil packs down both sides
    ...[-1, 1].flatMap((s) => [
      tube(0.04, 0.04, 0.24, COL.trim, [s * 0.135, Y + 0.06, -0.03], 10),
      ...[-0.1, -0.03, 0.04].map((z) => tube(0.045, 0.045, 0.014, COL.hull, [s * 0.135, Y + 0.06, z], 10)),
      tube(0.03, 0.03, 0.02, COL.ink, [s * 0.135, Y + 0.06, 0.1], 10),
    ]),
    // barrel: coil rings
    tube(0.075, 0.085, 0.16, COL.metal, [0, Y, -0.24], 12),
    ...[0, 1, 2, 3, 4].map((i) => tube(0.098, 0.098, 0.016, i % 2 ? COL.ink : COL.yellow, [0, Y, -0.185 - i * 0.026], 12)),
    // front grip
    box(0.1, 0.045, 0.06, COL.dark, [-0.12, Y - 0.005, G[2]]),
    cham(0.042, 0.13, 0.048, 0.01, COL.ink, [G[0], G[1], G[2]], [0, 0, -0.35]),
    box(0.052, 0.014, 0.058, COL.yellow, [G[0] - 0.022, G[1] - 0.064, G[2]], [0, 0, -0.35]),
    box(0.052, 0.014, 0.058, COL.yellow, [G[0] + 0.022, G[1] + 0.064, G[2]], [0, 0, -0.35]),
    // feed hoses from the coil packs into the bell
    hose([[-0.135, Y + 0.06, -0.15], [-0.16, Y + 0.05, -0.24], [-0.14, Y + 0.02, -0.31]], 0.012, COL.ink),
    hose([[0.135, Y + 0.06, -0.15], [0.16, Y + 0.05, -0.24], [0.14, Y + 0.02, -0.31]], 0.012, COL.trim),
    // bell collar and lip
    tube(0.1, 0.1, 0.03, COL.ink, [0, Y, -0.335], 16),
    part(new THREE.TorusGeometry(0.205, 0.018, 5, 24), COL.ink, [0, Y, -0.51]),
    part(new THREE.TorusGeometry(0.19, 0.008, 4, 24), COL.yellow, [0, Y, -0.515]),
    // grille across the throat
    box(0.15, 0.012, 0.01, COL.dark, [0, Y, -0.34]),
    box(0.012, 0.15, 0.01, COL.dark, [0, Y, -0.34]),
  ];
  group.add(partsMesh(p));

  // Flared bell: orange outside, dark inside (an open cone, drawn from each side)
  const bellGeo = (r0: number, r1: number) => new THREE.CylinderGeometry(r0, r1, 0.17, 16, 1, true).rotateX(R);
  const outer = new THREE.Mesh(bellGeo(0.1, 0.205), flatMat(COL.trim));
  const inner = new THREE.Mesh(bellGeo(0.093, 0.192), flatMat(COL.dark));
  (inner.material as THREE.Material).side = THREE.BackSide;
  for (const m of [outer, inner]) {
    m.position.set(0, Y, -0.425);
    group.add(m);
  }
  // hazard chevrons painted round the outside of the bell
  const chev: Geo[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    chev.push(box(0.05, 0.008, 0.11, COL.yellow, [0, 0.162, 0], [-0.58, 0, 0]).rotateZ(a));
  }
  pivot(group, [0, Y, -0.43], chev);

  // Turbine in the throat
  const rotorParts: Geo[] = [tube(0.03, 0.03, 0.04, COL.yellow, [0, 0, 0], 10), part(new THREE.ConeGeometry(0.03, 0.05, 10), COL.ink, [0, 0, -0.04], [-R, 0, 0])];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    rotorParts.push(box(0.03, 0.075, 0.006, i % 2 ? COL.metal : COL.hull, [-Math.sin(a) * 0.065, Math.cos(a) * 0.065, 0], [0, 0.5, a]));
  }
  const rotor = pivot(group, [0, Y, -0.37], rotorParts);

  // Four vanes round the mouth that open out when firing
  const joints: Joint[] = [];
  for (let k = 0; k < 4; k++) {
    const base = pivot(group, [0, Y, -0.48]);
    base.rotation.z = Math.PI / 4 + (k / 4) * Math.PI * 2;
    const a = pivot(base, [0, 0.2, 0], [
      part(new THREE.CylinderGeometry(0.014, 0.014, 0.04, 8), COL.metal, [0, 0, 0], [0, 0, R]),
      box(0.034, 0.012, 0.1, COL.dark, [0, 0, -0.05]),
      box(0.036, 0.014, 0.03, COL.yellow, [0, 0, -0.095]),
    ]);
    joints.push({ obj: a, axis: 'x', open: -0.15, shut: 0.55 });
  }

  // Trigger, with the index finger on it
  const trigger = pivot(group, [0, -0.034, -0.002], [
    box(0.014, 0.042, 0.012, COL.trim, [0, -0.022, -0.014], [0.2, 0, 0]),
    box(0.07, 0.023, 0.025, COL.glove, [0.017, -0.026, -0.033]),
    box(0.026, 0.022, 0.034, COL.glove, [-0.027, -0.026, -0.022]),
    box(0.028, 0.017, 0.01, COL.dark, [-0.027, -0.026, -0.003]),
    box(0.034, 0.016, 0.008, COL.hull, [0.02, -0.026, -0.049]),
  ]);

  // Dial needle
  const dial = pivot(group, [-0.063, Y + 0.129, 0.066]);
  dial.rotation.set(0.6, 0, 0.3);
  const needle = pivot(dial, [0, 0, 0], [box(0.004, 0.003, 0.03, COL.trim, [0, 0, -0.014]), box(0.009, 0.004, 0.009, COL.ink)]);

  // Charge lamps on the power cell, which light up as the beam spins up
  const lampOn = new THREE.MeshBasicMaterial({ color: COL.beam });
  const lampOff = new THREE.MeshBasicMaterial({ color: COL.dark });
  const lamps = [0, 1, 2, 3].map((i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.05, 0.004), lampOff);
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    m.position.set(Math.cos(a) * 0.042, Y + Math.sin(a) * 0.042, 0.2);
    m.rotation.z = a - R;
    group.add(m);
    return m;
  });

  // The left hand, in first person only (in third person the character's own arm reaches the grip)
  if (withArm) {
    group.scale.setScalar(0.75); // big as it is, it has to leave room on screen
    const hold = pivot(group, G);
    hold.rotation.set(0.25, -0.65, -0.35);
    const mirror = new THREE.Group();
    mirror.scale.x = -1;
    hold.add(mirror);
    buildArm(mirror);
    mirror.add(partsMesh(fist()));
  }

  return {
    group,
    setHold,
    wrist: new THREE.Vector3(0, -0.1, 0.05),
    frontGrip: new THREE.Vector3(...G),
    offset: new THREE.Vector3(-0.1, -0.12, 0.02),
    muzzle: new THREE.Vector3(0, Y, -0.52),
    pose: ({ fire, time, dt }) => {
      bend(joints, fire);
      rotor.rotation.z += dt * (0.6 + fire * 22);
      needle.rotation.y = 0.9 - fire * (1.6 + Math.sin(time * 23) * 0.08);
      trigger.position.z = -0.002 + fire * 0.012;
      lamps.forEach((m, i) => (m.material = fire * 4 > i + 0.5 ? lampOn : lampOff));
    },
  };
}

/** Builds the suit arm too, unless a third-person character supplies its own. */
let withArm = true;
function armFor(parent: THREE.Object3D, at?: V3) {
  return withArm ? buildArm(parent, at) : () => {};
}

const BUILDERS: Record<ToolId, () => ToolModel> = { hand: buildHand, claw: buildClaw, scoop: buildScoop, beam: buildBeam };

/** One tool. `arm` false leaves off the sleeve and wrist gauge, for the third-person character. */
export function buildTool(id: ToolId, arm = true): ToolModel {
  withArm = arm;
  try {
    return BUILDERS[id]();
  } finally {
    withArm = true;
  }
}

export function buildTools(): Record<ToolId, ToolModel> {
  return { hand: buildTool('hand'), claw: buildTool('claw'), scoop: buildTool('scoop'), beam: buildTool('beam') };
}
