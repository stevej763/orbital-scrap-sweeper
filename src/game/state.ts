import { ITEM_IDS, emptyCargo, emptyConsumables, emptyLevels, type Cargo, type Consumables, type ItemId, type Levels, type RocketLevels, type ToolId } from './economy';
import type { FieldSave } from './fieldsave';

export interface GameState {
  credits: number;
  cargo: Cargo;
  levels: Levels;
  totalCollected: number;
  totalEarned: number;
  playTime: number;
  /** Tutorial progress: 0 = never grabbed, 1 = grabbed, 2 = sold, 3 = opened shop. */
  tutorial: number;
  /** The finite scrap field: its seed and what has been taken. Absent until first saved. */
  field?: FieldSave;
  /** Set once the field is 100% clear and the last load is sold. */
  completed: boolean;
  /** Extra value (before multipliers) of gold pieces currently in the hold. */
  cargoGold: number;
  /** Collection log: pieces and gold variants ever collected. Kept through decommissioning. */
  log: Record<ItemId, LogEntry>;
  /** Salvage Licences from decommissioning: permanent sale bonus. */
  licences: number;
  decommissions: number;
  /** Consumables carried (Teleports...). */
  consumables: Consumables;
  /** Orbital magnets placed in the field. */
  magnets: PlacedMagnet[];
  /** The rocket fleet, in berth order (one per level of the `rocket` upgrade). */
  rockets: RocketSave[];
  /** Sweeper Drones, in order (one per level of the `drones` upgrade): where each is and what it carries. */
  drones: DroneSave[];
  /** Fleet Beacons placed in the rings, by number (null: that one isn't out). */
  beacons: (PlacedMagnet | null)[];
  /** The tool picked at the dock. null (or not owned): the best tool owned. */
  tool: ToolId | null;
  /** Units sold but not yet landed on the planet by a freighter (waiting at the port, or in the air). */
  freight: number;
  /** Units the freighters have landed on the planet this run: drives the colony's growth. */
  delivered: number;
}

/** What a rocket's autopilot is doing. */
export type RocketMode = 'docked' | 'outbound' | 'collecting' | 'sweeping' | 'returning' | 'landing';

export interface RocketSave {
  pos: [number, number, number];
  quat: [number, number, number, number];
  /** The rocket's own hold, sold as soon as it lands on its berth. */
  cargo: Cargo;
  cargoGold: number;
  boarded: boolean;
  /** Sitting on its berth. */
  landed?: boolean;
  /** Its own upgrade levels (the per-rocket upgrades). */
  levels: RocketLevels;
  /** Seconds of thrust left in the tank. */
  fuel: number;
  mode: RocketMode;
  /** The Fleet Beacon it works round (index into state.beacons), or null for anywhere. */
  beacon: number | null;
  /** Credits its loads have sold for, all told. */
  haul: number;
}

export interface DroneSave {
  pos: [number, number, number];
  /** Its little hold, sold when it unloads at a drop-off. */
  cargo: Cargo;
  cargoGold: number;
}

export interface PlacedMagnet {
  /** Distance from the planet's axis, height, and current angle round the planet. */
  r: number;
  y: number;
  angle: number;
}

export interface LogEntry {
  n: number;
  gold: number;
}

export function emptyLog(): Record<ItemId, LogEntry> {
  return Object.fromEntries(ITEM_IDS.map((id) => [id, { n: 0, gold: 0 }])) as Record<ItemId, LogEntry>;
}

/** What survives decommissioning the station. */
export type Carry = Pick<GameState, 'log' | 'licences' | 'decommissions'>;

export function newState(carry?: Carry): GameState {
  return {
    credits: 0,
    cargo: emptyCargo(),
    levels: emptyLevels(),
    totalCollected: 0,
    totalEarned: 0,
    playTime: 0,
    tutorial: 0,
    completed: false,
    cargoGold: 0,
    log: carry?.log ?? emptyLog(),
    licences: carry?.licences ?? 0,
    decommissions: carry?.decommissions ?? 0,
    magnets: [],
    rockets: [],
    drones: [],
    beacons: [],
    tool: null,
    consumables: emptyConsumables(),
    freight: 0,
    delivered: 0,
  };
}

type Handler = (...args: any[]) => void;

/** Tiny event bus. Events: 'levels' (upgrade bought), 'toast' (text, kind). */
export class Bus {
  private handlers = new Map<string, Handler[]>();
  on(evt: string, h: Handler) {
    const list = this.handlers.get(evt) ?? [];
    list.push(h);
    this.handlers.set(evt, list);
  }
  emit(evt: string, ...args: unknown[]) {
    for (const h of this.handlers.get(evt) ?? []) h(...args);
  }
}
