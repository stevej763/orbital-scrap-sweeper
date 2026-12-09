import * as THREE from 'three';
import type { Input } from '../engine/input';
import type { Stats } from './economy';
import { collideWorld } from './collide';

const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** First-person jetpack: 6DOF thrust with damping. Mouse-look is handled by PointerLockControls. */
export class Player {
  readonly velocity = new THREE.Vector3();
  thrusting = false;

  constructor(private camera: THREE.PerspectiveCamera) {}

  update(dt: number, input: Input, stats: Stats, enabled: boolean) {
    const cam = this.camera;
    _dir.set(0, 0, 0);
    if (enabled) {
      _f.set(0, 0, -1).applyQuaternion(cam.quaternion);
      _r.set(1, 0, 0).applyQuaternion(cam.quaternion);
      if (input.isDown('KeyW')) _dir.add(_f);
      if (input.isDown('KeyS')) _dir.sub(_f);
      if (input.isDown('KeyD')) _dir.add(_r);
      if (input.isDown('KeyA')) _dir.sub(_r);
      if (input.isDown('Space')) _dir.y += 1;
      if (input.isDown('KeyC')) _dir.y -= 1;
    }
    this.thrusting = _dir.lengthSq() > 0;
    const boost = enabled && input.isDown('ShiftLeft') ? 1.8 : 1;
    if (this.thrusting) this.velocity.addScaledVector(_dir.normalize(), stats.accel * boost * dt);
    // Light "space drag" so it feels floaty but stays controllable.
    this.velocity.multiplyScalar(Math.exp(-(this.thrusting ? 0.6 : 1.6) * dt));
    const max = stats.maxSpeed * boost;
    if (this.velocity.length() > max) this.velocity.setLength(max);
    cam.position.addScaledVector(this.velocity, dt);
    collideWorld(cam.position, this.velocity, 0.6);
  }
}
