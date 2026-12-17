// Pure game-economy definitions and formulas. No three.js / DOM in here so it can be unit-tested.

export type ItemId = 'dust' | 'nut' | 'bolt' | 'can' | 'gear' | 'shard' | 'tank' | 'dish' | 'core';
/** In value order (the receipt lists items in this order). */
export const ITEM_IDS: ItemId[] = ['dust', 'nut', 'bolt', 'can', 'gear', 'shard', 'tank', 'dish', 'core'];

export interface ItemDef {
  id: ItemId;
  name: string;
  value: number;
  /** Base colour (HUD + particles). */
  color: number;
  /** Visual radius in metres. */
  size: number;
  /** How many of these the field holds, counting every Stardust inside a Stardust Cluster. */
  target: number;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  // Colour = value tier: white, orange, yellow, then pink for the jackpot tier.
  dust: { id: 'dust', name: 'Stardust', value: 1, color: 0xe4eaea, size: 0.09, target: 13_600_000 },
  nut: { id: 'nut', name: 'Nut', value: 2, color: 0xe4eaea, size: 0.14, target: 150_000 },
  bolt: { id: 'bolt', name: 'Bolt', value: 5, color: 0xff8a3c, size: 0.16, target: 80_000 },
  can: { id: 'can', name: 'Can', value: 8, color: 0xff8a3c, size: 0.17, target: 30_000 },
  gear: { id: 'gear', name: 'Gear', value: 12, color: 0xff8a3c, size: 0.2, target: 18_000 },
  shard: { id: 'shard', name: 'Hull Shard', value: 25, color: 0xffd23a, size: 0.34, target: 8_000 },
  tank: { id: 'tank', name: 'Fuel Tank', value: 50, color: 0xffd23a, size: 0.3, target: 3_000 },
  dish: { id: 'dish', name: 'Dish', value: 150, color: 0xff3f7f, size: 0.36, target: 600 },
  core: { id: 'core', name: 'Satellite Core', value: 500, color: 0xff3f7f, size: 0.45, target: 200 },
};

export type UpgradeId =
  | 'quickHands'
  | 'handAuto'
  | 'clawAuto'
  | 'scoopAuto'
  | 'longArm'
  | 'handGrip'
  | 'clawGrip'
  | 'scoopGrip'
  | 'cargo'
  | 'thrusters'
  | 'refinery'
  | 'claw'
  | 'clawSpeed'
  | 'clawReach'
  | 'scoop'
  | 'scoopWidth'
  | 'scoopSpeed'
  | 'beam'
  | 'beamRange'
  | 'beamWidth'
  | 'beamPull'
  | 'beamSplit'
  | 'magnet'
  | 'orbMagnet'
  | 'orbRadius'
  | 'orbPull'
  | 'orbSiphon'
  | 'landingPad'
  | 'rocket'
  | 'rocketEmitters'
  | 'rocketRange'
  | 'rocketPull'
  | 'rocketHold'
  | 'rocketEngine'
  | 'compactor'
  | 'rocketFuel'
  | 'rocketNav'
  | 'fleetBeacon'
  | 'drones'
  | 'droneSpeed'
  | 'droneGrab'
  | 'droneHold'
  | 'droneMagnet'
  | 'droneDepot'
  | 'teleporter';

/** Most rockets in the fleet (one berth each on the landing pad). */
export const MAX_ROCKETS = 8;
/** Most Sweeper Drones in the swarm. */
export const MAX_DRONES = 100;
/** Most Drone Depots round the ring (besides the station's own drop-off). */
export const MAX_DEPOTS = 5;

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  /** tool: a new tool. station: a one-off addition to the station. levelled: bought again and again. */
  kind: 'tool' | 'station' | 'levelled';
  baseCost: number;
  growth: number;
  maxLevel: number;
  requires?: UpgradeId;
  /** Only works with this tool: hidden once a better tool is owned. */
  tool?: ToolId;
  /** Sold in the rocket bay (at the landing pad), not at the parts counter. */
  bay?: boolean;
  /** Bought for one rocket at a time: its level lives in that rocket's own levels (RocketSave.levels). */
  perRocket?: boolean;
  /** Which tab of the parts counter it is sold under (rocket bay upgrades have none; 'tools' is listed in the tools panel, left of the counter). */
  section?: ShopSection;
}

/** The parts counter's tabs, in order. */
export type ShopSection = 'tools' | 'suit' | 'fleet' | 'station';
export const SHOP_SECTIONS: ShopSection[] = ['tools', 'suit', 'fleet', 'station'];
export const SECTION_NAMES: Record<ShopSection, string> = {
  tools: 'Tools',
  suit: 'Suit',
  fleet: 'Drones and fleet',
  station: 'Station',
};

/** Display order in the shop. */
export const UPGRADES: UpgradeDef[] = [
  // Each tool has its own upgrades, which stop mattering (and leave the shop) once a better tool is owned.
  { id: 'quickHands', name: 'Quick Hands', desc: 'Shorter wait between grabs by hand.', kind: 'levelled', baseCost: 10, growth: 1.4, maxLevel: 10, tool: 'hand', section: 'tools' },
  { id: 'handAuto', name: 'Auto Grab', desc: 'Hold the grab button to keep grabbing by hand, instead of clicking each time.', kind: 'levelled', baseCost: 150, growth: 1, maxLevel: 1, tool: 'hand', section: 'tools' },
  { id: 'longArm', name: 'Long Arm', desc: 'Reach scrap from further away by hand.', kind: 'levelled', baseCost: 15, growth: 1.45, maxLevel: 10, tool: 'hand', section: 'tools' },
  { id: 'handGrip', name: 'Firm Grip', desc: 'Take more from a Stardust Cluster with each grab.', kind: 'levelled', baseCost: 40, growth: 2.2, maxLevel: 3, tool: 'hand', section: 'tools' },
  { id: 'cargo', name: 'Cargo Hold', desc: 'Carry more before returning to the dock.', kind: 'levelled', baseCost: 30, growth: 1.5, maxLevel: 40, section: 'suit' },
  { id: 'thrusters', name: 'Thrusters', desc: 'Fly faster.', kind: 'levelled', baseCost: 60, growth: 1.6, maxLevel: 15, section: 'suit' },
  { id: 'refinery', name: 'Refinery', desc: 'Every sale is worth more.', kind: 'levelled', baseCost: 300, growth: 1.75, maxLevel: 25, section: 'station' },
  { id: 'claw', name: 'Grabber Claw', desc: 'TOOL: grabs faster and reaches further than a hand. Comes with its own upgrades.', kind: 'tool', baseCost: 1200, growth: 1, maxLevel: 1, section: 'tools' },
  { id: 'clawSpeed', name: 'Claw Speed', desc: 'Shorter wait between claw grabs.', kind: 'levelled', baseCost: 120, growth: 1.4, maxLevel: 10, requires: 'claw', tool: 'claw', section: 'tools' },
  { id: 'clawReach', name: 'Claw Reach', desc: 'The claw reaches further.', kind: 'levelled', baseCost: 150, growth: 1.4, maxLevel: 10, requires: 'claw', tool: 'claw', section: 'tools' },
  { id: 'clawAuto', name: 'Auto Claw', desc: 'Hold the grab button to keep grabbing with the claw.', kind: 'levelled', baseCost: 1200, growth: 1, maxLevel: 1, requires: 'claw', tool: 'claw', section: 'tools' },
  { id: 'clawGrip', name: 'Claw Grip', desc: 'Take more from a Stardust Cluster with each grab.', kind: 'levelled', baseCost: 300, growth: 1.6, maxLevel: 5, requires: 'claw', tool: 'claw', section: 'tools' },
  { id: 'scoop', name: 'Scoop Glove', desc: 'TOOL: each grab also scoops up the scrap around it.', kind: 'tool', baseCost: 45_000, growth: 1, maxLevel: 1, requires: 'claw', section: 'tools' },
  { id: 'scoopWidth', name: 'Scoop Width', desc: 'Each scoop takes scrap from further around.', kind: 'levelled', baseCost: 900, growth: 1.4, maxLevel: 10, requires: 'scoop', tool: 'scoop', section: 'tools' },
  { id: 'scoopSpeed', name: 'Scoop Speed', desc: 'Shorter wait between scoops.', kind: 'levelled', baseCost: 800, growth: 1.4, maxLevel: 10, requires: 'scoop', tool: 'scoop', section: 'tools' },
  { id: 'scoopAuto', name: 'Auto Scoop', desc: 'Hold the grab button to keep scooping.', kind: 'levelled', baseCost: 6000, growth: 1, maxLevel: 1, requires: 'scoop', tool: 'scoop', section: 'tools' },
  { id: 'scoopGrip', name: 'Scoop Grip', desc: 'Take more from a Stardust Cluster with each scoop.', kind: 'levelled', baseCost: 1500, growth: 1.45, maxLevel: 8, requires: 'scoop', tool: 'scoop', section: 'tools' },
  // Rockets come in after the scoop: slow and small next to the orbital magnets, which sell where they pull.
  { id: 'landingPad', name: 'Landing Pad', desc: 'STATION: build a landing pad behind the station, with your first Salvage Rocket on it.', kind: 'station', baseCost: 120_000, growth: 1, maxLevel: 1, requires: 'scoop', section: 'station' },
  { id: 'beam', name: 'Tractor Beam', desc: 'TOOL: hold to pull in everything inside a cone.', kind: 'tool', baseCost: 1_200_000, growth: 1, maxLevel: 1, requires: 'scoop', section: 'tools' },
  { id: 'beamRange', name: 'Beam Range', desc: 'Longer tractor beam.', kind: 'levelled', baseCost: 9_000, growth: 1.5, maxLevel: 15, requires: 'beam', tool: 'beam', section: 'tools' },
  { id: 'beamWidth', name: 'Beam Width', desc: 'Wider tractor beam cone.', kind: 'levelled', baseCost: 12_000, growth: 1.55, maxLevel: 15, requires: 'beam', tool: 'beam', section: 'tools' },
  { id: 'beamPull', name: 'Beam Pull', desc: 'Beam captures more debris per second.', kind: 'levelled', baseCost: 11_000, growth: 1.5, maxLevel: 20, requires: 'beam', tool: 'beam', section: 'tools' },
  { id: 'beamSplit', name: 'Beam Split', desc: 'The beam drains one more Stardust Cluster at once, each at full pull.', kind: 'levelled', baseCost: 250_000, growth: 2.2, maxLevel: 4, requires: 'beam', tool: 'beam', section: 'tools' },
  { id: 'magnet', name: 'Suit Magnet', desc: 'A magnet on your suit pulls in scrap around you.', kind: 'levelled', baseCost: 50_000, growth: 1.6, maxLevel: 15, section: 'suit' },
  // Sweeper Drones: cheap to buy in numbers from the claw on, small and slow at first. They hunt the
  // small leftover piles everything else skips and carry them home; their (shared) upgrades are dear.
  { id: 'drones', name: 'Sweeper Drone', desc: 'A little drone that hunts down stray scrap and small leftover piles, and carries them home to the drone drop-off to sell.', kind: 'levelled', baseCost: 2000, growth: 1.06, maxLevel: MAX_DRONES, requires: 'claw', section: 'fleet' },
  { id: 'droneSpeed', name: 'Drone Speed', desc: 'Every drone flies faster.', kind: 'levelled', baseCost: 150_000, growth: 1.5, maxLevel: 8, requires: 'drones', section: 'fleet' },
  { id: 'droneGrab', name: 'Drone Grab', desc: 'Every drone grabs faster, and takes more from a Stardust Cluster with each grab.', kind: 'levelled', baseCost: 150_000, growth: 1.5, maxLevel: 8, requires: 'drones', section: 'fleet' },
  { id: 'droneHold', name: 'Drone Hold', desc: 'Every drone carries more before flying home.', kind: 'levelled', baseCost: 150_000, growth: 1.5, maxLevel: 8, requires: 'drones', section: 'fleet' },
  { id: 'droneMagnet', name: 'Drone Magnet', desc: 'A magnet on every drone pulls in stray scrap around it as it flies.', kind: 'levelled', baseCost: 300_000, growth: 1.6, maxLevel: 6, requires: 'drones', section: 'fleet' },
  { id: 'droneDepot', name: 'Drone Depot', desc: 'Launch a drop-off depot further round the ring. Drones spread out to work round it and unload at the nearest.', kind: 'levelled', baseCost: 1_000_000, growth: 1.6, maxLevel: MAX_DEPOTS, requires: 'drones', section: 'fleet' },
  { id: 'teleporter', name: 'Teleporter Pad', desc: 'STATION: build a pad on the station so Teleports can bring you home.', kind: 'station', baseCost: 5000, growth: 1, maxLevel: 1, requires: 'claw', section: 'station' },
  { id: 'orbMagnet', name: 'Orbital Magnet', desc: 'A giant magnet you place in orbit (G). It pulls in scrap and sells it on its own.', kind: 'levelled', baseCost: 400_000, growth: 1.9, maxLevel: 8, requires: 'beam', section: 'fleet' },
  { id: 'orbRadius', name: 'Magnet Field', desc: 'Orbital magnets pull from further away.', kind: 'levelled', baseCost: 150_000, growth: 1.55, maxLevel: 15, requires: 'orbMagnet', section: 'fleet' },
  { id: 'orbPull', name: 'Magnet Pull', desc: 'Orbital magnets pull in more scrap a second, and faster.', kind: 'levelled', baseCost: 150_000, growth: 1.55, maxLevel: 20, requires: 'orbMagnet', section: 'fleet' },
  { id: 'orbSiphon', name: 'Cluster Siphon', desc: 'Orbital magnets draw Stardust out of Stardust Clusters: one more cluster at once each level, each at full pull.', kind: 'levelled', baseCost: 500_000, growth: 2.2, maxLevel: 5, requires: 'orbMagnet', section: 'fleet' },
  // The rocket fleet: each level builds another rocket on its own berth. Rockets fly themselves, fill
  // their holds, then land and sell. Their upgrades are bought for one rocket at a time.
  { id: 'rocket', name: 'Salvage Rocket', desc: 'Build a rocket on its own berth. It flies out on its own, fills its hold, then lands and sells it. Climb in with F to fly it yourself.', kind: 'levelled', baseCost: 250_000, growth: 1.6, maxLevel: MAX_ROCKETS, requires: 'landingPad', bay: true },
  { id: 'rocketEmitters', name: 'Beam Emitters', desc: 'More tractor beams on this rocket: sides, then rear, then top and bottom, then all round.', kind: 'levelled', baseCost: 400_000, growth: 2.5, maxLevel: 4, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketRange', name: 'Emitter Reach', desc: 'This rocket\'s beams reach further.', kind: 'levelled', baseCost: 50_000, growth: 1.3, maxLevel: 8, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketPull', name: 'Emitter Pull', desc: 'This rocket\'s beams pull in more scrap a second.', kind: 'levelled', baseCost: 50_000, growth: 1.25, maxLevel: 15, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketHold', name: 'Rocket Hold', desc: 'A bigger hold on this rocket.', kind: 'levelled', baseCost: 50_000, growth: 1.25, maxLevel: 15, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketEngine', name: 'Main Engine', desc: 'This rocket flies faster.', kind: 'levelled', baseCost: 50_000, growth: 1.25, maxLevel: 12, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketFuel', name: 'Fuel Tank', desc: 'This rocket stays out longer and works further from the station.', kind: 'levelled', baseCost: 40_000, growth: 1.25, maxLevel: 10, requires: 'rocket', bay: true, perRocket: true },
  { id: 'rocketNav', name: 'Nav Computer', desc: 'This rocket picks better places to work: denser piles first, then more valuable scrap, then a course that sweeps through pile after pile without stopping.', kind: 'levelled', baseCost: 300_000, growth: 3, maxLevel: 4, requires: 'rocket', bay: true, perRocket: true },
  { id: 'compactor', name: 'Compactor', desc: 'Stardust and Nuts in this rocket\'s hold take less room and sell for more.', kind: 'levelled', baseCost: 250_000, growth: 1.6, maxLevel: 6, requires: 'rocket', bay: true, perRocket: true },
  { id: 'fleetBeacon', name: 'Fleet Beacon', desc: 'A beacon you place in the rings (B). Rockets sent to it on the fleet board work round it.', kind: 'levelled', baseCost: 1_000_000, growth: 2, maxLevel: 3, requires: 'rocket', section: 'fleet' },
];

/** Upgrades bought one rocket at a time. */
export const ROCKET_UPGRADES = UPGRADES.filter((u) => u.perRocket);

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

export type Levels = Record<UpgradeId, number>;

export function emptyLevels(): Levels {
  return Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as Levels;
}

// ---------- consumables: bought one at a time, used up ----------

export type ConsumableId = 'teleport';
export const CONSUMABLE_IDS: ConsumableId[] = ['teleport'];

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  desc: string;
  cost: number;
  /** Most you can carry at once. */
  max: number;
  /** Upgrade needed before it is sold. */
  requires: UpgradeId;
}

export const CONSUMABLES: Record<ConsumableId, ConsumableDef> = {
  teleport: { id: 'teleport', name: 'Teleport', desc: 'Press T anywhere to jump back to the teleporter pad', cost: 250, max: 10, requires: 'teleporter' },
};

export type Consumables = Record<ConsumableId, number>;

export function emptyConsumables(): Consumables {
  return Object.fromEntries(CONSUMABLE_IDS.map((id) => [id, 0])) as Consumables;
}

export function canBuyConsumable(def: ConsumableDef, levels: Levels, owned: Consumables, credits: number): boolean {
  return levels[def.requires] > 0 && owned[def.id] < def.max && credits >= def.cost;
}

/** Tunable constants (exposed to the lil-gui debug panel). */
export const TUNING = {
  baseGrabCooldown: 0.5,
  baseReach: 2.5,
  baseCargo: 25,
  baseSpeed: 7,
  aimAssistDeg: 6,
  /** The claw's aim-assist cone is this much wider than the other tools'. */
  clawAimAssistMult: 1.5,
  handPullSpeed: 14,
  /** Orbital magnets' offline work runs at this fraction of their rate. */
  offlineEfficiency: 0.5,
  maxOfflineSeconds: 8 * 3600,
  /**
   * How much faster than the scrap around it an orbital magnet goes round the planet (m/s). It
   * creeps forward through the rings, so it skims a long stretch instead of emptying one patch.
   */
  magnetSweep: 0.3,
  /** How fast an orbital magnet drifts towards nearby piles of scrap (m/s), on top of its orbit. */
  magnetDrift: 0.4,
  /** How far an orbital magnet can sense piles of scrap (m). */
  magnetSense: 150,
  /** Rocket top speed before Main Engine upgrades (m/s). */
  rocketSpeed: 14,
  /** Pieces a second each rocket emitter pulls in before Emitter Pull upgrades. */
  rocketRate: 100,
  /** A new rocket's hold before Rocket Hold upgrades. */
  rocketHold: 10_000,
  /** How far behind the rocket the chase camera sits (m). */
  rocketChase: 9,
  /** Draw the rocket's beam cones (they still pull scrap when hidden). */
  rocketShowBeams: false,
  /** Pieces per second an orbital magnet pulls in. */
  magnetRate: 15,
  /** Seconds of flying on a full tank before Fuel Tank upgrades (fuel burns 1 a second under thrust). */
  rocketFuel: 220,
  /** Fuel a second while a rocket hovers or coasts (under thrust it is 1). */
  rocketIdleBurn: 0.4,
  /** Seconds a rocket waits on its berth between trips. */
  rocketTurnaround: 2.5,
  /** Stardust a second the suit magnet draws out of Stardust Clusters, before Suit Magnet upgrades. */
  suitBundleRate: 20,
  /** A new drone's top speed (m/s), hold (pieces), wait between grabs (s) and Stardust per grab. */
  droneSpeed: 5,
  droneHold: 4,
  droneGrabEvery: 1,
  droneTake: 2,
};
export type Tuning = typeof TUNING;

export type ToolId = 'hand' | 'claw' | 'scoop' | 'beam';
export const TOOL_NAMES: Record<ToolId, string> = {
  hand: 'Gloved Hand',
  claw: 'Grabber Claw',
  scoop: 'Scoop Glove',
  beam: 'Tractor Beam',
};

export interface Stats {
  tool: ToolId;
  grabCooldown: number;
  /** Holding the grab button keeps grabbing (the tool's Auto upgrade). */
  holdGrab: boolean;
  reach: number;
  /** Half-angle (radians) of the aim-assist cone that picks the grab target. */
  aimAssist: number;
  scoopRadius: number;
  /** Stardust taken from the Stardust Cluster a grab is aimed at (the scoop leaves others round it alone). The beam drains by rate. */
  bundleTake: number;
  beamRange: number;
  /** Half-angle of the beam cone, radians. */
  beamHalfAngle: number;
  /** Items captured per second while the beam is held. */
  beamRate: number;
  /** Stardust Clusters the beam drains at once, each at beamRate. */
  beamSplit: number;
  pullSpeed: number;
  cargoCap: number;
  maxSpeed: number;
  accel: number;
  valueMult: number;
  magnetRadius: number;
  /** Stardust a second the suit magnet draws out of Stardust Clusters. */
  magnetBundleRate: number;
  /** Orbital magnets owned (placed or not). */
  orbMagnets: number;
  orbRadius: number;
  /** Pieces per second each orbital magnet pulls in. */
  orbRate: number;
  /** Stardust Clusters each orbital magnet drains at once, each at orbRate (0: it leaves them alone). */
  orbSiphon: number;
  /** How fast those pieces start flying in (m/s). */
  orbPullSpeed: number;
  /** Landing pad section built on the station. */
  landingPad: boolean;
  /** Rockets in the fleet. */
  rockets: number;
  /** Fleet Beacons that can be placed. */
  beacons: number;
  teleporter: boolean;
}

/** One rocket's numbers, from its own upgrade levels. */
export interface RocketStats {
  /** 0..4, see emitterDirs(). */
  emitterLevel: number;
  range: number;
  /** Half-angle of each beam cone, radians. */
  halfAngle: number;
  /** Pieces a second each emitter pulls in. */
  rate: number;
  pullSpeed: number;
  cap: number;
  speed: number;
  accel: number;
  compactLevel: number;
  /** Seconds of thrust on a full tank. */
  fuelCap: number;
  /** 0..4: how cleverly it picks where to work (4 sweeps through piles without stopping). */
  navLevel: number;
}

/** A rocket's own upgrade levels (only the per-rocket upgrades are read). */
export type RocketLevels = Partial<Record<UpgradeId, number>>;

export function computeRocketStats(rl: RocketLevels, t: Tuning = TUNING): RocketStats {
  // Clamped to each upgrade's max, so a save from before a max was lowered can't overshoot.
  const l = (id: UpgradeId) => Math.min(rl[id] ?? 0, UPGRADE_BY_ID[id].maxLevel);
  const speed = t.rocketSpeed * 1.12 ** l('rocketEngine');
  return {
    emitterLevel: l('rocketEmitters'),
    range: 16 + 2.5 * l('rocketRange'),
    halfAngle: (18 * Math.PI) / 180,
    rate: t.rocketRate * 1.25 ** l('rocketPull'),
    pullSpeed: 12 * 1.15 ** l('rocketPull'),
    cap: Math.floor(t.rocketHold * 1.25 ** l('rocketHold')),
    speed,
    accel: speed * 1.8,
    compactLevel: l('compactor'),
    fuelCap: t.rocketFuel * 1.25 ** l('rocketFuel'),
    navLevel: l('rocketNav'),
  };
}

/**
 * Fuel an autopilot keeps back for the trip home: the flight time at full speed, with a third
 * again to spare and a few seconds for the landing.
 */
export function fuelToReturn(dist: number, speed: number): number {
  return (dist / Math.max(speed, 0.1)) * 1.35 + 6;
}

export const TOOL_IDS: ToolId[] = ['hand', 'claw', 'scoop', 'beam'];

/** The best tool owned. */
export function toolOf(levels: Levels): ToolId {
  return levels.beam > 0 ? 'beam' : levels.scoop > 0 ? 'scoop' : levels.claw > 0 ? 'claw' : 'hand';
}

/** Whether a tool is owned (the hand always is). */
export function ownsTool(tool: ToolId, levels: Levels): boolean {
  return tool === 'hand' || levels[tool] > 0;
}

/** Tools owned, worst first. */
export function ownedTools(levels: Levels): ToolId[] {
  return TOOL_IDS.filter((t) => ownsTool(t, levels));
}

/** The tool in use: the one picked at the dock if it is owned, otherwise the best one owned. */
export function activeTool(levels: Levels, picked?: ToolId | null): ToolId {
  return picked && ownsTool(picked, levels) ? picked : toolOf(levels);
}

/**
 * Grab cooldown and reach for the hand, claw and scoop, from that tool's own upgrades only. Each
 * tool at level 0 is a little better than the one before it fully upgraded. (The beam doesn't grab.)
 */
function grabStats(tool: ToolId, l: Levels, t: Tuning) {
  const assist = (t.aimAssistDeg * Math.PI) / 180;
  switch (tool) {
    case 'hand':
      return { cooldown: t.baseGrabCooldown * 0.9 ** l.quickHands, reach: t.baseReach + 0.3 * l.longArm, assist, scoop: 0, take: 1 + l.handGrip };
    // The claw is held the longest (the scoop is a long way off), so it gets a wider target area.
    case 'claw':
      return { cooldown: 0.16 * 0.9 ** l.clawSpeed, reach: 6 + 0.6 * l.clawReach, assist: assist * t.clawAimAssistMult, scoop: 0, take: 5 + 2 * l.clawGrip };
    case 'scoop':
      return { cooldown: 0.2 * 0.92 ** l.scoopSpeed, reach: 12, assist, scoop: 0.8 + 0.12 * l.scoopWidth, take: 15 + 5 * l.scoopGrip };
    default:
      return { cooldown: 0.2, reach: 12, assist, scoop: 0, take: 0 };
  }
}

/** `picked`: the tool chosen at the dock (defaults to the best one owned). */
export function computeStats(levels: Levels, t: Tuning = TUNING, picked?: ToolId | null): Stats {
  const tool = activeTool(levels, picked);
  const grab = grabStats(tool, levels, t);
  const maxSpeed = t.baseSpeed * 1.15 ** levels.thrusters;
  return {
    tool,
    grabCooldown: Math.max(0.06, grab.cooldown),
    holdGrab: (tool === 'hand' ? levels.handAuto : tool === 'claw' ? levels.clawAuto : tool === 'scoop' ? levels.scoopAuto : 0) > 0,
    reach: grab.reach,
    aimAssist: grab.assist,
    scoopRadius: grab.scoop,
    bundleTake: grab.take,
    beamRange: 9 + 2.5 * levels.beamRange,
    beamHalfAngle: ((7 + 1.5 * levels.beamWidth) * Math.PI) / 180,
    beamRate: 12 * 1.3 ** levels.beamPull,
    beamSplit: 1 + levels.beamSplit,
    pullSpeed: 10 * 1.2 ** levels.beamPull,
    cargoCap: Math.floor(t.baseCargo * 1.4 ** levels.cargo),
    maxSpeed,
    accel: maxSpeed * 2.5,
    valueMult: 1 + 0.25 * levels.refinery,
    magnetRadius: levels.magnet > 0 ? 1 + 0.75 * levels.magnet : 0,
    magnetBundleRate: levels.magnet > 0 ? t.suitBundleRate * 1.2 ** levels.magnet : 0,
    orbMagnets: levels.orbMagnet,
    orbRadius: 15 + 5 * levels.orbRadius,
    orbRate: t.magnetRate * 1.4 ** levels.orbPull,
    orbSiphon: levels.orbSiphon,
    orbPullSpeed: 8 * 1.12 ** levels.orbPull,
    teleporter: levels.teleporter > 0,
    landingPad: levels.landingPad > 0,
    rockets: levels.rocket,
    beacons: levels.fleetBeacon,
  };
}

export interface DroneStats {
  drones: number;
  depots: number;
  /** Top speed (m/s). */
  speed: number;
  /** Pieces (Stardust counts one each) it carries before flying home. */
  hold: number;
  /** Seconds between grabs. */
  grabEvery: number;
  /** Stardust taken from a Stardust Cluster with each grab. */
  take: number;
  /** How far round it the drone's magnet pulls stray scrap (0: no magnet). */
  magnetRadius: number;
}

export function computeDroneStats(levels: Levels, t: Tuning = TUNING): DroneStats {
  return {
    drones: levels.drones,
    depots: levels.droneDepot,
    speed: t.droneSpeed * 1.25 ** levels.droneSpeed,
    hold: Math.floor(t.droneHold * 1.5 ** levels.droneHold),
    grabEvery: t.droneGrabEvery * 0.8 ** levels.droneGrab,
    take: Math.floor(t.droneTake * 1.5 ** levels.droneGrab),
    magnetRadius: levels.droneMagnet > 0 ? 1.5 + 1.5 * levels.droneMagnet : 0,
  };
}

export function upgradeCost(def: UpgradeDef, level: number): number {
  return Math.floor(def.baseCost * def.growth ** level);
}

export function isUnlocked(def: UpgradeDef, levels: Levels): boolean {
  return !def.requires || levels[def.requires] > 0;
}

export function isMaxed(def: UpgradeDef, levels: Levels): boolean {
  return levels[def.id] >= def.maxLevel;
}

/** Shown in the shop: unlocked, or one step away from being unlocked (a goal to aim for). */
export function isVisible(def: UpgradeDef, levels: Levels): boolean {
  // Every owned tool can still be picked at the dock, so its own upgrades stay on sale.
  if (isUnlocked(def, levels)) return true;
  return isUnlocked(UPGRADE_BY_ID[def.requires!], levels);
}

export function canBuy(def: UpgradeDef, levels: Levels, credits: number): boolean {
  return isUnlocked(def, levels) && !isMaxed(def, levels) && credits >= upgradeCost(def, levels[def.id]);
}

export type Cargo = Record<ItemId, number>;

export function emptyCargo(): Cargo {
  return Object.fromEntries(ITEM_IDS.map((id) => [id, 0])) as Cargo;
}

export function cargoCount(cargo: Cargo): number {
  let n = 0;
  for (const id of ITEM_IDS) n += cargo[id];
  return n;
}

export function sellValue(cargo: Cargo, valueMult: number): number {
  let total = 0;
  for (const id of ITEM_IDS) total += cargo[id] * ITEMS[id].value;
  return Math.floor(total * valueMult);
}

/** Salvage Licences (from decommissioning) each add 10% to every sale. */
export function licenceMult(licences: number): number {
  return 1 + 0.1 * licences;
}

/** Licences earned by decommissioning after earning this many credits in a run. */
export function licencesFor(totalEarned: number): number {
  return Math.floor(Math.sqrt(Math.max(0, totalEarned) / 10_000));
}

/** Tier colours in value order: white, orange, yellow, pink (jackpot). */
export const TIER_COLOURS = [0xe4eaea, 0xff8a3c, 0xffd23a, 0xff3f7f];

/** 0..3 value tier of an item, from its colour. */
export function itemTier(id: ItemId): number {
  return TIER_COLOURS.indexOf(ITEMS[id].color);
}

/** Effect of an upgrade for the shop, e.g. { label: 'Reach', cur: '2.5 m', next: '3.0 m' }. */
export interface EffectPreview {
  label: string;
  cur: string;
  next: string;
}

/**
 * `levels`: for a per-rocket upgrade, the game's levels with that rocket's own levels laid over
 * them (see withRocketLevels).
 */
export function effectPreview(id: UpgradeId, levels: Levels): EffectPreview {
  if (UPGRADE_BY_ID[id].perRocket) return rocketPreview(id, levels);
  if (id.startsWith('drone')) return dronePreview(id, levels);
  // A tool's own upgrades show that tool's numbers, whichever tool is in use.
  const tool = UPGRADE_BY_ID[id].tool;
  const cur = computeStats(levels, TUNING, tool);
  const next = computeStats({ ...levels, [id]: levels[id] + 1 }, TUNING, tool);
  const f = (label: string, fmt: (s: Stats) => string): EffectPreview => ({ label, cur: fmt(cur), next: fmt(next) });
  switch (id) {
    case 'quickHands':
    case 'clawSpeed':
    case 'scoopSpeed':
      return f('Grab every', (s) => `${s.grabCooldown.toFixed(2)} s`);
    case 'longArm':
    case 'clawReach':
      return f('Reach', (s) => `${s.reach.toFixed(1)} m`);
    case 'handGrip':
    case 'clawGrip':
    case 'scoopGrip':
      return f('Takes', (s) => `${s.bundleTake} a grab`);
    case 'scoopWidth':
      return f('Scoops', (s) => `${s.scoopRadius.toFixed(1)} m round`);
    case 'cargo':
      return f('Holds', (s) => `${s.cargoCap}`);
    case 'thrusters':
      return f('Speed', (s) => `${s.maxSpeed.toFixed(1)} m/s`);
    case 'refinery':
      return f('Sale value', (s) => `x${s.valueMult.toFixed(2)}`);
    case 'claw':
    case 'scoop':
    case 'beam':
      return f('Tool', (s) => TOOL_NAMES[s.tool]);
    case 'beamRange':
      return f('Beam reach', (s) => `${s.beamRange.toFixed(1)} m`);
    case 'beamWidth':
      return f('Cone', (s) => `${((s.beamHalfAngle * 2 * 180) / Math.PI).toFixed(0)}°`);
    case 'beamPull':
      return f('Pulls', (s) => `${s.beamRate.toFixed(0)} a second`);
    case 'beamSplit':
      return f('Drains', (s) => `${s.beamSplit} ${s.beamSplit === 1 ? 'cluster' : 'clusters'} at once`);
    case 'magnet':
      return f('Pulls from', (s) => `${s.magnetRadius.toFixed(2)} m`);
    case 'orbMagnet':
      return f('Magnets', (s) => `${s.orbMagnets}`);
    case 'orbRadius':
      return f('Pulls from', (s) => `${s.orbRadius.toFixed(0)} m`);
    case 'handAuto':
    case 'clawAuto':
    case 'scoopAuto':
      return f('Hold to grab', (s) => (s.holdGrab ? 'On' : 'Off'));
    case 'teleporter':
      return f('Pad', (s) => (s.teleporter ? 'Built' : 'Not built'));
    case 'orbPull':
      return f('Pulls', (s) => `${s.orbRate.toFixed(0)} a second`);
    case 'orbSiphon':
      return f('Drains', (s) => (s.orbSiphon ? `${s.orbSiphon} ${s.orbSiphon === 1 ? 'cluster' : 'clusters'} at once` : 'No clusters'));
    case 'landingPad':
      return f('Pad', (s) => (s.landingPad ? 'Built' : 'Not built'));
    case 'rocket':
      return f('Rockets', (s) => `${s.rockets}`);
    case 'fleetBeacon':
      return f('Beacons', (s) => `${s.beacons}`);
    default:
      return { label: '', cur: '', next: '' };
  }
}

function dronePreview(id: UpgradeId, levels: Levels): EffectPreview {
  const cur = computeDroneStats(levels);
  const next = computeDroneStats({ ...levels, [id]: levels[id] + 1 });
  const f = (label: string, fmt: (s: DroneStats) => string): EffectPreview => ({ label, cur: fmt(cur), next: fmt(next) });
  switch (id) {
    case 'drones':
      return f('Drones', (s) => `${s.drones}`);
    case 'droneSpeed':
      return f('Speed', (s) => `${s.speed.toFixed(1)} m/s`);
    case 'droneGrab':
      return f('Grabs', (s) => `every ${s.grabEvery.toFixed(2)} s, ${s.take} Stardust`);
    case 'droneHold':
      return f('Holds', (s) => `${s.hold}`);
    case 'droneMagnet':
      return f('Pulls from', (s) => (s.magnetRadius ? `${s.magnetRadius.toFixed(1)} m` : 'No magnet'));
    case 'droneDepot':
      return f('Depots', (s) => `${s.depots}`);
    default:
      return { label: '', cur: '', next: '' };
  }
}

/** What each Nav Computer level does, for the shop. */
export const NAV_NAMES = ['Nearest pile', 'Densest pile nearby', 'Dense and valuable', 'Best value for the trip', 'Sweeps a course through the piles'];

function rocketPreview(id: UpgradeId, levels: Levels): EffectPreview {
  const cur = computeRocketStats(levels);
  const next = computeRocketStats({ ...levels, [id]: levels[id] + 1 });
  const f = (label: string, fmt: (s: RocketStats) => string): EffectPreview => ({ label, cur: fmt(cur), next: fmt(next) });
  switch (id) {
    case 'rocketEmitters':
      return f('Beams', (s) => EMITTER_NAMES[s.emitterLevel]);
    case 'rocketRange':
      return f('Beam reach', (s) => `${s.range.toFixed(0)} m`);
    case 'rocketPull':
      return f('Pulls', (s) => `${s.rate.toFixed(0)} a second each`);
    case 'rocketHold':
      return f('Holds', (s) => `${s.cap}`);
    case 'rocketEngine':
      return f('Speed', (s) => `${s.speed.toFixed(1)} m/s`);
    case 'rocketFuel':
      return f('Fuel', (s) => `${s.fuelCap.toFixed(0)} s`);
    case 'rocketNav':
      return f('Picks', (s) => NAV_NAMES[Math.min(s.navLevel, NAV_NAMES.length - 1)]);
    case 'compactor':
      return f('Dust and nuts', (s) => `${compactRoom(s.compactLevel).toFixed(2)} room, x${compactValue(s.compactLevel).toFixed(2)}`);
    default:
      return { label: '', cur: '', next: '' };
  }
}

/** The game's levels with one rocket's own levels laid over them, for buying and previewing its upgrades. */
export function withRocketLevels(levels: Levels, rocket: RocketLevels): Levels {
  const out = { ...levels };
  for (const u of ROCKET_UPGRADES) out[u.id] = rocket[u.id] ?? 0;
  return out;
}

// ---------- Salvage Rocket ----------

/** What each Beam Emitters level gives, for the shop. */
export const EMITTER_NAMES = ['Nose', 'Nose and sides', 'Nose, sides and rear', 'Six ways', 'All round'];

/**
 * The rocket's beam directions in its own frame (nose is -z, like the camera), or 'sphere' once it
 * pulls from all round. Level 0 is the nose; then port/starboard, rear, top/bottom.
 */
export function emitterDirs(level: number): [number, number, number][] | 'sphere' {
  if (level >= 4) return 'sphere';
  const dirs: [number, number, number][] = [[0, 0, -1]];
  if (level >= 1) dirs.push([-1, 0, 0], [1, 0, 0]);
  if (level >= 2) dirs.push([0, 0, 1]);
  if (level >= 3) dirs.push([0, 1, 0], [0, -1, 0]);
  return dirs;
}

/** Beams' worth of pull a rocket has at this Beam Emitters level: all round pulls like eight. */
export function emitterPull(level: number): number {
  const dirs = emitterDirs(level);
  return dirs === 'sphere' ? 8 : dirs.length;
}

/** Items the compactor squashes. */
export const COMPACTED: ItemId[] = ['dust', 'nut'];

/** Room one compacted piece takes in the rocket hold (1 = a normal piece). */
export function compactRoom(level: number): number {
  return 1 / (1 + level);
}

/** Sale value multiplier for compacted pieces. */
export function compactValue(level: number): number {
  return 1 + 0.2 * level;
}

/** How full the rocket hold is, counting compacted pieces at their reduced room. */
export function rocketHoldUsed(cargo: Cargo, compactLevel: number): number {
  let n = 0;
  for (const id of ITEM_IDS) n += cargo[id] * (COMPACTED.includes(id) ? compactRoom(compactLevel) : 1);
  return n;
}

/** Extra value (before multipliers) the compactor adds to a rocket load. */
export function compactBonus(cargo: Cargo, compactLevel: number): number {
  let base = 0;
  for (const id of COMPACTED) base += cargo[id] * ITEMS[id].value;
  return base * (compactValue(compactLevel) - 1);
}

/** What a rocket load sells for: items, gold extra and compactor bonus, times the sale multiplier. Not rounded: the caller carries the fraction. */
export function rocketSellValue(cargo: Cargo, gold: number, compactLevel: number, mult: number): number {
  return (sellValue(cargo, 1) + gold + compactBonus(cargo, compactLevel)) * mult;
}
