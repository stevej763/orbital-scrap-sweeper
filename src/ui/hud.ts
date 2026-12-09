import { ITEMS, type ItemId } from '../game/economy';
import { fmt } from './format';

export interface ScreenPoint {
  /** Screen pixels (mirrored if behind the camera). */
  x: number;
  y: number;
  onScreen: boolean;
  dist: number;
}

/** Below this many pieces left, the HUD points you at the nearest one. */
export const FINDER_THRESHOLD = 30;

export interface HudData {
  credits: number;
  cargo: number;
  cap: number;
  /** 'Hold', or 'Rocket hold' while piloting. */
  holdName: string;
  /** Name on the tool plate. */
  tool: string;
  cleared: number;
  remaining: number;
  /** A labelled waypoint: bonus scrap from an event, or the nearest piece near the end. */
  beacon: { label: string; at: ScreenPoint } | null;
  docked: boolean;
  hasTarget: boolean;
  dock: ScreenPoint;
  /** What the green waypoint points at: the dock, or the landing pad while flying the rocket. */
  dockLabel: string;
  /** Placed orbital magnets and where they are. */
  magnets: { at: ScreenPoint; near: boolean }[];
  /** Rockets you are not in, and placed Fleet Beacons: labelled waypoints. */
  fleet: { label: string; at: ScreenPoint }[];
  /** Fuel left (0..1) in the rocket you fly, or null on foot. */
  fuel: number | null;
  /** Teleports carried, or null before the teleporter pad is built. */
  teleports: number | null;
  /** Context prompt under the crosshair (dock, rocket, magnet controls). */
  prompt: string;
  /** What the crosshair is on, when it is worth saying (a Stardust Cluster and how much is left). */
  targetLabel: string;
}

const ARROW =
  '<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 L20 12 H15 V21 H9 V12 H4 Z" fill="currentColor" /></svg>';

const $ = (id: string) => document.getElementById(id)!;
const SEGMENTS = 10;
const MAX_POPS = 3;

export class Hud {
  private creditsNum = $('hud-credits-num');
  private cargo = $('hud-cargo');
  private cargoLabel = $('hud-cargo-label');
  private cargoNum = $('hud-cargo-num');
  private segs: HTMLElement[] = [];
  private tool = $('hud-tool');
  private teleports = $('hud-teleports');
  private field = $('hud-field');
  private prompt = $('hud-prompt');
  private targetLabel = $('hud-target');
  private crosshair = $('crosshair');
  private marker = $('dock-marker');
  private dockDist = $('dock-dist');
  private dockLabel = $('dock-label');
  private scrapMarker = $('scrap-marker');
  private scrapDist = $('scrap-dist');
  private scrapLabel = $('scrap-label');
  private toasts = $('toasts');
  private pops = $('pops');
  private magnetBox = $('magnet-markers');
  private fleetBox = $('fleet-markers');
  private fleetMarkers: { el: HTMLElement; label: HTMLElement; dist: HTMLElement }[] = [];
  private fuel = $('hud-fuel');
  private fuelBar = document.querySelector('#hud-fuel-bar i') as HTMLElement;
  private magnetMarkers: { el: HTMLElement; dist: HTMLElement }[] = [];
  /** Credits as currently displayed; counts up towards the real value. */
  shownCredits = 0;
  /** Credits held back from the display until the receipt's "Paid" line lands. */
  creditsHold = 0;
  private pending = new Map<ItemId, number>();
  private popTimer = 0;
  private toastTimes = new Map<string, number>();

  constructor() {
    const segBox = $('hud-cargo-segs');
    for (let k = 0; k < SEGMENTS; k++) this.segs.push(segBox.appendChild(document.createElement('i')));
  }

  /** Show a toast. `key` throttles repeats of the same message. */
  toast(text: string, kind: 'info' | 'good' | 'warn' | 'big' = 'info', key?: string, throttle = 3) {
    const now = performance.now() / 1000;
    if (key) {
      if (now - (this.toastTimes.get(key) ?? -999) < throttle) return;
      this.toastTimes.set(key, now);
    }
    const el = document.createElement('div');
    el.className = `sign toast toast-${kind}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => el.classList.add('out'), kind === 'big' ? 3500 : 2500);
    setTimeout(() => el.remove(), kind === 'big' ? 4000 : 3000);
  }

  /** Aggregate pickups into small "Bolt +5" signs. Gold pieces get their own sign. */
  collect(type: ItemId, gold = false, n = 1) {
    if (gold) {
      const el = document.createElement('div');
      el.className = 'sign pop pop-gold';
      el.append(`Gold ${ITEMS[type].name}`);
      const b = document.createElement('b');
      b.textContent = `+${fmt(ITEMS[type].value * 10)}`;
      el.append(b);
      this.pops.appendChild(el);
      setTimeout(() => el.remove(), 1600);
      return;
    }
    this.pending.set(type, (this.pending.get(type) ?? 0) + n);
  }

  private flushPops() {
    for (const [type, n] of this.pending) {
      const el = document.createElement('div');
      el.className = 'sign pop';
      el.append(ITEMS[type].name);
      const gain = document.createElement('b');
      gain.textContent = `+${fmt(n * ITEMS[type].value)}`;
      el.append(gain);
      this.pops.appendChild(el);
      setTimeout(() => el.remove(), 1000);
    }
    this.pending.clear();
    while (this.pops.children.length > MAX_POPS) this.pops.firstChild!.remove();
  }

  update(dt: number, d: HudData) {
    this.popTimer += dt;
    if (this.popTimer > 0.2) {
      this.popTimer = 0;
      this.flushPops();
    }
    // Credits count up smoothly.
    const target = d.credits - this.creditsHold;
    this.shownCredits += (target - this.shownCredits) * (1 - Math.exp(-6 * dt));
    if (Math.abs(target - this.shownCredits) < 1) this.shownCredits = target;
    this.creditsNum.textContent = fmt(this.shownCredits);

    const full = d.cargo >= d.cap;
    this.cargo.classList.toggle('full', full);
    this.cargoLabel.textContent = full ? `${d.holdName} full` : d.holdName;
    this.cargoNum.textContent = `${fmt(d.cargo)} / ${fmt(d.cap)}`;
    const filled = Math.min(1, d.cargo / d.cap) * SEGMENTS;
    this.segs.forEach((s, k) => s.style.setProperty('--f', String(Math.max(0, Math.min(1, filled - k)))));

    this.tool.textContent = d.tool;
    // Floor, so it never shows 100% while a piece is still out there.
    const progress =
      d.remaining === 0
        ? '100% clear'
        : d.remaining <= FINDER_THRESHOLD
          ? `${d.remaining} ${d.remaining === 1 ? 'piece' : 'pieces'} left`
          : `${(Math.floor(d.cleared * 1000) / 10).toFixed(1)}% clear · ${d.remaining.toLocaleString('en-US')} left`;
    this.field.textContent = progress;
    this.teleports.textContent = d.teleports === null ? '' : `Teleports ${d.teleports} (T)`;
    this.crosshair.classList.toggle('has-target', d.hasTarget);
    this.crosshair.classList.toggle('full', full);
    this.prompt.textContent = d.prompt;
    if (this.targetLabel.textContent !== d.targetLabel) this.targetLabel.textContent = d.targetLabel;
    this.dockLabel.textContent = d.dockLabel;
    this.marker.classList.toggle('urgent', full);
    this.dockDist.textContent = `${d.dock.dist.toFixed(0)} m`;
    this.placeMarker(this.marker, d.docked ? null : d.dock);
    if (d.beacon) {
      this.scrapLabel.textContent = d.beacon.label;
      this.scrapDist.textContent = `${d.beacon.at.dist.toFixed(0)} m`;
    }
    this.placeMarker(this.scrapMarker, d.beacon?.at ?? null);
    this.updateMagnets(d.magnets);
    this.updateFleet(d.fleet);
    this.fuel.hidden = d.fuel === null;
    if (d.fuel !== null) {
      this.fuelBar.style.setProperty('--f', String(d.fuel));
      this.fuel.classList.toggle('low', d.fuel <= 0.25);
    }
  }

  private updateFleet(list: HudData['fleet']) {
    while (this.fleetMarkers.length < list.length) {
      const el = document.createElement('div');
      el.className = 'sign sign-white magnet-marker';
      el.innerHTML = `${ARROW}<span class="label"></span><span class="num dist"></span>`;
      this.fleetBox.append(el);
      this.fleetMarkers.push({ el, label: el.querySelector('.label')!, dist: el.querySelector('.dist')! });
    }
    this.fleetMarkers.forEach((m, k) => {
      const g = list[k];
      if (!g || g.at.dist < 6) {
        this.placeMarker(m.el, null);
        return;
      }
      if (m.label.textContent !== g.label) m.label.textContent = g.label;
      m.dist.textContent = `${g.at.dist.toFixed(0)} m`;
      this.placeMarker(m.el, g.at);
    });
  }

  private updateMagnets(list: HudData['magnets']) {
    while (this.magnetMarkers.length < list.length) {
      const el = document.createElement('div');
      el.className = 'sign sign-white magnet-marker';
      el.innerHTML = `${ARROW}<span>Magnet</span><span class="num dist"></span>`;
      this.magnetBox.append(el);
      this.magnetMarkers.push({ el, dist: el.querySelector('.dist')! });
    }
    this.magnetMarkers.forEach((m, k) => {
      const g = list[k];
      if (!g) {
        this.placeMarker(m.el, null);
        return;
      }
      m.dist.textContent = `${g.at.dist.toFixed(0)} m`;
      this.placeMarker(m.el, g.near ? null : g.at);
    });
  }

  /** Sit just below the point when it is on screen; otherwise pin to the edge, pointing at it. */
  private placeMarker(m: HTMLElement, at: ScreenPoint | null) {
    m.style.display = at ? 'flex' : 'none';
    if (!at) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    let x: number;
    let y: number;
    let angle: number;
    if (at.onScreen) {
      x = at.x - mw / 2;
      y = at.y + 18;
      angle = 0;
    } else {
      // Pin to the screen edge, arrow pointing towards the dock.
      const dx = at.x - w / 2;
      const dy = at.y - h / 2;
      angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const mx = w / 2 - mw / 2 - 24;
      const my = h / 2 - mh / 2 - 24;
      const s = Math.min(mx / Math.max(Math.abs(dx), 1e-6), my / Math.max(Math.abs(dy), 1e-6));
      x = w / 2 + dx * s - mw / 2;
      y = h / 2 + dy * s - mh / 2;
    }
    x = Math.max(24, Math.min(w - mw - 24, x));
    y = Math.max(24, Math.min(h - mh - 24, y));
    m.style.transform = `translate(${x}px, ${y}px)`;
    m.style.setProperty('--angle', `${angle}deg`);
  }
}
