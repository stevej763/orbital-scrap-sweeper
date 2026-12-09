import * as THREE from 'three';

const BURSTS_PER_FRAME = 20;
const _v = new THREE.Vector3();

/** Pooled additive point particles for little "pluck" bursts. */
export class Particles {
  private n = 800;
  private pos = new Float32Array(this.n * 3);
  private col = new Float32Array(this.n * 3);
  private base = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private next = 0;
  private budget = BURSTS_PER_FRAME;
  private geo = new THREE.BufferGeometry();

  constructor(scene: THREE.Scene) {
    this.pos.fill(-99999);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const pts = new THREE.Points(
      this.geo,
      new THREE.PointsMaterial({ size: 0.07, vertexColors: true, depthWrite: false }),
    );
    pts.frustumCulled = false;
    scene.add(pts);
  }

  burst(p: THREE.Vector3, color: THREE.Color, count = 8, speed = 1.5) {
    // When scrap pours in by the hundred, only the first few bursts a frame are worth drawing.
    if (count < 20 && this.budget-- <= 0) return;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const v = _v.randomDirection().multiplyScalar(speed * (0.3 + Math.random()));
      const i3 = i * 3;
      this.pos[i3] = p.x;
      this.pos[i3 + 1] = p.y;
      this.pos[i3 + 2] = p.z;
      this.vel[i3] = v.x;
      this.vel[i3 + 1] = v.y;
      this.vel[i3 + 2] = v.z;
      this.base[i3] = color.r;
      this.base[i3 + 1] = color.g;
      this.base[i3 + 2] = color.b;
      this.life[i] = 0.5 + Math.random() * 0.3;
    }
  }

  update(dt: number) {
    this.budget = BURSTS_PER_FRAME;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.pos[i3 + 1] = -99999;
        continue;
      }
      for (let k = 0; k < 3; k++) {
        this.pos[i3 + k] += this.vel[i3 + k] * dt;
        this.col[i3 + k] = this.base[i3 + k];
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
