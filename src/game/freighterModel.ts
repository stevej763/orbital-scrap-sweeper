import * as THREE from 'three';
import { COL, partsMesh } from '../engine/lowpoly';
import { box, cylY, cylZ, rod, type Geo } from '../engine/shapes';

/**
 * The colony freighter: a stubby cargo hauler about 10 m long, built like a council skip lorry.
 * Nose along +z (so Object3D.lookAt points it), cargo hatch on top (+y), engines at the back.
 * `flame` scales along -z with thrust (0..1); `hatch` opens about its back edge.
 */
export interface FreighterModel {
  group: THREE.Group;
  flame: THREE.Object3D;
  hatch: THREE.Object3D;
}

/** Top of the hull above the model's origin: where it meets the station's docking collar. */
export const FREIGHTER_TOP = 1.25;

function hull(): Geo[] {
  const p: Geo[] = [
    // body: a fat drum with a tapered nose and tail
    cylZ(1.15, 1.15, 5.6, COL.hull, [0, 0, 0], 10),
    cylZ(0.55, 1.15, 1.8, COL.hull, [0, 0, 3.7], 10),
    cylZ(0.4, 0.55, 0.4, COL.trim, [0, 0, 4.8], 10),
    cylZ(1.15, 0.85, 1.0, COL.metal, [0, 0, -3.3], 10),
    // orange bands and yellow hazard hoops
    cylZ(1.19, 1.19, 0.5, COL.trim, [0, 0, 2.2], 10),
    cylZ(1.19, 1.19, 0.5, COL.trim, [0, 0, -2.2], 10),
    ...[-1.2, 0, 1.2].map((z) => cylZ(1.18, 1.18, 0.1, COL.metal, [0, 0, z], 10)),
    // cockpit glass on the nose
    box(0.9, 0.35, 0.8, COL.solar, [0, 0.62, 3.8], [0.45, 0, 0]),
    // hatch frame on top
    box(1.6, 0.12, 2.6, COL.yellow, [0, 1.12, 0]),
    box(1.3, 0.14, 2.3, COL.ink, [0, 1.14, 0]),
    // side cargo pods
    ...[-1, 1].flatMap((s) => [
      box(0.5, 1.1, 3.2, COL.metal, [s * 1.3, -0.15, 0]),
      ...[-1, 0, 1].map((k) => box(0.55, 0.08, 0.6, COL.yellow, [s * 1.3, 0.25, k * 1.0])),
    ]),
    // engines: three bells at the back
    ...[-0.55, 0.55].map((x) => cylZ(0.3, 0.42, 0.6, COL.dark, [x, -0.3, -4.1], 8)),
    cylZ(0.38, 0.52, 0.7, COL.dark, [0, 0.35, -4.15], 8),
    // landing legs
    ...[-1, 1].flatMap((s) => [rod([s * 0.8, -0.8, 1.5], [s * 1.5, -1.7, 2.2], 0.08, COL.dark), rod([s * 0.8, -0.8, -1.5], [s * 1.5, -1.7, -2.2], 0.08, COL.dark)]),
    ...[-1, 1].flatMap((s) => [box(0.5, 0.08, 0.5, COL.dark, [s * 1.5, -1.72, 2.2]), box(0.5, 0.08, 0.5, COL.dark, [s * 1.5, -1.72, -2.2])]),
    // a beacon on the tail fin
    box(0.12, 1.0, 1.0, COL.trim, [0, 1.35, -3.1]),
    cylY(0.1, 0.1, 0.15, COL.yellow, [0, 1.9, -3.1], 6),
  ];
  return p;
}

export function makeFreighter(): FreighterModel {
  const group = new THREE.Group();
  group.add(partsMesh(hull()));

  const hatch = new THREE.Group();
  hatch.position.set(0, 1.22, -1.15);
  const lid = partsMesh([box(1.25, 0.08, 2.25, COL.yellow, [0, 0, 1.15]), box(1.0, 0.04, 0.1, COL.ink, [0, 0.05, 1.6])]);
  hatch.add(lid);
  group.add(hatch);

  const flame = new THREE.Group();
  const flameMat = new THREE.MeshBasicMaterial({ color: COL.yellow });
  const coreMat = new THREE.MeshBasicMaterial({ color: COL.beam });
  for (const [x, y, r] of [
    [-0.55, -0.3, 0.32],
    [0.55, -0.3, 0.32],
    [0, 0.35, 0.42],
  ] as const) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, 2.2, 8).rotateX(-Math.PI / 2).translate(0, 0, -1.1), flameMat);
    const core = new THREE.Mesh(new THREE.ConeGeometry(r * 0.5, 1.2, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.6), coreMat);
    cone.position.set(x, y, -4.45);
    core.position.set(x, y, -4.45);
    flame.add(cone, core);
  }
  group.add(flame);
  return { group, flame, hatch };
}
