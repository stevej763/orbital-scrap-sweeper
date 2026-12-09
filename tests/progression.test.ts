import { describe, expect, it } from 'vitest';
import { UPGRADE_BY_ID, computeStats, emptyLevels, isMaxed, isUnlocked, upgradeCost, type Levels, type UpgradeId } from '../src/game/economy';

/**
 * A rough model of an early-game player, to check the pace of the tool ladder. Not a physics sim:
 * grabs take the cooldown plus some time to line up the next piece (less with more reach), each
 * full hold costs a trip to the dock, and the player buys the cheapest useful thing as soon as they can.
 */
const SEARCH = 1.5; // seconds x metres: lining up the next piece takes SEARCH / reach seconds
const TRIP_M = 60; // metres to the dock and back for each load
const DOCK_S = 6; // time at the counter
const VALUE = 2.5; // credits a piece, near the station (mixed clusters)
const PIECES_NEAR = 0.6; // average pieces caught per scoop per cubic metre (edges of clusters are thin)
const BUNDLE_AIM = 0.3; // share of aimed grabs that land on a Stardust Cluster (they are big, so players go for them)
const BUNDLE_AROUND = 0.03; // share of the pieces round a scoop that are Stardust Clusters: the scoop leaves those alone

/** Stardust and scrap a second (a Stardust Cluster gives bundleTake a grab; the beam's rate already counts Stardust). */
function piecesPerSecond(l: Levels) {
  const s = computeStats(l);
  if (s.tool === 'beam') return s.beamRate * 0.7;
  const aimed = 1 - BUNDLE_AIM + BUNDLE_AIM * s.bundleTake;
  const around = s.scoopRadius > 0 ? Math.min(200, PIECES_NEAR * (4 / 3) * Math.PI * s.scoopRadius ** 3) : 0;
  const perGrab = aimed + around * (1 - BUNDLE_AROUND);
  return perGrab / (s.grabCooldown + SEARCH / s.reach);
}

function creditsPerSecond(l: Levels) {
  const s = computeStats(l);
  const grab = piecesPerSecond(l);
  const loadTime = s.cargoCap / grab + TRIP_M / s.maxSpeed + DOCK_S;
  return (s.cargoCap / loadTime) * VALUE * s.valueMult;
}

const SHOPPING: UpgradeId[] = ['quickHands', 'longArm', 'handGrip', 'clawSpeed', 'clawReach', 'clawGrip', 'scoopWidth', 'scoopSpeed', 'scoopGrip', 'cargo', 'thrusters', 'refinery', 'claw', 'scoop', 'beam'];

/** Minutes from a fresh start until each tool is bought. */
export function toolTimes() {
  const l = emptyLevels();
  let t = 0;
  let credits = 0;
  const at: Partial<Record<UpgradeId, number>> = {};
  while (!l.beam && t < 20 * 3600) {
    const tool = computeStats(l).tool;
    const options = SHOPPING.map((id) => UPGRADE_BY_ID[id]).filter(
      (u) => isUnlocked(u, l) && !isMaxed(u, l) && (!u.tool || u.tool === tool),
    );
    const next = options.reduce((a, b) => (upgradeCost(b, l[b.id]) < upgradeCost(a, l[a.id]) ? b : a));
    const cost = upgradeCost(next, l[next.id]);
    if (credits < cost) {
      const need = (cost - credits) / creditsPerSecond(l);
      t += need;
      credits = cost;
    }
    credits -= cost;
    l[next.id]++;
    if (next.kind === 'tool') at[next.id] = t / 60;
  }
  return at;
}

describe('pace of the tool ladder', () => {
  it('keeps each tool in play for a good while', () => {
    const at = toolTimes();
    console.log('tools bought at (min):', at);
    expect(at.claw).toBeGreaterThan(15);
    expect(at.claw).toBeLessThan(35);
    expect(at.scoop! - at.claw!).toBeGreaterThan(30);
    expect(at.scoop! - at.claw!).toBeLessThan(70);
    expect(at.beam).toBeGreaterThan(100);
    expect(at.beam).toBeLessThan(180);
  });
});
