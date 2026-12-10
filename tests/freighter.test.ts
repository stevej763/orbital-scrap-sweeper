import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Freighters, cratesFor } from '../src/game/freighter';
import type { PlanetView } from '../src/game/planetView';
import { PLANET } from '../src/game/world';

/** A planet with one pad, on the side facing the station. */
const planet = {
  portWorld(_k: number, pos: THREE.Vector3, up: THREE.Vector3) {
    up.set(0, 0, 1);
    return pos.copy(PLANET.center).addScaledVector(up, PLANET.radius);
  },
  bestPort: (_towards: THREE.Vector3, _slot?: number) => 0,
} as unknown as PlanetView;

describe('colony freighters', () => {
  it('delivers everything sold, and nothing more, however the sales arrive', () => {
    const state = { freight: 0, delivered: 0 };
    const f = new Freighters(new THREE.Scene(), planet, () => state.freight);
    f.onDelivered = (units) => {
      state.freight -= units;
      state.delivered += units;
    };
    let sold = 0;
    for (let t = 0; t < 600; t += 0.1) {
      // Sales keep coming in the first few minutes, some while a ship is on its way.
      if (t < 200 && Math.round(t * 10) % 137 === 0) {
        state.freight += 250;
        sold += 250;
      }
      f.update(0.1, 0.1);
      expect(state.delivered + state.freight).toBe(sold);
    }
    expect(state.freight).toBe(0);
    expect(state.delivered).toBe(sold);
    expect(f.pile).toBe(0);
  });

  it('adds ships as the colony grows and shows more crates for bigger piles', () => {
    expect(Freighters.countFor(0)).toBe(1);
    expect(Freighters.countFor(0.3)).toBe(2);
    expect(Freighters.countFor(0.9)).toBe(3);
    expect(cratesFor(0)).toBe(0);
    expect(cratesFor(1)).toBe(1);
    expect(cratesFor(10_000)).toBeGreaterThan(cratesFor(100));
    expect(cratesFor(1e9)).toBe(6);
  });
});
