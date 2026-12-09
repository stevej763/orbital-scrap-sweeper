import * as THREE from 'three';
import { PLANET, PLAY_RADIUS } from './world';
import { STATION } from './station';

const _q = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Keep a body of radius `pad` out of the station body, its solar wings and the planet, and inside
 * the play area. Moves `p` and bounces `vel` off whatever it hit. Used by the jetpack and the rocket.
 */
export function collideWorld(p: THREE.Vector3, vel: THREE.Vector3, pad: number) {
  // body: capsule along x
  const cx = Math.max(-STATION.bodyHalfLength, Math.min(STATION.bodyHalfLength, p.x));
  _d.copy(p).sub(_q.set(cx, 0, 0));
  const min = STATION.bodyRadius + pad;
  const dl = _d.length();
  if (dl < min) pushOut(p, vel, dl > 1e-4 ? _n.copy(_d).divideScalar(dl) : _n.set(0, 0, 1), min - dl);
  // solar wings: thin slabs, pushed out through their faces
  const ax = Math.abs(p.x);
  if (ax > STATION.wingInner && ax < STATION.wingOuter && Math.abs(p.y) < STATION.wingHalfHeight) {
    const depth = STATION.wingHalfDepth + pad - Math.abs(p.z);
    if (depth > 0) pushOut(p, vel, _n.set(0, 0, p.z >= 0 ? 1 : -1), depth);
  }
  // the planet itself, and the outer edge of the play area around it
  _d.copy(p).sub(PLANET.center);
  const dp = _d.length();
  const floor = PLANET.airRadius + 3;
  if (dp < floor) pushOut(p, vel, _n.copy(_d).normalize(), floor - dp);
  else if (dp > PLAY_RADIUS) pushOut(p, vel, _n.copy(_d).normalize().negate(), dp - PLAY_RADIUS);
}

function pushOut(p: THREE.Vector3, vel: THREE.Vector3, n: THREE.Vector3, depth: number) {
  p.addScaledVector(n, depth);
  const vn = vel.dot(n);
  if (vn < 0) vel.addScaledVector(n, -vn * 1.3);
}
