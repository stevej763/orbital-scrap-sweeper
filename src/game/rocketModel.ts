import * as THREE from 'three';
import { COL, merge, part, partsMesh } from '../engine/lowpoly';
import { ball, box, cylX, cylY, cylZ, hoopZ, pipe, rod, type Geo, type V3 } from '../engine/shapes';
import type { Levels } from './economy';

/**
 * The Salvage Rocket: an orbital bin lorry. You mostly see its back end, from behind and slightly above.
 * - `group` has the nose pointing down -z (like the camera).
 * - `pods` holds one emitter per beam direction; the game shows only the ones that are unlocked.
 * - `flame` is the engine exhaust, scaled along z by thrust (0..1).
 * - `setLevels` bolts on parts for the rocket upgrades.
 * - `tick` runs the beacons and the emitter ring.
 */
export interface RocketModel {
  group: THREE.Group;
  pods: Record<PodId, THREE.Object3D>;
  flame: THREE.Object3D;
  setLevels(l: Levels): void;
  tick(time: number): void;
}

export type PodId = 'nose' | 'port' | 'starboard' | 'rear' | 'top' | 'bottom' | 'ring';

const R = Math.PI / 2;
const reached = (level: number, steps: number[]) => steps.filter((s) => level >= s).length;

/** An emitter facing +y: yellow horn, dark collar, pale lens. */
const horn = (): Geo[] => [
  cylY(0.2, 0.24, 0.1, COL.dark, [0, 0.05, 0], 8),
  cylY(0.25, 0.14, 0.2, COL.yellow, [0, 0.2, 0], 8),
  cylY(0.27, 0.27, 0.05, COL.ink, [0, 0.31, 0], 8),
  cylY(0.18, 0.18, 0.03, COL.beam, [0, 0.335, 0], 8),
];

function body(): Geo[] {
  const p: Geo[] = [
    // cab
    cylZ(0.5, 0.76, 0.9, COL.hull, [0, 0, -1.55]),
    cylZ(0.3, 0.5, 0.45, COL.trim, [0, 0, -2.2]),
    cylZ(0.28, 0.3, 0.14, COL.ink, [0, 0, -2.48]),
    cylZ(0.8, 0.8, 0.1, COL.ink, [0, 0, -1.08]),
    // body
    cylZ(0.76, 0.8, 2.3, COL.hull, [0, 0, 0.1]),
    cylZ(0.81, 0.81, 0.34, COL.trim, [0, 0, -0.78]),
    cylZ(0.83, 0.83, 0.08, COL.cuff, [0, 0, -0.78]),
    ...[-0.3, 0.1, 0.5, 0.9].map((z) => cylZ(0.83, 0.83, 0.07, COL.metal, [0, 0, z])),
    // windscreen: three panes in a dark frame
    box(0.72, 0.4, 0.7, COL.ink, [0, 0.5, -1.55], [0.3, 0, 0]),
    box(0.5, 0.36, 0.06, COL.solar, [0, 0.54, -1.9], [-0.75, 0, 0]),
    box(0.06, 0.26, 0.5, COL.solar, [-0.35, 0.53, -1.52], [0.3, 0, 0]),
    box(0.06, 0.26, 0.5, COL.solar, [0.35, 0.53, -1.52], [0.3, 0, 0]),
    // hopper lid along the spine
    box(0.74, 0.2, 1.5, COL.yellow, [0, 0.8, 0.15]),
    ...[-0.4, 0, 0.4].map((z) => box(0.78, 0.07, 0.1, COL.ink, [0, 0.9, 0.15 + z])),
    box(0.5, 0.06, 0.14, COL.metal, [0, 0.92, 0.95]),
    // cab beacon bar
    box(0.9, 0.08, 0.16, COL.dark, [0, 0.86, -1.02]),
    // service pipes
    pipe([[-0.62, 0.5, -0.9], [-0.72, 0.48, -0.3], [-0.74, 0.48, 0.6], [-0.66, 0.5, 1.2]], 0.045, COL.trim, 8),
    pipe([[0.62, 0.5, -0.9], [0.72, 0.48, -0.3], [0.74, 0.48, 0.6], [0.66, 0.5, 1.2]], 0.045, COL.ink, 8),
  ];

  // tailgate: chevron ring, number plate, lamps. This is the view you fly with.
  p.push(cylZ(0.92, 0.92, 0.3, COL.dark, [0, 0, 1.35], 12));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    p.push(box(0.2, 0.36, 0.05, i % 2 ? COL.ink : COL.yellow, [0, 0.74, 1.52], [0, 0, 0]).rotateZ(a));
  }
  p.push(
    cylZ(0.58, 0.58, 0.1, COL.metal, [0, 0, 1.54], 12),
    box(0.62, 0.19, 0.05, COL.ink, [0, -0.76, 1.56]),
    box(0.56, 0.14, 0.06, COL.yellow, [0, -0.76, 1.57]),
    ...[-0.2, -0.1, 0.06, 0.14, 0.22].map((x) => box(0.05, 0.08, 0.07, COL.ink, [x, -0.76, 1.575])),
    // main engine
    cylZ(0.3, 0.4, 0.2, COL.dark, [0, 0, 1.66], 10),
    cylZ(0.3, 0.5, 0.42, COL.metal, [0, 0, 1.92], 10),
    cylZ(0.53, 0.53, 0.07, COL.trim, [0, 0, 2.12], 10),
    cylZ(0.43, 0.43, 0.02, COL.ink, [0, 0, 2.155], 10),
    cylZ(0.24, 0.24, 0.02, COL.trim, [0, 0, 2.165], 10),
  );
  // four small steering nozzles
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * R;
    const x = Math.cos(a) * 0.66;
    const y = Math.sin(a) * 0.66;
    p.push(cylZ(0.07, 0.12, 0.2, COL.metal, [x, y, 1.63], 8), cylZ(0.085, 0.085, 0.02, COL.ink, [x, y, 1.735], 8));
  }
  // fins: one up, two swept down, with dark edges
  for (const a of [0, (Math.PI * 2) / 3, (-Math.PI * 2) / 3]) {
    const s = new THREE.Shape();
    s.moveTo(0.25, 0.7);
    s.lineTo(1.5, 0.7);
    s.lineTo(1.75, 1.75);
    s.lineTo(1.25, 1.75);
    s.closePath();
    // drawn in z (across) and y (up), then given thickness along x
    const fin = part(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false }).rotateY(-R).translate(0.05, 0, 0), COL.trim);
    p.push(fin.rotateZ(a), box(0.14, 0.12, 0.58, COL.ink, [0, 1.76, 1.5]).rotateZ(a), box(0.13, 0.26, 0.5, COL.hull, [0, 1.3, 1.28]).rotateZ(a));
  }
  // landing skids: they rest on the pad deck, 1.1 m below the centre line
  for (const s of [-1, 1]) {
    p.push(box(0.14, 0.08, 2.3, COL.ink, [s * 0.6, -1.06, -0.1]), box(0.14, 0.12, 0.2, COL.yellow, [s * 0.6, -1.0, -1.26], [0.5, 0, 0]));
    for (const z of [-0.8, 0.6]) p.push(rod([s * 0.4, -0.62, z], [s * 0.6, -1.04, z + 0.1], 0.05, COL.metal));
  }
  return p;
}

/** Extra kit for the rocket's own upgrades. */
function extras(hold: number, boosters: number, tank: boolean, press: boolean): Geo[] {
  const p: Geo[] = [];
  for (const s of [-1, 1]) {
    // Rocket Hold: wheelie bins down each side, one to three
    for (let i = 0; i < hold; i++) {
      const z = 0.62 - i * 0.56;
      const at: V3 = [s * 1.02, -0.38, z];
      p.push(box(0.42, 0.56, 0.48, [COL.solar, COL.trim, COL.metal][i], at), box(0.48, 0.09, 0.53, COL.ink, [at[0], at[1] + 0.32, z]), box(0.06, 0.06, 0.4, COL.yellow, [at[0] + s * 0.25, at[1] + 0.24, z]), box(0.3, 0.1, 0.1, COL.dark, [s * 0.8, at[1], z]));
    }
    // Main Engine: strap-on boosters, one or two pairs
    for (let i = 0; i < boosters; i++) {
      const x = s * (i ? 0.52 : 1.02);
      const y = i ? -0.98 : 0.36;
      p.push(cylZ(0.2, 0.2, 0.9, i ? COL.hull : COL.trim, [x, y, 1.15], 8), cylZ(0.05, 0.2, 0.28, COL.hull, [x, y, 0.57], 8), cylZ(0.215, 0.215, 0.08, COL.ink, [x, y, 1.3], 8), cylZ(0.14, 0.22, 0.24, COL.metal, [x, y, 1.72], 8), cylZ(0.17, 0.17, 0.02, COL.trim, [x, y, 1.845], 8));
    }
    // Fuel Tank: a saddle tank each side of the hopper
    if (tank) p.push(cylZ(0.17, 0.17, 0.8, COL.hull, [s * 0.58, 0.84, 0.2], 8), cylZ(0.18, 0.18, 0.08, COL.trim, [s * 0.58, 0.84, 0.0], 8), cylZ(0.18, 0.18, 0.08, COL.trim, [s * 0.58, 0.84, 0.4], 8), ball(0.07, COL.yellow, [s * 0.58, 1.02, 0.2], 0));
  }
  // Compactor: a press plate and two rams over the back of the hopper
  if (press) p.push(box(0.8, 0.3, 0.1, COL.metal, [0, 1.06, 0.98], [-0.2, 0, 0]), box(0.84, 0.07, 0.14, COL.ink, [0, 1.22, 0.95]), ...[-0.26, 0.26].flatMap((x) => [rod([x, 1.02, 0.1], [x, 1.06, 0.55], 0.06, COL.dark), rod([x, 1.06, 0.55], [x, 1.1, 0.94], 0.035, COL.metal)]));
  return p;
}

export function buildRocket(): RocketModel {
  const group = new THREE.Group();
  group.add(partsMesh(body()));

  const pod = (pos: V3, rot: V3) => {
    const m = partsMesh(horn());
    m.position.set(...pos);
    m.rotation.set(...rot);
    group.add(m);
    return m;
  };
  // All-round emitter: a ring of lenses on four stays
  const ringParts: Geo[] = [hoopZ(1.46, 0.07, COL.ink, undefined, 24, 6)];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ringParts.push(box(0.34, 0.16, 0.24, COL.yellow, [0, 1.46, 0]).rotateZ(a), box(0.2, 0.05, 0.14, COL.beam, [0, 1.55, 0]).rotateZ(a));
  }
  for (let i = 0; i < 4; i++) ringParts.push(rod([0, 0.8, 0], [0, 1.42, 0], 0.05, COL.metal).rotateZ(Math.PI / 4 + i * R));
  const ring = partsMesh(ringParts);
  ring.position.z = -0.52;
  group.add(ring);
  const pods: Record<PodId, THREE.Object3D> = {
    nose: pod([0, 0, -2.5], [-R, 0, 0]),
    port: pod([-0.76, 0.06, -0.2], [0, 0, R]),
    starboard: pod([0.76, 0.06, -0.2], [0, 0, -R]),
    rear: pod([0, 0.98, 1.6], [R, 0, 0]),
    top: pod([0, 0.88, -0.42], [0, 0, 0]),
    bottom: pod([0, -0.78, 0.1], [Math.PI, 0, 0]),
    ring,
  };

  const beaconOn = new THREE.MeshBasicMaterial({ color: COL.yellow });
  const beaconOff = new THREE.MeshBasicMaterial({ color: COL.trim });
  const beacons = [-0.34, 0.34].map((x) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 8), beaconOff);
    m.position.set(x, 0.97, -1.02);
    group.add(m);
    return m;
  });
  const tail = new THREE.Mesh(merge([cylX(0.05, 0.05, 0.16, '#FFFFFF', [-0.5, -0.76, 1.56], 6), cylX(0.05, 0.05, 0.16, '#FFFFFF', [0.5, -0.76, 1.56], 6)]), beaconOff);
  group.add(tail);

  // Flame: an open orange collar, then yellow and pale cones with their tips trailing out behind (+z)
  const cone = (r: number, len: number, c: string) => new THREE.Mesh(new THREE.ConeGeometry(r, len, 8).translate(0, len / 2, 0).rotateX(R), new THREE.MeshBasicMaterial({ color: c }));
  const flame = new THREE.Group();
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.43, 0.6, 8, 1, true).rotateX(R).translate(0, 0, 0.3),
    new THREE.MeshBasicMaterial({ color: COL.trim, side: THREE.DoubleSide }),
  );
  flame.add(collar, cone(0.33, 1.2, COL.yellow), cone(0.2, 1.8, COL.beam));
  flame.position.set(0, 0, 2.17);
  group.add(flame);

  let kit: THREE.Mesh | null = null;
  let key = '';
  return {
    group,
    pods,
    flame,
    setLevels(l) {
      const want = [reached(l.rocketHold, [1, 6, 14]), reached(l.rocketEngine, [1, 6]), l.rocketFuel > 0, l.compactor > 0] as const;
      if (want.join() === key) return;
      key = want.join();
      if (kit) {
        group.remove(kit);
        kit.geometry.dispose();
        kit = null;
      }
      const parts = extras(...want);
      if (parts.length) group.add((kit = partsMesh(parts)));
    },
    tick(time) {
      beacons.forEach((b, i) => (b.material = Math.sin(time * 7 + i * Math.PI) > 0 ? beaconOn : beaconOff));
      ring.rotation.z = time * 0.6;
    },
  };
}
