import { COL } from '../engine/lowpoly';
import { ball, box, cylX, cylY, cylZ, hoopY, hoopZ, pipe, rod, shift, truss, type Geo, type V3 } from '../engine/shapes';

/**
 * Every fixed part of the station, as lists of coloured geometry in world metres.
 * The station sits at the origin with its counter facing +z. What gets built when is in station.ts.
 */

const CRATES = [COL.trim, COL.yellow, COL.hull, COL.solar, COL.trim, COL.metal, COL.yellow, COL.hull, COL.trim, COL.solar, COL.hull, COL.yellow];
const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

/** Porthole facing along +/-z or up, with a frame. */
const porthole = (p: V3, axis: 'y' | 'z', r = 0.3): Geo[] =>
  axis === 'y'
    ? [cylY(r * 1.3, r * 1.3, 0.12, COL.metal, p), cylY(r, r, 0.16, COL.solar, p)]
    : [cylZ(r * 1.3, r * 1.3, 0.12, COL.metal, p), cylZ(r, r, 0.16, COL.solar, p)];

// ---------- the kiosk you start with ----------

export function hub(): Geo[] {
  const p: Geo[] = [cylX(2.25, 2.25, 4.8, COL.hull)];
  for (const s of [-1, 1]) {
    p.push(
      cylX(2.31, 2.31, 0.34, COL.trim, [s * 2.0, 0, 0]),
      cylX(2.35, 2.35, 0.08, COL.ink, [s * 1.78, 0, 0]),
      s < 0 ? cylX(1.35, 2.25, 0.6, COL.metal, [-2.7, 0, 0]) : cylX(2.25, 1.35, 0.6, COL.metal, [2.7, 0, 0]),
      cylX(1.5, 1.5, 0.16, COL.ink, [s * 3.04, 0, 0]),
      cylX(1.2, 1.2, 0.2, COL.metal, [s * 3.16, 0, 0]),
      cylX(0.55, 0.55, 0.1, COL.dark, [s * 3.28, 0, 0]),
    );
  }
  // hull ribs and panel lines
  for (const x of [-0.9, 0, 0.9]) p.push(cylX(2.28, 2.28, 0.05, COL.metal, [x, 0, 0]));
  // back wall: portholes, vents, a service panel and pipework
  p.push(...porthole([-1.25, 0.75, -2.1], 'z', 0.34), ...porthole([1.25, 0.75, -2.1], 'z', 0.34));
  p.push(
    box(1.1, 0.8, 0.3, COL.dark, [1.25, -0.5, -2.1]),
    ...times(4, (i) => box(0.9, 0.07, 0.06, COL.metal, [1.25, -0.24 - i * 0.17, -2.27])),
    box(0.9, 0.8, 0.26, COL.metal, [-1.25, -0.45, -2.12]),
    box(0.16, 0.3, 0.08, COL.trim, [-1.05, -0.45, -2.28]),
    pipe([[-0.45, 1.5, -1.72], [-0.45, 0.6, -2.28], [-0.45, -0.6, -2.28], [-0.45, -1.4, -1.82]], 0.08, COL.trim),
    pipe([[-0.2, 1.5, -1.72], [-0.2, 0.6, -2.28], [-0.2, -0.6, -2.28], [-0.2, -1.4, -1.82]], 0.06, COL.dark),
  );
  // belly, seen from the teleporter pad
  p.push(
    box(3.2, 0.2, 1.2, COL.dark, [0, -2.2, 0.1]),
    ...times(5, (i) => box(0.1, 0.14, 1.36, COL.metal, [-1.2 + i * 0.6, -2.34, 0.1])),
    ball(0.16, COL.yellow, [-1.75, -2.28, 0.1]),
    ball(0.16, COL.yellow, [1.75, -2.28, 0.1]),
  );
  // grab rails over the top
  for (const x of [-1.5, 1.5]) p.push(...rail([x, 2.12, -1.0], [x, 2.12, 0.9]));
  return p;
}

function rail(a: V3, b: V3): Geo[] {
  const up = 0.26;
  return [rod([a[0], a[1] + up, a[2]], [b[0], b[1] + up, b[2]], 0.045, COL.yellow), rod(a, [a[0], a[1] + up, a[2]], 0.04, COL.yellow), rod(b, [b[0], b[1] + up, b[2]], 0.04, COL.yellow)];
}

/** Serving hatch: an open booth with shelves, a shutter, an awning and a till. */
export function counter(): Geo[] {
  const p: Geo[] = [
    box(0.24, 3.0, 1.9, COL.hull, [-1.72, -0.05, 1.95]),
    box(0.24, 3.0, 1.9, COL.hull, [1.72, -0.05, 1.95]),
    box(3.68, 0.5, 1.9, COL.hull, [0, 1.3, 1.95]),
    box(3.68, 0.6, 1.9, COL.hull, [0, -1.5, 1.95]),
    box(3.2, 2.4, 0.06, COL.dark, [0, -0.1, 2.27]),
    // corner bumpers
    box(0.14, 3.1, 0.14, COL.trim, [-1.82, -0.05, 2.9]),
    box(0.14, 3.1, 0.14, COL.trim, [1.82, -0.05, 2.9]),
    // rolled-up shutter
    cylX(0.17, 0.17, 3.2, COL.metal, [0, 0.95, 2.72], 8),
    ...times(3, (i) => box(3.2, 0.1, 0.04, i % 2 ? COL.metal : COL.dark, [0, 0.76 - i * 0.1, 2.82])),
    // shelf, till, bell
    box(3.9, 0.14, 1.1, COL.yellow, [0, -1.16, 3.1]),
    box(3.9, 0.1, 0.1, COL.ink, [0, -1.24, 3.62]),
    rod([-1.7, -1.75, 2.9], [-1.7, -1.22, 3.5], 0.06, COL.dark),
    rod([1.7, -1.75, 2.9], [1.7, -1.22, 3.5], 0.06, COL.dark),
    box(0.5, 0.26, 0.4, COL.dark, [1.15, -0.96, 3.1]),
    box(0.42, 0.28, 0.06, COL.ink, [1.15, -0.72, 3.0], [-0.3, 0, 0]),
    box(0.34, 0.18, 0.07, COL.cuff, [1.15, -0.72, 3.01], [-0.3, 0, 0]),
    cylY(0.04, 0.12, 0.1, COL.trim, [0.6, -1.04, 3.35], 8),
  ];
  // stock on the shelves
  for (const y of [-0.45, 0.2]) {
    for (const s of [-1, 1]) {
      p.push(box(0.9, 0.05, 0.22, COL.metal, [s * 1.1, y, 2.42]));
      times(3, (i) => {
        const c = CRATES[(i + (y > 0 ? 3 : 0) + (s > 0 ? 5 : 0)) % CRATES.length];
        p.push(i === 1 ? cylY(0.1, 0.1, 0.26, c, [s * 1.1 + (i - 1) * 0.28, y + 0.155, 2.42], 8) : box(0.2, 0.22, 0.18, c, [s * 1.1 + (i - 1) * 0.28, y + 0.135, 2.42]));
      });
    }
  }
  // striped awning
  for (let i = 0; i < 9; i++) p.push(box(0.43, 0.07, 1.0, i % 2 ? COL.hull : COL.trim, [(i - 4) * 0.43, 1.24, 3.28], [0.42, 0, 0]));
  for (let i = 0; i < 9; i++) p.push(box(0.43, 0.2, 0.05, i % 2 ? COL.hull : COL.trim, [(i - 4) * 0.43, 0.95, 3.74]));
  return p;
}

/** Docking arm with a conveyor along the top, from the dock ring to the counter. */
export function dockArm(): Geo[] {
  const p = truss('z', [0, -2.42, 2.6], 4.9, 0.5, COL.dark, 0.08);
  p.push(
    box(0.62, 0.08, 4.5, COL.ink, [0, -2.1, 5.1]),
    box(0.07, 0.16, 4.5, COL.metal, [-0.34, -2.08, 5.1]),
    box(0.07, 0.16, 4.5, COL.metal, [0.34, -2.08, 5.1]),
    box(0.9, 0.7, 0.7, COL.metal, [0, -1.95, 2.7]),
    box(1.0, 0.3, 0.5, COL.trim, [0, -2.36, 7.45]),
    rod([-0.25, -2.6, 3.4], [-0.9, -1.8, 2.7], 0.06, COL.dark),
    rod([0.25, -2.6, 3.4], [0.9, -1.8, 2.7], 0.06, COL.dark),
  );
  return p;
}

/** Where the freight port's docking collar is, under the counter (station space). */
export const FREIGHT_COLLAR: [number, number, number] = [0, -5.3, 3];

/**
 * Freight port: a chute from the bottom of the counter's intake (the end of the sale belt) down to a
 * docking collar, with a deck beside it where the sold scrap waits in crates for the colony freighter.
 */
export function freightPort(): Geo[] {
  const [cx, cy, cz] = FREIGHT_COLLAR;
  return [
    // chute: a square duct with orange bands
    box(0.5, 2.6, 0.5, COL.metal, [0, -3.6, 2.85]),
    ...[-2.7, -3.6, -4.5].map((y) => box(0.58, 0.12, 0.58, COL.trim, [0, y, 2.85])),
    // collar: hazard ring facing down, on a flange
    cylY(0.75, 0.75, 0.3, COL.dark, [cx, cy + 0.25, cz], 12),
    hoopY(0.85, 0.13, COL.yellow, [cx, cy, cz], 16),
    ...[0, 1, 2, 3].map((k) => box(0.22, 0.3, 0.22, COL.ink, [cx + Math.cos(k * 1.571 + 0.785) * 0.85, cy - 0.05, cz + Math.sin(k * 1.571 + 0.785) * 0.85])),
    // the waiting deck, to starboard of the collar
    box(2.2, 0.14, 1.8, COL.metal, [2.15, cy + 0.3, cz]),
    box(2.2, 0.06, 0.08, COL.yellow, [2.15, cy + 0.4, cz + 0.88]),
    box(2.2, 0.06, 0.08, COL.yellow, [2.15, cy + 0.4, cz - 0.88]),
    rod([1.1, cy + 0.3, cz], [0.3, cy + 0.35, cz], 0.07, COL.dark),
    rod([3.1, cy + 0.3, cz - 0.7], [1.5, -1.9, 2.0], 0.06, COL.dark),
    rod([3.1, cy + 0.3, cz + 0.7], [1.5, -1.9, 2.9], 0.06, COL.dark),
  ];
}

/** Clamps and guide blocks round the dock ring (ring centre at the origin). */
export function dockClamps(r: number): Geo[] {
  return times(4, (i) => {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    return [box(0.5, 0.42, 0.62, COL.metal, [x, y, 0], [0, 0, a]), box(0.2, 0.46, 0.3, COL.trim, [Math.cos(a) * (r + 0.28), Math.sin(a) * (r + 0.28), 0], [0, 0, a])];
  }).flat();
}

/** Robot clerk, origin at the counter top. */
export function clerk(): Geo[] {
  return [
    cylY(0.2, 0.3, 0.5, COL.trim, [0, 0.2, 0], 8),
    box(0.44, 0.06, 0.04, COL.cuff, [0, 0.26, 0.27]),
    cylY(0.07, 0.07, 0.14, COL.dark, [0, 0.5, 0], 6),
    ball(0.28, COL.hull, [0, 0.78, 0]),
    box(0.4, 0.17, 0.1, COL.ink, [0, 0.78, 0.23]),
    box(0.07, 0.07, 0.04, COL.yellow, [-0.09, 0.79, 0.285]),
    box(0.07, 0.07, 0.04, COL.yellow, [0.09, 0.79, 0.285]),
    // council cap
    cylY(0.2, 0.27, 0.13, COL.yellow, [0, 1.0, 0], 8),
    box(0.34, 0.035, 0.2, COL.ink, [0, 0.95, 0.27]),
  ];
}

// ---------- solar wings ----------

/** One wing of `n` panels running out from x = 0 along +x. */
export function wing(n: number): Geo[] {
  const p: Geo[] = [];
  const W = 2.45;
  for (let k = 0; k < n; k++) {
    const x = 0.75 + W * k + W / 2;
    p.push(box(W - 0.14, 6.6, 0.1, COL.metal, [x, 0, 0]));
    for (const cx of [-0.54, 0.54]) for (let j = 0; j < 4; j++) p.push(box(0.98, 1.5, 0.16, COL.solar, [x + cx, -2.42 + j * 1.613, 0]));
    // hinges and back bracing
    if (k) p.push(...[-2.2, 2.2].map((y) => cylY(0.09, 0.09, 0.5, COL.trim, [x - W / 2, y, 0], 6)));
    p.push(rod([x - 1.05, -3.1, -0.14], [x + 1.05, 0, -0.14], 0.04, COL.metal), rod([x + 1.05, 0, -0.14], [x - 1.05, 3.1, -0.14], 0.04, COL.metal));
  }
  const len = 0.75 + n * W;
  p.push(box(len, 0.2, 0.2, COL.trim, [len / 2, 0, 0.1]), cylX(0.34, 0.34, 0.55, COL.ink, [0.28, 0, 0], 8), cylX(0.42, 0.42, 0.14, COL.yellow, [0.5, 0, 0], 8), box(0.14, 0.6, 0.3, COL.yellow, [len, 0, 0]));
  return p;
}

// ---------- Cargo Hold: container rack on the port side ----------

export const RACK_COLUMN = 2.1;
/** Containers in the rack, built out along -x from x = 0. Four to a column. */
export function cargoRack(count: number): Geo[] {
  const cols = Math.ceil(count / 4);
  const len = cols * RACK_COLUMN + 0.3;
  const p = truss('x', [-len, 0, 0], len, 0.8, COL.metal, 0.09);
  for (let c = 0; c <= cols; c++) {
    const x = -0.15 - c * RACK_COLUMN;
    for (const z of [-1.55, 1.55]) p.push(box(0.12, 3.5, 0.12, COL.ink, [x, 0, z]));
    for (const y of [-1.75, 1.75]) p.push(box(0.12, 0.12, 3.2, COL.ink, [x, y, 0]));
    p.push(box(0.1, 0.1, 3.1, COL.ink, [x, 0.36, 0]), box(0.1, 0.1, 3.1, COL.ink, [x, -0.36, 0]));
  }
  for (let i = 0; i < count; i++) {
    const x = -0.15 - RACK_COLUMN * (Math.floor(i / 4) + 0.5);
    const z = i % 2 ? -0.78 : 0.78;
    const y = i % 4 < 2 ? 1.06 : -1.06;
    p.push(...shift(container(CRATES[i]), x, y, z));
    if (i % 2) p.slice(-12).forEach((g) => g.translate(-x, 0, -z).rotateY(Math.PI).translate(x, 0, z));
  }
  return p;
}

/** 12 parts; the cargo doors face +z. */
function container(c: string): Geo[] {
  const line = c === COL.hull || c === COL.yellow || c === COL.metal ? COL.ink : COL.hull;
  return [
    box(1.84, 1.2, 1.4, c),
    ...[-0.9, 0.9].map((x) => box(0.1, 1.28, 0.1, COL.dark, [x, 0, 0.68])),
    ...[-0.6, 0.6].map((y) => box(1.88, 0.08, 0.1, COL.dark, [0, y, 0.68])),
    ...[-0.55, -0.2, 0.2, 0.55].map((x) => rod([x, -0.52, 0.73], [x, 0.52, 0.73], 0.03, COL.metal, 4)),
    box(0.5, 0.16, 0.03, line, [-0.45, 0.32, 0.72]),
    ...[-0.35, 0.35].map((z) => box(1.7, 0.05, 0.1, COL.dark, [0, 0.62, z])),
  ];
}

// ---------- Refinery: starboard side ----------

/** How far the refinery sticks out along +x, by size 1 to 5. */
export const refineryLength = (size: number) => (size >= 3 ? 6.3 : 3.6);

export function refinery(size: number): Geo[] {
  const len = refineryLength(size);
  const p = truss('x', [0, -0.9, 0], len, 0.9, COL.metal, 0.09);
  p.push(box(len, 0.08, 2.6, COL.dark, [len / 2, -0.4, 0]), box(len, 0.1, 0.08, COL.yellow, [len / 2, 0.35, 1.28]));
  for (let x = 0.2; x <= len; x += 1) p.push(rod([x, -0.4, 1.28], [x, 0.35, 1.28], 0.035, COL.yellow, 4));
  // furnace and hopper
  p.push(
    cylY(1.02, 1.02, 2.1, COL.hull, [1.75, 0.7, -0.1]),
    cylY(1.1, 1.1, 0.22, COL.trim, [1.75, 1.45, -0.1]),
    cylY(1.1, 1.1, 0.22, COL.ink, [1.75, 0.0, -0.1]),
    cylY(1.2, 0.55, 0.8, COL.yellow, [1.75, 2.15, -0.1], 8),
    cylY(1.06, 1.06, 0.06, COL.ink, [1.75, 2.54, -0.1], 8),
    box(0.9, 0.8, 0.2, COL.dark, [1.75, 0.65, 0.88]),
    pipe([[0, 0.6, -0.6], [0.4, 0.6, -0.6], [0.6, 0.9, -0.5], [0.9, 0.9, -0.3]], 0.16, COL.metal),
    pipe([[0, 0.2, 0.7], [0.35, 0.2, 0.7], [0.6, 0.4, 0.6], [0.95, 0.4, 0.4]], 0.1, COL.trim),
  );
  if (size >= 2) {
    // twin chimneys
    for (const [x, h] of [[0.75, 3.6], [3.05, 4.3]]) {
      p.push(cylY(0.24, 0.3, h, COL.metal, [x, h / 2 - 0.4, -0.95], 8), cylY(0.3, 0.3, 0.3, COL.trim, [x, h - 0.75, -0.95], 8), cylY(0.34, 0.34, 0.12, COL.ink, [x, h - 0.4, -0.95], 8));
    }
    p.push(pipe([[2.6, 1.0, -0.6], [2.9, 1.0, -0.9], [3.05, 1.2, -0.95]], 0.12, COL.metal, 6));
  }
  if (size >= 3) {
    for (const [z, c] of [[0.7, COL.yellow], [-0.85, COL.hull]] as [number, string][]) {
      p.push(ball(0.78, c, [4.6, 0.6, z], 2), hoopY(0.8, 0.06, COL.ink, [4.6, 0.6, z]), cylY(0.12, 0.16, 0.24, COL.metal, [4.6, 1.42, z], 6));
      for (const a of [0.8, 2.4, 3.9, 5.5]) p.push(rod([4.6 + Math.cos(a) * 0.6, 0.25, z + Math.sin(a) * 0.6], [4.6 + Math.cos(a) * 0.72, -0.4, z + Math.sin(a) * 0.72], 0.05, COL.dark, 4));
    }
    p.push(pipe([[2.7, 1.3, 0.1], [3.4, 1.7, 0.4], [4.2, 1.8, 0.7], [4.6, 1.5, 0.7]], 0.09, COL.trim));
  }
  if (size >= 4) {
    // distillation column with platforms and a ladder
    p.push(cylY(0.42, 0.46, 5.4, COL.hull, [5.75, 2.3, 0]), cylY(0.3, 0.42, 0.4, COL.metal, [5.75, 5.2, 0]));
    for (const y of [0.9, 2.3, 3.7]) p.push(cylY(0.74, 0.74, 0.07, COL.dark, [5.75, y, 0]), hoopY(0.74, 0.035, COL.yellow, [5.75, y + 0.45, 0], 12, 4), cylY(0.48, 0.48, 0.16, COL.trim, [5.75, y + 0.75, 0]));
    for (const z of [-0.12, 0.12]) p.push(rod([6.28, -0.4, z], [6.28, 4.6, z], 0.025, COL.yellow, 4));
    for (let y = -0.2; y < 4.6; y += 0.4) p.push(box(0.03, 0.03, 0.26, COL.yellow, [6.28, y, 0]));
  }
  if (size >= 5) {
    // storage bullets slung underneath
    for (const z of [-0.75, 0.75]) {
      p.push(cylX(0.55, 0.55, 3.9, z > 0 ? COL.trim : COL.hull, [3.2, -2.0, z]), ball(0.55, COL.metal, [1.25, -2.0, z]), ball(0.55, COL.metal, [5.15, -2.0, z]));
      for (const x of [2, 4.4]) p.push(cylX(0.6, 0.6, 0.14, COL.ink, [x, -2.0, z]), box(0.1, 0.5, 0.1, COL.dark, [x, -1.35, z]));
    }
    p.push(pipe([[5.75, -0.4, 0.3], [5.9, -1.2, 0.5], [5.6, -2, 0.75]], 0.09, COL.metal));
  }
  return p;
}

// ---------- Thrusters: propellant bottles on the hub's shoulder ----------

export function bottles(n: number): Geo[] {
  const p: Geo[] = [box(0.5 * n + 0.3, 0.1, 0.1, COL.dark, [0, 1.95, -1.75]), box(0.5 * n + 0.3, 0.1, 0.1, COL.dark, [0, 1.2, -2.25])];
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.5;
    const c = i % 2 ? COL.hull : COL.trim;
    p.push(cylY(0.2, 0.2, 1.1, c, [x, 1.75, -2.1], 8), ball(0.2, c, [x, 2.3, -2.1]), cylY(0.07, 0.07, 0.18, COL.metal, [x, 2.55, -2.1], 6), cylY(0.215, 0.215, 0.12, COL.ink, [x, 1.5, -2.1], 8));
  }
  return p;
}

// ---------- the tower. Each section starts at y = 0 and the next one sits on top ----------

/** Grabber Claw, Scoop Glove: the workshop. `big` adds the second bay. */
export const WORKSHOP_HEIGHT = 2.3;
export function workshop(big: boolean): Geo[] {
  const p: Geo[] = [
    cylY(1.1, 1.3, 0.4, COL.dark, [0, 0.1, 0]),
    box(3.2, 1.7, 2.6, COL.hull, [0, 1.15, 0]),
    box(3.3, 0.14, 2.7, COL.trim, [0, 0.42, 0]),
    box(3.36, 0.16, 2.76, COL.dark, [0, 2.04, 0]),
    // long front window with people-sized panes
    box(2.5, 0.66, 0.1, COL.ink, [0, 1.35, 1.29]),
    ...times(4, (i) => box(0.54, 0.52, 0.12, COL.solar, [-0.9 + i * 0.6, 1.35, 1.3])),
    // back: roller door and extractor
    box(1.7, 1.2, 0.1, COL.metal, [-0.5, 1.05, -1.3]),
    ...times(5, (i) => box(1.6, 0.05, 0.05, COL.dark, [-0.5, 0.6 + i * 0.22, -1.36])),
    box(0.7, 0.7, 0.3, COL.dark, [1.0, 1.3, -1.36]),
    cylZ(0.26, 0.26, 0.34, COL.yellow, [1.0, 1.3, -1.38], 8),
    ...[-1.55, 1.55].flatMap((x) => [-1.25, 1.25].map((z) => box(0.16, 1.75, 0.16, COL.metal, [x, 1.15, z]))),
  ];
  if (big) {
    p.push(
      box(1.5, 1.3, 2.0, COL.yellow, [2.3, 1.15, 0]),
      box(1.56, 0.1, 2.06, COL.ink, [2.3, 1.8, 0]),
      box(1.56, 0.1, 2.06, COL.ink, [2.3, 0.5, 0]),
      ...porthole([2.3, 1.2, 1.02], 'z', 0.32),
      box(0.1, 0.8, 1.3, COL.dark, [3.06, 1.15, 0]),
      ...times(4, (i) => box(0.06, 0.06, 1.2, COL.metal, [3.12, 0.88 + i * 0.18, 0])),
      rod([2.9, 0.5, 0.8], [1.5, -0.35, 0.6], 0.07, COL.dark),
      rod([2.9, 0.5, -0.8], [1.5, -0.35, -0.6], 0.07, COL.dark),
    );
  }
  return p;
}

/** Tractor Beam and Suit Magnet: a coil stack. 2 to 6 coils. */
export const COIL_HEIGHT = 2.2;
export function coils(n: number): Geo[] {
  const p: Geo[] = [cylY(0.6, 0.6, COIL_HEIGHT, COL.dark, [0, COIL_HEIGHT / 2, 0]), cylY(1.4, 1.5, 0.16, COL.metal, [0, 0.08, 0]), cylY(1.5, 1.4, 0.16, COL.metal, [0, COIL_HEIGHT - 0.08, 0])];
  const gap = 1.6 / n;
  for (let i = 0; i < n; i++) p.push(hoopY(1.0, Math.min(0.17, gap * 0.4), i % 2 ? COL.yellow : COL.trim, [0, 0.3 + gap * (i + 0.5), 0], 14, 6));
  for (const a of [0.78, 2.36, 3.93, 5.5]) p.push(rod([Math.cos(a) * 1.35, 0.1, Math.sin(a) * 1.35], [Math.cos(a) * 1.35, COIL_HEIGHT - 0.1, Math.sin(a) * 1.35], 0.08, COL.metal, 6));
  return p;
}

/** Fleet hangar: six-sided, one bay door open for each stage of the rocket fleet. */
export const HANGAR_HEIGHT = 2.1;
export function hangar(open: number): Geo[] {
  const p: Geo[] = [
    part6(2.0, 1.9, COL.hull, HANGAR_HEIGHT / 2),
    part6(2.14, 0.18, COL.trim, 0.12),
    part6(2.14, 0.18, COL.dark, HANGAR_HEIGHT - 0.1),
  ];
  const d = 2.0 * Math.cos(Math.PI / 6);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const face: Geo[] = [box(1.36, 1.2, 0.08, COL.ink, [0, 0, 0])];
    if (i < open) {
      // a parked service pod looking out
      face.push(ball(0.33, COL.hull, [0, -0.08, 0.05]), cylZ(0.17, 0.17, 0.1, COL.dark, [0, -0.08, 0.36], 8), cylZ(0.08, 0.08, 0.12, COL.yellow, [0, -0.08, 0.38], 6));
      face.push(box(1.3, 0.16, 0.1, COL.yellow, [0, 0.52, 0.06]), box(1.3, 0.06, 0.5, COL.metal, [0, -0.6, 0.25]));
    } else {
      for (let k = 0; k < 4; k++) face.push(box(1.24, 0.24, 0.08, COL.yellow, [0, -0.42 + k * 0.28, 0.03]));
    }
    p.push(...face.map((g) => g.translate(0, HANGAR_HEIGHT / 2, d).rotateY(a)));
  }
  return p;
}
const part6 = (r: number, h: number, c: string, y: number) => cylY(r, r, h, c, undefined, 6).rotateY(Math.PI / 6).translate(0, y, 0);

/** Core the crew ring turns on. */
export const CREW_HEIGHT = 2.2;
export const CREW_RADIUS = 6.4;
export const CREW_TUBE = 0.85;
export function crewCore(): Geo[] {
  return [cylY(0.75, 0.75, CREW_HEIGHT, COL.metal, [0, CREW_HEIGHT / 2, 0]), cylY(1.1, 1.1, 0.2, COL.dark, [0, 0.1, 0]), cylY(1.1, 1.1, 0.2, COL.dark, [0, CREW_HEIGHT - 0.1, 0])];
}

/** Salvage Rocket: the crew ring. Twelve cabins, centred on the origin, spinning round y. */
export function crewRing(): Geo[] {
  const p: Geo[] = [cylY(1.15, 1.15, 1.1, COL.hull), cylY(1.22, 1.22, 0.2, COL.trim)];
  const n = 12;
  const w = 2 * CREW_RADIUS * Math.tan(Math.PI / n);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cabin: Geo[] = [
      cylX(CREW_TUBE, CREW_TUBE, w - 0.5, COL.hull, undefined, 8),
      cylX(CREW_TUBE * 0.82, CREW_TUBE * 0.82, w + 0.12, COL.dark, undefined, 8),
      ...(i % 3 === 0 ? [cylX(CREW_TUBE + 0.05, CREW_TUBE + 0.05, 0.5, COL.trim, undefined, 8)] : []),
      ...[-0.75, 0, 0.75].flatMap((x) => (i % 3 === 0 && x === 0 ? [] : [box(0.42, 0.36, 0.12, COL.ink, [x, 0, CREW_TUBE - 0.04]), box(0.32, 0.26, 0.14, i % 4 === 1 && x < 0 ? COL.cuff : COL.solar, [x, 0, CREW_TUBE - 0.03])])),
      box(w * 0.55, 0.08, 0.5, COL.metal, [0, CREW_TUBE - 0.04, 0]),
    ];
    p.push(...cabin.map((g) => g.translate(0, 0, CREW_RADIUS).rotateY(a)));
  }
  for (let i = 0; i < 4; i++) {
    const spoke = [...truss('z', [0, 0, 1.1], CREW_RADIUS - 1.8, 0.6, COL.metal, 0.07), cylZ(0.2, 0.2, CREW_RADIUS - 1.8, COL.hull, [0, 0, 1.1 + (CREW_RADIUS - 1.8) / 2], 6)];
    p.push(...spoke.map((g) => g.rotateY((i * Math.PI) / 2)));
  }
  return p;
}

/** What sits on top: antennas from the start, a control room once you run orbital magnets. */
export const CONTROL_HEIGHT = 1.9;
export function controlRoom(): Geo[] {
  return [
    cylY(1.7, 1.2, 0.5, COL.metal, [0, 0.25, 0], 8),
    cylY(1.9, 1.75, 0.8, COL.ink, [0, 0.9, 0], 8),
    ...times(8, (i) => box(1.16, 0.56, 0.08, COL.solar, [0, 0.9, 1.7]).rotateY((i / 8) * Math.PI * 2 + Math.PI / 8)),
    cylY(1.5, 2.0, 0.3, COL.hull, [0, 1.45, 0], 8),
    cylY(1.2, 1.5, 0.24, COL.trim, [0, 1.7, 0], 8),
  ];
}

export function antennas(): Geo[] {
  return [
    cylY(0.5, 0.7, 0.3, COL.dark, [0, 0.12, 0], 8),
    rod([0.35, 0.2, -0.2], [0.35, 2.9, -0.2], 0.045, COL.metal),
    rod([-0.4, 0.2, -0.25], [-0.4, 2.1, -0.25], 0.035, COL.metal),
    ...[1.5, 1.8, 2.1].map((y, i) => box(0.9 - i * 0.2, 0.04, 0.04, COL.metal, [0.35, y + 0.4, -0.2])),
  ];
}

/** Dish on a mount, looking along +z and a little up. Origin at its foot. */
export function dish(r: number): Geo[] {
  const p: Geo[] = [cylY(0.14, 0.2, 0.8, COL.metal, [0, 0.4, 0], 8), box(0.5, 0.36, 0.5, COL.dark, [0, 0.85, 0])];
  const bowl: Geo[] = [
    cylZ(0.3, r, r * 0.42, COL.hull, [0, 0, r * 0.21], 12),
    cylZ(r * 0.94, r * 0.94, 0.03, COL.metal, [0, 0, r * 0.42], 12),
    cylZ(r * 0.5, r * 0.5, 0.05, COL.hull, [0, 0, r * 0.42], 12),
    hoopZ(r, 0.06, COL.trim, [0, 0, r * 0.42], 12, 4),
    ...[0, 2.09, 4.19].map((a) => rod([Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, r * 0.42], [0, 0, r * 1.15], 0.03, COL.ink, 4)),
    ball(0.13, COL.trim, [0, 0, r * 1.15]),
  ];
  p.push(...bowl.map((g) => g.rotateX(-0.45).translate(0, 1.0, 0.2)));
  return p;
}
