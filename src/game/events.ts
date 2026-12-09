import * as THREE from 'three';
import { COL, flatMat, part, merge } from '../engine/lowpoly';
import { MAX_EVENTS, type DebrisField } from './debris';
import { newSeed } from './fieldsave';

export type EventKind = 'meteors' | 'collision' | 'storm';

export interface EventHooks {
  /** Plain-language announcement. */
  say(text: string, kind: 'info' | 'warn' | 'good'): void;
  /** Visual burst at a point (collisions). */
  burst(at: THREE.Vector3): void;
  /** Solar storm on/off: the rockets' autopilots hold position. */
  storm(on: boolean): void;
  /** Bonus scrap was added (save now). */
  added(): void;
}

/** First event a few minutes in, then every few minutes after. */
const FIRST: [number, number] = [120, 200];
const GAP: [number, number] = [150, 300];
const BEACON_S = 60;
const STORM_S = 20;
const SHOWER_WARN_S = 8;
const SHOWER_S = 4;

const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);

/**
 * Random events while you play. Meteor showers and satellite collisions add bonus scrap to the
 * field (raising its total); solar storms ground the rocket fleet for a while.
 */
export class Events {
  private timer = between(FIRST);
  private pending: { kind: EventKind; t: number; at: THREE.Vector3 } | null = null;
  private stormLeft = 0;
  /** Meteor scrap lands this many seconds after the shower starts. */
  private drop: { at: THREE.Vector3; t: number } | null = null;
  /** Where the latest bonus scrap is, and for how much longer to point at it. */
  beacon: { label: string; at: THREE.Vector3; left: number } | null = null;
  private meteors: THREE.Group;
  private meteorDir = new THREE.Vector3();
  private meteorT = -1;

  constructor(
    scene: THREE.Scene,
    private field: DebrisField,
    private hooks: EventHooks,
  ) {
    // Ten flat rocks, each with a pale streak behind it.
    const rock = merge([
      part(new THREE.IcosahedronGeometry(0.7, 0), '#8C8478'),
      part(new THREE.BoxGeometry(0.25, 0.25, 7), COL.beam, [0, 0, 3.8]),
    ]);
    this.meteors = new THREE.Group();
    for (let k = 0; k < 10; k++) this.meteors.add(new THREE.Mesh(rock, flatMat('#FFFFFF', true)));
    this.meteors.visible = false;
    scene.add(this.meteors);
  }

  get storming() {
    return this.stormLeft > 0;
  }

  /** For testing from the debug panel. */
  trigger(kind: EventKind, player: THREE.Vector3) {
    this.start(kind, player);
  }

  update(dt: number, playing: boolean, player: THREE.Vector3) {
    if (this.beacon) {
      this.beacon.left -= dt;
      if (this.beacon.left <= 0) this.beacon = null;
    }
    if (this.stormLeft > 0) {
      this.stormLeft -= dt;
      if (this.stormLeft <= 0) this.endStorm();
    }
    this.updateShower(dt);
    if (this.drop) {
      this.drop.t -= dt;
      if (this.drop.t <= 0) this.dropMeteorScrap();
      return;
    }
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) this.land();
      return;
    }
    if (!playing || this.field.remaining === 0) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = between(GAP);
    const scrapEvents = this.field.events.length < MAX_EVENTS;
    const roll = Math.random();
    this.start(!scrapEvents || roll < 0.25 ? 'storm' : roll < 0.65 ? 'meteors' : 'collision', player);
  }

  private start(kind: EventKind, player: THREE.Vector3) {
    if (kind === 'storm') {
      this.stormLeft = STORM_S;
      this.hooks.storm(true);
      this.hooks.say(`Solar storm. Rocket autopilots hold position for ${STORM_S} seconds`, 'warn');
      return;
    }
    if (this.field.events.length >= MAX_EVENTS) return;
    const at = new THREE.Vector3(...this.field.eventSpot(player));
    if (kind === 'meteors') {
      this.hooks.say(`Meteor shower in ${SHOWER_WARN_S} seconds`, 'warn');
      this.pending = { kind, t: SHOWER_WARN_S, at };
    } else {
      this.pending = { kind, t: 0, at };
    }
  }

  /** The event arrives: add its scrap and point at it. */
  private land() {
    const { kind, at } = this.pending!;
    this.pending = null;
    if (kind === 'meteors') {
      // The scrap they knock loose appears as the shower passes.
      this.startShower(at);
      this.drop = { at, t: SHOWER_S };
    } else {
      const n = this.field.addEvent({ kind: 'collision', seed: newSeed(), at: [at.x, at.y, at.z] });
      this.hooks.burst(at);
      this.beacon = { label: 'Collision', at: at.clone(), left: BEACON_S };
      this.hooks.say(`Two satellites collided. ${n} pieces to collect`, 'good');
      this.hooks.added();
    }
  }

  private dropMeteorScrap() {
    const { at } = this.drop!;
    this.drop = null;
    const n = this.field.addEvent({ kind: 'meteors', seed: newSeed(), at: [at.x, at.y, at.z] });
    this.beacon = { label: 'Meteor scrap', at: at.clone(), left: BEACON_S };
    this.hooks.say(`The shower knocked ${n} pieces loose`, 'good');
    this.hooks.added();
  }

  private startShower(at: THREE.Vector3) {
    this.meteorDir.set(Math.random() - 0.5, -0.3, Math.random() - 0.5).normalize();
    this.meteorT = 0;
    this.meteors.visible = true;
    this.meteors.children.forEach((m, k) => {
      const off = new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 30);
      m.userData.start = at.clone().add(off).addScaledVector(this.meteorDir, -120 - k * 12);
    });
  }

  private updateShower(dt: number) {
    if (this.meteorT < 0) return;
    this.meteorT += dt;
    for (const m of this.meteors.children) {
      m.position.copy(m.userData.start).addScaledVector(this.meteorDir, this.meteorT * 60);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.meteorDir);
    }
    if (this.meteorT > SHOWER_S + 2.5) {
      this.meteorT = -1;
      this.meteors.visible = false;
    }
  }

  private endStorm() {
    this.stormLeft = 0;
    this.hooks.storm(false);
  }
}
