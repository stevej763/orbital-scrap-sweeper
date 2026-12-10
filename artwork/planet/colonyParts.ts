import * as THREE from 'three';
import { COL, merge, part } from '../engine/lowpoly';
import { ball, box, cylY, hoopY, rod, tapeY, type Geo, type V3 } from '../engine/shapes';
import { KIND, PAD_GAP } from './planetDev';

/**
 * Models for the colony on the planet, in model units (the planet is radius 70; one unit is
 * about 2.6 m), standing on y = 0. Buildings are unit-sized (1 × 1 footprint, 1 tall) and stretched
 * per instance; each comes as a body, tinted per instance, and trim, which keeps its own colours.
 */

const R = Math.PI / 2;
const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const W = COL.white;

/** Half a cylinder lying along z, flat side down: the shape of a prefab hut. */
function quonset(w: number, h: number, len: number, c: string, p: V3 = [0, 0, 0]): Geo {
  const g = new THREE.CylinderGeometry(0.5, 0.5, len, 8, 1, false, -R, Math.PI);
  g.rotateX(-R);
  g.scale(w, h * 2, 1);
  return part(g, c, p);
}

/** Body (white, tinted per instance) and trim for each building shape. */
export function buildingParts(kind: number): { body: Geo[]; trim: Geo[] } {
  switch (kind) {
    case KIND.hut:
      return {
        body: [quonset(1, 1, 1, W)],
        trim: [
          box(0.42, 0.55, 0.04, COL.dark, [0, 0.28, 0.5]),
          box(0.5, 0.06, 0.05, COL.yellow, [0, 0.58, 0.5]),
          ...[-0.3, 0, 0.3].map((z) => part(new THREE.TorusGeometry(0.5, 0.025, 3, 8, Math.PI), COL.dark, [0, 0, z]).scale(1, 2, 1)),
          box(0.04, 0.12, 0.3, COL.solar, [0.47, 0.28, -0.15]),
        ],
      };
    case KIND.house:
      return {
        body: [box(1, 0.84, 1, W, [0, 0.42, 0])],
        trim: [
          box(1.08, 0.1, 1.08, COL.trim, [0, 0.89, 0]),
          box(1.012, 0.16, 1.012, COL.solar, [0, 0.52, 0]),
          box(0.26, 0.4, 0.04, COL.dark, [0.2, 0.2, 0.505]),
          box(0.3, 0.12, 0.3, COL.metal, [-0.2, 1.0, -0.15]),
          box(0.24, 0.02, 0.36, COL.solar, [0.22, 0.95, -0.1]),
        ],
      };
    case KIND.block:
      return {
        body: [box(1, 0.92, 1, W, [0, 0.46, 0])],
        trim: [
          ...[0.24, 0.45, 0.66].map((y) => box(1.01, 0.09, 1.01, COL.solar, [0, y, 0])),
          box(1.04, 0.07, 1.04, COL.metal, [0, 0.94, 0]),
          box(0.3, 0.07, 0.28, COL.dark, [0.22, 1.01, 0.2]),
          cylY(0.13, 0.13, 0.12, COL.trim, [-0.25, 1.04, -0.2], 8),
          box(0.32, 0.18, 0.03, COL.dark, [0, 0.09, 0.505]),
        ],
      };
    case KIND.tower:
      return {
        body: [box(1, 0.8, 1, W, [0, 0.4, 0]), box(0.74, 0.16, 0.74, W, [0, 0.88, 0])],
        trim: [
          ...times(6, (i) => box(1.008, 0.05, 1.008, COL.solar, [0, 0.1 + i * 0.115, 0])),
          ...[-0.5, 0.5].flatMap((x) => [box(0.06, 0.8, 0.06, COL.dark, [x, 0.4, 0.5]), box(0.06, 0.8, 0.06, COL.dark, [x, 0.4, -0.5])]),
          box(1.04, 0.025, 1.04, COL.yellow, [0, 0.805, 0]),
          box(0.76, 0.04, 0.76, COL.solar, [0, 0.89, 0]),
          box(0.8, 0.02, 0.8, COL.hull, [0, 0.965, 0]),
          box(0.28, 0.03, 0.28, COL.dark, [0.15, 0.99, 0.1]),
          box(0.04, 0.09, 0.04, COL.dark, [-0.15, 1.02, -0.15]),
        ],
      };
    case KIND.dome:
      return {
        body: [box(0.28, 0.24, 0.24, W, [0, 0.12, 0.5])],
        trim: [
          cylY(0.52, 0.52, 0.12, COL.metal, [0, 0.06, 0], 10),
          part(new THREE.SphereGeometry(0.48, 10, 4, 0, Math.PI * 2, 0, R), COL.solar, [0, 0.1, 0]).scale(1, 1.85, 1),
          ...[0, 1, 2].map((k) => part(new THREE.TorusGeometry(0.485, 0.02, 3, 10, Math.PI), COL.hull, [0, 0.1, 0], [0, (k * Math.PI) / 3, 0]).scale(1, 1.85, 1)),
          box(0.08, 0.12, 0.08, COL.yellow, [0, 1.0, 0]),
        ],
      };
    case KIND.tank:
      return {
        body: [cylY(0.5, 0.5, 0.86, W, [0, 0.43, 0], 12)],
        trim: [
          cylY(0.51, 0.51, 0.1, COL.yellow, [0, 0.62, 0], 12),
          cylY(0.4, 0.5, 0.12, COL.dark, [0, 0.92, 0], 12),
          box(0.06, 0.9, 0.06, COL.dark, [0.5, 0.45, 0]),
          box(0.3, 0.06, 0.3, COL.dark, [0, 0.03, 0]),
        ],
      };
    case KIND.solar:
    default:
      return {
        body: [box(0.16, 0.5, 0.14, W, [-0.42, 0.25, -0.42])],
        trim: [
          box(1, 0.04, 1, COL.dark, [0, 0.02, 0]),
          ...[-0.3, 0, 0.3].map((z) => box(0.86, 0.06, 0.24, COL.solar, [0.04, 0.5, z], [0.45, 0, 0])),
          ...[-0.3, 0, 0.3].flatMap((z) => [-0.32, 0.32].map((x) => box(0.04, 0.42, 0.04, COL.metal, [x, 0.25, z]))),
        ],
      };
  }
}

export const buildingGeometry = (kind: number) => {
  const p = buildingParts(kind);
  return { body: merge(p.body), trim: merge(p.trim) };
};

// ---------- mountains and clouds ----------

/** A rocky peak: unit radius and height. Snow on top when `snow`. */
export function peakGeometry(snow: boolean): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1, 1, 6, 3).translate(0, 0.5, 0).toNonIndexed();
  // Rough it up: push the middle rings in and out (deterministically, so edges still meet).
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > 0.02 && y < 0.98) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const k = 1 + 0.22 * Math.sin(a * 3 + y * 9);
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    c.set(snow && y > 0.68 ? '#FFFFFF' : y < 0.3 ? '#C98B3D' : (i / 3) % 2 ? '#A8763E' : '#B98444');
    for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A cloud: a few flattened puffs, about 4 units across. */
export function cloudGeometry(seed: number): THREE.BufferGeometry {
  const parts: Geo[] = [];
  const n = 3 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + i * 2.1;
    const r = 0.9 + ((seed * 7 + i * 3) % 5) * 0.18;
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1, 0.55, 1);
    parts.push(part(g, '#FFFFFF', [Math.cos(a) * (0.6 + i * 0.35), ((i * 5) % 3) * 0.15, Math.sin(a) * (0.6 + i * 0.35)]));
  }
  return merge(parts);
}

// ---------- the spaceport ----------

/** Pad surface height above the planet's surface, model units, at the main pad. */
export const PAD_TOP = 0.35;

/** One landing pad, centred at the origin. */
function pad(): Geo[] {
  return [
    cylY(2.6, 2.75, 0.14, COL.dark, [0, PAD_TOP - 0.07, 0], 16),
    ...tapeY(2.45, 0.09, 24, [0, PAD_TOP + 0.01, 0]),
    hoopY(1.25, 0.06, COL.yellow, [0, PAD_TOP + 0.01, 0], 20, 3),
    box(1.9, 0.02, 0.14, COL.yellow, [0, PAD_TOP + 0.01, 0]),
    box(0.14, 0.02, 1.9, COL.yellow, [0, PAD_TOP + 0.01, 0]),
    // four foot marks for the freighter's legs, on the diagonals
    ...times(4, (k) => {
      const a = R / 2 + k * R;
      return cylY(0.32, 0.32, 0.02, COL.hull, [Math.cos(a) * 2.05, PAD_TOP + 0.01, Math.sin(a) * 2.05], 8);
    }),
  ];
}

/** A skip as it comes off the freighter, unit-ish (the freighter's are 1.45 × 1 × 1.75 metres). */
function yardSkip(c: string, p: V3): Geo[] {
  return [box(0.56, 0.36, 0.68, c, [p[0], p[1] + 0.18, p[2]]), box(0.58, 0.04, 0.7, COL.dark, [p[0], p[1] + 0.02, p[2]])];
}

/**
 * The spaceport: an apron with three landing pads in a row along x (the main pad in the middle),
 * a control tower, a terminal, a fuel farm, a hangar and a skip yard along the -z side, and floodlight
 * masts at the corners. The run monuments stand along the +z side (planetDev.ts places them).
 */
export function portParts(): Geo[] {
  const p: Geo[] = [
    // apron: a thick slab, so its edges stay buried where the planet curves away
    box(16.8, 1.5, 11.9, COL.metal, [0, -0.5, -1.65]),
    box(17.0, 0.06, 0.2, COL.dark, [0, 0.26, 4.3]),
    box(17.0, 0.06, 0.2, COL.dark, [0, 0.26, -7.6]),
    box(0.2, 0.06, 11.9, COL.dark, [8.4, 0.26, -1.65]),
    box(0.2, 0.06, 11.9, COL.dark, [-8.4, 0.26, -1.65]),
    // taxi lines between the pads and to the terminal
    box(16.4, 0.02, 0.12, COL.yellow, [0, 0.26, 3.3]),
    ...[-PAD_GAP, 0, PAD_GAP].map((x) => box(0.12, 0.02, 1.0, COL.yellow, [x, 0.26, 2.8])),
  ];
  for (const x of [-PAD_GAP, 0, PAD_GAP]) p.push(...pad().map((g) => g.translate(x, 0, 0)));
  // blast walls between the pads
  for (const x of [-PAD_GAP / 2, PAD_GAP / 2]) p.push(box(0.3, 0.7, 2.2, COL.hull, [x, 0.6, -2.6]), box(0.32, 0.12, 2.22, COL.trim, [x, 0.9, -2.6]));

  // floodlight masts on the corners
  for (const [x, z] of [
    [8.1, 4.0],
    [-8.1, 4.0],
    [8.1, -7.3],
    [-8.1, -7.3],
  ])
    p.push(rod([x, 0.2, z], [x, 4.2, z], 0.07, COL.dark, 5), box(0.6, 0.22, 0.3, COL.dark, [x, 4.25, z]), box(0.5, 0.06, 0.2, COL.beam, [x, 4.13, z + Math.sign(-z) * 0.08]));

  // control tower
  const tx = -3.6;
  const tz = -6.0;
  p.push(
    box(1.2, 4.8, 1.2, COL.hull, [tx, 2.4, tz]),
    ...[1.2, 2.4, 3.6].map((y) => box(1.24, 0.14, 1.24, COL.trim, [tx, y, tz])),
    cylY(1.15, 0.85, 0.35, COL.dark, [tx, 4.95, tz], 8),
    cylY(1.15, 1.15, 0.9, COL.solar, [tx, 5.55, tz], 8),
    ...times(8, (k) => rod([tx + Math.cos((k * Math.PI) / 4) * 1.15, 5.1, tz + Math.sin((k * Math.PI) / 4) * 1.15], [tx + Math.cos((k * Math.PI) / 4) * 1.15, 6.0, tz + Math.sin((k * Math.PI) / 4) * 1.15], 0.03, COL.hull, 3)),
    cylY(1.3, 1.25, 0.18, COL.trim, [tx, 6.1, tz], 8),
    rod([tx, 6.2, tz], [tx, 7.4, tz], 0.05, COL.dark, 4),
    part(new THREE.CylinderGeometry(0.45, 0.1, 0.12, 8), COL.hull, [tx + 0.2, 7.0, tz], [0, 0, 1.0]),
    ball(0.1, COL.yellow, [tx, 7.45, tz], 0),
  );
  // terminal: a long low block with an orange band and a canopy towards the pads
  p.push(
    box(3.6, 1.4, 1.8, COL.hull, [0.1, 0.7, -6.0]),
    box(3.64, 0.3, 1.84, COL.trim, [0.1, 1.25, -6.0]),
    box(3.7, 0.1, 1.9, COL.dark, [0.1, 1.45, -6.0]),
    box(3.0, 0.4, 0.04, COL.solar, [0.1, 0.65, -5.08]),
    box(3.6, 0.06, 1.0, COL.metal, [0.1, 1.1, -4.6]),
    ...[-1.4, 0.1, 1.6].map((x) => rod([x, 0.2, -4.2], [x, 1.08, -4.2], 0.04, COL.dark, 4)),
  );
  // skip yard: unloaded skips waiting for the recycler, and the recycler shed
  const sk = [COL.trim, COL.yellow, COL.hull, COL.solar, COL.trim, COL.yellow];
  for (let i = 0; i < 6; i++) p.push(...yardSkip(sk[i], [2.6 + (i % 3) * 0.68, i < 3 ? 0.05 : 0.45, -5.6]));
  p.push(...yardSkip(sk[3], [3.3, 0.05, -6.5]), ...yardSkip(sk[0], [3.98, 0.05, -6.5]));
  p.push(box(1.6, 1.3, 1.6, COL.metal, [5.6, 0.65, -6.6]), box(1.64, 0.12, 1.64, COL.dark, [5.6, 1.3, -6.6]), cylY(0.18, 0.22, 1.4, COL.dark, [6.1, 1.9, -6.9], 6), cylY(0.22, 0.22, 0.14, COL.trim, [6.1, 2.55, -6.9], 6));
  // hangar on the far end
  p.push(quonset(2.6, 1.7, 2.4, COL.hull, [7.3, 0, -5.9]).rotateY(0), box(1.6, 1.2, 0.05, COL.dark, [7.3, 0.6, -4.68]), box(2.0, 0.12, 0.06, COL.yellow, [7.3, 1.28, -4.68]));
  // fuel farm on the other end: two spheres on legs and a long tank
  for (const [x, z] of [
    [-7.4, -5.4],
    [-6.0, -6.8],
  ])
    p.push(ball(0.75, COL.hull, [x, 1.15, z], 1), hoopY(0.76, 0.05, COL.yellow, [x, 1.15, z], 14, 3), ...times(4, (k) => rod([x + Math.cos(k * R + 0.6) * 0.55, 0, z + Math.sin(k * R + 0.6) * 0.55], [x + Math.cos(k * R + 0.6) * 0.5, 0.9, z + Math.sin(k * R + 0.6) * 0.5], 0.04, COL.dark, 3)));
  p.push(part(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 10), COL.hull, [-7.6, 0.4, -7.2], [0, 0, R]).rotateY(0), box(0.1, 0.72, 0.72, COL.yellow, [-7.0, 0.4, -7.2]));
  p.push(rod([-6.8, 0.15, -5.4], [-1.9, 0.15, -4.6], 0.07, COL.dark, 4));
  return p;
}

export const portGeometry = () => merge(portParts());
