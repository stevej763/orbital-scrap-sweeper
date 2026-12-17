import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DebrisField, STRAGGLER } from '../src/game/debris';
import { Drones, LEASH, dropPoint } from '../src/game/drones';
import { MAX_DRONES, UPGRADE_BY_ID, cargoCount, computeDroneStats, emptyLevels, isUnlocked, upgradeCost, type Levels } from '../src/game/economy';
import { newState } from '../src/game/state';

const costOf = (id: keyof Levels, n: number) => {
  let c = 0;
  for (let k = 0; k < n; k++) c += upgradeCost(UPGRADE_BY_ID[id], k);
  return c;
};

describe('Sweeper Drone prices', () => {
  it('are cheap to buy in numbers from the claw on', () => {
    expect(UPGRADE_BY_ID.drones.requires).toBe('claw');
    expect(isUnlocked(UPGRADE_BY_ID.drones, { ...emptyLevels(), claw: 1 })).toBe(true);
    expect(UPGRADE_BY_ID.drones.maxLevel).toBe(MAX_DRONES);
    expect(costOf('drones', 1)).toBeLessThan(2500);
    expect(costOf('drones', 20)).toBeLessThan(100_000);
    const all = costOf('drones', MAX_DRONES);
    expect(all).toBeGreaterThan(8_000_000);
    expect(all).toBeLessThan(15_000_000);
  });

  it('make their upgrades the expensive part, but within reach of a late-game run', () => {
    let all = 0;
    for (const id of ['droneSpeed', 'droneGrab', 'droneHold', 'droneMagnet', 'droneDepot'] as const) {
      expect(UPGRADE_BY_ID[id].requires).toBe('drones');
      // Even the first level costs more than dozens of drones.
      expect(UPGRADE_BY_ID[id].baseCost).toBeGreaterThanOrEqual(150_000);
      all += costOf(id, UPGRADE_BY_ID[id].maxLevel);
    }
    // About what one fully upgraded rocket and a few hulls cost; the whole field is worth ~100M.
    expect(all).toBeGreaterThan(30_000_000);
    expect(all).toBeLessThan(60_000_000);
  });
});

describe('drone stats', () => {
  it('each upgrade improves what it says', () => {
    const base = computeDroneStats(emptyLevels());
    const up = (id: keyof Levels) => computeDroneStats({ ...emptyLevels(), [id]: 1 });
    expect(up('droneSpeed').speed).toBeGreaterThan(base.speed);
    expect(up('droneGrab').grabEvery).toBeLessThan(base.grabEvery);
    expect(up('droneGrab').take).toBeGreaterThan(base.take);
    expect(up('droneHold').hold).toBeGreaterThan(base.hold);
    expect(base.magnetRadius).toBe(0);
    expect(up('droneMagnet').magnetRadius).toBeGreaterThan(0);
    expect(up('droneDepot').depots).toBe(1);
  });

  it('a fully upgraded drone brings home many times what a new one does', () => {
    // Rough trip: fly 150 m out to stray pieces 3 m apart, fill up, fly back.
    const trip = (lv: Levels) => {
      const s = computeDroneStats(lv);
      // A magnet sweeps up stray pieces within its reach as it passes, rather than stopping at each.
      const perStop = s.magnetRadius > 3 ? Math.min(s.hold, Math.round((s.magnetRadius / 3) ** 2)) : 1;
      const stops = Math.ceil(s.hold / perStop);
      const secs = 300 / s.speed + stops * (s.grabEvery + 3 / s.speed);
      return s.hold / secs;
    };
    const max = { ...emptyLevels(), droneSpeed: 8, droneGrab: 8, droneHold: 8, droneMagnet: 6 };
    expect(trip(max) / trip(emptyLevels())).toBeGreaterThan(20);
  });
});

const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 4000);
const step = (f: DebrisField, dt: number) => {
  camera.position.set(0, 0, 40);
  camera.lookAt(0, 0, 0);
  f.update(dt, camera, 1080);
};
const _p = new THREE.Vector3();

describe('straggler hunting', () => {
  const f = new DebrisField(new THREE.Scene());
  f.populate(321);
  step(f, 0);
  const home = dropPoint(0);

  it('goes for the pile that is nearest once small leftovers count three times closer', () => {
    const c = f.pickStraggler(home, home, LEASH, new Map(), 4);
    expect(c).toBeGreaterThanOrEqual(0);
    const score = (k: number) => f.clusterPos(k, _p).distanceTo(home) * (f.clusterLeft(k) <= STRAGGLER ? 1 : 3);
    const best = score(c);
    for (let k = 0; k < 20000; k++) {
      if (f.clusterLeft(k) === 0 || f.clusterPos(k, _p).distanceTo(home) > LEASH) continue;
      expect(score(k)).toBeGreaterThanOrEqual(best);
    }
  });

  it('leaves a pile to the drones already on it, once they can carry it all', () => {
    const c = f.pickStraggler(home, home, LEASH, new Map(), 4);
    const full = new Map([[c, Math.ceil(f.clusterLeft(c) / 4)]]);
    expect(f.pickStraggler(home, home, LEASH, full, 4)).not.toBe(c);
  });

  it('looks anywhere once nothing is left near home, and gives up on an empty field', () => {
    const g = new DebrisField(new THREE.Scene());
    g.populate(321);
    while (g.remaining > 3) g.takeSome(g.remaining - 3);
    step(g, 0);
    const c = g.pickStraggler(home, home, 1, new Map(), 4);
    expect(c).toBeGreaterThanOrEqual(0);
    expect(g.clusterLeft(c)).toBeGreaterThan(0);
    g.takeSome(g.remaining);
    expect(g.pickStraggler(home, home, LEASH, new Map(), 4)).toBe(-1);
  });
});

describe('the swarm', () => {
  it('hunts, carries scrap home and sells it at the drop-off', () => {
    const f = new DebrisField(new THREE.Scene());
    f.populate(77);
    step(f, 0);
    const state = newState();
    state.levels.claw = 1;
    state.levels.drones = 12;
    let sold = 0;
    let pulled = 0;
    const drones = new Drones(new THREE.Scene(), f, state, {
      onPull: (_t, _g, n) => (pulled += n),
      onDeliver: (_c, _g, units) => (sold += units),
    });
    expect(drones.drones.length).toBe(12);
    const s = computeDroneStats(state.levels);
    const before = f.remaining;
    for (let t = 0; t < 400; t += 0.1) {
      drones.update(0.1, s);
      step(f, 0.1);
    }
    expect(pulled).toBeGreaterThan(0);
    expect(sold).toBeGreaterThan(0);
    // Everything pulled is either sold or still in a hold.
    expect(sold + drones.held()).toBe(pulled);
    expect(before - f.remaining).toBe(pulled);
    for (const d of drones.drones) expect(cargoCount(d.data.cargo)).toBeLessThanOrEqual(s.hold);
  }, 60_000);
});
