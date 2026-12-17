import * as THREE from 'three';
import type { Input } from '../engine/input';
import type { Particles } from '../engine/particles';
import { ITEMS, TUNING, cargoCount, type ItemId, type Stats } from './economy';
import { GOLD_MULT, type DebrisField, type DebrisRef } from './debris';
import { GOLD } from './scrapModels';
import type { GameState } from './state';
import type { Viewmodel } from './hand';
import { COL } from '../engine/lowpoly';

export interface ToolHooks {
  /** n: how many were taken (more than 1 from a Stardust Cluster). */
  onCollect(type: ItemId, gold: boolean, n: number): void;
  onCargoFull(): void;
}

const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

/** Hand / claw / scoop (click to grab) and tractor beam (hold), plus the passive suit magnet. */
export class Tools {
  target: DebrisRef | null = null;
  beamOn = false;
  private cooldown = 0;
  private clickBuffer = 0;
  private beamBudget = 0;
  /** Stardust the beam may draw out of each locked Stardust Cluster this moment. */
  private splitBudget = 0;
  /** Stardust the suit magnet may still draw out of Stardust Clusters this moment. */
  private magnetBudget = 0;
  private highlight: THREE.Mesh;
  private scoopRing: THREE.Mesh;

  constructor(
    scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private field: DebrisField,
    private state: GameState,
    private particles: Particles,
    private viewmodel: Viewmodel,
    private hooks: ToolHooks,
  ) {
    const ringGeo = new THREE.RingGeometry(0.8, 1, 32);
    this.highlight = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: COL.yellow, depthTest: false }),
    );
    this.highlight.renderOrder = 999;
    this.scoopRing = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 48),
      new THREE.MeshBasicMaterial({ color: COL.white, transparent: true, opacity: 0.6, depthTest: false }),
    );
    this.scoopRing.renderOrder = 998;
    scene.add(this.highlight, this.scoopRing);
  }

  private room(stats: Stats) {
    return stats.cargoCap - cargoCount(this.state.cargo);
  }

  private hasRoom(stats: Stats) {
    return this.room(stats) > 0;
  }

  /**
   * Start pulling a piece in. A single piece comes whole; a Stardust Cluster gives up to `max`
   * Stardust. Returns how many were taken (0 if the hold is full).
   */
  private take(ref: DebrisRef, speed: number, stats: Stats, max = 1): number {
    const room = this.room(stats);
    if (room <= 0) return 0;
    const type = this.field.itemOf(ref);
    const gold = this.field.gold[ref] === 1;
    const bundle = this.field.isBundle(ref);
    this.field.getPos(ref, _p);
    const n = this.field.collect(ref, Math.min(max, room), speed);
    if (n <= 0) return 0;
    this.state.cargo[type] += n;
    if (gold) this.state.cargoGold += ITEMS[type].value * (GOLD_MULT - 1);
    this.state.totalCollected += n;
    this.particles.burst(_p, _c.set(gold ? GOLD : ITEMS[type].color), gold ? 14 : bundle ? 9 : 6, 1.2);
    this.hooks.onCollect(type, gold, n);
    return n;
  }

  update(dt: number, input: Input, stats: Stats, active: boolean) {
    const cam = this.camera;
    cam.getWorldDirection(_dir);
    this.cooldown -= dt;
    this.target = null;
    this.beamOn = false;

    if (active && stats.tool !== 'beam') {
      this.target = this.field.findTarget(cam.position, _dir, stats.reach, stats.aimAssist);
      if (input.mouseClicked || (stats.holdGrab && input.mouseDown)) this.clickBuffer = 0.15;
      this.clickBuffer -= dt;
      if (this.clickBuffer > 0 && this.cooldown <= 0) {
        // Only with something in reach: a click at empty space does nothing (and, held, waits for scrap to come into reach).
        if (this.target !== null) {
          this.clickBuffer = 0;
          this.cooldown = stats.grabCooldown;
          if (!this.hasRoom(stats)) this.hooks.onCargoFull();
          else {
            this.viewmodel.grab();
            const center = this.field.getPos(this.target, new THREE.Vector3());
            const aimed = this.target;
            this.take(aimed, TUNING.handPullSpeed, stats, stats.bundleTake);
            if (stats.scoopRadius > 0) {
              // The scoop takes the single pieces around it too; Stardust Clusters only give to the one aimed at.
              for (const ref of this.field.inSphere(center, stats.scoopRadius, 200)) {
                if (ref === aimed || this.field.isBundle(ref)) continue;
                if (!this.hasRoom(stats)) break;
                this.take(ref, TUNING.handPullSpeed * (0.8 + Math.random() * 0.4), stats, stats.bundleTake);
              }
            }
            // A Stardust Cluster with some left stays targeted, ready for the next grab.
            if (this.field.taken[aimed]) this.target = null;
          }
        }
      }
    }

    if (active && stats.tool === 'beam' && input.mouseDown) {
      this.beamOn = true;
      this.beamBudget = Math.min(this.beamBudget + stats.beamRate * dt, stats.beamRate * 0.25 + 1);
      const n = Math.floor(this.beamBudget);
      if (n > 0) {
        if (!this.hasRoom(stats)) {
          this.hooks.onCargoFull();
        } else {
          // Single pieces share the beam's pull rate...
          let used = 0;
          for (const ref of this.field.inCone(cam.position, _dir, stats.beamRange, stats.beamHalfAngle, n, 'singles')) {
            if (!this.hasRoom(stats)) break;
            used += this.take(ref, stats.pullSpeed, stats);
          }
          this.beamBudget -= used;
        }
      }
      // ...and each of the nearest Stardust Clusters in the cone (one, plus one per Beam Split) drains at the full rate.
      this.splitBudget = Math.min(this.splitBudget + stats.beamRate * dt, stats.beamRate * 0.25 + 1);
      const per = Math.floor(this.splitBudget);
      if (per > 0 && this.hasRoom(stats)) {
        const locked = this.field.inCone(cam.position, _dir, stats.beamRange, stats.beamHalfAngle, stats.beamSplit, 'bundles');
        let most = 0;
        for (const ref of locked) {
          if (!this.hasRoom(stats)) break;
          most = Math.max(most, this.take(ref, stats.pullSpeed, stats, per));
        }
        if (locked.length) this.splitBudget -= most || per;
      }
    }

    if (active && stats.magnetRadius > 0 && this.hasRoom(stats)) {
      // Single pieces come straight in; Stardust Clusters give up their Stardust at a steady rate.
      this.magnetBudget = Math.min(this.magnetBudget + stats.magnetBundleRate * dt, stats.magnetBundleRate * 0.25 + 1);
      for (const ref of this.field.inSphere(cam.position, stats.magnetRadius, 30)) {
        if (!this.hasRoom(stats)) break;
        if (this.field.isBundle(ref)) {
          if (this.magnetBudget >= 1) this.magnetBudget -= this.take(ref, stats.pullSpeed * 0.6, stats, Math.floor(this.magnetBudget));
        } else this.take(ref, stats.pullSpeed * 0.6, stats);
      }
    }

    this.updateHighlight(stats);
  }

  private updateHighlight(stats: Stats) {
    const t = this.target;
    this.highlight.visible = t !== null;
    this.scoopRing.visible = t !== null && stats.scoopRadius > 0;
    if (t === null) return;
    this.field.getPos(t, _p);
    this.highlight.position.copy(_p);
    this.highlight.quaternion.copy(this.camera.quaternion);
    this.highlight.scale.setScalar(this.field.size[t] * 1.6 + 0.05);
    (this.highlight.material as THREE.MeshBasicMaterial).color.set(this.hasRoom(stats) ? COL.yellow : COL.trim);
    if (this.scoopRing.visible) {
      this.scoopRing.position.copy(_p);
      this.scoopRing.quaternion.copy(this.camera.quaternion);
      this.scoopRing.scale.setScalar(stats.scoopRadius);
    }
  }
}
