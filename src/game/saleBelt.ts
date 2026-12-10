import * as THREE from 'three';
import { COL, flatMat } from '../engine/lowpoly';
import { box } from '../engine/shapes';
import { ITEM_IDS, ITEMS, type Cargo, type ItemId } from './economy';
import { makeModels, type ScrapModel } from './scrapModels';

/**
 * The sale on the conveyor: when the hold sells at the dock, a sample of what was in it tips out of the
 * dock ring onto the belt, rides down to the counter and goes in through a strip curtain. Each part that
 * goes in makes the intake's lid jump and puffs a few chips out of the top.
 *
 * Purely for show: the credits are paid by sell() at once. Coordinates are in the station group's space,
 * matching the conveyor in stationParts.dockArm().
 */

/** Most parts shown for one sale, however big the hold. */
const MAX_PARTS = 44;
/** Belt speed while a sale is riding it (m/s). */
export const SALE_SPEED = 2.2;
/** Seconds between parts tipping out of the dock. */
const RELEASE_GAP = 0.11;

const BELT_TOP = -2.03;
/** Where parts land, at the dock end. */
const DROP_Z = 7.1;
/** Front face of the intake (the strip curtain hangs here). */
const MOUTH_Z = 3.07;
/** Fully inside the intake: the part is gone. */
const GONE_Z = 2.75;
const GRAVITY = 9;

/** The intake box on the counter end of the belt (matches dockArm()). */
const LID_Y = -1.6;
const LID_Z = 2.7;

interface Piece {
  mesh: THREE.Mesh;
  /** Height of the part's centre above the belt top when it rests. */
  rest: number;
  vy: number;
  spin: THREE.Vector3;
  landed: boolean;
  /** Tier colour, for the chips it makes going in. */
  color: number;
}

interface Chip {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  life: number;
}

/** How many of each kind to show: every kind sold gets one, the rest go by the square root of the count. */
export function sampleSale(cargo: Cargo, max = MAX_PARTS): ItemId[] {
  const kinds = ITEM_IDS.filter((id) => cargo[id] > 0);
  const total = kinds.reduce((s, id) => s + cargo[id], 0);
  const n = Math.min(max, total);
  if (n === 0) return [];
  const counts = new Map<ItemId, number>(kinds.map((id) => [id, 1]));
  let left = n - kinds.length;
  if (left > 0) {
    const w = kinds.map((id) => Math.sqrt(cargo[id]));
    const wSum = w.reduce((a, b) => a + b, 0);
    kinds.forEach((id, k) => {
      const extra = Math.min(cargo[id] - 1, Math.floor((left * w[k]) / wSum));
      counts.set(id, counts.get(id)! + extra);
    });
    // Rounding leftovers go to the commonest kinds that still have parts to show.
    left = n - [...counts.values()].reduce((a, b) => a + b, 0);
    for (const id of [...kinds].sort((a, b) => cargo[b] - cargo[a])) {
      if (left <= 0) break;
      const room = Math.min(left, cargo[id] - counts.get(id)!);
      counts.set(id, counts.get(id)! + room);
      left -= room;
    }
  }
  const out: ItemId[] = [];
  for (const [id, c] of counts) for (let i = 0; i < c; i++) out.push(id);
  // Shuffle so the belt looks like a tipped-out hold, not a sorted list.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.slice(0, n);
}

export class SaleBelt {
  readonly group = new THREE.Group();
  /** Called each time a part goes into the intake. */
  onIntake: (() => void) | null = null;

  private models: Record<ItemId, ScrapModel>;
  private dustMat = new THREE.MeshBasicMaterial({ color: ITEMS.dust.color });
  private queue: { id: ItemId; gold: boolean }[] = [];
  private releaseT = 0;
  private pieces: Piece[] = [];
  private chips: Chip[] = [];
  private chipGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  private flaps: { mesh: THREE.Mesh; swing: number; v: number }[] = [];
  private lid: THREE.Mesh;
  private lidT = 1;

  constructor() {
    this.models = makeModels();

    // The intake's lid, lifted out of the merged arm so it can jump.
    this.lid = new THREE.Mesh(box(0.95, 0.12, 0.75, COL.trim, [0, 0, 0]), flatMat('#FFFFFF', true));
    this.lid.position.set(0, LID_Y, LID_Z);
    this.group.add(this.lid);

    // Dark mouth and a strip curtain over it.
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.36), new THREE.MeshBasicMaterial({ color: COL.ink }));
    mouth.position.set(0, -1.86, MOUTH_Z - 0.005);
    this.group.add(mouth);
    const flapGeo = new THREE.BoxGeometry(0.11, 0.36, 0.015).translate(0, -0.18, 0);
    const flapMat = flatMat(COL.dark);
    for (let k = 0; k < 5; k++) {
      const mesh = new THREE.Mesh(flapGeo, flapMat);
      mesh.position.set((k - 2) * 0.122, -1.68, MOUTH_Z + 0.01);
      this.group.add(mesh);
      this.flaps.push({ mesh, swing: 0, v: 0 });
    }
  }

  /** Something is on (or about to drop onto) the belt. */
  get busy() {
    return this.queue.length > 0 || this.pieces.length > 0;
  }

  /** Tip a sale onto the belt. `goldValue` > 0 means some of the hold was gold: a few parts come out gold. */
  feed(cargo: Cargo, goldValue: number) {
    const ids = sampleSale(cargo);
    let golds = goldValue > 0 ? Math.min(3, Math.max(1, Math.round(ids.length / 12))) : 0;
    // A new sale queues behind whatever is still dropping.
    for (const id of ids) this.queue.push({ id, gold: id !== 'dust' && golds-- > 0 });
  }

  update(dt: number, beltSpeed: number) {
    this.releaseT -= dt;
    while (this.queue.length && this.releaseT <= 0) {
      this.drop(this.queue.shift()!);
      this.releaseT += RELEASE_GAP;
    }
    if (!this.queue.length) this.releaseT = Math.max(this.releaseT, 0);

    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      const m = p.mesh;
      if (!p.landed) {
        // Falling out of the dock ring, tumbling.
        p.vy -= GRAVITY * dt;
        m.position.y += p.vy * dt;
        m.rotation.x += p.spin.x * dt;
        m.rotation.y += p.spin.y * dt;
        m.rotation.z += p.spin.z * dt;
        const floor = BELT_TOP + p.rest;
        if (m.position.y <= floor) {
          m.position.y = floor;
          // One small bounce, then it settles.
          if (p.vy < -1.2) p.vy *= -0.3;
          else p.landed = true;
          p.spin.multiplyScalar(0.3);
        }
      } else {
        m.rotation.y += p.spin.y * dt;
        // Small jiggle from the slats.
        m.position.y = BELT_TOP + p.rest + Math.abs(Math.sin(m.position.z * 9)) * 0.008;
      }
      // Parts in the air drift with the dock's push; once down they ride the belt.
      m.position.z -= (p.landed ? beltSpeed : beltSpeed * 0.5) * dt;
      // Narrow in towards the middle as they reach the mouth.
      if (m.position.z < MOUTH_Z + 0.6) m.position.x *= Math.exp(-4 * dt);

      if (m.position.z < MOUTH_Z + 0.04 && !m.userData.hit) {
        m.userData.hit = true;
        this.pushFlaps(m.position.x);
      }
      if (m.position.z < GONE_Z) {
        this.group.remove(m);
        this.pieces.splice(i, 1);
        this.intake(p.color);
      }
    }

    // Curtain strips swing back to hanging straight.
    for (const f of this.flaps) {
      f.v += (-40 * f.swing - 5 * f.v) * dt;
      f.swing += f.v * dt;
      f.mesh.rotation.x = f.swing;
    }

    // Lid jump.
    if (this.lidT < 1) {
      this.lidT = Math.min(1, this.lidT + dt / 0.18);
      const k = Math.sin(this.lidT * Math.PI);
      this.lid.position.y = LID_Y + k * 0.09;
      this.lid.rotation.x = k * 0.12;
    }

    for (let i = this.chips.length - 1; i >= 0; i--) {
      const c = this.chips[i];
      c.life -= dt;
      c.v.y -= 2.5 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += dt * 8;
      c.mesh.rotation.z += dt * 6;
      c.mesh.scale.setScalar(Math.max(0, c.life / 0.6));
      if (c.life <= 0) {
        this.group.remove(c.mesh);
        (c.mesh.material as THREE.Material).dispose();
        this.chips.splice(i, 1);
      }
    }
  }

  private drop({ id, gold }: { id: ItemId; gold: boolean }) {
    const model = this.models[id];
    const mat = gold ? model.goldMat : id === 'dust' ? this.dustMat : model.mat;
    const mesh = new THREE.Mesh(model.geo, mat);
    // Big parts are shrunk to fit the belt; Stardust is blown up so it reads at all.
    const r = THREE.MathUtils.clamp(ITEMS[id].size * (id === 'dust' ? 1.4 : 0.75), 0.09, 0.2);
    mesh.scale.setScalar(r);
    mesh.position.set((Math.random() - 0.5) * 0.3, BELT_TOP + 0.55 + Math.random() * 0.25, DROP_Z + Math.random() * 0.2);
    mesh.rotation.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3);
    this.group.add(mesh);
    this.pieces.push({
      mesh,
      rest: r * 0.7,
      vy: -0.5,
      spin: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 10),
      landed: false,
      color: gold ? 0xffc51f : ITEMS[id].color,
    });
  }

  private pushFlaps(x: number) {
    for (const f of this.flaps) {
      const near = 1 - Math.min(1, Math.abs(f.mesh.position.x - x) / 0.25);
      if (near > 0) f.v -= 9 * near; // swing inwards, away from the camera side
    }
  }

  private intake(color: number) {
    this.lidT = 0;
    this.onIntake?.();
    for (let k = 0; k < 3; k++) {
      const mesh = new THREE.Mesh(this.chipGeo, new THREE.MeshBasicMaterial({ color: k === 0 ? color : COL.yellow }));
      mesh.position.set((Math.random() - 0.5) * 0.4, LID_Y + 0.1, LID_Z + (Math.random() - 0.5) * 0.3);
      this.group.add(mesh);
      this.chips.push({
        mesh,
        v: new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.2 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6),
        life: 0.6,
      });
    }
  }
}
