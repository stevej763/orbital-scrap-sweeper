import { describe, expect, it } from 'vitest';
import {
  ITEMS,
  ITEM_IDS,
  TUNING,
  cargoCount,
  UPGRADES,
  UPGRADE_BY_ID,
  canBuy,
  computeStats,
  emptyCargo,
  emptyLevels,
  effectPreview,
  emitterDirs,
  ownedTools,
  isVisible,
  rocketHoldUsed,
  rocketSellValue,
  computeRocketStats,
  fuelToReturn,
  withRocketLevels,
  sellValue,
  upgradeCost,
  type Levels,
  type UpgradeId,
} from '../src/game/economy';

describe('upgrade costs', () => {
  it('grow geometrically from the base cost', () => {
    const qh = UPGRADE_BY_ID.quickHands;
    expect(upgradeCost(qh, 0)).toBe(10);
    expect(upgradeCost(qh, 1)).toBe(Math.floor(10 * 1.4));
    for (let l = 1; l < qh.maxLevel; l++) expect(upgradeCost(qh, l)).toBeGreaterThan(upgradeCost(qh, l - 1));
  });

  it('every upgrade has a sane definition', () => {
    for (const u of UPGRADES) {
      expect(u.baseCost).toBeGreaterThan(0);
      expect(u.maxLevel).toBeGreaterThan(0);
      if (u.requires) expect(UPGRADE_BY_ID[u.requires]).toBeDefined();
    }
  });
});

describe('tool progression', () => {
  it('starts with the bare hand: one-at-a-time, short reach', () => {
    const s = computeStats(emptyLevels());
    expect(s.tool).toBe('hand');
    expect(s.reach).toBe(TUNING.baseReach);
    expect(s.scoopRadius).toBe(0);
    expect(s.magnetRadius).toBe(0);
    expect(s.rockets).toBe(0);
  });

  it('each tool, even unupgraded, beats the one before it fully upgraded', () => {
    const maxed = (lv: Levels, ids: UpgradeId[]) => ({ ...lv, ...Object.fromEntries(ids.map((id) => [id, UPGRADE_BY_ID[id].maxLevel])) });
    const hand = computeStats(maxed(emptyLevels(), ['quickHands', 'longArm']));
    const claw = computeStats({ ...emptyLevels(), claw: 1 });
    expect(claw.tool).toBe('claw');
    expect(claw.reach).toBeGreaterThan(hand.reach);
    expect(claw.grabCooldown).toBeLessThan(hand.grabCooldown);
    const clawMax = computeStats(maxed({ ...emptyLevels(), claw: 1 }, ['clawSpeed', 'clawReach']));
    const scoop = computeStats({ ...emptyLevels(), claw: 1, scoop: 1 });
    expect(scoop.reach).toBeGreaterThanOrEqual(clawMax.reach);
    expect(scoop.scoopRadius).toBeGreaterThan(0);
  });

  it('each tool takes more from a Stardust Cluster, and Grip raises it up to the next tool', () => {
    const l = emptyLevels();
    expect(computeStats(l).bundleTake).toBe(1);
    const handMax = computeStats({ ...l, handGrip: UPGRADE_BY_ID.handGrip.maxLevel });
    const claw = computeStats({ ...l, claw: 1 });
    expect(claw.bundleTake).toBe(5);
    expect(handMax.bundleTake).toBeGreaterThan(1);
    expect(handMax.bundleTake).toBeLessThan(claw.bundleTake);
    const clawMax = computeStats({ ...l, claw: 1, clawGrip: UPGRADE_BY_ID.clawGrip.maxLevel });
    const scoop = computeStats({ ...l, claw: 1, scoop: 1 });
    expect(scoop.bundleTake).toBe(15);
    expect(clawMax.bundleTake).toBeLessThanOrEqual(scoop.bundleTake);
    const scoopMax = computeStats({ ...l, claw: 1, scoop: 1, scoopGrip: UPGRADE_BY_ID.scoopGrip.maxLevel });
    expect(scoopMax.bundleTake).toBeGreaterThan(scoop.bundleTake);
    // Grip only helps its own tool.
    expect(computeStats({ ...l, claw: 1, handGrip: 3 }).bundleTake).toBe(5);
    expect(effectPreview('clawGrip', { ...l, claw: 1 })).toEqual({ label: 'Takes', cur: '5 a grab', next: '7 a grab' });
  });

  it('Cluster Siphon is a separate unlock for orbital magnets to drain Stardust Clusters', () => {
    const def = UPGRADE_BY_ID.orbSiphon;
    expect(def.requires).toBe('orbMagnet');
    expect(def.section).toBe('fleet');
    const l = { ...emptyLevels(), orbMagnet: 1 };
    expect(computeStats(l).orbSiphon).toBe(0);
    expect(computeStats({ ...l, orbSiphon: 3 }).orbSiphon).toBe(3);
    expect(effectPreview('orbSiphon', l)).toEqual({ label: 'Drains', cur: 'No clusters', next: '1 cluster at once' });
  });

  it('Beam Split lets the beam drain more Stardust Clusters at once, and only the beam', () => {
    const def = UPGRADE_BY_ID.beamSplit;
    expect(def.requires).toBe('beam');
    expect(def.tool).toBe('beam');
    const beam = { ...emptyLevels(), claw: 1, scoop: 1, beam: 1 };
    expect(computeStats(beam).beamSplit).toBe(1);
    expect(computeStats({ ...beam, beamSplit: def.maxLevel }).beamSplit).toBe(1 + def.maxLevel);
    expect(effectPreview('beamSplit', beam)).toEqual({ label: 'Drains', cur: '1 cluster at once', next: '2 clusters at once' });
  });

  it('upgrades only help their own tool', () => {
    const claw = { ...emptyLevels(), claw: 1 };
    expect(computeStats({ ...claw, quickHands: 10, longArm: 10 })).toEqual(computeStats(claw));
    // Each tool's Auto upgrade only works for that tool.
    expect(computeStats(claw).holdGrab).toBe(false);
    expect(computeStats({ ...claw, handAuto: 1 }).holdGrab).toBe(false);
    expect(computeStats({ ...claw, clawAuto: 1 }).holdGrab).toBe(true);
    expect(computeStats({ ...emptyLevels(), handAuto: 1 }).holdGrab).toBe(true);
    expect(computeStats({ ...claw, scoop: 1, clawAuto: 1 }).holdGrab).toBe(false);
    expect(computeStats({ ...claw, scoop: 1, scoopAuto: 1 }).holdGrab).toBe(true);
    expect(computeStats({ ...claw, clawSpeed: 3 }).grabCooldown).toBeLessThan(computeStats(claw).grabCooldown);
    expect(computeStats({ ...claw, clawReach: 3 }).reach).toBeGreaterThan(computeStats(claw).reach);
    const scoop = { ...claw, scoop: 1 };
    expect(computeStats({ ...scoop, clawSpeed: 10, clawReach: 10 })).toEqual(computeStats(scoop));
    expect(computeStats({ ...scoop, scoopWidth: 4 }).scoopRadius).toBeGreaterThan(computeStats(scoop).scoopRadius);
  });

  it('owned tools keep their upgrades on sale, since any owned tool can be picked at the dock', () => {
    const lv = emptyLevels();
    expect(isVisible(UPGRADE_BY_ID.quickHands, lv)).toBe(true);
    expect(isVisible(UPGRADE_BY_ID.clawSpeed, lv)).toBe(true); // a goal: "Needs Grabber Claw"
    lv.claw = 1;
    expect(isVisible(UPGRADE_BY_ID.quickHands, lv)).toBe(true);
    expect(isVisible(UPGRADE_BY_ID.clawSpeed, lv)).toBe(true);
    lv.scoop = 1;
    expect(isVisible(UPGRADE_BY_ID.clawReach, lv)).toBe(true);
    expect(isVisible(UPGRADE_BY_ID.scoopWidth, lv)).toBe(true);
    expect(isVisible(UPGRADE_BY_ID.cargo, lv)).toBe(true); // shared upgrades stay
  });

  it('the tool picked at the dock is used if owned, otherwise the best one', () => {
    const lv = { ...emptyLevels(), claw: 1, scoop: 1, quickHands: 3 };
    expect(computeStats(lv).tool).toBe('scoop');
    expect(computeStats(lv, undefined, 'hand').tool).toBe('hand');
    expect(computeStats(lv, undefined, 'hand').grabCooldown).toBe(computeStats({ ...emptyLevels(), quickHands: 3 }).grabCooldown);
    expect(computeStats(lv, undefined, 'beam').tool).toBe('scoop'); // not owned
    expect(ownedTools(lv)).toEqual(['hand', 'claw', 'scoop']);
  });

  it('a tool\'s upgrade previews that tool, not the one in use', () => {
    const lv = { ...emptyLevels(), claw: 1 };
    expect(effectPreview('longArm', lv)).toEqual({ label: 'Reach', cur: '2.5 m', next: '2.8 m' });
  });

  it('every parts counter upgrade has a tab, rocket bay ones do not', () => {
    for (const u of UPGRADES) expect(!!u.section).toBe(!u.bay);
  });

  it('each new tool costs far more than the last', () => {
    expect(UPGRADE_BY_ID.scoop.baseCost).toBeGreaterThanOrEqual(UPGRADE_BY_ID.claw.baseCost * 8);
    expect(UPGRADE_BY_ID.beam.baseCost).toBeGreaterThanOrEqual(UPGRADE_BY_ID.scoop.baseCost * 8);
  });

  it('tools must be bought in order: claw → scoop → beam', () => {
    const lv = emptyLevels();
    const rich = 1e12;
    expect(canBuy(UPGRADE_BY_ID.claw, lv, rich)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.scoop, lv, rich)).toBe(false);
    expect(canBuy(UPGRADE_BY_ID.beam, lv, rich)).toBe(false);
    lv.claw = 1;
    expect(canBuy(UPGRADE_BY_ID.claw, lv, rich)).toBe(false); // owned (max level 1)
    expect(canBuy(UPGRADE_BY_ID.scoop, lv, rich)).toBe(true);
    lv.scoop = 1;
    expect(canBuy(UPGRADE_BY_ID.beam, lv, rich)).toBe(true);
    lv.beam = 1;
    expect(computeStats(lv).tool).toBe('beam');
  });

  it('shop shows locked items one step ahead only', () => {
    const lv = emptyLevels();
    expect(isVisible(UPGRADE_BY_ID.scoop, lv)).toBe(true); // requires claw (buyable now)
    expect(isVisible(UPGRADE_BY_ID.beam, lv)).toBe(false); // two steps away
    expect(isVisible(UPGRADE_BY_ID.beamRange, lv)).toBe(false);
  });

  it('cannot afford without credits', () => {
    expect(canBuy(UPGRADE_BY_ID.quickHands, emptyLevels(), 9)).toBe(false);
    expect(canBuy(UPGRADE_BY_ID.quickHands, emptyLevels(), 10)).toBe(true);
  });
});

describe('selling', () => {
  it('sums item values and applies the refinery multiplier', () => {
    const cargo = { ...emptyCargo(), dust: 10, bolt: 2, shard: 1, core: 1 };
    expect(sellValue(cargo, 1)).toBe(10 + 10 + 25 + 500);
    expect(sellValue(cargo, 1.5)).toBe(Math.floor(545 * 1.5));
    expect(computeStats({ ...emptyLevels(), refinery: 2 }).valueMult).toBe(1.5);
  });
});

describe('items', () => {
  it('are listed in value order', () => {
    const values = ITEM_IDS.map((id) => ITEMS[id].value);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('use the brief tier colours, never stepping back down a tier', () => {
    const tiers = [0xe4eaea, 0xff8a3c, 0xffd23a, 0xff3f7f];
    const t = ITEM_IDS.map((id) => tiers.indexOf(ITEMS[id].color));
    expect(t).not.toContain(-1);
    for (let k = 1; k < t.length; k++) expect(t[k]).toBeGreaterThanOrEqual(t[k - 1]);
  });

  it('cargo helpers cover every item', () => {
    const cargo = emptyCargo();
    for (const id of ITEM_IDS) cargo[id] = 1;
    expect(cargoCount(cargo)).toBe(ITEM_IDS.length);
  });
});

describe('orbital magnets', () => {
  it('are unlocked by the tractor beam and come with a radius upgrade', () => {
    const lv = { ...emptyLevels(), beam: 1 };
    expect(isVisible(UPGRADE_BY_ID.orbMagnet, emptyLevels())).toBe(false);
    expect(canBuy(UPGRADE_BY_ID.orbMagnet, lv, 1e9)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.orbRadius, lv, 1e9)).toBe(false);
    expect(canBuy(UPGRADE_BY_ID.orbRadius, { ...lv, orbMagnet: 1 }, 1e9)).toBe(true);
  });

  it('radius grows with its upgrade', () => {
    const a = computeStats({ ...emptyLevels(), orbMagnet: 2 });
    const b = computeStats({ ...emptyLevels(), orbMagnet: 2, orbRadius: 3 });
    expect(a.orbMagnets).toBe(2);
    expect(b.orbRadius).toBeGreaterThan(a.orbRadius);
  });

  it('pull rate grows with Magnet Pull', () => {
    const a = computeStats({ ...emptyLevels(), orbMagnet: 1 });
    const b = computeStats({ ...emptyLevels(), orbMagnet: 1, orbPull: 5 });
    expect(a.orbRate).toBe(TUNING.magnetRate);
    expect(b.orbRate).toBeGreaterThan(a.orbRate * 4);
  });
});

describe('salvage rocket', () => {
  const withRocket = () => ({ ...emptyLevels(), claw: 1, scoop: 1, landingPad: 1, rocket: 1 });

  it('needs the landing pad, which needs the scoop glove; its upgrades need the rocket', () => {
    const lv = { ...emptyLevels(), claw: 1 };
    expect(isVisible(UPGRADE_BY_ID.landingPad, lv)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.landingPad, lv, 1e12)).toBe(false);
    lv.scoop = 1;
    expect(UPGRADE_BY_ID.landingPad.kind).toBe('station');
    expect(canBuy(UPGRADE_BY_ID.landingPad, lv, 1e12)).toBe(true);
    // The rocket shows as a goal once the pad is buyable, but can't be bought until it is built.
    expect(isVisible(UPGRADE_BY_ID.rocket, lv)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.rocket, lv, 1e12)).toBe(false);
    lv.landingPad = 1;
    expect(computeStats(lv).landingPad).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.rocket, lv, 1e12)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.rocketEmitters, lv, 1e12)).toBe(false);
    expect(isVisible(UPGRADE_BY_ID.rocketEmitters, lv)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.rocketEmitters, withRocket(), 1e12)).toBe(true);
  });

  it('the pad is cheap next to the beam, and each rocket hull costs more than the last', () => {
    expect(UPGRADE_BY_ID.landingPad.baseCost).toBe(120_000);
    expect(UPGRADE_BY_ID.landingPad.baseCost).toBeLessThan(UPGRADE_BY_ID.beam.baseCost);
    const hull = UPGRADE_BY_ID.rocket;
    expect(upgradeCost(hull, 0)).toBe(250_000);
    for (let k = 1; k < hull.maxLevel; k++) expect(upgradeCost(hull, k)).toBeGreaterThan(upgradeCost(hull, k - 1));
  });

  it('each rocket\'s stats come from its own levels and grow with them', () => {
    const base = computeRocketStats({});
    expect(computeStats(withRocket()).rockets).toBe(1);
    expect(base.cap).toBeGreaterThan(computeStats(withRocket()).cargoCap);
    const up = computeRocketStats({ rocketRange: 3, rocketPull: 3, rocketHold: 3, rocketEngine: 3, rocketFuel: 3, rocketNav: 2 });
    expect(up.range).toBeGreaterThan(base.range);
    expect(up.rate).toBeGreaterThan(base.rate);
    expect(up.cap).toBeGreaterThan(base.cap);
    expect(up.speed).toBeGreaterThan(base.speed);
    expect(up.fuelCap).toBeGreaterThan(base.fuelCap);
    expect(up.navLevel).toBe(2);
    // Global levels never feed a rocket's numbers.
    expect(computeRocketStats({}).cap).toBe(base.cap);
  });

  it('per-rocket upgrades are bought against that rocket\'s own levels', () => {
    const lv = withRocket();
    const hold = UPGRADE_BY_ID.rocketHold;
    const maxed = withRocketLevels(lv, { rocketHold: hold.maxLevel });
    expect(canBuy(hold, maxed, 1e15)).toBe(false);
    expect(canBuy(hold, withRocketLevels(lv, {}), 1e15)).toBe(true);
    // Effect previews read the rocket's levels too.
    expect(effectPreview('rocketHold', withRocketLevels(lv, { rocketHold: 2 })).cur).toBe(String(computeRocketStats({ rocketHold: 2 }).cap));
  });

  it('the autopilot keeps back enough fuel to get home, with room to spare', () => {
    expect(fuelToReturn(0, 14)).toBeGreaterThan(0);
    expect(fuelToReturn(140, 14)).toBeGreaterThan(10);
    expect(fuelToReturn(280, 14)).toBeGreaterThan(fuelToReturn(140, 14));
    expect(fuelToReturn(140, 28)).toBeLessThan(fuelToReturn(140, 14));
  });

  it('builds a fleet of up to eight rockets', () => {
    const r = UPGRADE_BY_ID.rocket;
    expect(r.kind).toBe('levelled');
    expect(r.maxLevel).toBe(8);
  });

  it('beam emitters add directions: nose, sides, rear, top and bottom, then all round', () => {
    expect(emitterDirs(0)).toEqual([[0, 0, -1]]);
    expect((emitterDirs(1) as unknown[]).length).toBe(3);
    expect((emitterDirs(2) as unknown[]).length).toBe(4);
    expect((emitterDirs(3) as unknown[]).length).toBe(6);
    expect(emitterDirs(4)).toBe('sphere');
    expect(UPGRADE_BY_ID.rocketEmitters.maxLevel).toBe(4);
  });

  it('the compactor makes dust and nuts take less room, and nothing else', () => {
    const c = { ...emptyCargo(), dust: 100, nut: 50, bolt: 10 };
    expect(rocketHoldUsed(c, 0)).toBe(160);
    expect(rocketHoldUsed(c, 1)).toBeCloseTo(75 + 10);
    expect(rocketHoldUsed({ ...emptyCargo(), bolt: 10 }, 5)).toBe(10);
  });

  it('the compactor bonus applies to dust and nuts only', () => {
    const dust = { ...emptyCargo(), dust: 100, nut: 50 };
    expect(rocketSellValue(dust, 0, 0, 1)).toBe(sellValue(dust, 1));
    expect(rocketSellValue(dust, 0, 2, 1)).toBeCloseTo(sellValue(dust, 1) * 1.4);
    const bolts = { ...emptyCargo(), bolt: 10 };
    expect(rocketSellValue(bolts, 0, 5, 1)).toBe(sellValue(bolts, 1));
    expect(rocketSellValue(bolts, 20, 0, 2)).toBe((50 + 20) * 2);
  });
});

describe('teleports', () => {
  it('go on sale once the teleporter pad is built, up to the carry limit', async () => {
    const { CONSUMABLES, canBuyConsumable, emptyConsumables } = await import('../src/game/economy');
    const tp = CONSUMABLES.teleport;
    const none = emptyConsumables();
    expect(canBuyConsumable(tp, emptyLevels(), none, 1e9)).toBe(false);
    const built = { ...emptyLevels(), teleporter: 1 };
    expect(canBuyConsumable(tp, built, none, 1e9)).toBe(true);
    expect(canBuyConsumable(tp, built, none, tp.cost - 1)).toBe(false);
    expect(canBuyConsumable(tp, built, { ...none, teleport: tp.max }, 1e9)).toBe(false);
  });
});

describe('rocket bay', () => {
  it('sells the rockets themselves and exactly their per-rocket upgrades, all needing a rocket', () => {
    const bay = UPGRADES.filter((u) => u.bay).map((u) => u.id);
    expect(bay.sort()).toEqual(['compactor', 'rocket', 'rocketEmitters', 'rocketEngine', 'rocketFuel', 'rocketHold', 'rocketNav', 'rocketPull', 'rocketRange']);
    for (const id of bay) if (id !== 'rocket') {
      expect(UPGRADE_BY_ID[id].requires).toBe('rocket');
      expect(UPGRADE_BY_ID[id].perRocket).toBe(true);
    }
    // The old drones' ids are gone for good (the new Sweeper Drones use other ids, so old levels aren't revived).
    expect(UPGRADES.some((u) => (u.id as string) === 'drone' || (u.id as string) === 'droneBay')).toBe(false);
    // The rocket is bought at the landing pad, so the pad comes first.
    expect(UPGRADE_BY_ID.rocket.requires).toBe('landingPad');
  });
});

describe('suit magnet', () => {
  it('needs no tool: it is on sale from the start and pulls with any tool', () => {
    const lv = emptyLevels();
    expect(isVisible(UPGRADE_BY_ID.magnet, lv)).toBe(true);
    expect(canBuy(UPGRADE_BY_ID.magnet, lv, UPGRADE_BY_ID.magnet.baseCost)).toBe(true);
    expect(computeStats({ ...lv, magnet: 1 }).magnetRadius).toBeGreaterThan(0);
  });
});

describe('save migration', () => {
  it('turns the old single rocket into the first of the fleet, with its upgrades, and drops the drones', async () => {
    const { migrateRockets } = await import('../src/game/save');
    const { newState } = await import('../src/game/state');
    const state = newState();
    Object.assign(state.levels, { landingPad: 1, rocket: 1, rocketHold: 4, rocketEngine: 2, compactor: 1 });
    const data = {
      levels: { drone: 5, droneBay: 2 },
      rocket: { pos: [1, 2, 3], quat: [0, 0, 0, 1], cargo: { dust: 7 }, cargoGold: 0, boarded: false, landed: true },
    };
    migrateRockets(state, data);
    expect(state.rockets.length).toBe(1);
    const r = state.rockets[0];
    expect(r.levels.rocketHold).toBe(4);
    expect(r.levels.rocketEngine).toBe(2);
    expect(r.levels.compactor).toBe(1);
    expect(r.cargo.dust).toBe(7);
    expect(r.mode).toBe('docked');
    expect(r.beacon).toBe(null);
    expect(state.levels.rocketHold).toBe(0);
    expect(state.levels.compactor).toBe(0);
    expect((state.levels as Record<string, number>).drone).toBeUndefined();
  });

  it('keeps each rocket\'s own levels in a fleet save, and drops beacons that are gone', async () => {
    const { migrateRockets } = await import('../src/game/save');
    const { newState } = await import('../src/game/state');
    const state = newState();
    state.levels.rocket = 2;
    const rk = (lv: object, beacon: number | null) => ({ pos: [0, 0, 0], quat: [0, 0, 0, 1], cargo: {}, cargoGold: 0, boarded: false, landed: false, levels: lv, fuel: 40, mode: 'collecting', beacon, haul: 9 });
    migrateRockets(state, { rockets: [rk({ rocketFuel: 3 }, 0), rk({ rocketNav: 1 }, null)] });
    expect(state.rockets.map((r) => r.levels.rocketFuel)).toEqual([3, 0]);
    expect(state.rockets[1].levels.rocketNav).toBe(1);
    expect(state.rockets[0].beacon).toBe(null);
    expect(state.rockets[0].fuel).toBe(40);
    expect(state.rockets[0].haul).toBe(9);
  });
});
