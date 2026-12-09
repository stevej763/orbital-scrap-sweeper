import * as THREE from 'three';
import { COL, part, partsMesh } from '../engine/lowpoly';

/**
 * PLACEHOLDER rocket model, to be replaced by the design agent's version. Keep the contract:
 * - `buildRocket()` returns a group with the nose pointing down -z (like the camera), about 4.5 m long.
 * - `pods` holds one small emitter pod per beam direction, keyed 'nose' | 'port' | 'starboard' |
 *   'rear' | 'top' | 'bottom' | 'ring'; the game shows only the ones that are unlocked.
 * - `flame` is the engine exhaust, scaled along z by thrust (0..1).
 */
export interface RocketModel {
  group: THREE.Group;
  pods: Record<PodId, THREE.Object3D>;
  flame: THREE.Object3D;
}

export type PodId = 'nose' | 'port' | 'starboard' | 'rear' | 'top' | 'bottom' | 'ring';

const R = Math.PI / 2;

export function buildRocket(): RocketModel {
  const group = new THREE.Group();
  // Body along z: white hull, orange band, dark nose cone pointing -z, three fins at the tail.
  const body = partsMesh([
    part(new THREE.CylinderGeometry(0.7, 0.75, 3, 10), COL.hull, [0, 0, 0], [R, 0, 0]),
    part(new THREE.CylinderGeometry(0.76, 0.76, 0.4, 10), COL.trim, [0, 0, -0.6], [R, 0, 0]),
    part(new THREE.ConeGeometry(0.7, 1.3, 10), COL.dark, [0, 0, -2.15], [-R, 0, 0]),
    part(new THREE.CylinderGeometry(0.45, 0.6, 0.5, 10), COL.dark, [0, 0, 1.75], [R, 0, 0]),
    // cockpit window
    part(new THREE.BoxGeometry(0.7, 0.3, 0.6), COL.solar, [0, 0.62, -1.1]),
    // fins
    part(new THREE.BoxGeometry(0.08, 1.1, 0.9), COL.trim, [0, 1.0, 1.1]),
    part(new THREE.BoxGeometry(0.08, 1.1, 0.9), COL.trim, [0.87, -0.5, 1.1], [0, 0, (-2 * Math.PI) / 3]),
    part(new THREE.BoxGeometry(0.08, 1.1, 0.9), COL.trim, [-0.87, -0.5, 1.1], [0, 0, (2 * Math.PI) / 3]),
  ]);
  group.add(body);

  const podGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.3, 8);
  const pod = (pos: [number, number, number], rot: [number, number, number]) => {
    const m = partsMesh([part(podGeo.clone(), COL.yellow, [0, 0, 0], rot)]);
    m.position.set(...pos);
    group.add(m);
    return m;
  };
  const pods: Record<PodId, THREE.Object3D> = {
    nose: pod([0, 0, -2.85], [R, 0, 0]),
    port: pod([-0.85, 0, -0.2], [0, 0, R]),
    starboard: pod([0.85, 0, -0.2], [0, 0, R]),
    rear: pod([0, 0.55, 1.75], [R, 0, 0]),
    top: pod([0, 0.85, 0.2], [0, 0, 0]),
    bottom: pod([0, -0.85, 0.2], [0, 0, 0]),
    ring: partsMesh([part(new THREE.TorusGeometry(0.95, 0.07, 6, 24), COL.yellow, [0, 0, 0.3])]),
  };
  group.add(pods.ring);

  const flame = new THREE.Mesh(
    // wide at the nozzle, tip trailing out behind (+z)
    new THREE.ConeGeometry(0.4, 1.4, 8).translate(0, 0.7, 0).rotateX(R),
    new THREE.MeshBasicMaterial({ color: COL.trim }),
  );
  flame.position.set(0, 0, 2);
  group.add(flame);
  return { group, pods, flame };
}
