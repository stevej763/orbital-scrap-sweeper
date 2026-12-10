import { describe, expect, it } from 'vitest';
import { MAX_ROCKETS, ROCKET_UPGRADES, UPGRADE_BY_ID, computeRocketStats, emitterDirs, emitterPull, upgradeCost, type RocketLevels, type UpgradeId } from '../src/game/economy';

/**
 * A rough model of one self-flying rocket, to check its upgrades pay their way. Not a physics sim:
 * a trip is the flight out and back, the time to fill the hold, a pause for each pile it hops
 * between, and the landing. How fast it fills is the pull of its emitters, capped by how much scrap
 * its beams can reach (more with reach and with more emitters). Values are late-game: refinery and licences about x3.
 */
const MULT = 3; // sale multiplier
const DIST = 250; // metres out to the piles it works
const PILE = 3000; // Stardust in a pile, on average
const HOP_M = 40; // metres between neighbouring piles (plus a second to settle at each)
const LANDING = 8; // seconds landing, selling and taking off again
const DENSE = 400; // pieces a second one emitter can find at the base reach, before pull is the limit

/** The upgrades the model buys (Nav and Compactor depend on the field and the hold's mix, so left out). */
const MODELLED: UpgradeId[] = ['rocketHold', 'rocketPull', 'rocketRange', 'rocketEngine', 'rocketEmitters'];

/** Beams pulling (the budget), and how much of the space round the rocket they sweep (in cones). */
function emitters(level: number) {
  const d = emitterDirs(level);
  // All round sweeps far more than six cones, but most scrap lies flat in the rings.
  return { pull: emitterPull(level), sweep: d === 'sphere' ? 12 : d.length };
}

/** Credits a second from one rocket. */
function income(rl: RocketLevels) {
  const s = computeRocketStats(rl);
  // Each emitter sweeps its own patch, so more emitters find more scrap as well as pulling more.
  const e = emitters(s.emitterLevel);
  const fill = Math.min(s.rate * e.pull, DENSE * e.sweep * (s.range / 16) ** 2);
  const hop = 1 + HOP_M / s.speed;
  const trip = (2 * DIST) / s.speed + s.cap / fill + (s.cap / PILE) * hop + LANDING;
  return (s.cap * MULT) / trip;
}

/** One rocket upgraded from its own income, buying whatever pays back soonest. */
function upgradePath() {
  const rl: RocketLevels = {};
  let t = 0;
  let spent = 0;
  const paybacks: number[] = [];
  const log: string[] = [];
  for (;;) {
    const base = income(rl);
    let best: { id: UpgradeId; cost: number; payback: number } | null = null;
    for (const id of MODELLED) {
      const lv = rl[id] ?? 0;
      if (lv >= UPGRADE_BY_ID[id].maxLevel) continue;
      const cost = upgradeCost(UPGRADE_BY_ID[id], lv);
      const payback = cost / Math.max(1e-9, income({ ...rl, [id]: lv + 1 }) - base);
      if (!best || payback < best.payback) best = { id, cost, payback };
    }
    if (!best) break;
    t += best.cost / base;
    spent += best.cost;
    paybacks.push(best.payback / 60);
    rl[best.id] = (rl[best.id] ?? 0) + 1;
    log.push(`${(t / 3600).toFixed(2)} h  ${best.id} -> ${rl[best.id]}  ${(best.cost / 1e6).toFixed(2)}M  pays back in ${(best.payback / 60).toFixed(0)} min  then ${((income(rl) * 3600) / 1e6).toFixed(2)}M/h, holds ${computeRocketStats(rl).cap}`);
  }
  paybacks.sort((a, b) => a - b);
  return { hours: t / 3600, spent, medianPaybackMin: paybacks[paybacks.length >> 1], worstPaybackMin: paybacks[paybacks.length - 1], log };
}

describe('rocket upgrade path', () => {
  it('the first hull pays back fast, the last takes a few hours', () => {
    const hull = UPGRADE_BY_ID.rocket;
    const first = upgradeCost(hull, 0) / income({}) / 3600;
    const last = upgradeCost(hull, MAX_ROCKETS - 1) / income({}) / 3600;
    console.log(`new rocket: ${((income({}) * 3600) / 1e6).toFixed(2)}M/h, first hull pays back in ${first.toFixed(1)} h, the last in ${last.toFixed(1)} h`);
    expect(first).toBeLessThan(1);
    expect(last).toBeGreaterThan(3);
    expect(last).toBeLessThan(15);
  });

  it('upgrades pay their way, none is wasted, and a full rocket is a few hours\' work', () => {
    const p = upgradePath();
    console.log(p.log.join('\n'));
    console.log(`fully upgraded in ${p.hours.toFixed(1)} h for ${(p.spent / 1e6).toFixed(1)}M`);
    // Most levels pay for themselves within the hour; the last few, when the rocket is near its
    // ceiling, take longer, but every level still adds something.
    expect(p.medianPaybackMin).toBeLessThan(75);
    expect(p.worstPaybackMin).toBeLessThan(16 * 60);
    expect(p.hours).toBeGreaterThan(2);
    expect(p.hours).toBeLessThan(7);
    expect(p.spent).toBeGreaterThan(10e6);
    expect(p.spent).toBeLessThan(30e6);
  });

  it('a fully upgraded rocket carries a late-game load', () => {
    const top = Object.fromEntries(ROCKET_UPGRADES.map((u) => [u.id, u.maxLevel])) as RocketLevels;
    expect(computeRocketStats({}).cap).toBe(10_000);
    expect(computeRocketStats({}).rate).toBe(100);
    expect(computeRocketStats(top).cap).toBeGreaterThan(200_000);
  });
});
