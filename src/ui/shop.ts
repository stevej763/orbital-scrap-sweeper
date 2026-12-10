import {
  CONSUMABLES,
  CONSUMABLE_IDS,
  SECTION_NAMES,
  SHOP_SECTIONS,
  TOOL_IDS,
  TOOL_NAMES,
  ROCKET_UPGRADES,
  TUNING,
  UPGRADES,
  UPGRADE_BY_ID,
  activeTool,
  canBuy,
  canBuyConsumable,
  computeStats,
  effectPreview,
  isMaxed,
  isUnlocked,
  isVisible,
  ownsTool,
  upgradeCost,
  withRocketLevels,
  type ConsumableId,
  type Levels,
  type ShopSection,
  type ToolId,
  type UpgradeDef,
  type UpgradeId,
} from '../game/economy';
import type { GameState } from '../game/state';
import { fmt } from './format';
import longBeam from '../../artwork/gear/long-beam.png';
import wideCone from '../../artwork/gear/wide-cone.png';
import bigHold from '../../artwork/gear/big-hold.png';
import jetpack from '../../artwork/gear/jetpack.png';
import magnet from '../../artwork/gear/magnet.png';

const ICONS: Partial<Record<UpgradeId, string>> = {
  beam: longBeam,
  beamRange: longBeam,
  beamPull: longBeam,
  beamSplit: wideCone,
  beamWidth: wideCone,
  cargo: bigHold,
  thrusters: jetpack,
  magnet,
  rocketHold: bigHold,
  rocketEngine: jetpack,
  rocketRange: longBeam,
  rocketPull: longBeam,
  rocketEmitters: wideCone,
  fleetBeacon: magnet,
  orbMagnet: magnet,
  orbSiphon: magnet,
  orbRadius: magnet,
  orbPull: magnet,
};

/** Which menu: the parts counter at the station, the tool locker over it, or the rocket bay on the landing pad. */
export type ShopMode = 'counter' | 'bay' | 'locker';

/** The sale row at the top of the menu: what is in the hold and whether it can be sold here. */
export interface SaleInfo {
  title: string;
  /** Pieces in the hold. */
  count: number;
  /** What they would sell for. */
  value: number;
  /** Selling is only possible at the dock (counter) or with the rocket landed (bay). */
  here: boolean;
  /** Why not, when not `here`. */
  away: string;
}

/** One rocket's line on the fleet board. */
export interface FleetRow {
  name: string;
  /** What it is doing, in words. */
  status: string;
  /** 0..1 */
  hold: number;
  fuel: number;
  haul: number;
  /** Beacon it is sent to (by number), or null for anywhere. */
  beacon: number | null;
}

export interface ShopHooks {
  /** `rocket`: which rocket a per-rocket upgrade is for. */
  buy(id: UpgradeId, rocket?: number): boolean;
  /** The fleet board's rows, one per rocket. */
  fleet(): FleetRow[];
  /** Beacons that are out, by number. */
  beacons(): number[];
  /** Send a rocket to a beacon (null: anywhere). */
  assign(rocket: number, beacon: number | null): void;
  buyItem(id: ConsumableId): boolean;
  close(): void;
  log(): void;
  sell(mode: ShopMode): void;
  sale(mode: ShopMode): SaleInfo;
  /** Change to an owned tool (from the tool locker). */
  pickTool(tool: ToolId): void;
}

/** One line on what a tool does, for the tools panel and the locker. */
function toolSummary(tool: ToolId, s: ReturnType<typeof computeStats>): string {
  const deg = (r: number) => ((r * 2 * 180) / Math.PI).toFixed(0);
  switch (tool) {
    case 'beam':
      return `Reach ${s.beamRange.toFixed(1)} m, ${deg(s.beamHalfAngle)}° cone, ${s.beamRate.toFixed(0)} a second${s.beamSplit > 1 ? `, ${s.beamSplit} clusters at once` : ''}`;
    case 'scoop':
      return `Grab every ${s.grabCooldown.toFixed(2)} s, scoops ${s.scoopRadius.toFixed(1)} m round`;
    default:
      return `Grab every ${s.grabCooldown.toFixed(2)} s, reach ${s.reach.toFixed(1)} m`;
  }
}

const TITLES: Record<ShopMode, string> = { counter: 'Parts counter', bay: 'Rocket bay', locker: 'Tool locker' };

/** The parts counter and the rocket bay. Re-renders from state; buying and selling go through the hooks. */
export class Shop {
  isOpen = false;
  mode: ShopMode = 'counter';
  private el = document.getElementById('shop')!;
  private title = document.getElementById('shop-title')!;
  private saleName = document.getElementById('sale-name')!;
  private saleEffect = document.getElementById('sale-effect')!;
  private saleBtn = document.getElementById('sale-btn') as HTMLButtonElement;
  private saleRow = document.getElementById('shop-sale')!;
  private list = document.getElementById('shop-list')!;
  /** Every tool and its upgrades, down the left of the screen beside the counter and the locker. */
  private toolsPanel = document.getElementById('tools-panel')!;
  private toolsList = document.getElementById('tools-list')!;
  private tabs = document.getElementById('shop-tabs')!;
  /** The parts counter tab showing. Kept between visits. (Tools are sold in the tools panel, not a tab.) */
  private tab: ShopSection = 'suit';
  /** The rocket bay tab showing: a rocket (from 0), or the fleet board. */
  private bayTab: number | 'board' = 0;
  private credits = document.getElementById('shop-credits')!;
  private lastKey = '';
  private flashId: string | null = null;
  /** "N short" labels, updated every frame without a rebuild. */
  private shorts: { el: HTMLElement; cost: number }[] = [];

  constructor(
    private state: GameState,
    private hooks: ShopHooks,
  ) {
    this.tabs.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button[data-tab]') as HTMLButtonElement | null;
      if (!btn) return;
      const t = btn.dataset.tab!;
      if (this.mode === 'bay') this.bayTab = t === 'board' ? 'board' : Number(t);
      else this.tab = t as ShopSection;
      this.lastKey = '';
      this.render();
    });
    const onClick = (e: MouseEvent) => {
      const pick = (e.target as HTMLElement).closest('button[data-tool]') as HTMLButtonElement | null;
      if (pick) {
        hooks.pickTool(pick.dataset.tool as ToolId);
        this.flashId = pick.dataset.tool!;
        return;
      }
      const send = (e.target as HTMLElement).closest('button[data-assign]') as HTMLButtonElement | null;
      if (send) {
        const [rk, b] = send.dataset.assign!.split(':');
        hooks.assign(Number(rk), b === 'any' ? null : Number(b));
        this.lastKey = '';
        return;
      }
      const item = (e.target as HTMLElement).closest('button[data-item]') as HTMLButtonElement | null;
      if (item) {
        const id = item.dataset.item as ConsumableId;
        if (hooks.buyItem(id)) this.flashId = id;
        return;
      }
      const btn = (e.target as HTMLElement).closest('button[data-id]') as HTMLButtonElement | null;
      if (!btn) return;
      const id = btn.dataset.id as UpgradeId;
      const rk = btn.dataset.rocket;
      if (hooks.buy(id, rk === undefined ? undefined : Number(rk))) this.flashId = id;
    };
    this.list.addEventListener('click', onClick);
    this.toolsList.addEventListener('click', onClick);
    this.saleBtn.addEventListener('click', () => {
      if (this.hooks.sale(this.mode).here) this.hooks.sell(this.mode);
    });
    document.getElementById('shop-close')!.addEventListener('click', hooks.close);
    document.getElementById('shop-log')!.addEventListener('click', hooks.log);
  }

  /** `rocket`: in the rocket bay, the rocket to show first. */
  open(mode: ShopMode = 'counter', rocket?: number) {
    this.mode = mode;
    if (mode === 'bay' && rocket !== undefined) this.bayTab = rocket;
    this.title.textContent = TITLES[mode];
    this.isOpen = true;
    this.el.hidden = false;
    document.body.classList.add('shop-open');
    const tools = mode !== 'bay';
    this.toolsPanel.hidden = !tools;
    document.body.classList.toggle('tools-open', tools);
    this.lastKey = '';
    this.render();
  }

  close() {
    this.isOpen = false;
    this.el.hidden = true;
    this.toolsPanel.hidden = true;
    document.body.classList.remove('shop-open', 'tools-open');
  }

  /** Cheap to call every frame: only rebuilds when levels or affordability change. */
  render() {
    if (!this.isOpen) return;
    const { levels, credits } = this.state;
    this.credits.textContent = fmt(credits);
    for (const s of this.shorts) s.el.textContent = `${fmt(s.cost - credits)} short`;
    this.renderSale();

    const { consumables } = this.state;
    const key =
      JSON.stringify(levels) +
      (this.mode === 'bay' ? this.bayKey() : '') +
      JSON.stringify(consumables) +
      `|${this.mode}|${this.tab}|${this.state.tool}|` +
      UPGRADES.map((u) => canBuy(u, levels, credits)).join() +
      CONSUMABLE_IDS.map((id) => canBuyConsumable(CONSUMABLES[id], levels, consumables, credits)).join();
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.shorts = [];
    this.list.replaceChildren();
    this.toolsList.replaceChildren();
    if (this.mode !== 'bay') this.renderTools();

    if (this.mode === 'locker') {
      this.tabs.hidden = true;
      this.renderLocker();
    } else if (this.mode === 'bay') {
      this.renderBay();
    } else {
      this.renderTabs();
      for (const u of this.sectionUpgrades(this.tab)) this.list.append(this.upgradeRow(u));
      if (this.tab === 'station') this.renderConsumables();
    }
    this.flashId = null;
  }

  private sectionUpgrades(section: ShopSection): UpgradeDef[] {
    return UPGRADES.filter((u) => !u.bay && u.section === section && isVisible(u, this.state.levels));
  }

  /** A tool's own upgrades. */
  private toolUpgrades(tool: ToolId): UpgradeDef[] {
    return UPGRADES.filter((u) => u.tool === tool && isVisible(u, this.state.levels));
  }

  /** The first tool not owned yet, if it is on sale (or one step away). */
  private nextTool(): UpgradeDef | null {
    const t = TOOL_IDS.find((id) => !ownsTool(id, this.state.levels));
    const def = t && t !== 'hand' ? UPGRADE_BY_ID[t] : null;
    return def && isVisible(def, this.state.levels) ? def : null;
  }

  /** Tabs with something in them, each marked when it has something you can buy now. */
  private renderTabs() {
    const { levels, credits, consumables } = this.state;
    const shown = SHOP_SECTIONS.filter((sec) => sec !== 'tools' && (this.sectionUpgrades(sec).length > 0 || sec === 'station'));
    if (!shown.includes(this.tab)) this.tab = shown[0];
    this.tabs.hidden = false;
    this.tabs.replaceChildren(
      ...shown.map((sec) => {
        const btn = document.createElement('button');
        btn.className = 'shop-tab' + (sec === this.tab ? ' on' : '');
        btn.dataset.tab = sec;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(sec === this.tab));
        btn.textContent = SECTION_NAMES[sec];
        const buyable =
          this.sectionUpgrades(sec).some((u) => canBuy(u, levels, credits)) ||
          (sec === 'station' && CONSUMABLE_IDS.some((id) => canBuyConsumable(CONSUMABLES[id], levels, consumables, credits)));
        if (buyable) btn.classList.add('can-buy');
        return btn;
      }),
    );
  }

  /** What the rocket bay shows changes with: rocket levels, affordability, and the board's coarse numbers. */
  private bayKey(): string {
    const { credits } = this.state;
    const rk = this.state.rockets.map((r, k) => JSON.stringify(r.levels) + ROCKET_UPGRADES.map((u) => canBuy(u, this.rocketLevels(k), credits)).join());
    const board = this.bayTab === 'board' ? JSON.stringify(this.hooks.fleet().map((f) => [f.status, Math.round(f.hold * 20), Math.round(f.fuel * 20), fmt(f.haul), f.beacon])) + this.hooks.beacons().join() : '';
    return `|${this.bayTab}|` + rk.join('/') + board;
  }

  /** The game's levels with rocket k's own laid over them. */
  private rocketLevels(k: number): Levels {
    return withRocketLevels(this.state.levels, this.state.rockets[k]?.levels ?? {});
  }

  /** The rocket bay: a tab per rocket with its own upgrades, the fleet board, and building the next rocket. */
  private renderBay() {
    const { levels, credits } = this.state;
    const n = Math.min(levels.rocket, this.state.rockets.length);
    if (this.bayTab !== 'board' && (this.bayTab >= n || this.bayTab < 0)) this.bayTab = 0;
    if (n === 0) {
      this.tabs.hidden = true;
      this.list.append(this.upgradeRow(UPGRADE_BY_ID.rocket));
      return;
    }
    this.tabs.hidden = false;
    const tab = (id: string, text: string, on: boolean, buyable: boolean) => {
      const btn = document.createElement('button');
      btn.className = 'shop-tab' + (on ? ' on' : '') + (buyable ? ' can-buy' : '');
      btn.dataset.tab = id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(on));
      btn.textContent = text;
      return btn;
    };
    this.tabs.replaceChildren(
      ...Array.from({ length: n }, (_, k) => tab(String(k), `Rocket ${k + 1}`, this.bayTab === k, ROCKET_UPGRADES.some((u) => canBuy(u, this.rocketLevels(k), credits)))),
      tab('board', 'Fleet board', this.bayTab === 'board', false),
    );
    if (this.bayTab === 'board') {
      this.renderBoard();
    } else {
      const k = this.bayTab;
      const lv = this.rocketLevels(k);
      for (const u of ROCKET_UPGRADES) this.list.append(this.upgradeRow(u, lv, k));
    }
    this.list.append(this.heading('Fleet'));
    this.list.append(this.upgradeRow(UPGRADE_BY_ID.rocket));
  }

  /** One row per rocket: what it is doing, hold and fuel, what it has earned, and where it is sent. */
  private renderBoard() {
    const beacons = this.hooks.beacons();
    this.hooks.fleet().forEach((f, k) => {
      const row = document.createElement('div');
      row.className = 'upgrade fleet-row';
      const info = document.createElement('div');
      info.className = 'upgrade-info';
      const name = document.createElement('div');
      name.className = 'upgrade-name';
      name.textContent = f.name;
      const lv = document.createElement('span');
      lv.className = 'upgrade-level';
      lv.textContent = f.status;
      name.append(lv);
      const effect = document.createElement('div');
      effect.className = 'upgrade-effect';
      effect.textContent = `Hold ${Math.round(f.hold * 100)}% · fuel ${Math.round(f.fuel * 100)}% · earned ${fmt(f.haul)}`;
      info.append(name, effect);
      const send = document.createElement('div');
      send.className = 'fleet-send';
      const opt = (id: string, text: string, on: boolean) => {
        const b = document.createElement('button');
        b.className = 'fleet-opt' + (on ? ' on' : '');
        b.dataset.assign = `${k}:${id}`;
        b.textContent = text;
        return b;
      };
      send.append(opt('any', 'Anywhere', f.beacon === null), ...beacons.map((b) => opt(String(b), `Beacon ${b + 1}`, f.beacon === b)));
      info.append(send);
      row.append(info);
      this.list.append(row);
    });
    if (!beacons.length) {
      const hint = this.state.levels.fleetBeacon > 0 ? 'Place a Fleet Beacon in the rings (B) to send rockets to work round it' : 'Fleet Beacons, from the parts counter, let you send rockets to work in one part of the rings';
      this.list.append(Object.assign(document.createElement('div'), { className: 'shop-note', textContent: hint }));
    }
  }

  /**
   * The tools panel: the tool in use and its upgrades, then the next tool to buy, then the other
   * tools you own (best first) with theirs. Swapping tools happens at the tool locker.
   */
  private renderTools() {
    const { levels } = this.state;
    const inUse = activeTool(levels, this.state.tool);
    const others = TOOL_IDS.filter((t) => t !== inUse && ownsTool(t, levels)).reverse();
    const group = (t: ToolId, using: boolean) => {
      const head = document.createElement('div');
      head.className = 'tool-head plate';
      const name = Object.assign(document.createElement('div'), { className: 'tool-name', textContent: TOOL_NAMES[t] });
      if (using) name.append(Object.assign(document.createElement('span'), { className: 'tool-tag', textContent: 'In use' }));
      const summary = Object.assign(document.createElement('div'), {
        className: 'tool-summary',
        textContent: toolSummary(t, computeStats(levels, TUNING, t)),
      });
      head.append(name, summary);
      this.toolsList.append(head);
      for (const u of this.toolUpgrades(t)) this.toolsList.append(this.upgradeRow(u));
    };
    group(inUse, true);
    const next = this.nextTool();
    if (next) {
      const head = document.createElement('div');
      head.className = 'tool-head plate';
      head.append(Object.assign(document.createElement('div'), { className: 'tool-name', textContent: 'Next tool' }));
      this.toolsList.append(head);
      this.toolsList.append(this.upgradeRow(next));
    }
    for (const t of others) group(t, false);
  }

  /** Every tool owned, with a button to take it out of the locker. */
  private renderLocker() {
    const { levels } = this.state;
    const inUse = activeTool(levels, this.state.tool);
    this.list.append(this.heading('Your tools'));
    for (const t of TOOL_IDS) {
      if (!ownsTool(t, levels)) continue;
      const row = document.createElement('div');
      row.className = 'upgrade tool-pick' + (t === inUse ? ' in-use' : '');
      if (t === this.flashId) row.classList.add('flash');
      row.append(this.icon(t === 'hand' ? undefined : (t as UpgradeId)));
      const info = document.createElement('div');
      info.className = 'upgrade-info';
      const name = document.createElement('div');
      name.className = 'upgrade-name';
      name.textContent = TOOL_NAMES[t];
      const effect = document.createElement('div');
      effect.className = 'upgrade-effect';
      effect.textContent = toolSummary(t, computeStats(levels, TUNING, t));
      info.append(name, effect);
      row.append(info);
      if (t === inUse) {
        row.append(Object.assign(document.createElement('div'), { className: 'upgrade-max', textContent: 'Using' }));
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn-buy';
        btn.dataset.tool = t;
        btn.textContent = 'Use';
        row.append(btn);
      }
      this.list.append(row);
    }
    if (TOOL_IDS.every((t) => t === 'hand' || !ownsTool(t, levels))) {
      this.list.append(Object.assign(document.createElement('div'), { className: 'shop-note', textContent: 'Buy new tools from the list on the left, here or at the parts counter (Tab)' }));
    }
  }

  private heading(text: string): HTMLElement {
    return Object.assign(document.createElement('div'), { className: 'shop-section', textContent: text });
  }

  private icon(id?: UpgradeId): HTMLElement {
    const src = id && ICONS[id];
    const img = document.createElement(src ? 'img' : 'div');
    img.className = 'upgrade-icon';
    if (src) (img as HTMLImageElement).src = src;
    return img;
  }

  /** `levels`/`rocket`: for a per-rocket upgrade, that rocket's levels over the game's, and which rocket. */
  private upgradeRow(u: UpgradeDef, levels: Levels = this.state.levels, rocket?: number): HTMLElement {
    const { credits } = this.state;
    const lvl = levels[u.id];
    const unlocked = isUnlocked(u, levels);
    const maxed = isMaxed(u, levels);
    const cost = upgradeCost(u, lvl);
    const affordable = canBuy(u, levels, credits);

    const row = document.createElement('div');
    row.className = 'upgrade' + (maxed || affordable ? '' : ' off');
    if (u.id === this.flashId) row.classList.add('flash');
    const desc = u.desc.replace(/^(TOOL|STATION): /, '').replace(/\.$/, '');
    row.title = desc.charAt(0).toUpperCase() + desc.slice(1);
    row.append(this.icon(u.id));

    const info = document.createElement('div');
    info.className = 'upgrade-info';
    const name = document.createElement('div');
    name.className = 'upgrade-name';
    name.textContent = u.name;
    if (u.kind === 'levelled') {
      const lv = document.createElement('span');
      lv.className = 'upgrade-level';
      lv.textContent = `Level ${lvl} of ${u.maxLevel}`;
      name.append(lv);
    }
    const effect = document.createElement('div');
    effect.className = 'upgrade-effect';
    if (!unlocked) effect.textContent = `Needs ${UPGRADE_BY_ID[u.requires!].name}`;
    else if (u.kind !== 'levelled') effect.textContent = row.title;
    else {
      const e = effectPreview(u.id, levels);
      effect.textContent = maxed ? `${e.label} ${e.cur}` : `${e.label} ${e.cur} to ${e.next}`;
    }
    info.append(name, effect);
    row.append(info);

    if (maxed) {
      const max = document.createElement('div');
      max.className = 'upgrade-max';
      max.textContent = u.kind === 'station' ? 'Built' : u.kind === 'levelled' ? 'Max' : 'Owned';
      row.append(max);
    } else if (affordable) {
      const btn = document.createElement('button');
      btn.className = 'btn-buy';
      btn.dataset.id = u.id;
      if (rocket !== undefined) btn.dataset.rocket = String(rocket);
      btn.textContent = fmt(cost);
      row.append(btn);
    } else {
      const price = document.createElement('div');
      price.className = 'upgrade-price';
      price.innerHTML = `<span class="num">${fmt(cost)}</span>`;
      if (unlocked) {
        const short = document.createElement('span');
        short.className = 'short';
        short.textContent = `${fmt(cost - credits)} short`;
        price.append(short);
        this.shorts.push({ el: short, cost });
      }
      row.append(price);
    }
    return row;
  }

  /** The hold and its Sell button. Cheap: text and one flag, every frame. */
  private renderSale() {
    // Nothing to sell at the locker, or in the rocket bay: rockets sell their loads as they land.
    const none = this.mode !== 'counter';
    this.saleRow.hidden = none;
    if (none) return;
    const s = this.hooks.sale(this.mode);
    const can = s.here && s.count > 0;
    this.saleName.textContent = s.title;
    this.saleEffect.textContent =
      s.count === 0 ? 'Empty' : `${fmt(s.count)} ${s.count === 1 ? 'piece' : 'pieces'} for ${fmt(s.value)}` + (s.here ? '' : `. ${s.away}`);
    this.saleBtn.disabled = !can;
    this.saleRow.classList.toggle('off', !can);
  }

  /** Supplies you buy one at a time and use up, sold once their station part is built. */
  private renderConsumables() {
    const { levels, credits, consumables } = this.state;
    const defs = CONSUMABLE_IDS.map((id) => CONSUMABLES[id]).filter((d) => levels[d.requires] > 0);
    if (!defs.length) return;
    const head = document.createElement('div');
    head.className = 'shop-section';
    head.textContent = 'Supplies';
    this.list.append(head);
    for (const d of defs) {
      const n = consumables[d.id];
      const full = n >= d.max;
      const affordable = canBuyConsumable(d, levels, consumables, credits);
      const row = document.createElement('div');
      row.className = 'upgrade' + (full || affordable ? '' : ' off');
      if (d.id === this.flashId) row.classList.add('flash');
      row.append(Object.assign(document.createElement('div'), { className: 'upgrade-icon' }));
      const info = document.createElement('div');
      info.className = 'upgrade-info';
      const name = document.createElement('div');
      name.className = 'upgrade-name';
      name.textContent = d.name;
      const lv = document.createElement('span');
      lv.className = 'upgrade-level';
      lv.textContent = `${n} of ${d.max} carried`;
      name.append(lv);
      const effect = document.createElement('div');
      effect.className = 'upgrade-effect';
      effect.textContent = d.desc;
      info.append(name, effect);
      row.append(info);
      if (full) {
        row.append(Object.assign(document.createElement('div'), { className: 'upgrade-max', textContent: 'Full' }));
      } else if (affordable) {
        const btn = document.createElement('button');
        btn.className = 'btn-buy';
        btn.dataset.item = d.id;
        btn.textContent = fmt(d.cost);
        row.append(btn);
      } else {
        const price = document.createElement('div');
        price.className = 'upgrade-price';
        price.innerHTML = `<span class="num">${fmt(d.cost)}</span>`;
        const short = document.createElement('span');
        short.className = 'short';
        short.textContent = `${fmt(d.cost - credits)} short`;
        price.append(short);
        this.shorts.push({ el: short, cost: d.cost });
        row.append(price);
      }
      this.list.append(row);
    }
  }
}
