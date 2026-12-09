import { ITEMS, ITEM_IDS, itemTier, type ItemId } from '../game/economy';
import { GOLD_MULT } from '../game/debris';
import type { GameState } from '../game/state';
import { fmt } from './format';
import nut from '../../artwork/scrap/nut.png';
import bolt from '../../artwork/scrap/bolt.png';
import can from '../../artwork/scrap/can.png';
import gear from '../../artwork/scrap/gear.png';
import shard from '../../artwork/scrap/solar-shard.png';
import tank from '../../artwork/scrap/fuel-tank.png';
import dish from '../../artwork/scrap/dish.png';
import core from '../../artwork/scrap/satellite.png';

const ICONS: Partial<Record<ItemId, string>> = { nut, bolt, can, gear, shard, tank, dish, core };
const TIER_CLASS = ['t1', 't2', 't3', 't4'];

/** Every scrap type and its gold variant: found or not yet. */
export class CollectionLog {
  isOpen = false;
  private el = document.getElementById('log')!;
  private grid = document.getElementById('log-grid')!;
  private progress = document.getElementById('log-progress')!;

  constructor(
    private state: GameState,
    onClose: () => void,
  ) {
    document.getElementById('log-close')!.addEventListener('click', onClose);
  }

  /** How many of the 2 x 9 entries (each type, and its gold variant) have been found. */
  get found() {
    return ITEM_IDS.reduce((s, id) => s + (this.state.log[id].n > 0 ? 1 : 0) + (this.state.log[id].gold > 0 ? 1 : 0), 0);
  }

  open() {
    this.isOpen = true;
    this.el.hidden = false;
    document.body.classList.add('log-open');
    this.render();
  }

  close() {
    this.isOpen = false;
    this.el.hidden = true;
    document.body.classList.remove('log-open');
  }

  render() {
    this.progress.textContent = `${this.found} of ${ITEM_IDS.length * 2}`;
    this.grid.replaceChildren(
      ...ITEM_IDS.map((id) => {
        const e = this.state.log[id];
        const known = e.n > 0;
        const card = document.createElement('div');
        card.className = `log-card ${known ? '' : 'unknown'}`;
        const icon = ICONS[id];
        const pic = document.createElement(icon ? 'img' : 'div');
        pic.className = icon ? 'log-icon' : 'log-icon fleck';
        if (icon) (pic as HTMLImageElement).src = icon;
        const name = document.createElement('div');
        name.className = 'log-name';
        name.textContent = known ? ITEMS[id].name : 'Not found yet';
        const value = document.createElement('div');
        value.className = `log-value num ${TIER_CLASS[itemTier(id)]}`;
        value.textContent = known ? fmt(ITEMS[id].value) : '?';
        const count = document.createElement('div');
        count.className = 'log-count';
        count.textContent = known ? `Collected ${fmt(e.n)}` : '';
        const gold = document.createElement('div');
        gold.className = `log-gold ${e.gold ? 'found' : ''}`;
        gold.textContent = e.gold ? `Gold x${GOLD_MULT}: ${fmt(e.gold)} found` : 'Gold: not found';
        card.append(pic, name, value, count, gold);
        return card;
      }),
    );
  }
}
