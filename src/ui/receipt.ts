import { ITEMS, ITEM_IDS, type Cargo } from '../game/economy';
import { fmt } from './format';

const LINE_MS = 60;
const HOLD_S = 3;
const W = 22; // characters per line at 236 px

/** Pad a left and right part to the receipt width. */
function cols(left: string, right: string) {
  return left + ' '.repeat(Math.max(1, W - left.length - right.length)) + right;
}

/**
 * The paper receipt that prints when cargo sells. Lines feed in one at a time from the bottom left,
 * "Paid" lands last (and releases the credits count-up), then it drops away after a few seconds.
 */
export class Receipt {
  private el = document.getElementById('receipt')!;
  private timers: number[] = [];
  private shownFor = -1;
  private onPaid: (() => void) | null = null;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  /** @param onLine called as each line prints (printer sound) */
  constructor(private onLine: (last: boolean) => void = () => {}) {}

  get visible() {
    return !this.el.hidden;
  }

  /**
   * @param gold extra value of gold pieces (before multipliers)
   * @param refinery refinery multiplier; @param licences Salvage Licence multiplier
   */
  print(
    sold: Cargo,
    gold: number,
    refinery: number,
    licences: number,
    paid: number,
    onPaid: () => void,
    /** An extra line before the multipliers, e.g. the rocket's compactor bonus (before multipliers). */
    bonus?: { label: string; value: number },
  ) {
    this.finish(); // a new sale replaces the old receipt
    this.onPaid = onPaid;
    const lines: { text: string; cls?: string }[] = [{ text: 'Scrap received', cls: 'r-head' }, { text: '', cls: 'r-rule' }];
    for (const id of ITEM_IDS) {
      const n = sold[id];
      if (n > 0) lines.push({ text: cols(`${String(n).padStart(2)} ${ITEMS[id].name}`, fmt(n * ITEMS[id].value)) });
    }
    if (gold > 0) lines.push({ text: cols('Gold bonus', `+${fmt(gold)}`) });
    if (bonus && bonus.value > 0) lines.push({ text: cols(bonus.label, `+${fmt(bonus.value)}`) });
    lines.push({ text: '', cls: 'r-rule' });
    if (refinery !== 1) lines.push({ text: cols('Refinery', `x${refinery.toFixed(2)}`) });
    if (licences !== 1) lines.push({ text: cols('Licences', `x${licences.toFixed(2)}`) });
    lines.push({ text: 'Paid', cls: 'r-paid' });

    this.el.replaceChildren();
    this.el.hidden = false;
    this.el.classList.remove('drop');
    this.shownFor = -1;
    const add = (l: (typeof lines)[number], last: boolean) => {
      const div = document.createElement('div');
      div.className = 'r-line ' + (l.cls ?? '');
      if (l.cls === 'r-paid') {
        div.innerHTML = '<span>Paid</span><span></span>';
        div.lastElementChild!.textContent = fmt(paid);
      } else div.textContent = l.text;
      this.el.append(div);
      this.onLine(last);
      if (last) {
        this.onPaid?.();
        this.onPaid = null;
        this.shownFor = 0;
      }
    };
    if (this.reduced.matches) {
      lines.forEach((l, k) => add(l, k === lines.length - 1));
      return;
    }
    lines.forEach((l, k) => this.timers.push(window.setTimeout(() => add(l, k === lines.length - 1), k * LINE_MS)));
  }

  /** Count the on-screen time; stays put while the parts counter is open. */
  update(dt: number, shopOpen: boolean) {
    if (this.shownFor < 0 || shopOpen) return;
    this.shownFor += dt;
    if (this.shownFor > HOLD_S) {
      this.shownFor = -1;
      this.el.classList.add('drop');
      this.timers.push(window.setTimeout(() => (this.el.hidden = true), this.reduced.matches ? 0 : 400));
    }
  }

  /** Cancel any printing in progress, paying out immediately. */
  private finish() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.onPaid?.();
    this.onPaid = null;
  }
}
