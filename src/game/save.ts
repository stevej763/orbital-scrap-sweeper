import { ROCKET_UPGRADES, UPGRADE_BY_ID, emptyCargo, emptyConsumables, emptyLevels, type Levels, type RocketLevels, type UpgradeId } from './economy';
import { emptyLog, newState, type DroneSave, type GameState, type PlacedMagnet, type RocketMode, type RocketSave } from './state';

const KEY = 'orbital-scrap-sweeper/save-v2';
/** Saves from before the per-tool economy and the 3.5M field. They start over, keeping the log and licences. */
const OLD_KEY = 'orbital-scrap-sweeper/save-v1';

export function saveGame(state: GameState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch {
    // storage full / disabled: ignore
  }
}

/** `restarted`: an old save was replaced by a fresh game (log and licences kept). */
export function loadGame(): { state: GameState; offlineSeconds: number; restarted?: boolean } | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fromOldSave();
    const data = JSON.parse(raw);
    const base = newState();
    // Merge so saves from older versions pick up any new fields.
    const state: GameState = {
      ...base,
      ...data,
      cargo: { ...emptyCargo(), ...data.cargo },
      levels: knownLevels(data.levels),
      consumables: { ...emptyConsumables(), ...data.consumables },
      magnets: placedList(data.magnets),
      beacons: Array.isArray(data.beacons) ? data.beacons.map((b: any) => (b ? { r: b.r, y: b.y, angle: b.angle } : null)) : [],
      rockets: [],
      drones: droneList(data.drones),
      log: Object.fromEntries(Object.entries(emptyLog()).map(([id, e]) => [id, { ...e, ...data.log?.[id] }])) as GameState['log'],
    };
    delete (state as any).savedAt;
    delete (state as any).rocket;
    migrateRockets(state, data);
    // Rockets bought before the landing pad existed get the pad they now need.
    if (state.levels.rocket > 0) state.levels.landingPad = 1;
    // The landing pad now comes with its first rocket.
    if (state.levels.landingPad > 0 && state.levels.rocket === 0) state.levels.rocket = 1;
    // Saves from before the colony: -1 asks main.ts to work out what has been sold so far.
    if (typeof data.delivered !== 'number') state.delivered = -1;
    if (typeof data.freight !== 'number') state.freight = 0;
    const offlineSeconds = data.savedAt ? Math.max(0, (Date.now() - data.savedAt) / 1000) : 0;
    return { state, offlineSeconds };
  } catch {
    return null;
  }
}

/** Saved upgrade levels, minus any the game no longer has (Sweeper Drones, the Drone Bay). */
function knownLevels(saved: unknown): Levels {
  const levels = emptyLevels();
  if (saved && typeof saved === 'object') {
    for (const id of Object.keys(levels) as UpgradeId[]) {
      const v = (saved as Record<string, unknown>)[id];
      if (typeof v === 'number' && Number.isFinite(v)) levels[id] = Math.max(0, Math.min(v, UPGRADE_BY_ID[id].maxLevel));
    }
  }
  return levels;
}

function droneList(saved: unknown): DroneSave[] {
  if (!Array.isArray(saved)) return [];
  return saved
    .filter((d: any) => d && Array.isArray(d.pos) && d.pos.length === 3)
    .map((d: any) => ({ pos: d.pos, cargo: { ...emptyCargo(), ...d.cargo }, cargoGold: d.cargoGold ?? 0 }));
}

function placedList(saved: unknown): PlacedMagnet[] {
  return Array.isArray(saved) ? saved.map((m: any) => ({ r: m.r, y: m.y, angle: m.angle })) : [];
}

function rocketFrom(r: any, levels: RocketLevels): RocketSave | null {
  if (!r || !Array.isArray(r.pos) || !Array.isArray(r.quat)) return null;
  const mode: RocketMode = ['docked', 'outbound', 'collecting', 'sweeping', 'returning', 'landing'].includes(r.mode) ? r.mode : r.landed ? 'docked' : 'returning';
  return {
    pos: r.pos,
    quat: r.quat,
    cargo: { ...emptyCargo(), ...r.cargo },
    cargoGold: r.cargoGold ?? 0,
    boarded: !!r.boarded,
    landed: !!r.landed,
    levels,
    fuel: typeof r.fuel === 'number' ? r.fuel : Infinity,
    // A landing can't be picked up half-way: start the approach again.
    mode: mode === 'landing' ? 'returning' : mode,
    beacon: typeof r.beacon === 'number' ? r.beacon : null,
    haul: r.haul ?? 0,
  };
}

/**
 * The rocket fleet from a save. Saves from before the fleet had one `rocket` whose upgrades were
 * global levels: it becomes the first rocket of the fleet and takes those levels with it. The fuel
 * left in a tank (Infinity here: full) is capped when the rocket is built.
 */
export function migrateRockets(state: GameState, data: any) {
  if (Array.isArray(data.rockets)) {
    state.rockets = data.rockets
      .map((r: any) => rocketFrom(r, Object.fromEntries(ROCKET_UPGRADES.map((u) => [u.id, Number(r?.levels?.[u.id]) || 0]))))
      .filter((r: RocketSave | null): r is RocketSave => r !== null);
  } else if (data.rocket) {
    const own: RocketLevels = Object.fromEntries(ROCKET_UPGRADES.map((u) => [u.id, state.levels[u.id]]));
    const r = rocketFrom(data.rocket, own);
    state.rockets = r ? [r] : [];
    state.levels.rocket = Math.min(state.levels.rocket, 1);
  }
  // Per-rocket upgrades are never global levels.
  for (const u of ROCKET_UPGRADES) state.levels[u.id] = 0;
  state.rockets.length = Math.min(state.rockets.length, state.levels.rocket);
  for (const r of state.rockets) if (r.beacon !== null && !state.beacons[r.beacon]) r.beacon = null;
}

/** A fresh game carrying over what decommissioning keeps from a v1 save, if there is one. */
function fromOldSave(): { state: GameState; offlineSeconds: number; restarted: boolean } | null {
  const raw = localStorage.getItem(OLD_KEY);
  if (!raw) return null;
  const data = JSON.parse(raw);
  const log = Object.fromEntries(Object.entries(emptyLog()).map(([id, e]) => [id, { ...e, ...data.log?.[id] }])) as GameState['log'];
  const state = newState({ log, licences: data.licences ?? 0, decommissions: data.decommissions ?? 0 });
  saveGame(state);
  localStorage.removeItem(OLD_KEY);
  return { state, offlineSeconds: 0, restarted: true };
}

export function clearSave() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(OLD_KEY);
}
