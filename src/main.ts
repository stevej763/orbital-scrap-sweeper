import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import '@fontsource/overpass/900.css';
import '@fontsource/overpass-mono/500.css';
import '@fontsource/overpass-mono/700.css';
import './styles.css';
import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import StatsPanel from 'three/examples/jsm/libs/stats.module.js';
import GUI from 'lil-gui';

import { createEngine } from './engine/renderer';
import { Input } from './engine/input';
import { isTouch, setupTouchUI, TouchLook, type LookControls } from './engine/touch';
import { Particles } from './engine/particles';
import { Sfx } from './engine/audio';
import { Music } from './engine/music';
import {
  CONSUMABLES,
  ITEMS,
  ITEM_IDS,
  TOOL_IDS,
  TOOL_NAMES,
  TUNING,
  UPGRADE_BY_ID,
  canBuy,
  canBuyConsumable,
  cargoCount,
  compactBonus,
  computeDroneStats,
  computeStats,
  itemTier,
  licenceMult,
  licencesFor,
  ownsTool,
  rocketSellValue,
  sellValue,
  withRocketLevels,
  upgradeCost,
  type ItemId,
  type ConsumableId,
  type ToolId,
  type UpgradeId,
} from './game/economy';
import { newState } from './game/state';
import { clearSave, loadGame, saveGame } from './game/save';
import { DebrisField, GOLD_MULT, NEAR } from './game/debris';
import { GOLD } from './game/scrapModels';
import { Station, STATION, berthPos } from './game/station';
import { Shield } from './game/shield';
import { COL } from './engine/lowpoly';
import { Player } from './game/player';
import { Viewmodel } from './game/hand';
import { Tools } from './game/tools';
import { MAGNET_PICKUP_RANGE, Magnets } from './game/magnets';
import { BOARD_RANGE, MODE_NAMES, type Rocket } from './game/rocket';
import { Fleet } from './game/fleet';
import { Drones } from './game/drones';
import { BEACON_PICKUP_RANGE, Beacons } from './game/beacons';
import { Events } from './game/events';
import { newSeed } from './game/fieldsave';
import { FINDER_THRESHOLD, Hud, type ScreenPoint } from './ui/hud';
import { Shop, type SaleInfo, type ShopMode } from './ui/shop';
import { Receipt } from './ui/receipt';
import { CollectionLog } from './ui/log';
import { fmt } from './ui/format';
import { insideShield } from './game/world';
import { PlanetView } from './game/planetView';
import { Freighters } from './game/freighter';
import { STAGES, development, stageOf } from './game/planetDev';

// ---------- setup ----------
const engine = createEngine(document.getElementById('app')!);
const { scene, camera, renderer } = engine;
const canvas = renderer.domElement;
const input = new Input(canvas);
const sfx = new Sfx();
const music = new Music();

const loaded = loadGame();
const state = loaded?.state ?? newState();
let stats = computeStats(state.levels, TUNING, state.tool);
/** Everything that multiplies a sale: refinery and Salvage Licences. */
const saleMult = () => stats.valueMult * licenceMult(state.licences);
/** The fraction of a credit left over by earlier sales: paid out once it adds up to a whole one. */
let creditCarry = 0;
/** Whole credits a sale worth `raw` pays now, counting the carried fraction (doesn't take it). */
const payable = (raw: number) => Math.floor(raw + creditCarry);
/** Pay out a sale worth `raw` (fractional) credits; the leftover fraction carries to the next sale. */
function earn(raw: number): number {
  const v = payable(raw);
  creditCarry = raw + creditCarry - v;
  return v;
}

camera.position.copy(STATION.spawn);
camera.lookAt(STATION.dock);
// No pointer lock on a touch screen: TouchLook stands in, and the on-screen controls feed `input`.
const touchLook = isTouch ? new TouchLook(camera) : null;
const controls: LookControls = touchLook ?? new PointerLockControls(camera, canvas);
if (touchLook) setupTouchUI(input, touchLook, () => controls.unlock());

const station = new Station(scene);
station.sale.onIntake = () => sfx.intake();
station.setLevels(state.levels, true);
const shield = new Shield(scene);
const field = new DebrisField(scene);
// The field is finite: rebuild the saved one (minus what was taken) or lay out a new one.
// Saves from before the million-piece field can't be replayed, so they get a fresh field.
if (!state.field || !field.restore(state.field)) {
  field.populate(newSeed());
  state.completed = false;
}
// The colony on the planet, built from the scrap the freighters take down.
const planetView = new PlanetView(engine.planetMesh, scene, engine.sun, renderer.getPixelRatio());
planetView.setRuns(state.decommissions);
const freighters = new Freighters(scene, planetView, () => state.freight);
freighters.onDelivered = (units, port) => {
  state.freight = Math.max(0, state.freight - units);
  state.delivered += units;
  planetView.pulse(port);
};
/** Dev builds: ?planet=0.6 shows the colony at that development. */
const planetOverride = import.meta.env.DEV ? parseFloat(new URLSearchParams(location.search).get('planet') ?? '') : NaN;
const planetDev = () => (Number.isFinite(planetOverride) ? Math.min(1, Math.max(0, planetOverride)) : development(state.delivered, field.total));
let planetStage = -1;
// Dev builds: a handle for poking at the scene from the console (and for screenshots).
if (import.meta.env.DEV) (window as any).__dev = { camera, state, planetView, freighters, station };
/** Sold scrap goes onto the pile at the freight port, for the colony freighters. */
function shipFreight(units: number) {
  if (units > 0) state.freight += units;
}
const particles = new Particles(scene);
const viewmodel = new Viewmodel(camera);
viewmodel.setTool(stats.tool);
const hud = new Hud();
music.onTrackStart = (title) => hud.toast(`♪ ${title}`, 'info', 'music', 0);
const player = new Player(camera);
const _color = new THREE.Color();

/** Record a collected piece in the collection log, announcing first finds. */
function logCollect(type: ItemId, gold: boolean, n = 1) {
  const e = state.log[type];
  if (e.n === 0) hud.toast(`New in the log: ${ITEMS[type].name}`, 'info');
  e.n += n;
  if (gold) {
    if (e.gold === 0) hud.toast(`New in the log: Gold ${ITEMS[type].name}`, 'good');
    e.gold++;
  }
  if (log.isOpen) log.render();
}

let lastFullSound = 0;
const tools = new Tools(scene, camera, field, state, particles, viewmodel, {
  onCollect(type, gold, n) {
    hud.collect(type, gold, n);
    sfx.grab(itemTier(type), gold);
    logCollect(type, gold, n);
    if (state.tutorial === 0) {
      state.tutorial = 1;
      hud.toast('Fill the hold, then take it back inside the shield to the dock');
    }
  },
  onCargoFull() {
    hud.toast('Hold full', 'warn', 'cargo-full');
    if (performance.now() - lastFullSound > 1500) {
      lastFullSound = performance.now();
      sfx.holdFull();
    }
  },
});

// Orbital magnets: what they pull is sold remotely as it sets off.
let magnetEarned = 0;
const magnets = new Magnets(scene, field, state, {
  onPull(type, gold, n) {
    const v = earn(ITEMS[type].value * n * (gold ? GOLD_MULT : 1) * saleMult());
    state.credits += v;
    state.totalEarned += v;
    state.totalCollected += n;
    magnetEarned += v;
    shipFreight(n);
    logCollect(type, gold, n);
  },
});

// ---------- rocket fleet ----------
// Bought at the landing pad. Each rocket flies itself and sells its hold as it lands on its berth.
let lastPullSound = 0;
const beacons = new Beacons(scene, state);
const fleet = new Fleet(scene, field, state, beacons, {
  onPull(r, type, gold, at, n) {
    state.totalCollected += n;
    logCollect(type, gold, n);
    // Only the rocket you fly shows pickups and makes a sound; the rest work quietly.
    if (!r.boarded) return;
    hud.collect(type, gold, n);
    // The beams pull a lot at once: keep the pickup sound to a patter.
    const now = performance.now();
    if (gold || now - lastPullSound > 90) {
      lastPullSound = now;
      sfx.grab(itemTier(type), gold);
    }
    if (gold) particles.burst(at, _color.set(GOLD), 10, 1.2);
  },
  onFull() {
    hud.toast('Rocket hold full. Land it on its berth to sell the load', 'warn', 'rocket-full', 6);
    if (performance.now() - lastFullSound > 1500) {
      lastFullSound = performance.now();
      sfx.holdFull();
    }
  },
  onLowFuel(_r, empty) {
    if (empty) hud.toast('Out of fuel. Reserve thrusters only: limp home to your berth', 'warn', 'fuel-out', 8);
    else hud.toast('Fuel low. Head home to your berth to refuel', 'warn', 'fuel-low', 8);
    sfx.alert();
  },
  onLanded(r) {
    sellRocket(r);
  },
});
const piloting = () => fleet.piloted !== null;

// ---------- Sweeper Drones ----------
// They hunt stray scrap and carry it home to a drop-off, where it is sold on the spot.
let droneStats = computeDroneStats(state.levels);
let lastDropSound = 0;
const drones = new Drones(scene, field, state, {
  onPull(type, gold, n) {
    state.totalCollected += n;
    logCollect(type, gold, n);
  },
  onDeliver(cargo, cargoGold, units, at) {
    let raw = cargoGold;
    for (const id of ITEM_IDS) raw += cargo[id] * ITEMS[id].value;
    const v = earn(raw * saleMult());
    state.credits += v;
    state.totalEarned += v;
    shipFreight(units);
    particles.burst(at, _color.set(COL.yellow), 6, 0.8);
    // A soft clunk now and then from drop-offs near you; a big swarm would drown everything else.
    const now = performance.now();
    if (at.distanceTo(camera.position) < 25 && now - lastDropSound > 400) {
      lastDropSound = now;
      sfx.intake();
    }
  },
});
{
  const p = fleet.piloted;
  if (p) {
    p.board(camera);
    viewmodel.setHidden(true);
  }
}

/** A rocket has landed on its berth: its hold is sold on the spot. Yours gets a receipt; the rest a toast. */
function sellRocket(r: Rocket) {
  const rc = r.data;
  const count = cargoCount(rc.cargo);
  if (count === 0) {
    if (r.boarded) hud.toast(`${r.name} landed. Its hold was empty`, 'info', 'rocket-landed');
    return;
  }
  const value = earn(rocketSellValue(rc.cargo, rc.cargoGold, r.stats.compactLevel, saleMult()));
  state.credits += value;
  state.totalEarned += value;
  rc.haul += value;
  shipFreight(count);
  if (r.boarded) {
    sfx.buy();
    const bonus = compactBonus(rc.cargo, r.stats.compactLevel);
    hud.creditsHold = value;
    receipt.print({ ...rc.cargo }, rc.cargoGold, stats.valueMult, licenceMult(state.licences), value, () => (hud.creditsHold = 0),
      bonus > 0 ? { label: 'Compactor', value: bonus } : undefined);
    hud.toast('Landed and sold. Press E for the rocket bay', 'good', 'rocket-landed');
  } else {
    hud.toast(`${r.name} landed and sold its load: ${fmt(value)}`, 'good');
  }
  r.emptyHold();
  persist();
}

/** F: climb into the nearest rocket; in one, land when near its berth, otherwise climb out. */
function rocketKey() {
  const flown = fleet.piloted;
  if (flown) {
    if (flown.landing) return;
    if (flown.canLand()) {
      flown.land();
      hud.toast('Landing on the berth', 'info', 'rocket-landing');
      return;
    }
    flown.leave(camera, player.velocity);
    viewmodel.setHidden(false);
    if (flown.landed) hud.toast('Out of the rocket. It goes back to work after a short break', 'info');
    else hud.toast('Out of the rocket. Its autopilot takes over', 'info');
    persist();
    return;
  }
  const r = fleet.nearest(camera.position, BOARD_RANGE);
  if (!r) return;
  r.board(camera);
  viewmodel.setHidden(true);
  player.velocity.set(0, 0, 0);
  sfx.buy();
  hud.toast(`In ${r.name}. Its beams are always on. Press F to climb out and let it fly itself`, 'info', 'rocket-in', 10);
  persist();
}

/** Where you are: the rocket while piloting, otherwise you. */
const here = () => fleet.piloted?.pos ?? camera.position;

const shop = new Shop(state, {
  buy,
  buyItem,
  close: closeShop,
  log: openLog,
  sell,
  sale: saleInfo,
  pickTool,
  fleet: () =>
    fleet.rockets.map((r) => ({
      name: r.name,
      status: r.boarded ? 'You are flying it' : MODE_NAMES[r.landing ? 'landing' : r.data.mode],
      hold: Math.min(1, r.holdUsed() / r.stats.cap),
      fuel: r.fuelShare,
      haul: r.data.haul,
      beacon: r.data.beacon,
    })),
  beacons: () => beacons.numbers(),
  assign(k, b) {
    const r = fleet.rockets[k];
    if (!r) return;
    r.data.beacon = b;
    // Off to the new spot on its next pick.
    if (!r.boarded && (r.data.mode === 'outbound' || r.data.mode === 'collecting' || r.data.mode === 'sweeping')) r.target = -1;
    persist();
  },
});
const log = new CollectionLog(state, closeLog);
const receipt = new Receipt((last) => sfx.printLine(last));
hud.shownCredits = state.credits;

const events = new Events(scene, field, {
  say(text, kind) {
    hud.toast(text, kind);
    if (kind === 'warn') sfx.alert();
  },
  burst(at) {
    particles.burst(at, _color.set(ITEMS.core.color), 40, 4);
    particles.burst(at, _color.set('#FFFFFF'), 30, 3);
    sfx.rumble();
  },
  storm(on) {
    fleet.hold = on;
    drones.hold = on;
    document.body.classList.toggle('storm', on);
  },
  added: () => persist(),
});

if (loaded?.restarted) hud.toast('New field, new prices: a fresh start. Your log and licences are kept', 'big');

// ---------- offline magnet work ----------
if (loaded && loaded.offlineSeconds > 60) {
  magnetEarned = 0;
  const got = magnets.fillOffline(loaded.offlineSeconds, stats);
  if (got > 0) hud.toast(`Magnets pulled in ${fmt(got)} pieces while you were away: ${fmt(magnetEarned)}`, 'good');
}

// Saves from before the colony: count what has been sold so far as delivered (all but what's still in a hold).
if (state.delivered < 0) {
  const held = cargoCount(state.cargo) + state.rockets.reduce((n, r) => n + cargoCount(r.cargo), 0) + drones.held();
  state.delivered = Math.max(0, field.total - field.remaining - held);
}

/** Grow the colony to match what has been delivered, and run the freighters. */
function updateColony(dt: number) {
  const d = planetDev();
  planetView.setDevelopment(d);
  planetView.update(dt);
  freighters.update(dt, d);
  // A toast when the colony reaches a new stage (not for where it already was on load).
  const stage = stageOf(d);
  if (planetStage >= 0 && stage > planetStage && STAGES[stage].say) hud.toast(STAGES[stage].say, 'good');
  planetStage = stage;
}

/** Save everything, including which scrap is gone. */
function persist() {
  fleet.store();
  drones.store();
  state.field = field.serialize();
  saveGame(state);
}

// ---------- pointer lock / overlays ----------
const overlay = document.getElementById('overlay')!;
const completeEl = document.getElementById('complete')!;
let guiOpen = false;
const panelOpen = () => shop.isOpen || log.isOpen;

function lockPointer() {
  if (touchLook) return touchLook.lock();
  Promise.resolve(canvas.requestPointerLock()).catch(() => {
    if (!panelOpen() && completeEl.hidden) overlay.hidden = false;
  });
}

overlay.addEventListener('click', () => {
  sfx.unlock();
  music.start(sfx);
  lockPointer();
});
canvas.addEventListener('mousedown', () => {
  sfx.unlock();
  music.start(sfx);
});
controls.addEventListener('lock', () => {
  overlay.hidden = true;
  if (state.tutorial === 0) hud.toast('Fly out past the shield, aim at a piece of scrap and click to grab it', 'info', 'tut0', 20);
});
controls.addEventListener('unlock', () => {
  if (!panelOpen() && !guiOpen && completeEl.hidden) overlay.hidden = false;
});

/** Whether the open parts counter was opened at the dock, so your hold can be sold. */
let counterAtDock = false;

/** `rocket`: in the rocket bay, the rocket whose berth you are at. */
function openShop(mode: ShopMode, atDock = false, rocket?: number) {
  counterAtDock = mode === 'counter' && atDock;
  // Stop dead at the dock, the tool locker or the landing pad, so you don't drift away while the menu is open.
  if (counterAtDock || mode !== 'counter') player.velocity.set(0, 0, 0);
  shop.open(mode, rocket);
  controls.unlock();
}

function closeShop() {
  shop.close();
  if (!log.isOpen) lockPointer();
}

/** The log opens over the counter (or on its own with L). */
function openLog() {
  log.open();
  controls.unlock();
}

function closeLog() {
  log.close();
  if (!shop.isOpen) lockPointer();
}

// ---------- field clear / the end ----------
let clearToastShown = false;
let completeTimer = 0;

function showComplete() {
  state.completed = true;
  persist();
  sfx.fanfare();
  const mins = Math.floor(state.playTime / 60);
  const set = (id: string, text: string) => (document.getElementById(id)!.textContent = text);
  set('done-title', 'Field clear');
  set('done-time', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`);
  set('done-scrap', fmt(state.totalCollected));
  set('done-credits', fmt(state.totalEarned));
  set('done-log', `${log.found} of ${ITEM_IDS.length * 2}`);
  const earned = licencesFor(state.totalEarned);
  set(
    'done-next',
    `Decommission the station to start again with ${earned} more Salvage ${earned === 1 ? 'Licence' : 'Licences'}. ` +
      `Each adds 10% to every sale. Your collection log is kept.`,
  );
  document.getElementById('done-restart')!.hidden = false;
  if (shop.isOpen) shop.close();
  if (log.isOpen) log.close();
  completeEl.hidden = false;
  overlay.hidden = true;
  controls.unlock();
}

document.getElementById('done-keep')!.addEventListener('click', () => {
  completeEl.hidden = true;
  lockPointer();
});
document.getElementById('done-restart')!.addEventListener('click', decommission);

/** Prestige: a fresh game that keeps the log and adds Salvage Licences. */
function decommission() {
  const next = newState({
    log: state.log,
    licences: state.licences + licencesFor(state.totalEarned),
    decommissions: state.decommissions + 1,
  });
  resetting = true;
  saveGame(next);
  location.reload();
}

/** Field clear and the last load sold: wait for the receipt to land, then show the screen. */
function checkComplete(dt: number) {
  if (state.completed || !field.allCollected) return;
  if (cargoCount(state.cargo) + fleet.rockets.reduce((n, r) => n + cargoCount(r.data.cargo), 0) + drones.held() > 0) {
    if (!clearToastShown) hud.toast('Field clear. Sell the last load at the dock, and wait for the rockets and drones to come home', 'good');
    clearToastShown = true;
    return;
  }
  completeTimer += dt;
  if (completeTimer > 2) showComplete();
}

// ---------- economy actions ----------
/** Swap to another owned tool at the tool locker. */
function pickTool(tool: ToolId) {
  if (shop.mode !== 'locker' || !ownsTool(tool, state.levels) || tool === stats.tool) return;
  state.tool = tool;
  stats = computeStats(state.levels, TUNING, state.tool);
  viewmodel.setTool(stats.tool);
  sfx.buy();
  hud.toast(`Now using the ${TOOL_NAMES[tool]}`, 'info');
  persist();
}

/** Buy one level of a per-rocket upgrade for rocket k. */
function buyForRocket(id: UpgradeId, k: number): boolean {
  const def = UPGRADE_BY_ID[id];
  const r = fleet.rockets[k];
  if (!r || !canBuy(def, withRocketLevels(state.levels, r.data.levels), state.credits)) return false;
  sfx.buy();
  const lvl = r.data.levels[id] ?? 0;
  state.credits -= upgradeCost(def, lvl);
  r.data.levels[id] = lvl + 1;
  r.setLevels();
  // A bigger tank is filled up straight away if it is on its berth.
  if (id === 'rocketFuel' && r.landed) r.data.fuel = r.stats.fuelCap;
  persist();
  return true;
}

function buy(id: UpgradeId, rocketIndex?: number): boolean {
  const def = UPGRADE_BY_ID[id];
  if (def.perRocket) return rocketIndex !== undefined && buyForRocket(id, rocketIndex);
  if (!canBuy(def, state.levels, state.credits)) return false;
  sfx.buy();
  state.credits -= upgradeCost(def, state.levels[id]);
  state.levels[id]++;
  // The landing pad comes with its first rocket already built on berth 1.
  if (id === 'landingPad' && state.levels.rocket === 0) state.levels.rocket = 1;
  const prevTool = stats.tool;
  // A newly bought tool goes straight into your hand.
  if ((TOOL_IDS as string[]).includes(id)) state.tool = id as ToolId;
  stats = computeStats(state.levels, TUNING, state.tool);
  station.setLevels(state.levels);
  if (stats.tool !== prevTool) {
    viewmodel.setTool(stats.tool);
    hud.toast(`New tool: ${TOOL_NAMES[stats.tool]}`, 'big');
    if (stats.tool === 'beam') hud.toast('Hold the mouse button to pull scrap in');
    if (stats.tool === 'scoop') hud.toast('Each grab also takes the scrap around it');
  }
  if (id === 'rocket' || id === 'landingPad') {
    const [r] = fleet.sync();
    if (r?.index === 0) hud.toast('Your first rocket is on the pad. It flies itself; press F next to it to fly it yourself', 'good');
    else if (r) hud.toast(`${r.name} is ready on berth ${r.index + 1}. Upgrade it on its own tab here`, 'good');
  }
  if (id.startsWith('drone')) {
    droneStats = computeDroneStats(state.levels);
    drones.sync();
    if (id === 'drones' && state.levels.drones === 1) hud.toast('Your first Sweeper Drone is out. It hunts stray scrap and brings it home to the drop-off under the counter', 'good');
    if (id === 'droneDepot') hud.toast(`Drone Depot ${state.levels.droneDepot} launched round the ring. Drones spread out to work round it`, 'good');
  }
  if (id === 'fleetBeacon') hud.toast('Press B out in the rings to place the beacon, then send rockets to it on the fleet board', 'info');
  if (id === 'orbMagnet') hud.toast('Press G out in the rings to put the magnet in orbit', 'info');
  if (id === 'landingPad') {
    hud.toast('Landing pad built behind the station, with your first Salvage Rocket on it', 'good');
  }
  if (id === 'teleporter') {
    hud.toast('Teleporter pad built. Teleports are now on sale here', 'good');
  }
  persist();
  return true;
}

/** Buy one consumable. */
function buyItem(id: ConsumableId): boolean {
  const def = CONSUMABLES[id];
  if (!canBuyConsumable(def, state.levels, state.consumables, state.credits)) return false;
  sfx.buy();
  state.credits -= def.cost;
  state.consumables[id]++;
  persist();
  return true;
}

// ---------- teleporting ----------
const _tp = new THREE.Vector3();
/** T: use a Teleport to jump back to the pad (bringing the rocket if you're flying it). */
function teleportKey() {
  if (!stats.teleporter) return;
  if (state.consumables.teleport <= 0) {
    hud.toast('No Teleports left. Buy more at the parts counter', 'warn', 'tp-none');
    return;
  }
  const from = here();
  if (from.distanceTo(STATION.pad) < 25) {
    hud.toast('You are already at the station', 'info', 'tp-here');
    return;
  }
  state.consumables.teleport--;
  particles.burst(_tp.copy(from), _color.set(COL.beam), 40, 4);
  const flown = fleet.piloted;
  if (flown) {
    flown.moveTo(STATION.padArriveRocket);
  } else {
    camera.position.copy(STATION.padArrive);
    player.velocity.set(0, 0, 0);
    camera.lookAt(_tp.set(STATION.dock.x, -1, STATION.dock.z + 8)); // out past the dock, not straight up at the hull
  }
  station.padFlash();
  particles.burst(_tp.copy(STATION.pad).setY(STATION.pad.y + 1), _color.set(COL.beam), 40, 3);
  sfx.teleport();
  const flash = document.getElementById('teleport-flash')!;
  flash.classList.remove('on');
  void flash.offsetWidth; // restart the animation
  flash.classList.add('on');
  const left = state.consumables.teleport;
  hud.toast(left ? `Teleported home. ${left} ${left === 1 ? 'Teleport' : 'Teleports'} left` : 'Teleported home. That was your last Teleport', 'good');
  persist();
}

/** The sale row in the parts counter: your hold. (Rockets sell their loads as they land.) */
function saleInfo(_mode: ShopMode): SaleInfo {
  return {
    title: 'Your hold',
    count: cargoCount(state.cargo),
    value: payable((sellValue(state.cargo, 1) + state.cargoGold) * saleMult()),
    here: counterAtDock,
    away: 'Sell them at the dock',
  };
}

/** Sell your hold at the dock, with a receipt. */
function sell(mode: ShopMode) {
  const info = saleInfo(mode);
  if (mode !== 'counter' || !info.here || info.count === 0) return;
  sfx.buy();
  const sold = { ...state.cargo };
  const value = earn((sellValue(state.cargo, 1) + state.cargoGold) * saleMult());
  state.credits += value;
  state.totalEarned += value;
  hud.creditsHold = value;
  receipt.print(sold, state.cargoGold, stats.valueMult, licenceMult(state.licences), value, () => (hud.creditsHold = 0));
  station.sale.feed(sold, state.cargoGold);
  shipFreight(cargoCount(sold));
  for (const id of ITEM_IDS) state.cargo[id] = 0;
  state.cargoGold = 0;
  if (state.tutorial < 2) {
    state.tutorial = 2;
    hud.toast('Sold. Spend your credits on parts here. Tools and their upgrades are on the left. Swap tools at the tool locker, up over the counter');
  }
  persist();
}

// ---------- orbital magnets ----------
/** G: pick up a nearby magnet, or place one here. */
/** Magnets are easier to scoop up from the rocket. */
const magnetRange = () => MAGNET_PICKUP_RANGE * (piloting() ? 2 : 1);

function magnetKey() {
  const near = magnets.nearestTo(here(), magnetRange());
  if (near >= 0) {
    if (magnets.pickUp(near)) {
      sfx.buy();
      hud.toast('Magnet picked up', 'info');
      persist();
    }
    return;
  }
  if (stats.orbMagnets === 0) return;
  if (magnets.unplaced(stats) <= 0) {
    hud.toast('All your magnets are out. Buy another at the parts counter', 'info', 'magnet-none');
    return;
  }
  const why = magnets.cantPlaceAt(here());
  if (why) {
    hud.toast(why, 'warn', 'magnet-place');
    return;
  }
  magnets.placeAt(here());
  sfx.buy();
  const left = magnets.unplaced(stats);
  hud.toast(left ? `Magnet in orbit. ${left} more to place` : 'Magnet in orbit', 'good');
  persist();
}

function magnetPrompt(): string {
  const k = magnets.nearestTo(here(), magnetRange());
  if (k >= 0) return 'Press G to pick up the magnet';
  const left = magnets.unplaced(stats);
  return left > 0 ? `Press G to place a magnet here (${left} to place)` : '';
}

/** Waypoints for rockets out at work (not the one you fly, nor those on their berths) and placed beacons. */
const fleetHud = () => [
  ...fleet.rockets.filter((r) => !r.boarded && !r.landed).map((r) => ({ label: r.name, at: toScreen(r.pos) })),
  ...beacons.positions().map((b) => ({ label: `Beacon ${b.k + 1}`, at: toScreen(b.pos) })),
  ...drones.depotPositions().map((pos, k) => ({ label: `Depot ${k + 1}`, at: toScreen(pos) })),
];

const magnetHud = () =>
  magnets.positions().map((pos) => ({ at: toScreen(pos), near: pos.distanceTo(here()) < magnetRange() }));

/** Under the crosshair while it is on a Stardust Cluster: how much Stardust is left in it. */
function targetLabel(): string {
  const t = tools.target;
  if (t === null || !field.isBundle(t)) return '';
  return `Stardust Cluster · ${field.load[t]} left`;
}

/** On foot at the landing pad (once it is built): the berth you are on, or -1. The rocket bay opens here. */
function padBerth(): number {
  if (state.levels.landingPad === 0) return -1;
  const n = Math.max(1, state.levels.rocket);
  let best = -1;
  let bestD = BOARD_RANGE;
  for (let k = 0; k < n; k++) {
    const d = camera.position.distanceTo(berthPos(k));
    if (d <= bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

// ---------- fleet beacons ----------
/** B: pick up a nearby beacon, or place one here. */
function beaconKey() {
  const near = beacons.nearestTo(here(), BEACON_PICKUP_RANGE * (piloting() ? 2 : 1));
  if (near >= 0) {
    beacons.pickUp(near);
    for (const r of fleet.rockets) if (r.data.beacon === near) r.data.beacon = null;
    sfx.buy();
    hud.toast(`Beacon ${near + 1} picked up. Rockets sent to it work anywhere now`, 'info');
    persist();
    return;
  }
  if (stats.beacons === 0) return;
  if (beacons.placedCount >= stats.beacons) {
    hud.toast('All your beacons are out. Pick one up (B) to move it', 'info', 'beacon-none');
    return;
  }
  const why = beacons.cantPlaceAt(here());
  if (why) {
    hud.toast(why, 'warn', 'beacon-place');
    return;
  }
  const k = beacons.placeAt(here());
  if (k < 0) return;
  sfx.buy();
  hud.toast(`Beacon ${k + 1} placed. Send rockets to it on the fleet board at the landing pad`, 'good');
  persist();
}

function beaconPrompt(): string {
  if (beacons.nearestTo(here(), BEACON_PICKUP_RANGE * (piloting() ? 2 : 1)) >= 0) return 'Press B to pick up the beacon';
  return '';
}

/** What you can do here: dock, rocket and pad, else the magnet and beacon prompts. */
/** On a touch screen the prompts say tap, not press. */
const tapWording = (s: string) => (isTouch ? s.replace(/\bPress ([A-Z])\b/g, 'Tap $1') : s);

function prompt(atDock: boolean, atLocker: boolean): string {
  const flown = fleet.piloted;
  if (flown) {
    if (flown.landing) return 'Landing';
    if (flown.landed) return 'Press E for the rocket bay. F to climb out. Thrust to take off';
    if (flown.canLand()) return 'Press F to land on the berth and sell the load';
    return magnetPrompt() || beaconPrompt();
  }
  if (atDock) return 'Press E to sell your hold and buy parts';
  if (atLocker) return 'Press E to swap tools';
  const near = fleet.nearest(camera.position, BOARD_RANGE);
  const fly = near ? `Press F to fly ${near.name}` : '';
  if (padBerth() >= 0) return fly ? `${fly}. E for the rocket bay` : 'Press E for the rocket bay';
  if (fly) return fly;
  return magnetPrompt() || beaconPrompt();
}

// ---------- debug / tuning (toggle with ~) ----------
const statsPanel = new StatsPanel();
statsPanel.dom.style.display = 'none';
document.body.appendChild(statsPanel.dom);
const gui = new GUI({ title: 'Debug / Tuning (~ to toggle)' });
gui.hide();
const clearAllBut = (keep: number) => {
  while (field.remaining > keep) field.takeSome(field.remaining - keep);
};
const debug = {
  showFps: false,
  give1k: () => (state.credits += 1_000),
  give100k: () => (state.credits += 100_000),
  give10m: () => (state.credits += 10_000_000),
  leaveFive: () => clearAllBut(5),
  clearField: () => clearAllBut(0),
  meteors: () => events.trigger('meteors', camera.position),
  collision: () => events.trigger('collision', camera.position),
  storm: () => events.trigger('storm', camera.position),
  resetSave: () => {
    if (!confirm('Wipe your save, log and licences, and restart?')) return;
    resetting = true;
    clearSave();
    location.reload();
  },
};
const tuning = gui.addFolder('Tuning');
const recompute = () => (stats = computeStats(state.levels, TUNING, state.tool));
tuning.add(TUNING, 'baseGrabCooldown', 0.05, 1, 0.01).onChange(recompute);
tuning.add(TUNING, 'baseReach', 1, 10, 0.1).onChange(recompute);
tuning.add(TUNING, 'baseCargo', 5, 200, 1).onChange(recompute);
tuning.add(TUNING, 'baseSpeed', 2, 30, 0.5).onChange(recompute);
tuning.add(TUNING, 'aimAssistDeg', 0, 20, 0.5);
tuning.add(TUNING, 'clawAimAssistMult', 1, 3, 0.1);
tuning.add(TUNING, 'handPullSpeed', 2, 40, 1);
tuning.add(TUNING, 'magnetSweep', 0, 3, 0.05);
tuning.add(TUNING, 'magnetRate', 1, 200, 1).onChange(recompute);
tuning.add(TUNING, 'magnetDrift', 0, 5, 0.05);
tuning.add(TUNING, 'magnetSense', 20, 400, 5);
const restat = () => fleet.rockets.forEach((r) => r.setLevels());
tuning.add(TUNING, 'rocketSpeed', 2, 60, 0.5).onChange(restat);
tuning.add(TUNING, 'rocketRate', 1, 200, 1).onChange(restat);
tuning.add(TUNING, 'rocketFuel', 10, 1000, 5).onChange(restat);
tuning.add(TUNING, 'rocketIdleBurn', 0, 2, 0.05);
tuning.add(TUNING, 'rocketTurnaround', 0, 20, 0.5);
tuning.add(TUNING, 'rocketChase', 3, 30, 0.5);
tuning.add(TUNING, 'rocketShowBeams').name('Show rocket beams');
const dbg = gui.addFolder('Debug');
dbg.add(debug, 'showFps').onChange((v: boolean) => (statsPanel.dom.style.display = v ? 'block' : 'none'));
dbg.add(debug, 'give1k').name('+1K credits');
dbg.add(debug, 'give100k').name('+100K credits');
dbg.add(debug, 'give10m').name('+10M credits');
dbg.add(debug, 'leaveFive').name('Leave 5 pieces');
dbg.add(debug, 'clearField').name('Clear the field');
const scrap = gui.addFolder('Scrap rendering');
scrap.add(NEAR, 'radius', 3, 40, 0.5).name('Mesh radius, flecks (m)');
scrap.add(NEAR, 'bigRadius', 3, 80, 0.5).name('Mesh radius, scrap (m)');
scrap.add(field.perf, 'nearRadius').name('Radius now').listen().disable();
scrap.add(field.perf, 'bigRadius').name('Scrap radius now').listen().disable();
scrap.add(field.perf, 'near').name('Meshes drawn').listen().disable();
scrap.add(field.perf, 'ms').name('Field ms').listen().disable();
dbg.add(debug, 'meteors').name('Event: meteor shower');
dbg.add(debug, 'collision').name('Event: collision');
dbg.add(debug, 'storm').name('Event: solar storm');
dbg.add(debug, 'resetSave').name('Reset save');

// ---------- save ----------
let resetting = false;
let saveTimer = 0;
window.addEventListener('beforeunload', () => {
  if (!resetting) persist();
});

// ---------- waypoints ----------
const _v = new THREE.Vector3();
const _scrapPos = new THREE.Vector3();
const _buf = new THREE.Vector2();
/** Where a world point lands on screen, mirrored when it is behind the camera. */
function toScreen(p: THREE.Vector3): ScreenPoint {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dist = camera.position.distanceTo(p);
  _v.copy(p).project(camera);
  const behind = _v.z > 1;
  let x = _v.x;
  let y = _v.y;
  if (behind) {
    x = -x;
    y = -y;
  }
  const onScreen = !behind && Math.abs(x) < 0.85 && Math.abs(y) < 0.8;
  if (behind && Math.hypot(x, y) < 1) {
    // Behind you: push the direction out past the screen edge.
    if (Math.hypot(x, y) < 1e-3) y = -1;
    const k = 1 / Math.hypot(x, y);
    x *= k;
    y *= k;
  }
  return { x: (x * 0.5 + 0.5) * w, y: (-y * 0.5 + 0.5) * h, onScreen, dist };
}

/** Event scrap first; otherwise, once only a few pieces are left, the nearest one. */
function beacon(): { label: string; at: ScreenPoint } | null {
  if (events.beacon) return { label: events.beacon.label, at: toScreen(events.beacon.at) };
  if (field.remaining === 0 || field.remaining > FINDER_THRESHOLD) return null;
  const ref = field.nearest(camera.position, Infinity);
  return ref !== null ? { label: 'Scrap', at: toScreen(field.getPos(ref, _scrapPos)) } : null;
}

// ---------- main loop ----------
const timer = new THREE.Timer();
timer.connect(document); // pauses delta while the tab is hidden

function frame(timestamp?: number) {
  requestAnimationFrame(frame);
  statsPanel.begin();
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.05);

  // UI toggles
  if (input.wasPressed('Backquote')) {
    guiOpen = !guiOpen;
    gui.show(guiOpen);
    if (guiOpen) controls.unlock();
    else if (!panelOpen()) lockPointer();
  }
  if (input.wasPressed('KeyM')) hud.toast(sfx.toggleMute() ? 'Sound off' : 'Sound on', 'info', 'mute', 0);
  if (input.wasPressed('KeyN')) hud.toast(music.toggle() ? 'Music on' : 'Music off', 'info', 'music', 0);

  // Paused (the title / pause screen is up): the whole simulation stands still. Only the music plays on.
  if (!overlay.hidden) {
    sfx.setBeam(false);
    sfx.setThrust(false);
    engine.render();
    input.endFrame();
    statsPanel.end();
    return;
  }
  state.playTime += dt;
  const inRocket = piloting();
  const atDock = !inRocket && station.isDocked(camera.position);
  const atLocker = !inRocket && !atDock && station.isAtLocker(camera.position);
  // The rocket bay, where rockets are built and upgraded: from the cockpit on a berth, or on foot at the pad.
  const flownNow = fleet.piloted;
  const bayRocket = flownNow ? (flownNow.landed ? flownNow.index : -1) : padBerth();
  const atBay = bayRocket >= 0;
  const ending = !completeEl.hidden;
  const eKey = input.wasPressed('KeyE');
  if (!ending && input.wasPressed('KeyL')) {
    if (log.isOpen) closeLog();
    else openLog();
  } else if (!ending && !log.isOpen && eKey && (atDock || atBay || atLocker || shop.isOpen)) {
    if (shop.isOpen) closeShop();
    else if (atBay) openShop('bay', false, bayRocket);
    else if (atLocker) openShop('locker');
    else openShop('counter', atDock);
  } else if (input.wasPressed('Escape')) {
    if (log.isOpen) closeLog();
    else if (shop.isOpen) closeShop();
  }

  const playing = controls.isLocked && !panelOpen();

  if (playing && input.wasPressed('KeyF')) rocketKey();
  const flying = piloting();
  document.body.classList.toggle('piloting', flying);
  if (!flying) player.update(dt, input, stats, playing);
  fleet.update(dt, input, camera, playing);
  const flown = fleet.piloted;
  beacons.update(dt);
  if (playing && input.wasPressed('KeyG')) magnetKey();
  if (playing && input.wasPressed('KeyB')) beaconKey();
  if (playing && input.wasPressed('KeyT')) teleportKey();
  const holdN = flown ? Math.ceil(flown.holdUsed()) : cargoCount(state.cargo);
  const holdCap = flown ? flown.stats.cap : stats.cargoCap;
  const full = holdN >= holdCap;
  station.update(dt, atDock, full);
  shield.update(dt);
  // No collecting from inside the station's shield: fly out through it to work the field.
  const shielded = insideShield(camera.position);
  if (playing && !flying && shielded && input.mouseClicked) hud.toast('Tools are off inside the shield. Fly out to collect', 'info', 'shield-tools');
  tools.update(dt, input, stats, playing && !flying && !shielded);
  magnets.update(dt, stats);
  drones.update(dt, droneStats);
  field.update(dt, camera, renderer.getDrawingBufferSize(_buf).y);
  engine.setOrbitTime(field.time);
  updateColony(dt);
  events.update(dt, playing, camera.position);
  particles.update(dt);
  viewmodel.update(
    dt,
    player.thrusting,
    { on: tools.beamOn, range: stats.beamRange, halfAngle: stats.beamHalfAngle },
    cargoCount(state.cargo) / stats.cargoCap,
  );
  sfx.setBeam(tools.beamOn);
  sfx.setThrust(playing && (flown ? flown.thrusting : player.thrusting));

  hud.update(dt, {
    credits: state.credits,
    cargo: holdN,
    cap: holdCap,
    holdName: flown ? `${flown.name} hold` : 'Hold',
    tool: flown ? flown.name : TOOL_NAMES[stats.tool],
    cleared: field.clearedFraction,
    remaining: field.remaining,
    beacon: beacon(),
    docked: flown ? flown.landed || flown.landing : atDock,
    hasTarget: tools.target !== null,
    dock: toScreen(flown ? flown.home : STATION.dock),
    dockLabel: flown ? `Berth ${flown.index + 1}` : 'Dock',
    magnets: magnetHud(),
    fleet: fleetHud(),
    fuel: flown ? flown.fuelShare : null,
    prompt: playing ? tapWording(prompt(atDock, atLocker)) : '',
    targetLabel: playing && !flying ? targetLabel() : '',
    teleports: stats.teleporter ? state.consumables.teleport : null,
  });
  checkComplete(dt);
  shop.render();
  receipt.update(dt, panelOpen());

  saveTimer += dt;
  if (saveTimer > 10) {
    saveTimer = 0;
    persist();
  }

  engine.render();
  input.endFrame();
  statsPanel.end();
}

frame();

// Dev-only handle for automated smoke tests / console poking. Stripped from production builds.
if (import.meta.env.DEV) {
  (window as any).__game = {
    state, field, camera, renderer, controls, tools, input, shop, log, events, buy, sell, persist, magnets, shield, station,
    getStats: () => stats,
    getDroneStats: () => droneStats,
    fleet,
    drones,
    beacons,
    teleportKey,
  };
}
