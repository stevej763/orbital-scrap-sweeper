import { COL } from '../engine/lowpoly';
import { ball, box, cylX, cylY, cylZ, hoopY, pipe, rod, tapeY, truss, type Geo, type V3 } from '../engine/shapes';

/** Fixed parts of the two pads. Both are built round their own centre, with the deck top at y = 0.2. */
const TOP = 0.2;
const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const at = (r: number, y: number, a: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

// ---------- teleporter pad ----------

/** Pylon angles: both sides and the back, so the way out to the dock stays open. */
export const PYLONS = [(Math.PI * 2) / 3 - 0.25, Math.PI, (Math.PI * 4) / 3 + 0.25];

/** `up` is the distance from the pad's centre to the hull above. */
export function teleporter(up: number): Geo[] {
  const p: Geo[] = [
    cylY(2.45, 2.7, 0.4, COL.metal, undefined, 12),
    cylY(2.78, 2.78, 0.12, COL.ink, [0, -0.16, 0], 12),
    cylY(1.98, 1.98, 0.06, COL.dark, [0, TOP + 0.01, 0], 24),
    ...tapeY(2.26, 0.13, 24, [0, TOP + 0.02, 0]),
    // underside: this is what you see flying in from below
    cylY(1.9, 1.1, 0.5, COL.hull, [0, -0.46, 0], 12),
    cylY(1.2, 1.2, 0.18, COL.trim, [0, -0.78, 0], 12),
    cylY(0.8, 0.5, 0.4, COL.metal, [0, -1.02, 0], 12),
    ball(0.28, COL.beam, [0, -1.28, 0]),
    ...times(12, (i) => box(0.1, 0.34, 0.9, COL.metal, [0, -0.4, 2.0]).rotateY((i / 12) * Math.PI * 2)),
  ];
  // pylons that lean in over the pad
  for (const a of PYLONS) {
    const s: Geo[] = [
      box(0.7, 0.5, 0.7, COL.dark, [0, 0.2, 2.65]),
      box(0.76, 0.12, 0.76, COL.yellow, [0, 0.46, 2.65]),
      rod([0, 0.4, 2.75], [0, 1.7, 2.95], 0.2, COL.hull, 8),
      rod([0, 1.7, 2.95], [0, 2.75, 2.45], 0.17, COL.hull, 8),
      ball(0.25, COL.dark, [0, 1.7, 2.95]),
      ...times(3, (i) => cylY(0.32, 0.32, 0.1, COL.trim, [0, 0.8 + i * 0.26, 2.81 + i * 0.04], 8)),
      ball(0.3, COL.yellow, [0, 2.85, 2.38]),
      rod([0, 2.85, 2.38], [0, 2.68, 1.98], 0.1, COL.beam, 6),
      pipe([[0.26, 0.3, 2.7], [0.34, 1.0, 2.95], [0.26, 1.7, 3.05], [0.12, 2.5, 2.65]], 0.05, COL.ink, 8),
    ];
    p.push(...s.map((g) => g.rotateY(a)));
  }
  // lattice mast up to the hull, with a ladder and power line
  const z = -1.7;
  p.push(...truss('y', [0, TOP, z - 1.15], up - TOP, 0.5, COL.metal, 0.08), box(1.1, 0.5, 1.6, COL.trim, [0, up - 0.1, z - 0.6]), box(1.2, 0.3, 1.0, COL.dark, [0, 0.1, z - 1.1]));
  p.push(pipe([[0.36, 0.3, z - 1.2], [0.4, up * 0.5, z - 1.25], [0.36, up - 0.2, z - 1.0]], 0.09, COL.trim, 8));
  // control post
  p.push(box(0.12, 0.8, 0.12, COL.dark, at(2.35, 0.6, 1.05)), box(0.5, 0.34, 0.12, COL.ink, at(2.35, 1.05, 1.05), [-0.4, 1.05 + Math.PI, 0]), box(0.4, 0.22, 0.15, COL.cuff, at(2.35, 1.05, 1.05), [-0.4, 1.05 + Math.PI, 0]));
  return p;
}

// ---------- landing pad ----------

export const DECK = 3.6;

/** `back` is the distance from the deck centre to the station's back wall, along +z. */
export function landingPad(back: number): Geo[] {
  const p: Geo[] = [
    cylY(DECK, DECK + 0.15, 0.36, COL.metal, undefined, 16),
    cylY(DECK + 0.22, DECK + 0.22, 0.12, COL.ink, [0, -0.2, 0], 16),
    ...tapeY(DECK - 0.15, 0.13, 32, [0, TOP, 0]),
    // deck plates
    cylY(2.9, 2.9, 0.04, COL.dark, [0, TOP - 0.01, 0], 16),
    cylY(2.78, 2.78, 0.05, COL.metal, [0, TOP, 0], 16),
    ...[-1.7, 0, 1.7].map((x) => box(0.05, 0.06, 2 * Math.sqrt(2.75 ** 2 - x * x), COL.dark, [x, TOP, 0])),
    // painted marks: a big H for the rocket to sit on
    box(0.34, 0.03, 4.2, COL.yellow, [-0.6, TOP + 0.015, 0]),
    box(0.34, 0.03, 4.2, COL.yellow, [0.6, TOP + 0.015, 0]),
    box(0.9, 0.03, 0.34, COL.yellow, [0, TOP + 0.015, 0]),
    // underside: ribs, hub and braces
    cylY(1.5, 0.9, 0.7, COL.hull, [0, -0.55, 0], 10),
    cylY(1.0, 1.0, 0.16, COL.trim, [0, -0.95, 0], 10),
    cylY(0.5, 0.3, 0.4, COL.dark, [0, -1.2, 0], 8),
    ...times(8, (i) => box(0.14, 0.34, 2.3, COL.hull, [0, -0.36, 2.35]).rotateY((i / 8) * Math.PI * 2 + 0.39)),
  ];
  // walkway back to the station
  const z0 = DECK - 0.1;
  const len = back - z0;
  p.push(...truss('z', [0, -0.2, z0], len, 0.8, COL.dark, 0.09), box(1.1, 0.08, len, COL.metal, [0, 0.26, z0 + len / 2]), box(1.7, 1.2, 0.4, COL.trim, [0, 0, back - 0.1]), box(1.9, 0.2, 0.5, COL.ink, [0, 0.6, back - 0.1]));
  for (const x of [-0.55, 0.55]) {
    p.push(rod([x, 1.0, z0], [x, 1.0, back], 0.04, COL.yellow, 4));
    for (let z = z0; z < back; z += 0.9) p.push(rod([x, 0.26, z], [x, 1.0, z], 0.035, COL.yellow, 4));
  }
  // blast wall between the engine and the station
  for (let i = 0; i < 8; i++) p.push(box(0.4, 1.5, 0.12, i % 2 ? COL.ink : COL.yellow, [(i - 3.5) * 0.4, 0.82, 3.1], [0.35, 0, 0]));
  for (const x of [-1.3, 0, 1.3]) p.push(rod([x, 1.3, 3.35], [x, TOP, 3.5], 0.07, COL.dark, 4));
  // windsock, for what it's worth out here
  const w: V3 = [-2.9, 0, -1.9];
  p.push(rod([w[0], TOP, w[2]], [w[0], 2.9, w[2]], 0.05, COL.metal));
  times(4, (i) => p.push(cylX(0.22 - i * 0.03, 0.25 - i * 0.03, 0.3, i % 2 ? COL.hull : COL.trim, [w[0] - 0.2 - i * 0.3, 2.75, w[2]], 8)));
  return p;
}

/** Radius of an extra rocket's berth: a smaller deck than the main pad. */
export const BERTH_DECK = 2.8;
/** How far the extra berths sit from the main pad's centre. */
export const BERTH_RING = 9.5;
/**
 * Directions of the extra berths round the main pad, as angles from -z (away from the station),
 * alternating sides; the walkway to the station (+z) stays clear.
 */
export const BERTH_ANGLES = [0, -0.9, 0.9, -1.8, 1.8, -2.6, 2.6];

/** An extra berth, built round its own centre, with a truss arm back towards the main pad at `toPad`. */
export function berthDeck(toPad: V3): Geo[] {
  const r = BERTH_DECK;
  const p: Geo[] = [
    cylY(r, r + 0.12, 0.3, COL.metal, undefined, 14),
    cylY(r + 0.18, r + 0.18, 0.1, COL.ink, [0, -0.18, 0], 14),
    ...tapeY(r - 0.12, 0.12, 24, [0, TOP - 0.03, 0]),
    cylY(r - 0.55, r - 0.55, 0.05, COL.dark, [0, TOP - 0.02, 0], 14),
    box(0.3, 0.03, 3.4, COL.yellow, [-0.5, TOP, 0]),
    box(0.3, 0.03, 3.4, COL.yellow, [0.5, TOP, 0]),
    box(0.7, 0.03, 0.3, COL.yellow, [0, TOP, 0]),
    cylY(1.1, 0.6, 0.55, COL.hull, [0, -0.45, 0], 8),
    cylY(0.35, 0.2, 0.35, COL.dark, [0, -0.85, 0], 6),
  ];
  // Arm from this deck's rim to the main deck's rim.
  const len = Math.hypot(toPad[0], toPad[2]);
  const ux = toPad[0] / len;
  const uz = toPad[2] / len;
  const a: V3 = [ux * (r - 0.1), -0.15, uz * (r - 0.1)];
  const b: V3 = [ux * (len - DECK + 0.1), -0.15, uz * (len - DECK + 0.1)];
  p.push(rod(a, b, 0.16, COL.dark, 6), rod([a[0], -0.55, a[2]], [b[0], -0.55, b[2]], 0.1, COL.trim, 6));
  for (let k = 1; k < 4; k++) {
    const t = k / 4;
    p.push(rod([a[0] + (b[0] - a[0]) * t, -0.15, a[2] + (b[2] - a[2]) * t], [a[0] + (b[0] - a[0]) * t, -0.55, a[2] + (b[2] - a[2]) * t], 0.05, COL.metal, 4));
  }
  return p;
}

/** Service tower, fuel and a cabin: arrives with the rocket. Same centre as the pad. */
export function gantry(): Geo[] {
  const x = 4.15;
  const p: Geo[] = [
    box(1.7, 0.2, 2.6, COL.dark, [x, 0, 0.4]),
    ...truss('y', [x, 0.1, 0.1], 4.6, 0.9, COL.trim, 0.09),
    // platforms
    ...[1.6, 3.1].flatMap((y) => [box(1.4, 0.08, 1.4, COL.dark, [x, y, 0.1]), box(1.4, 0.05, 0.05, COL.yellow, [x, y + 0.5, 0.78]), box(0.05, 0.05, 1.4, COL.yellow, [x + 0.68, y + 0.5, 0.1])]),
    // hoist
    box(3.1, 0.2, 0.24, COL.yellow, [x - 1.2, 4.8, 0.1]),
    box(0.9, 0.5, 0.6, COL.dark, [x + 0.5, 4.95, 0.1]),
    rod([x - 2.3, 4.7, 0.1], [x - 2.3, 3.5, 0.1], 0.03, COL.ink, 4),
    box(0.3, 0.26, 0.3, COL.trim, [x - 2.3, 3.4, 0.1]),
    // access arm and fuel hose, stopping short of the hull
    box(1.2, 0.1, 0.5, COL.metal, [x - 1.1, 1.6, -0.3]),
    pipe([[x - 0.4, 2.5, 0.5], [x - 1.2, 2.5, 0.6], [x - 1.7, 1.6, 0.6], [x - 1.75, 0.9, 0.6]], 0.09, COL.ink),
    cylY(0.14, 0.14, 0.3, COL.yellow, [x - 1.75, 0.85, 0.6], 8),
  ];
  // fuel tanks
  for (const z of [1.1, 2.0]) p.push(cylY(0.42, 0.42, 1.7, z > 1.5 ? COL.hull : COL.yellow, [x + 0.2, 1.0, z], 10), ball(0.42, COL.metal, [x + 0.2, 1.85, z]), cylY(0.45, 0.45, 0.14, COL.ink, [x + 0.2, 0.7, z], 10));
  // pad office on the other side
  const c = -4.2;
  p.push(
    box(1.5, 0.2, 2.2, COL.dark, [c, 0, 0.7]),
    box(1.3, 1.5, 1.9, COL.hull, [c, 0.85, 0.7]),
    box(1.44, 0.14, 2.04, COL.trim, [c, 1.66, 0.7]),
    box(0.1, 0.6, 1.5, COL.ink, [c + 0.64, 1.05, 0.7]),
    ...[-0.36, 0.36].map((z) => box(0.12, 0.48, 0.64, COL.solar, [c + 0.65, 1.05, 0.7 + z])),
    rod([c, 1.7, 0.2], [c, 2.9, 0.2], 0.04, COL.metal),
    hoopY(0.2, 0.03, COL.metal, [c, 2.6, 0.2], 8, 4),
    cylZ(0.14, 0.14, 0.5, COL.metal, [c - 0.3, 1.85, 1.1], 6),
  );
  return p;
}
