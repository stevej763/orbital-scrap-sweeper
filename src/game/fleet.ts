import * as THREE from 'three';
import type { Input } from '../engine/input';
import { emptyCargo } from './economy';
import type { DebrisField } from './debris';
import { BEACON_AREA, type Beacons } from './beacons';
import { Rocket, newRocketSave, type RocketHooks } from './rocket';
import type { GameState } from './state';

const _heading = new THREE.Vector3();

/** Everything a rocket asks of the game, except where to work: the fleet answers that. */
export type FleetHooks = Omit<RocketHooks, 'pickTarget'>;

/**
 * The rocket fleet: one rocket per level of the `rocket` upgrade, each on its own berth. Hands each
 * rocket somewhere to work, keeping two rockets off the same pile.
 */
export class Fleet {
  readonly rockets: Rocket[] = [];
  /** A solar storm: the autopilots hold position. */
  hold = false;
  private claimed = new Set<number>();

  constructor(
    private scene: THREE.Scene,
    private field: DebrisField,
    private state: GameState,
    private beacons: Beacons,
    private hooks: FleetHooks,
  ) {
    this.sync();
  }

  /** Build any rockets bought but not built yet. */
  sync(): Rocket[] {
    const made: Rocket[] = [];
    while (this.rockets.length < this.state.levels.rocket) {
      const k = this.rockets.length;
      if (!this.state.rockets[k]) this.state.rockets[k] = newRocketSave(k, emptyCargo());
      const r = new Rocket(this.scene, this.field, this.state.rockets[k], k, { ...this.hooks, pickTarget: (rk) => this.pickTarget(rk) });
      this.rockets.push(r);
      made.push(r);
    }
    return made;
  }

  /** The rocket you are flying, if any. */
  get piloted(): Rocket | null {
    return this.rockets.find((r) => r.boarded) ?? null;
  }

  /** Nearest rocket within range of p, or null. */
  nearest(p: THREE.Vector3, range: number): Rocket | null {
    let best: Rocket | null = null;
    let bestD = range;
    for (const r of this.rockets) {
      const d = r.pos.distanceTo(p);
      if (d <= bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  /**
   * Where rocket `r` should work: the best pile its Nav Computer can find that it has the fuel to
   * reach and come back from, not already taken by another rocket. With a beacon it looks round
   * the beacon first, then anywhere.
   */
  private pickTarget(r: Rocket): number {
    this.claimed.clear();
    for (const o of this.rockets) if (o !== r && o.target >= 0) this.claimed.add(o.target);
    for (const [c, until] of r.spurned) {
      if (until > r.time) this.claimed.add(c);
      else r.spurned.delete(c);
    }
    const s = r.stats;
    const from = r.pos;
    // Out, a while collecting, and back with the margin the autopilot keeps.
    const reach = (Math.max(0, r.data.fuel - 10) * s.speed) / 3.5;
    // A sweeping Nav Computer plots on from the way it is already going.
    const v = r.velocity.length();
    const sweep = { heading: v > 1 ? _heading.copy(r.velocity).divideScalar(v) : null, reach: s.range };
    const b = r.data.beacon;
    const at = b !== null ? this.beacons.at(b) : null;
    if (at) {
      const c = this.field.pickCluster(from, reach, s.navLevel, this.claimed, { at, r: BEACON_AREA }, sweep);
      if (c >= 0) return c;
    }
    return this.field.pickCluster(from, reach, s.navLevel, this.claimed, undefined, sweep);
  }

  update(dt: number, input: Input, camera: THREE.PerspectiveCamera, enabled: boolean) {
    for (const r of this.rockets) r.update(dt, input, camera, enabled, this.hold && !r.boarded);
  }

  /** Write positions back into the save data. */
  store() {
    for (const r of this.rockets) r.store();
  }
}
