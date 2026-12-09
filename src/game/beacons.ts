import * as THREE from 'three';
import { COL, partsMesh } from '../engine/lowpoly';
import { ball, box, cylY, rod } from '../engine/shapes';
import { scrapOrbitSpeed } from './debris';
import { signTexture } from './station';
import type { GameState, PlacedMagnet } from './state';
import { PLANET, PLAY_RADIUS, STATION_ORBIT } from './world';

/** Most Fleet Beacons that can be out at once (matches the upgrade's max level). */
export const MAX_BEACONS = 3;
/** Press B this close to a beacon to pick it back up. */
export const BEACON_PICKUP_RANGE = 9;
/** Rockets sent to a beacon look for scrap this far round it (m). */
export const BEACON_AREA = 150;

const AXIS = PLANET.center;

interface Slot {
  data: PlacedMagnet;
  group: THREE.Group;
  light: THREE.Mesh;
  pos: THREE.Vector3;
}

/**
 * Fleet Beacons: masts you place out in the rings (B). They ride along with the scrap round the
 * planet, so they stay over the same piles. Rockets sent to one on the fleet board work round it.
 * A beacon keeps its number (1 to 3) while it is out; rockets point at it by that number.
 */
export class Beacons {
  private slots: (Slot | null)[] = new Array(MAX_BEACONS).fill(null);
  private lightOn = new THREE.MeshBasicMaterial({ color: COL.yellow });
  private lightOff = new THREE.MeshBasicMaterial({ color: COL.trim });
  private time = 0;

  constructor(
    private scene: THREE.Scene,
    private state: GameState,
  ) {
    // Saved as a list with nulls for empty slots, so the numbers survive a reload.
    state.beacons.slice(0, MAX_BEACONS).forEach((b, k) => {
      if (b) this.spawn(b, k);
    });
    this.store();
  }

  private store() {
    this.state.beacons = this.slots.map((s) => (s ? s.data : null));
  }

  /** Placed beacons. */
  get placedCount() {
    return this.slots.filter(Boolean).length;
  }

  /** Where beacon k is now, or null if it isn't out. */
  at(k: number): THREE.Vector3 | null {
    return this.slots[k]?.pos ?? null;
  }

  /** Numbers of the beacons that are out. */
  numbers(): number[] {
    return this.slots.flatMap((s, k) => (s ? [k] : []));
  }

  /** For the HUD. */
  positions(): { k: number; pos: THREE.Vector3 }[] {
    return this.slots.flatMap((s, k) => (s ? [{ k, pos: s.pos }] : []));
  }

  private spawn(data: PlacedMagnet, k: number) {
    const group = new THREE.Group();
    group.add(
      partsMesh([
        cylY(0.9, 1.1, 0.4, COL.dark, [0, -1.6, 0], 8),
        cylY(0.95, 0.95, 0.1, COL.yellow, [0, -1.38, 0], 8),
        rod([0, -1.4, 0], [0, 2.2, 0], 0.09, COL.metal, 6),
        box(0.06, 1.2, 0.06, COL.ink, [0.7, -0.6, 0], [0, 0, 0.6]),
        box(0.06, 1.2, 0.06, COL.ink, [-0.7, -0.6, 0], [0, 0, -0.6]),
        ...[0.4, 1.0, 1.6].map((y, i) => cylY(0.22, 0.22, 0.3, i % 2 ? COL.ink : COL.trim, [0, y, 0], 8)),
        ball(0.12, COL.dark, [0, 2.2, 0]),
      ]),
    );
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 6), this.lightOff);
    light.position.y = 2.45;
    const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`Beacon ${k + 1}`, COL.yellow, COL.ink) }));
    plate.scale.set(3.4, 1.5, 1);
    plate.position.y = 3.8;
    group.add(light, plate);
    group.scale.setScalar(1.4);
    this.scene.add(group);
    const slot: Slot = { data, group, light, pos: new THREE.Vector3() };
    this.slots[k] = slot;
    this.place(slot);
  }

  private place(s: Slot) {
    const { r, y, angle } = s.data;
    s.pos.set(AXIS.x + Math.cos(angle) * r, y, AXIS.z + Math.sin(angle) * r);
    s.group.position.copy(s.pos);
  }

  /** Why a beacon can't go here, or null if it can. */
  cantPlaceAt(p: THREE.Vector3): string | null {
    if (p.distanceTo(AXIS) < PLANET.radius + 20) return 'Too close to the planet';
    if (Math.hypot(p.x - AXIS.x, p.z - AXIS.z) > PLAY_RADIUS) return 'Too far out';
    for (const s of this.slots) if (s && s.pos.distanceTo(p) < 30) return 'Too close to another beacon';
    return null;
  }

  /** Put a beacon out at p, in the first free number. Returns its number, or -1. */
  placeAt(p: THREE.Vector3): number {
    const k = this.slots.indexOf(null);
    if (k < 0 || this.cantPlaceAt(p)) return -1;
    this.spawn({ r: Math.hypot(p.x - AXIS.x, p.z - AXIS.z), y: p.y, angle: Math.atan2(p.z - AXIS.z, p.x - AXIS.x) }, k);
    this.store();
    return k;
  }

  /** Nearest beacon within range of p, by number, or -1. */
  nearestTo(p: THREE.Vector3, range: number): number {
    let best = -1;
    let bestD = range;
    this.slots.forEach((s, k) => {
      if (!s) return;
      const d = s.pos.distanceTo(p);
      if (d <= bestD) {
        bestD = d;
        best = k;
      }
    });
    return best;
  }

  pickUp(k: number): boolean {
    const s = this.slots[k];
    if (!s) return false;
    this.scene.remove(s.group);
    this.slots[k] = null;
    this.store();
    return true;
  }

  update(dt: number) {
    this.time += dt;
    const on = Math.sin(this.time * 4) > 0;
    for (const s of this.slots) {
      if (!s) continue;
      // Ride along with the scrap round the planet, in the station's frame.
      s.data.angle += (scrapOrbitSpeed(s.data.r) / s.data.r - STATION_ORBIT.omega) * dt;
      this.place(s);
      s.light.material = on ? this.lightOn : this.lightOff;
    }
  }
}
