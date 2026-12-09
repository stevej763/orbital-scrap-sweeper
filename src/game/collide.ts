import * as THREE from 'three';
import { PLANET, PLAY_RADIUS } from './world';
import { SOLID } from './station';
import { CREW_RADIUS, CREW_TUBE } from './stationParts';

const HUB = { half: 2.3, radius: 2.35 };

const _q = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Keep a body of radius `pad` out of the station (which grows as it is upgraded) and the planet, and
 * inside the play area. Moves `p` and bounces `vel` off whatever it hit. Used by the jetpack and the rocket.
 */
export function collideWorld(p: THREE.Vector3, vel: THREE.Vector3, pad: number) {
  // hub: capsule along x
  keepOff(p, vel, _q.set(Math.max(-HUB.half, Math.min(HUB.half, p.x)), 0, 0), HUB.radius + pad);
  for (const b of SOLID.boxes) {
    if (b.containsPoint(p)) {
      // Inside: leave by the nearest face.
      const out: [number, number, number, number][] = [
        [p.x - b.min.x, -1, 0, 0],
        [b.max.x - p.x, 1, 0, 0],
        [p.y - b.min.y, 0, -1, 0],
        [b.max.y - p.y, 0, 1, 0],
        [p.z - b.min.z, 0, 0, -1],
        [b.max.z - p.z, 0, 0, 1],
      ];
      const [d, x, y, z] = out.reduce((a, c) => (c[0] < a[0] ? c : a));
      pushOut(p, vel, _n.set(x, y, z), d + pad);
    } else keepOff(p, vel, b.clampPoint(p, _q), pad);
  }
  // crew ring: a doughnut round the tower
  if (SOLID.ringY !== null) {
    const r = Math.hypot(p.x, p.z);
    if (r > 0.01) keepOff(p, vel, _q.set((p.x / r) * CREW_RADIUS, SOLID.ringY, (p.z / r) * CREW_RADIUS), CREW_TUBE + pad);
  }
  // the planet itself, and the outer edge of the play area around it
  _d.copy(p).sub(PLANET.center);
  const dp = _d.length();
  const floor = PLANET.airRadius + 3;
  if (dp < floor) pushOut(p, vel, _n.copy(_d).normalize(), floor - dp);
  else if (dp > PLAY_RADIUS) pushOut(p, vel, _n.copy(_d).normalize().negate(), dp - PLAY_RADIUS);
}

/** Push `p` away from a point until it is at least `min` from it. */
function keepOff(p: THREE.Vector3, vel: THREE.Vector3, from: THREE.Vector3, min: number) {
  _d.copy(p).sub(from);
  const d = _d.length();
  if (d < min) pushOut(p, vel, d > 1e-4 ? _n.copy(_d).divideScalar(d) : _n.set(0, 0, 1), min - d);
}

function pushOut(p: THREE.Vector3, vel: THREE.Vector3, n: THREE.Vector3, depth: number) {
  p.addScaledVector(n, depth);
  const vn = vel.dot(n);
  if (vn < 0) vel.addScaledVector(n, -vn * 1.3);
}
