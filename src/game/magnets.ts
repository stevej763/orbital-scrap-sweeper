import * as THREE from 'three';
import { TUNING, type ItemId, type Stats } from './economy';
import { COL, part, partsMesh } from '../engine/lowpoly';
import { scrapOrbitSpeed, type DebrisField } from './debris';
import { PLANET, PLAY_RADIUS, STATION_ORBIT } from './world';
import type { GameState, PlacedMagnet } from './state';

/** Most orbital magnets that can be out at once (matches the upgrade's max level). */
export const MAX_MAGNETS = 8;
/** Press G this close to a magnet to pick it back up. */
export const MAGNET_PICKUP_RANGE = 9;
/** Magnets can't be placed this close to the planet's surface. */
const SURFACE_CLEARANCE = 30;

const AXIS = PLANET.center;
/** Drift keeps magnets inside the rings: between these distances from the axis, and this close to the ring plane. */
const MIN_R = PLANET.radius + SURFACE_CLEARANCE + 10;
const MAX_R = PLAY_RADIUS - 10;
const MAX_HEIGHT = 40;
const _v = new THREE.Vector3();
const R = Math.PI / 2;

/** A magnet's angular speed round the planet in the station's frame (rad/s), at r from the axis. */
export function magnetOmega(r: number) {
  const rr = Math.max(1, r);
  return (scrapOrbitSpeed(rr) + TUNING.magnetSweep) / rr - STATION_ORBIT.omega;
}

interface Slot {
  data: PlacedMagnet;
  group: THREE.Group;
  ring: THREE.Mesh;
  /** Sink position the field's fliers head for. */
  pos: THREE.Vector3;
  budget: number;
  /** Stardust it may still draw out of each Stardust Cluster it drains (Cluster Siphon). */
  siphonBudget: number;
  queryTimer: number;
  spin: number;
  /** Smoothed drift velocity towards scrap, and the direction it is easing towards. */
  drift: THREE.Vector3;
  driftGoal: THREE.Vector3;
  senseTimer: number;
}

export interface MagnetHooks {
  /** A magnet took a piece: it is sold on the spot, like a drone's. */
  /** n: how many (more than 1 from a Stardust Cluster). */
  onPull(type: ItemId, gold: boolean, n: number): void;
}

/**
 * Orbital magnets: placed by the player, they orbit the planet a little faster than the scrap
 * around them (TUNING.magnetSweep), so they creep forward through a band of the rings, pulling in everything within their radius. What they pull is sold
 * remotely, like the drones, so they keep working without the player.
 */
export class Magnets {
  private slots: (Slot | null)[] = new Array(MAX_MAGNETS).fill(null);
  // Matches artwork/gear/magnet.png: an orange U with white pole tips.
  private model = partsMesh([
    part(new THREE.TorusGeometry(1.2, 0.5, 8, 12, Math.PI), COL.trim, [0, 0, 0], [0, 0, Math.PI]),
    part(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 8), COL.trim, [1.2, 0.8, 0]),
    part(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 8), COL.trim, [-1.2, 0.8, 0]),
    part(new THREE.CylinderGeometry(0.52, 0.52, 0.8, 8), COL.hull, [1.2, 2, 0]),
    part(new THREE.CylinderGeometry(0.52, 0.52, 0.8, 8), COL.hull, [-1.2, 2, 0]),
    part(new THREE.BoxGeometry(0.25, 0.25, 0.25), COL.dark, [0, -1.75, 0], [0, R / 2, 0]),
  ]);
  private ringGeo = new THREE.RingGeometry(0.992, 1, 128).rotateX(-R);
  private ringMat = new THREE.MeshBasicMaterial({ color: COL.white, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });

  constructor(
    private scene: THREE.Scene,
    private field: DebrisField,
    private state: GameState,
    private hooks: MagnetHooks,
  ) {
    for (const m of state.magnets.slice(0, MAX_MAGNETS)) this.spawn(m);
    state.magnets = this.placed();
  }

  /** The placed magnets, in slot order. */
  placed(): PlacedMagnet[] {
    return this.slots.filter((s): s is Slot => s !== null).map((s) => s.data);
  }

  /** Magnets bought but not yet placed. */
  unplaced(stats: Stats) {
    return Math.max(0, stats.orbMagnets - this.placed().length);
  }

  /** Positions for the HUD. */
  positions(): THREE.Vector3[] {
    return this.slots.filter((s): s is Slot => s !== null).map((s) => s.pos);
  }

  private spawn(data: PlacedMagnet): Slot | null {
    const k = this.slots.indexOf(null);
    if (k < 0) return null;
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this.model.geometry, this.model.material);
    mesh.scale.setScalar(1.6);
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    group.add(mesh, ring);
    this.scene.add(group);
    const slot: Slot = { data, group, ring, pos: new THREE.Vector3(), budget: 0, siphonBudget: 0, queryTimer: Math.random() * 0.25, spin: Math.random() * 6,
      drift: new THREE.Vector3(), driftGoal: new THREE.Vector3(), senseTimer: Math.random() };
    this.slots[k] = slot;
    this.field.sinks[k] = slot.pos;
    this.place(slot);
    return slot;
  }

  private place(s: Slot) {
    const { r, y, angle } = s.data;
    s.pos.set(AXIS.x + Math.cos(angle) * r, y, AXIS.z + Math.sin(angle) * r);
    s.group.position.copy(s.pos);
  }

  /** Why a magnet can't go here, or null if it can. */
  cantPlaceAt(p: THREE.Vector3): string | null {
    const d = Math.hypot(p.x - AXIS.x, p.z - AXIS.z);
    if (p.distanceTo(AXIS) < PLANET.radius + SURFACE_CLEARANCE) return 'Too close to the planet';
    if (d > PLAY_RADIUS) return 'Too far out';
    for (const s of this.slots) if (s && s.pos.distanceTo(p) < 15) return 'Too close to another magnet';
    return null;
  }

  /** Put a magnet into orbit at p. */
  placeAt(p: THREE.Vector3): boolean {
    if (this.cantPlaceAt(p)) return false;
    const data: PlacedMagnet = {
      r: Math.hypot(p.x - AXIS.x, p.z - AXIS.z),
      y: p.y,
      angle: Math.atan2(p.z - AXIS.z, p.x - AXIS.x),
    };
    if (!this.spawn(data)) return false;
    this.state.magnets = this.placed();
    return true;
  }

  /** Nearest placed magnet within range of p, as a slot index, or -1. */
  nearestTo(p: THREE.Vector3, range: number): number {
    let best = -1;
    let bestD = range;
    for (let k = 0; k < MAX_MAGNETS; k++) {
      const s = this.slots[k];
      if (!s) continue;
      const d = s.pos.distanceTo(p);
      if (d <= bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  /** Take a magnet back out of orbit. */
  pickUp(slot: number): boolean {
    const s = this.slots[slot];
    if (!s) return false;
    this.scene.remove(s.group);
    this.slots[slot] = null;
    // Leave the sink in place so anything still flying in finishes its trip.
    this.field.sinks[slot] = s.pos.clone();
    this.state.magnets = this.placed();
    return true;
  }

  update(dt: number, stats: Stats) {
    for (const s of this.slots) {
      if (!s) continue;
      const d = s.data;
      d.angle += magnetOmega(d.r) * dt;
      this.driftTowardsScrap(s, dt, stats);
      if (d.angle > Math.PI * 2) d.angle -= Math.PI * 2;
      if (d.angle < 0) d.angle += Math.PI * 2;
      this.place(s);
      s.spin += dt * 0.4;
      s.group.children[0].rotation.set(0, s.spin, Math.sin(s.spin * 0.7) * 0.15);
      s.ring.scale.setScalar(stats.orbRadius);

      s.budget = Math.min(s.budget + stats.orbRate * dt, stats.orbRate);
      if (stats.orbSiphon > 0) s.siphonBudget = Math.min(s.siphonBudget + stats.orbRate * dt, stats.orbRate);
      s.queryTimer -= dt;
      if (s.queryTimer > 0) continue;
      s.queryTimer = 0.25;
      const slot = this.slots.indexOf(s);
      // Single pieces share the pull rate...
      const n = Math.floor(s.budget);
      if (n > 0) for (const ref of this.field.inSphereAny(s.pos, stats.orbRadius, n, true)) s.budget -= this.pull(s, ref, slot, stats, 1);
      // ...and with Cluster Siphon, each of the nearest Stardust Clusters drains at the full rate.
      const per = Math.floor(s.siphonBudget);
      if (stats.orbSiphon > 0 && per > 0) {
        const locked = this.field.bundlesInSphere(s.pos, stats.orbRadius, stats.orbSiphon);
        let most = 0;
        for (const ref of locked) most = Math.max(most, this.pull(s, ref, slot, stats, per));
        if (locked.length) s.siphonBudget -= most || per;
      }
    }
  }

  /** Ease slowly towards the biggest nearby piles, and away from other magnets so they spread out. */
  private driftTowardsScrap(s: Slot, dt: number, stats: Stats) {
    s.senseTimer -= dt;
    if (s.senseTimer <= 0) {
      s.senseTimer = 1;
      const goal = this.field.scrapPull(s.pos, TUNING.magnetSense, s.driftGoal.set(0, 0, 0));
      const strength = goal.length();
      if (strength > 0) goal.divideScalar(strength);
      // Other magnets push away within twice the pull radius, so two don't fight over one pile.
      for (const o of this.slots) {
        if (!o || o === s) continue;
        const d = _v.subVectors(s.pos, o.pos).length();
        const lim = stats.orbRadius * 2;
        if (d < lim && d > 1e-3) goal.addScaledVector(_v, (1 - d / lim) / d);
      }
      if (goal.lengthSq() > 1) goal.normalize();
      goal.multiplyScalar(TUNING.magnetDrift);
    }
    s.drift.lerp(s.driftGoal, 1 - Math.exp(-0.5 * dt));
    // Split the world-space drift into the orbit's terms: out from the axis, up, and along the orbit.
    const d = s.data;
    const cos = Math.cos(d.angle);
    const sin = Math.sin(d.angle);
    const radial = s.drift.x * cos + s.drift.z * sin;
    const along = -s.drift.x * sin + s.drift.z * cos;
    d.r = Math.min(MAX_R, Math.max(MIN_R, d.r + radial * dt));
    d.y = Math.min(AXIS.y + MAX_HEIGHT, Math.max(AXIS.y - MAX_HEIGHT, d.y + s.drift.y * dt));
    d.angle += (along * dt) / d.r;
  }

  private pull(s: Slot, ref: number, slot: number, stats: Stats, max: number): number {
    const type = this.field.itemOf(ref);
    const gold = this.field.gold[ref] === 1;
    // Far pieces set off faster, so everything arrives within a couple of seconds.
    const dist = this.field.getPos(ref, _v).distanceTo(s.pos);
    const n = this.field.collect(ref, max, Math.max(stats.orbPullSpeed, dist / 2) * (0.85 + Math.random() * 0.3), slot);
    if (n > 0) this.hooks.onPull(type, gold, n);
    return n;
  }

  /**
   * While you were away: each magnet carries on through the rings, pulling in what it passes
   * (at most one lap's worth of sweeping, at the offline efficiency). The field's orbits don't
   * move while you are away, so the magnet only moves by how far it gets ahead of the scrap.
   */
  fillOffline(seconds: number, stats: Stats): number {
    let total = 0;
    const secs = Math.min(seconds, TUNING.maxOfflineSeconds);
    for (const s of this.slots) {
      if (!s) continue;
      const d = s.data;
      let budget = Math.floor(stats.orbRate * secs * TUNING.offlineEfficiency);
      const travel = TUNING.magnetSweep * secs;
      const sweep = Math.min(travel, Math.PI * 2 * d.r);
      const steps = Math.max(1, Math.ceil(sweep / stats.orbRadius));
      const stepAngle = sweep / d.r / steps;
      for (let k = 0; k < steps && budget > 0; k++) {
        d.angle += stepAngle;
        this.place(s);
        const share = Math.ceil(budget / (steps - k));
        for (const ref of this.field.inSphereAny(s.pos, stats.orbRadius, share, true)) {
          const type = this.field.itemOf(ref);
          const gold = this.field.gold[ref] === 1;
          if (!this.field.takeNow(ref, 1)) continue;
          this.hooks.onPull(type, gold, 1);
          budget--;
          total++;
        }
        // Cluster Siphon: each drained cluster gives up to the pull rate for this stretch of the sweep.
        if (stats.orbSiphon > 0) {
          const per = Math.floor((stats.orbRate * secs * TUNING.offlineEfficiency) / steps);
          for (const ref of this.field.bundlesInSphere(s.pos, stats.orbRadius, stats.orbSiphon)) {
            const n = this.field.takeNow(ref, per);
            if (n <= 0) continue;
            this.hooks.onPull('dust', false, n);
            total += n;
          }
        }
      }
      // End up as far ahead of the scrap as the whole time away would have taken it.
      const a = (d.angle + (travel - sweep) / d.r) % (Math.PI * 2);
      d.angle = a < 0 ? a + Math.PI * 2 : a;
      this.place(s);
    }
    return total;
  }
}
