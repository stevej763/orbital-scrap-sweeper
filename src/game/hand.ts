import * as THREE from 'three';
import type { ToolId } from './economy';
import { COL } from '../engine/lowpoly';
import { buildTools, type ToolModel } from './toolModels';

const R = Math.PI / 2;
const RINGS = 4;

/** First-person tool model parented to the camera, plus the tractor beam cone. */
export class Viewmodel {
  private root = new THREE.Group();
  private variants: Record<ToolId, ToolModel> = buildTools();
  private current: ToolId = 'hand';
  private grabT = 1;
  private fire = 0;
  private time = 0;
  private cone: THREE.Mesh;
  private rings = new THREE.Group();
  private readonly basePos = new THREE.Vector3(0.27, -0.27, -0.5);

  constructor(camera: THREE.Camera) {
    this.root.position.copy(this.basePos);
    this.root.rotation.set(0.12, 0.28, 0);
    camera.add(this.root);
    for (const v of Object.values(this.variants)) {
      v.group.visible = false;
      this.root.add(v.group);
    }
    this.variants.hand.group.visible = true;

    const beamMat = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
    const geo = new THREE.ConeGeometry(1, 1, 32, 1, true);
    geo.translate(0, -0.5, 0).rotateX(R); // apex at origin, opening toward -z
    this.cone = new THREE.Mesh(geo, beamMat);
    this.cone.visible = false;
    camera.add(this.cone);

    const ringMat = new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.85, depthWrite: false });
    const ringGeo = new THREE.TorusGeometry(1, 0.03, 4, 48);
    for (let k = 0; k < RINGS; k++) this.rings.add(new THREE.Mesh(ringGeo, ringMat));
    this.rings.visible = false;
    camera.add(this.rings);
  }

  setTool(tool: ToolId) {
    this.variants[this.current].group.visible = false;
    this.current = tool;
    this.variants[tool].group.visible = true;
  }

  /** Hide the hand and beam (while piloting the rocket). */
  setHidden(hidden: boolean) {
    this.root.visible = !hidden;
    if (hidden) {
      this.cone.visible = false;
      this.rings.visible = false;
    }
  }

  grab() {
    this.grabT = 0;
  }

  update(dt: number, moving: boolean, beam: { on: boolean; range: number; halfAngle: number }, hold = 0) {
    this.time += dt;
    this.grabT = Math.min(1, this.grabT + dt / 0.2);
    const k = Math.sin(this.grabT * Math.PI);
    const bob = moving ? 0.008 : 0.003;
    const tool = this.variants[this.current];
    const o = tool.offset;
    this.root.position.set(
      this.basePos.x + o.x + Math.sin(this.time * 2) * bob,
      this.basePos.y + o.y + Math.sin(this.time * 4) * bob * 0.6,
      this.basePos.z + o.z - k * 0.16,
    );
    this.fire += ((beam.on ? 1 : 0) - this.fire) * (1 - Math.exp(-12 * dt));
    tool.pose({ grab: k, fire: this.fire, time: this.time, dt });
    tool.setHold(hold);

    const muzzleLocal = tool.muzzle;
    const on = beam.on && !!muzzleLocal && this.root.visible;
    this.cone.visible = on;
    this.rings.visible = on;
    if (!on) return;

    this.root.updateMatrix();
    const muzzle = muzzleLocal!.clone().applyMatrix4(this.root.matrix);
    const dir = new THREE.Vector3(0, 0, -beam.range).sub(muzzle);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir.normalize());
    const r = Math.tan(beam.halfAngle) * beam.range;
    this.cone.position.copy(muzzle);
    this.cone.quaternion.copy(q);
    this.cone.scale.set(r, r, len);

    // Rings travel from the far end to the muzzle, shrinking as they come.
    this.rings.position.copy(muzzle);
    this.rings.quaternion.copy(q);
    this.rings.children.forEach((ring, i) => {
      const t = (this.time * 0.9 + i / RINGS) % 1; // 0 = far end, 1 = muzzle
      const along = 1 - t;
      ring.position.set(0, 0, -len * along);
      ring.scale.setScalar(Math.max(0.01, r * along));
    });
  }
}
