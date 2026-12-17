import * as THREE from 'three';
import type { Input } from './input';

/** A phone or tablet: touch is the main input. `?touch=1` forces it on (to try it on a desktop). */
export const isTouch =
  /[?&]touch=1\b/.test(location.search) ||
  (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches);

/** What main.ts needs from either PointerLockControls or the touch stand-in. */
export interface LookControls {
  readonly isLocked: boolean;
  lock(): void;
  unlock(): void;
  addEventListener(type: 'lock' | 'unlock', listener: () => void): void;
}

/**
 * Stands in for PointerLockControls on a touch screen, where there is no pointer lock: "locked"
 * just means playing (not paused), and dragging a thumb turns the camera.
 */
export class TouchLook extends THREE.EventDispatcher<{ lock: object; unlock: object }> implements LookControls {
  isLocked = false;
  /** Radians per pixel dragged. */
  sensitivity = 0.0042;
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private camera: THREE.Camera) {
    super();
  }

  lock() {
    if (this.isLocked) return;
    this.isLocked = true;
    this.dispatchEvent({ type: 'lock' });
  }

  unlock() {
    if (!this.isLocked) return;
    this.isLocked = false;
    this.dispatchEvent({ type: 'unlock' });
  }

  look(dx: number, dy: number) {
    if (!this.isLocked) return;
    const e = this.euler.setFromQuaternion(this.camera.quaternion);
    e.y -= dx * this.sensitivity;
    e.x = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, e.x - dy * this.sensitivity));
    this.camera.quaternion.setFromEuler(e);
  }
}

const STICK_RADIUS = 55;
const DEAD = 0.28;

/**
 * Builds the on-screen controls and feeds them into `input` as the keys and mouse button the game
 * already reads. Left thumb: a floating stick (WASD). Right thumb: drag anywhere to look; the big
 * button fires (and dragging from it still looks round); the rest are the key presses.
 */
export function setupTouchUI(input: Input, look: TouchLook, pause: () => void) {
  document.body.classList.add('touch');
  // Android can lock to landscape (once fullscreen or installed); iOS Safari ignores this, so CSS asks instead.
  (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div id="t-look"></div>
    <div id="t-stick"><i id="t-stick-knob"></i></div>
    <button id="t-fire" data-fire>Grab</button>
    <button class="t-hold" data-key="Space">Up</button>
    <button class="t-hold" data-key="KeyC">Down</button>
    <button class="t-hold" data-key="ShiftLeft">Boost</button>
    <div id="t-actions">
      <button data-tap="KeyE"><b>E</b>Use</button>
      <button data-tap="KeyF"><b>F</b>Rocket</button>
      <button data-tap="KeyG"><b>G</b>Magnet</button>
      <button data-tap="KeyB"><b>B</b>Beacon</button>
      <button data-tap="KeyT"><b>T</b>Teleport</button>
    </div>
    <div id="t-top">
      <button data-tap="KeyL">Log</button>
      <button id="t-pause">Menu</button>
    </div>`;
  document.body.appendChild(root);

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const stick = $('#t-stick');
  const knob = $('#t-stick-knob');
  const lookZone = $('#t-look');

  // ----- look: any touch on the right of the screen, and the fire button -----
  const looks = new Map<number, { x: number; y: number; t: number; moved: number }>();
  let fireHeld = 0; // pointers holding the fire button
  let tapTimer = 0;

  const startLook = (e: PointerEvent) => {
    looks.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 });
  };
  const moveLook = (e: PointerEvent) => {
    const p = looks.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    p.moved += Math.abs(dx) + Math.abs(dy);
    look.look(dx, dy);
  };
  const endLook = (e: PointerEvent) => {
    looks.delete(e.pointerId);
  };

  const bind = (el: HTMLElement, down: (e: PointerEvent) => void, move: ((e: PointerEvent) => void) | null, up: (e: PointerEvent) => void) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      down(e);
    });
    if (move) el.addEventListener('pointermove', move);
    const end = (e: PointerEvent) => up(e);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  };

  // A quick tap on the look area grabs, like a mouse click.
  bind(
    lookZone,
    startLook,
    moveLook,
    (e) => {
      const p = looks.get(e.pointerId);
      endLook(e);
      if (p && e.type === 'pointerup' && performance.now() - p.t < 220 && p.moved < 14) {
        input.setFire(true);
        clearTimeout(tapTimer);
        tapTimer = window.setTimeout(() => !fireHeld && input.setFire(false), 140);
      }
    },
  );

  const fire = $('#t-fire');
  const fireIds = new Set<number>();
  bind(
    fire,
    (e) => {
      startLook(e);
      fireIds.add(e.pointerId);
      fireHeld = fireIds.size;
      fire.classList.add('on');
      input.setFire(true);
    },
    moveLook,
    (e) => {
      endLook(e);
      if (!fireIds.delete(e.pointerId)) return;
      fireHeld = fireIds.size;
      if (!fireHeld) {
        fire.classList.remove('on');
        input.setFire(false);
      }
    },
  );

  // ----- the stick: floats to wherever the left thumb lands -----
  let stickId = -1;
  let ox = 0;
  let oy = 0;
  const setStick = (dx: number, dy: number) => {
    const len = Math.hypot(dx, dy);
    const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
    dx *= k;
    dy *= k;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const nx = dx / STICK_RADIUS;
    const ny = dy / STICK_RADIUS;
    input.setKey('KeyW', ny < -DEAD);
    input.setKey('KeyS', ny > DEAD);
    input.setKey('KeyA', nx < -DEAD);
    input.setKey('KeyD', nx > DEAD);
  };
  const stickZone = $('#t-look'); // the stick shares the look area: the left third steers, the rest looks
  stickZone.addEventListener('pointerdown', (e) => {
    if (e.clientX > window.innerWidth * 0.38 || stickId >= 0) return;
    stickId = e.pointerId;
    looks.delete(e.pointerId);
    ox = e.clientX;
    oy = e.clientY;
    stick.style.left = `${ox}px`;
    stick.style.top = `${oy}px`;
    stick.classList.add('on');
    setStick(0, 0);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) setStick(e.clientX - ox, e.clientY - oy);
  });
  const endStick = (e: PointerEvent) => {
    if (e.pointerId !== stickId) return;
    stickId = -1;
    stick.classList.remove('on');
    setStick(0, 0);
  };
  stickZone.addEventListener('pointerup', endStick);
  stickZone.addEventListener('pointercancel', endStick);
  stickZone.addEventListener('lostpointercapture', endStick);

  // ----- held buttons (up, down, boost) and tapped keys -----
  root.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => {
    const code = el.dataset.key!;
    const set = (on: boolean) => {
      input.setKey(code, on);
      el.classList.toggle('on', on);
    };
    bind(el, () => set(true), null, () => set(false));
  });
  root.querySelectorAll<HTMLElement>('[data-tap]').forEach((el) => {
    bind(el, () => input.press(el.dataset.tap!), null, () => {});
  });
  bind($('#t-pause'), () => pause(), null, () => {});

  // Never leave a key stuck when the page loses focus or the controls are hidden under a panel.
  const releaseAll = () => {
    setStick(0, 0);
    stickId = -1;
    fireIds.clear();
    fireHeld = 0;
    looks.clear();
    fire.classList.remove('on');
    input.setFire(false);
    for (const c of ['Space', 'KeyC', 'ShiftLeft']) input.setKey(c, false);
    root.querySelectorAll('.on').forEach((n) => n.classList.remove('on'));
  };
  document.addEventListener('visibilitychange', releaseAll);
  window.addEventListener('blur', releaseAll);

  // Block the browser's own gestures (pinch zoom, long-press menus, pull to refresh).
  for (const t of ['gesturestart', 'gesturechange', 'contextmenu'] as const) {
    document.addEventListener(t, (e) => e.preventDefault());
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!(e.target as HTMLElement).closest?.('#shop, #log, #tools-panel, #overlay, #complete')) e.preventDefault();
    },
    { passive: false },
  );
}
