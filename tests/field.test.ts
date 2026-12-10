import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUNDLE, CAP, DebrisField, FLOAT, QUIET, RICH, bundleRadius, scrapOrbitSpeed } from '../src/game/debris';
import { magnetOmega } from '../src/game/magnets';
import { STATION_ORBIT } from '../src/game/world';
import { TUNING } from '../src/game/economy';
import { PLANET, PLAY_RADIUS, RING_BANDS, SHIELD, shieldPush } from '../src/game/world';
import { decodeBits, encodeBits, mulberry32 } from '../src/game/fieldsave';
import { ITEMS, ITEM_IDS, licenceMult, licencesFor } from '../src/game/economy';

const makeField = (seed: number) => {
  const f = new DebrisField(new THREE.Scene());
  f.populate(seed);
  return f;
};

const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 4000);
const step = (f: DebrisField, dt: number, at = new THREE.Vector3(0, 0, 40)) => {
  camera.position.copy(at);
  camera.lookAt(0, 0, 0);
  f.update(dt, camera, 1080);
};

const goldCount = (f: DebrisField) => f.gold.subarray(0, f.count).reduce((s, g) => s + g, 0);

describe('field save helpers', () => {
  it('seeded generator is repeatable', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  it('bitsets round-trip', () => {
    const flags = Uint8Array.from({ length: 1003 }, (_, i) => (i % 7 === 0 || i === 1002 ? 1 : 0));
    expect(Array.from(decodeBits(encodeBits(flags), flags.length))).toEqual(Array.from(flags));
  });
});

describe('the big field', () => {
  it('holds about 14 million Stardust and scrap in under 3 million pieces, and the same seed lays out the same field', () => {
    const a = makeField(123);
    const b = makeField(123);
    expect(a.total).toBe(b.total);
    expect(a.total).toBeGreaterThan(13_500_000);
    expect(a.total).toBeLessThan(14_500_000);
    expect(a.count).toBeLessThan(3_000_000);
    expect(a.count).toBeLessThan(CAP * 0.97);
    expect(a.loadMax.subarray(0, a.count)).toEqual(b.loadMax.subarray(0, b.count));
    expect(a.off.subarray(0, a.count)).toEqual(b.off.subarray(0, b.count));
    expect(a.type.subarray(0, a.count)).toEqual(b.type.subarray(0, b.count));
    for (const id of ITEM_IDS) expect(a.remainingOf(id)).toBeGreaterThan(0);
  });

  it('is nearly all Stardust, with only a few hundred Satellite Cores', () => {
    const f = makeField(55);
    expect(f.remainingOf('dust') / f.total).toBeGreaterThan(0.85);
    // Wreck sites far out add cores and dishes on top of the targets, but they stay rare.
    expect(f.remainingOf('core')).toBeGreaterThan(ITEMS.core.target);
    expect(f.remainingOf('core')).toBeLessThan(ITEMS.core.target * 2);
    expect(f.remainingOf('dish')).toBeLessThan(ITEMS.dish.target * 4);
    for (const id of ITEM_IDS) expect(f.remainingOf(id)).toBeGreaterThanOrEqual(ITEMS[id].target);
  });

  it('save and restore keeps exactly what is left', () => {
    const a = makeField(7);
    a.takeSome(5000);
    // one piece mid-pull counts as taken
    const i = a.state.findIndex((s) => s === FLOAT);
    a.startPull(i, 10);
    const save = a.serialize();

    const b = new DebrisField(new THREE.Scene());
    expect(b.restore(save)).toBe(true);
    expect(b.total).toBe(a.total);
    expect(b.remaining).toBe(a.remaining);
    expect(b.taken[i]).toBe(1);
    expect(b.clearedFraction).toBeCloseTo(a.clearedFraction);
  });

  it('saves where the orbits have got to, so a reload puts every piece back where it was', () => {
    const a = makeField(7);
    step(a, 0.05);
    for (let k = 0; k < 40; k++) step(a, 0.05);
    a.time += 1800; // half an hour of orbiting
    step(a, 0.05);
    const b = new DebrisField(new THREE.Scene());
    expect(b.restore(a.serialize())).toBe(true);
    expect(b.time).toBeCloseTo(a.time);
    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    for (let i = 0; i < a.count; i += 9973) expect(b.getPos(i, pb).distanceTo(a.getPos(i, pa))).toBeLessThan(1e-3);
  });

  it('refuses saves from the old per-zone layout', () => {
    const f = new DebrisField(new THREE.Scene());
    expect(f.restore({ seed: 1, taken: { dust: '' } } as never)).toBe(false);
  });

  it('never refills, and reports when everything is collected', () => {
    const f = makeField(9);
    step(f, 60);
    expect(f.remaining).toBe(f.total);
    while (f.remaining > 0) f.takeSome(f.remaining);
    expect(f.allCollected).toBe(true);
    expect(f.clearedFraction).toBe(1);
    step(f, 600);
    expect(f.remaining).toBe(0);
  });

  it('orbits the planet inside its rings, clear of the planet', () => {
    const f = makeField(3);
    const p = new THREE.Vector3();
    const inner = RING_BANDS[0][0] - 30;
    const outer = RING_BANDS[RING_BANDS.length - 1][1] + 30;
    let moved = 0;
    for (const t of [0, 500, 5000]) {
      step(f, t === 0 ? 0 : t - f.time);
      for (let i = 0; i < f.count; i += 97) {
        f.getPos(i, p);
        const r = Math.hypot(p.x - PLANET.center.x, p.z - PLANET.center.z);
        expect(r).toBeGreaterThan(inner);
        expect(r).toBeLessThan(outer);
        expect(p.distanceTo(PLANET.center)).toBeGreaterThan(PLANET.airRadius);
        expect(p.distanceTo(PLANET.center)).toBeLessThan(PLAY_RADIUS);
      }
    }
    // and it really does move round the planet (scrap in the station's own ring keeps pace with it, the rest drifts by)
    const sample = Array.from({ length: 200 }, (_, k) => Math.floor((k * f.count) / 200));
    const before = sample.map((i) => f.getPos(i, new THREE.Vector3()));
    step(f, 600);
    sample.forEach((i, k) => {
      if (f.getPos(i, p).distanceTo(before[k]) > 50) moved++;
    });
    expect(moved).toBeGreaterThan(20);
  });

  it('keeps every piece outside the station\'s shield as the field turns', () => {
    const f = makeField(11);
    const p = new THREE.Vector3();
    let near = 0;
    let closest = Infinity;
    for (const t of [0, 300, 2000, 9000]) {
      step(f, t === 0 ? 0 : t - f.time);
      for (let i = 0; i < f.count; i++) {
        const d = f.getPos(i, p).distanceTo(SHIELD.center);
        if (d < closest) closest = d;
        if (d < SHIELD.radius + 25) near++;
      }
    }
    expect(closest).toBeGreaterThanOrEqual(SHIELD.radius - 1e-3);
    // scrap still flows past just outside it, so the first pieces are a short flight away
    expect(near).toBeGreaterThan(0);
  });

  it('the shield push never reorders pieces and fades out at its reach', () => {
    let last = -1;
    for (let d = 0; d <= SHIELD.reach + 10; d += 0.5) {
      const p = shieldPush(d);
      expect(p).toBeGreaterThanOrEqual(SHIELD.radius);
      expect(p).toBeGreaterThan(last);
      last = p;
    }
    expect(shieldPush(SHIELD.reach + 1)).toBe(SHIELD.reach + 1);
  });

  it('puts the station in a ring', () => {
    const r = Math.hypot(PLANET.center.x, PLANET.center.z);
    expect(RING_BANDS.some(([a, b]) => r > a && r < b)).toBe(true);
  });
});

describe('queries match a brute-force scan', () => {
  const f = makeField(11);
  const p = new THREE.Vector3();
  const brute = (keep: (pos: THREE.Vector3) => boolean) => {
    const out: number[] = [];
    for (let i = 0; i < f.count; i++) if (f.state[i] === FLOAT && keep(f.getPos(i, p))) out.push(i);
    return out.sort((a, b) => a - b);
  };
  const sorted = (a: number[]) => [...a].sort((x, y) => x - y);

  for (const t of [0, 37.5, 900]) {
    it(`at t = ${t}`, () => {
      step(f, t - f.time);
      // a spot in the middle of a cluster, and one out in the ring
      const spots = [f.getPos(0, new THREE.Vector3()), f.getPos(Math.floor(f.count / 2), new THREE.Vector3())];
      for (const c of spots) {
        const r = 4;
        expect(sorted(f.inSphere(c, r, 1e9))).toEqual(brute((q) => q.distanceTo(c) <= r));

        const origin = c.clone().add(new THREE.Vector3(0, 0, 6));
        const dir = new THREE.Vector3(0, 0, -1);
        const cosLim = Math.cos(0.3);
        const cone = brute((q) => {
          const d = q.distanceTo(origin);
          return d <= 12 && d > 1e-4 && q.clone().sub(origin).dot(dir) / d >= cosLim;
        });
        expect(sorted(f.inCone(origin, dir, 12, 0.3, 1e9))).toEqual(cone);

        const near = f.nearest(origin, Infinity);
        let best = Infinity;
        for (const i of brute(() => true)) best = Math.min(best, f.getPos(i, p).distanceTo(origin));
        expect(f.getPos(near!, p).distanceTo(origin)).toBeCloseTo(best, 5);
      }
    });
  }

  it('aiming finds the piece in front of you', () => {
    const at = f.getPos(5, new THREE.Vector3());
    const origin = at.clone().add(new THREE.Vector3(0, 0, 1));
    const hit = f.findTarget(origin, new THREE.Vector3(0, 0, -1), 3, 0.1);
    expect(hit).not.toBeNull();
    expect(f.getPos(hit!, p).distanceTo(origin)).toBeLessThan(3.5);
  });
});

describe('events and gold', () => {
  it('bonus scrap raises the total and replays exactly on load', () => {
    const a = makeField(5);
    const before = a.total;
    const n = a.addEvent({ kind: 'collision', seed: 99, at: [30, 0, 30] });
    a.addEvent({ kind: 'meteors', seed: 98, at: [-40, 2, 10] });
    expect(n).toBeGreaterThan(100);
    expect(a.total).toBeGreaterThan(before + n);
    a.takeSome(8000);
    const b = new DebrisField(new THREE.Scene());
    b.restore(a.serialize());
    expect(b.total).toBe(a.total);
    expect(b.remaining).toBe(a.remaining);
    expect(b.off.subarray(0, b.count)).toEqual(a.off.subarray(0, a.count));
  });

  it('bonus scrap turns up where it was asked for, mid-game too, and stays there after a reload', () => {
    const a = makeField(5);
    a.time = 5000;
    a.addEvent({ kind: 'collision', seed: 99, at: [300, 0, -200] });
    const c = (a as unknown as { nClusters: number }).nClusters - 1;
    const p = new THREE.Vector3();
    expect(a.clusterPos(c, p).distanceTo(new THREE.Vector3(300, 0, -200))).toBeLessThan(1e-3);
    const b = new DebrisField(new THREE.Scene());
    b.restore(a.serialize());
    expect(b.clusterPos(c, p).distanceTo(new THREE.Vector3(300, 0, -200))).toBeLessThan(1e-3);
  });

  it('new bonus scrap is rich, and events from older saves still replay their original scrap', () => {
    const a = makeField(5);
    const value = (from: number, to: number) => {
      let v = 0;
      for (let i = from; i < to; i++) v += ITEMS[ITEM_IDS[a.type[i]]].value;
      return v;
    };
    let from = a.count;
    a.addEvent({ kind: 'collision', seed: 7, at: [30, 0, 30] });
    expect(a.events[0].v).toBe(2);
    expect(value(from, a.count)).toBeGreaterThan(7000);
    from = a.count;
    a.addEvent({ kind: 'meteors', seed: 8, at: [-40, 2, 10] });
    expect(value(from, a.count)).toBeGreaterThan(3000);
    // An event saved before recipes had versions.
    a.events.push({ kind: 'meteors', seed: 9, at: [10, 0, -40], t: 0 });
    const save = a.serialize();
    const legacyAt = save.events!.length - 1;
    const b = new DebrisField(new THREE.Scene());
    b.restore(save);
    expect(b.events[legacyAt].v).toBeUndefined();
    expect(b.count - a.count).toBe(225);
  });

  it('gold variants are rare, seeded, and survive a reload', () => {
    const a = makeField(21);
    const golds = goldCount(a);
    expect(golds).toBeGreaterThan(100);
    expect(golds).toBeLessThan(a.total * 0.01);
    const b = new DebrisField(new THREE.Scene());
    b.restore(a.serialize());
    expect(b.gold.subarray(0, b.count)).toEqual(a.gold.subarray(0, a.count));
  });
});

describe('licences', () => {
  it('scale with earnings and add 10% each', () => {
    expect(licencesFor(0)).toBe(0);
    expect(licencesFor(1_000_000)).toBe(10);
    expect(licenceMult(10)).toBeCloseTo(2);
  });
});

describe('Stardust Clusters', () => {
  const f = makeField(21);
  const bundles: number[] = [];
  for (let i = 0; i < f.count; i++) if (f.isBundle(i)) bundles.push(i);

  it('hold most of the Stardust, plenty of single flecks are still left, and none are gold', () => {
    const inBundles = bundles.reduce((s, i) => s + f.loadMax[i], 0);
    const dust = f.remainingOf('dust');
    expect(bundles.length).toBeGreaterThan(40_000);
    expect(inBundles / dust).toBeGreaterThan(0.7);
    expect(dust - inBundles).toBeGreaterThan(1_500_000);
    for (const i of bundles.slice(0, 5000)) {
      expect(f.itemOf(i)).toBe('dust');
      expect(f.gold[i]).toBe(0);
      expect(f.loadMax[i]).toBeGreaterThanOrEqual(BUNDLE.load[0]);
      expect(f.loadMax[i]).toBeLessThanOrEqual(BUNDLE.load[1]);
      expect(f.size[i]).toBeCloseTo(bundleRadius(f.loadMax[i]));
    }
  });

  it('give up Stardust a grab at a time, shrinking, and go when empty', () => {
    const g = makeField(22);
    const i = g.loadMax.findIndex((l) => l > 100);
    const full = g.load[i];
    const before = g.remaining;
    const size = g.size[i];
    expect(g.extract(i, 5)).toBe(5);
    expect(g.load[i]).toBe(full - 5);
    expect(g.remaining).toBe(before - 5);
    expect(g.size[i]).toBeLessThan(size);
    expect(g.state[i]).toBe(FLOAT);
    expect(g.collect(i, 10, 10)).toBe(10);
    expect(g.extract(i, 1e6)).toBe(full - 15);
    expect(g.taken[i]).toBe(1);
    expect(g.remaining).toBe(before - full);
    expect(g.extract(i, 5)).toBe(0);
  });

  it('a part-emptied one killed outright takes only what is left off the count', () => {
    const g = makeField(23);
    const i = g.loadMax.findIndex((l) => l > 50);
    const before = g.remaining;
    g.extract(i, 30);
    g.kill(i);
    expect(g.remaining).toBe(before - g.loadMax[i]);
    expect(g.takeNow(i, 5)).toBe(0);
  });

  it('come back part-emptied after a save and reload', () => {
    const a = makeField(24);
    const ids: number[] = [];
    for (let i = 0; i < a.count && ids.length < 3; i++) if (a.loadMax[i] > 60) ids.push(i);
    a.extract(ids[0], 7);
    a.extract(ids[1], 50);
    a.kill(ids[2]);
    a.takeSome(20_000);
    const save = JSON.parse(JSON.stringify(a.serialize()));
    const b = new DebrisField(new THREE.Scene());
    expect(b.restore(save)).toBe(true);
    expect(b.remaining).toBe(a.remaining);
    for (const i of ids) {
      expect(b.load[i]).toBe(a.load[i]);
      expect(b.taken[i]).toBe(a.taken[i]);
      expect(b.size[i]).toBeCloseTo(a.size[i]);
    }
  });

  it('the cone query can ask for just single pieces or just Stardust Clusters', () => {
    const g = makeField(26);
    const i = g.loadMax.findIndex((l) => l > 0);
    step(g, 0);
    const at = g.getPos(i, new THREE.Vector3());
    const from = at.clone().add(new THREE.Vector3(0, 0, 12));
    const dir = at.clone().sub(from).normalize();
    const all = g.inCone(from, dir, 30, 0.6, 1e6);
    const singles = g.inCone(from, dir, 30, 0.6, 1e6, 'singles');
    const bundles = g.inCone(from, dir, 30, 0.6, 1e6, 'bundles');
    expect(bundles).toContain(i);
    expect(bundles.every((k) => g.isBundle(k))).toBe(true);
    expect(singles.every((k) => !g.isBundle(k))).toBe(true);
    expect(singles.length + bundles.length).toBe(all.length);
    expect(g.inCone(from, dir, 30, 0.6, 3, 'bundles').length).toBeLessThanOrEqual(3);
  });

  it('sphere queries can find just Stardust Clusters (nearest first) or skip them', () => {
    const g = makeField(27);
    const i = g.loadMax.findIndex((l) => l > 0);
    step(g, 0);
    const at = g.getPos(i, new THREE.Vector3());
    const all = g.inSphere(at, 25, 1e7);
    const bundles = g.bundlesInSphere(at, 25, 1e6);
    expect(bundles[0]).toBe(i);
    expect(bundles.length).toBe(all.filter((k) => g.isBundle(k)).length);
    const d = bundles.map((k) => g.getPos(k, new THREE.Vector3()).distanceTo(at));
    for (let k = 1; k < d.length; k++) expect(d[k]).toBeGreaterThanOrEqual(d[k - 1]);
    expect(g.bundlesInSphere(at, 25, 2).length).toBeLessThanOrEqual(2);
    const singles = g.inSphereAny(at, 25, 1e7, true);
    expect(singles.some((k) => g.isBundle(k))).toBe(false);
    expect(singles.length).toBe(all.length - bundles.length);
  });

  it('offline work counts Stardust, not pieces', () => {
    const g = makeField(25);
    const before = g.remaining;
    const got = g.takeSome(100_000);
    expect(got.count).toBeGreaterThan(95_000);
    expect(got.count).toBeLessThan(105_000);
    expect(before - g.remaining).toBe(got.count);
  });
});

describe('rocket targeting', () => {
  const f = makeField(7);
  step(f, 0.016);
  const from = new THREE.Vector3(0, 0, 60);

  it('finds somewhere with scrap left, in range, and skips piles other rockets have', () => {
    const c = f.pickCluster(from, 5000, 0, new Set());
    expect(c).toBeGreaterThanOrEqual(0);
    expect(f.clusterLeft(c)).toBeGreaterThan(0);
    const other = f.pickCluster(from, 5000, 0, new Set([c]));
    expect(other).not.toBe(c);
    expect(f.pickCluster(from, 0.001, 0, new Set())).toBe(-1);
  });

  it('nav 0 picks the nearest pile; better nav weighs size and value against distance', () => {
    const near = f.pickCluster(from, 5000, 0, new Set());
    const p = new THREE.Vector3();
    const dNear = f.clusterPos(near, p).distanceTo(from);
    const dense = f.pickCluster(from, 5000, 1, new Set());
    expect(f.clusterPos(dense, p).distanceTo(from)).toBeGreaterThanOrEqual(dNear);
    const rich = f.pickCluster(from, 5000, 2, new Set());
    expect(f.clusterValue(rich)).toBeGreaterThan(0);
  });

  it('keeps to a beacon\'s area when asked', () => {
    const p = new THREE.Vector3();
    const anywhere = f.pickCluster(from, 5000, 1, new Set());
    const at = f.clusterPos(anywhere, new THREE.Vector3()).clone();
    const c = f.pickCluster(from, 5000, 1, new Set([anywhere]), { at, r: 150 });
    if (c >= 0) expect(f.clusterPos(c, p).distanceTo(at)).toBeLessThanOrEqual(150);
  });

  it('cluster centres sit outside the station\'s shield', () => {
    const p = new THREE.Vector3();
    for (let c = 0; c < 500; c++) if (f.clusterLeft(c) > 0) expect(f.clusterPos(c, p).distanceTo(SHIELD.center)).toBeGreaterThanOrEqual(SHIELD.radius - 1e-6);
  });
});

describe('orbits', () => {
  it('the station moves with the scrap in its ring', () => {
    expect(scrapOrbitSpeed(Math.hypot(PLANET.center.x, PLANET.center.z))).toBeCloseTo(STATION_ORBIT.speed);
  });

  it('seen from the station, inner rings drift slowly forward and outer rings slowly back', () => {
    const rel = (r: number) => r * (scrapOrbitSpeed(r) / r - STATION_ORBIT.omega);
    const [inner, , outer] = RING_BANDS;
    expect(rel(inner[0])).toBeGreaterThan(0);
    expect(rel(inner[0])).toBeLessThan(0.3);
    expect(rel(outer[1])).toBeLessThan(0);
    expect(rel(outer[1])).toBeGreaterThan(-0.3);
  });

  it('magnets creep forward through the scrap around them, not race off', () => {
    for (const r of [300, 450, 600]) {
      const ahead = r * (magnetOmega(r) - (scrapOrbitSpeed(r) / r - STATION_ORBIT.omega));
      expect(ahead).toBeCloseTo(TUNING.magnetSweep);
    }
  });
});

describe('the quiet zone round the station', () => {
  it('has few Stardust Clusters near the station, and plenty further out', () => {
    const f = makeField(21);
    const p = new THREE.Vector3();
    let near = 0;
    let far = 0;
    // Same-size patches: one round the station, one the same distance on from the far side of the zone.
    const farAt = new THREE.Vector3();
    const ang = Math.atan2(-PLANET.center.z, -PLANET.center.x) + Math.PI; // across the planet from the station
    const R = Math.hypot(PLANET.center.x, PLANET.center.z);
    farAt.set(PLANET.center.x + Math.cos(ang) * R, 0, PLANET.center.z + Math.sin(ang) * R);
    for (let i = 0; i < f.count; i++) {
      if (!f.isBundle(i)) continue;
      f.getPos(i, p);
      if (p.distanceTo(SHIELD.center) < QUIET.inner) near++;
      else if (p.distanceTo(farAt) < QUIET.inner) far++;
    }
    expect(far).toBeGreaterThan(500);
    expect(near).toBeLessThan(far * 0.1);
  });
});

describe('wreck sites far out', () => {
  it('make the far side of the planet richer in scrap, with much bigger piles', () => {
    const f = makeField(21);
    const p = new THREE.Vector3();
    const ang = Math.atan2(-PLANET.center.z, -PLANET.center.x) + Math.PI;
    const R = Math.hypot(PLANET.center.x, PLANET.center.z);
    const farAt = new THREE.Vector3(PLANET.center.x + Math.cos(ang) * R, 0, PLANET.center.z + Math.sin(ang) * R);
    const dust = ITEM_IDS.indexOf('dust');
    let nearV = 0;
    let farV = 0;
    const pile = new Map<number, number>();
    for (let i = 0; i < f.count; i++) {
      if (f.type[i] === dust) continue;
      f.getPos(i, p);
      const v = ITEMS[ITEM_IDS[f.type[i]]].value;
      if (p.distanceTo(SHIELD.center) < RICH.inner) nearV += v;
      else if (p.distanceTo(farAt) < RICH.inner) {
        farV += v;
        pile.set(f.cluster[i], (pile.get(f.cluster[i]) ?? 0) + v);
      }
    }
    expect(farV).toBeGreaterThan(nearV * 1.5);
    // The best piles out there are worth a few times an ordinary pile (about 1.5k at best).
    expect(Math.max(...pile.values())).toBeGreaterThan(4000);
  });
});
