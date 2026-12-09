import * as THREE from 'three';
import { COL, part } from './lowpoly';

/** Small kit of coloured low-poly parts, shared by the station and the rocket. */
export type V3 = [number, number, number];
export type Geo = THREE.BufferGeometry;
const R = Math.PI / 2;

export const box = (w: number, h: number, d: number, c: string, p?: V3, r?: V3) => part(new THREE.BoxGeometry(w, h, d), c, p, r);

/** Cylinder standing up (along y). */
export const cylY = (top: number, bottom: number, h: number, c: string, p?: V3, sides = 10) =>
  part(new THREE.CylinderGeometry(top, bottom, h, sides), c, p);

/** Cylinder along x. `a` is the radius at the -x end, `b` at the +x end. */
export const cylX = (a: number, b: number, len: number, c: string, p?: V3, sides = 10) =>
  part(new THREE.CylinderGeometry(a, b, len, sides), c, p, [0, 0, R]);

/** Cylinder along z. `a` is the radius at the -z end, `b` at the +z end. */
export const cylZ = (a: number, b: number, len: number, c: string, p?: V3, sides = 10) =>
  part(new THREE.CylinderGeometry(b, a, len, sides), c, p, [R, 0, 0]);

export const ball = (r: number, c: string, p?: V3, detail = 1) => part(new THREE.IcosahedronGeometry(r, detail), c, p);

/** Ring lying flat (around y). */
export const hoopY = (r: number, t: number, c: string, p?: V3, seg = 16, sides = 5) =>
  part(new THREE.TorusGeometry(r, t, sides, seg), c, p, [R, 0, 0]);

/** Ring around z. */
export const hoopZ = (r: number, t: number, c: string, p?: V3, seg = 16, sides = 5) => part(new THREE.TorusGeometry(r, t, sides, seg), c, p);

/** Straight rod between two points. */
export function rod(a: V3, b: V3, radius: number, c: string, sides = 5): Geo {
  const va = new THREE.Vector3(...a);
  const d = new THREE.Vector3(...b).sub(va);
  const g = new THREE.CylinderGeometry(radius, radius, d.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return part(g, c, va.addScaledVector(d, 0.5).toArray() as V3);
}

/** Bent pipe through a list of points. */
export const pipe = (pts: V3[], radius: number, c: string, steps = 12) =>
  part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2), steps, radius, 6), c);

/** Move already-built parts. */
export const shift = (gs: Geo[], x: number, y: number, z: number) => gs.map((g) => g.translate(x, y, z));

/** Square lattice girder from `start`, running `len` along an axis. */
export function truss(axis: 'x' | 'y' | 'z', start: V3, len: number, w: number, c: string = COL.metal, t = 0.06): Geo[] {
  const h = w / 2;
  const n = Math.max(1, Math.round(len / (w * 1.15)));
  const s = len / n;
  const out: Geo[] = [];
  for (const y of [-h, h]) for (const z of [-h, h]) out.push(box(len, t, t, c, [len / 2, y, z]));
  for (let i = 0; i <= n; i++) {
    const x = i * s;
    for (const q of [-h, h]) out.push(box(t * 0.8, w, t * 0.8, c, [x, 0, q]), box(t * 0.8, t * 0.8, w, c, [x, q, 0]));
    if (i === n) break;
    const f = i % 2 ? 1 : -1;
    for (const q of [-h, h]) out.push(rod([x, -h * f, q], [x + s, h * f, q], t * 0.38, c, 4), rod([x, q, -h * f], [x + s, q, h * f], t * 0.38, c, 4));
  }
  if (axis === 'y') out.forEach((g) => g.rotateZ(R));
  if (axis === 'z') out.forEach((g) => g.rotateY(-R));
  return shift(out, ...start);
}

/** Flat ring of alternating hazard tape (around y). */
export function tapeY(r: number, t: number, n: number, p: V3 = [0, 0, 0]): Geo[] {
  const arc = (Math.PI * 2) / n;
  const out: Geo[] = [];
  for (let k = 0; k < n; k++) {
    const g = part(new THREE.TorusGeometry(r, t, 4, 2, arc), k % 2 ? COL.ink : COL.yellow, [0, 0, 0], [0, 0, k * arc]);
    out.push(g.rotateX(R).translate(...p));
  }
  return out;
}
