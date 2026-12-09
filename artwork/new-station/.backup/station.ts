import * as THREE from 'three';
import { COL, flatMat, merge, part, partsMesh } from '../engine/lowpoly';

/** Model is built in "model units" and scaled up by this much. */
const SCALE = 1.5;

export const STATION = {
  hubRadius: 3.5,
  ringRadius: 9,
  ringTube: 1,
  dock: new THREE.Vector3(0, 0, 7.5),
  dockRadius: 2.8,
  spawn: new THREE.Vector3(0, 0.5, 30),
  /** Teleporter pad (once built): hangs under the station. Where you appear, standing over it. */
  pad: new THREE.Vector3(0, -7, 0),
  padArrive: new THREE.Vector3(0, -5.3, 0.6),
  /** Where a piloted rocket appears when it teleports in: below and in front of the pad. */
  padArriveRocket: new THREE.Vector3(0, -10, 7),
  /** Landing pad (once built): a deck on an arm out behind the station, where the rocket is built and parked. */
  landingPad: new THREE.Vector3(0, -1.4, -10),
  /** Where the rocket sits on the landing pad, nose pointing away from the station (-z). */
  rocketPark: new THREE.Vector3(0, -0.1, -10),
  // Collision shapes for the parts-counter model (world units).
  /** Body capsule along x: half-length (to the end caps) and radius (covers the hatch). */
  bodyHalfLength: 3.3 * SCALE,
  bodyRadius: 1.7 * SCALE,
  /** Solar wings: thin slabs either side along x. */
  wingInner: 3.6 * SCALE,
  wingOuter: 9.0 * SCALE,
  wingHalfHeight: 2.25 * SCALE,
  wingHalfDepth: 0.1 * SCALE,
};

const R = Math.PI / 2;

/** The parts counter: a council-issue cylinder with a serving hatch, solar wings and a hazard-taped dock ring. */
export class Station {
  readonly group = new THREE.Group();
  private ringYellow = flatMat(COL.yellow);
  private time = 0;
  /** The teleporter pad section, hidden until it is built. */
  private pad = buildPad();
  private padGlow: THREE.Mesh;
  private padBeam: THREE.Mesh;
  private beamT = 1;
  /** The landing pad section, hidden until it is built. */
  private landing = buildLandingPad();
  private landingLights: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    const model = partsMesh([...body(), ...hatch(), ...wings(1), ...wings(-1), ...dish(), ...arm()]);
    model.scale.setScalar(SCALE);
    this.group.add(model);

    // Dock ring: 16 segments of hazard tape, built at world scale around STATION.dock.
    const r = STATION.dockRadius * 0.8;
    const arc = (Math.PI * 2) / 16;
    const yellow: THREE.BufferGeometry[] = [];
    const ink: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 16; k++) {
      const seg = part(new THREE.TorusGeometry(r, 0.18, 6, 3, arc), '#FFFFFF', [0, 0, 0], [0, 0, k * arc]);
      (k % 2 ? ink : yellow).push(seg);
    }
    const ringY = new THREE.Mesh(merge(yellow), this.ringYellow);
    const ringI = new THREE.Mesh(merge(ink), flatMat(COL.ink));
    for (const m of [ringY, ringI]) {
      m.position.copy(STATION.dock);
      this.group.add(m);
    }

    const label = makeLabel();
    label.position.copy(STATION.dock).add(new THREE.Vector3(0, r + 1.1, 0));
    this.group.add(label);

    this.pad.visible = false;
    this.group.add(this.pad);
    this.padGlow = this.pad.getObjectByName('glow') as THREE.Mesh;
    this.padBeam = this.pad.getObjectByName('beam') as THREE.Mesh;

    this.landing.visible = false;
    this.group.add(this.landing);
    this.landingLights = (this.landing.getObjectByName('lights') as THREE.Mesh).material as THREE.MeshBasicMaterial;

    scene.add(this.group);
  }

  /** Show or hide the landing pad section. */
  setLandingPad(built: boolean) {
    this.landing.visible = built;
  }

  /** Show or hide the teleporter pad section. */
  setPad(built: boolean) {
    this.pad.visible = built;
  }

  /** A column of light over the pad: someone just teleported in. */
  padFlash() {
    this.beamT = 0;
  }

  isDocked(p: THREE.Vector3) {
    return p.distanceTo(STATION.dock) < STATION.dockRadius;
  }

  update(dt: number, _docked: boolean, cargoFull: boolean) {
    this.time += dt;
    // Hold full: the yellow tape flashes white.
    const flashOn = cargoFull && Math.sin(this.time * 10) > 0;
    this.ringYellow.color.set(flashOn ? COL.white : COL.yellow);
    if (this.landing.visible) {
      // Corner lights blink yellow and off, like a works site at night.
      this.landingLights.color.set(Math.sin(this.time * 3) > 0 ? COL.yellow : COL.dark);
    }
    if (this.pad.visible) {
      // Emitter plate breathes gently; the arrival column rises and fades.
      (this.padGlow.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.25 * Math.sin(this.time * 2.5);
      this.beamT = Math.min(1, this.beamT + dt / 0.9);
      const m = this.padBeam.material as THREE.MeshBasicMaterial;
      this.padBeam.visible = this.beamT < 1;
      m.opacity = 0.7 * (1 - this.beamT);
      this.padBeam.scale.set(1 - 0.4 * this.beamT, 0.3 + this.beamT * 1.2, 1 - 0.4 * this.beamT);
    }
  }
}

// ---------- teleporter pad (world units) ----------

function buildPad(): THREE.Group {
  const g = new THREE.Group();
  const { pad } = STATION;
  const top = pad.y + 0.2;
  /** Where the strut meets the hull (the body is 2.25 m in radius). */
  const strutTop = -1.9;
  // Strut from the underside of the hull down to the back of the pad, plus the pad itself.
  g.add(
    partsMesh([
      part(new THREE.CylinderGeometry(0.22, 0.28, strutTop - top, 8), COL.dark, [0, (strutTop + top) / 2, -1.7]),
      part(new THREE.BoxGeometry(0.9, 0.5, 0.9), COL.trim, [0, strutTop, -1.7]),
      part(new THREE.CylinderGeometry(2.4, 2.7, 0.45, 12), COL.metal, [pad.x, pad.y, pad.z]),
      part(new THREE.CylinderGeometry(2.75, 2.75, 0.12, 12), COL.dark, [pad.x, pad.y - 0.2, pad.z]),
    ]),
  );
  // Hazard-tape rim, like the dock ring.
  const arc = (Math.PI * 2) / 12;
  const yellow: THREE.BufferGeometry[] = [];
  const ink: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 12; k++) {
    const seg = part(new THREE.TorusGeometry(2.25, 0.14, 4, 3, arc), '#FFFFFF', [0, 0, 0], [0, 0, k * arc]);
    seg.rotateX(R).translate(pad.x, top + 0.02, pad.z);
    (k % 2 ? ink : yellow).push(seg);
  }
  g.add(new THREE.Mesh(merge(yellow), flatMat(COL.yellow)), new THREE.Mesh(merge(ink), flatMat(COL.ink)));
  // Emitter plate and the arrival column.
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(1.8, 24).rotateX(-R),
    new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.7 }),
  );
  glow.name = 'glow';
  glow.position.set(pad.x, top + 0.03, pad.z);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 1.8, 3, 16, 1, true).translate(0, 1.5, 0),
    new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  beam.name = 'beam';
  beam.position.set(pad.x, top, pad.z);
  beam.visible = false;
  g.add(glow, beam);
  return g;
}

// ---------- landing pad (world units) ----------

function buildLandingPad(): THREE.Group {
  const g = new THREE.Group();
  const c = STATION.landingPad;
  const top = c.y + 0.2;
  const deckR = 3.6;
  /** Where the arm leaves the back of the hull, and where it meets the deck. */
  const z0 = -2.0;
  const z1 = c.z + deckR - 0.3;
  g.add(
    partsMesh([
      // Arm from the back of the station out to the deck, with an orange collar at the hull.
      part(new THREE.BoxGeometry(0.7, 0.45, z0 - z1), COL.dark, [0, c.y, (z0 + z1) / 2]),
      part(new THREE.BoxGeometry(1.1, 0.8, 0.5), COL.trim, [0, c.y, z0 - 0.1]),
      // Deck: grey plate on a dark underside, with landing marks.
      part(new THREE.CylinderGeometry(deckR, deckR + 0.2, 0.4, 12), COL.metal, [c.x, c.y, c.z]),
      part(new THREE.CylinderGeometry(deckR + 0.25, deckR + 0.25, 0.12, 12), COL.dark, [c.x, c.y - 0.22, c.z]),
      part(new THREE.CylinderGeometry(0.9, 1.2, 0.8, 8), COL.dark, [c.x, c.y - 0.7, c.z]),
      // Painted lines: a long bar for the rocket to sit along, and a cross bar.
      part(new THREE.BoxGeometry(0.35, 0.02, 5.2), COL.yellow, [c.x, top + 0.01, c.z]),
      part(new THREE.BoxGeometry(2.6, 0.02, 0.35), COL.yellow, [c.x, top + 0.01, c.z + 1.2]),
    ]),
  );
  // Hazard-tape rim, like the dock ring and the teleporter pad.
  const arc = (Math.PI * 2) / 16;
  const yellow: THREE.BufferGeometry[] = [];
  const ink: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 16; k++) {
    const seg = part(new THREE.TorusGeometry(deckR - 0.15, 0.14, 4, 3, arc), '#FFFFFF', [0, 0, 0], [0, 0, k * arc]);
    seg.rotateX(R).translate(c.x, top + 0.02, c.z);
    (k % 2 ? ink : yellow).push(seg);
  }
  g.add(new THREE.Mesh(merge(yellow), flatMat(COL.yellow)), new THREE.Mesh(merge(ink), flatMat(COL.ink)));
  // Blinking corner lights on short posts.
  const posts: THREE.BufferGeometry[] = [];
  const bulbs: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const x = c.x + Math.cos(a) * (deckR - 0.2);
    const z = c.z + Math.sin(a) * (deckR - 0.2);
    posts.push(part(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 6), COL.dark, [x, top + 0.25, z]));
    bulbs.push(part(new THREE.IcosahedronGeometry(0.16, 0), '#FFFFFF', [x, top + 0.55, z]));
  }
  g.add(new THREE.Mesh(merge(posts), flatMat('#FFFFFF', true)));
  const lights = new THREE.Mesh(merge(bulbs), new THREE.MeshBasicMaterial({ color: COL.yellow }));
  lights.name = 'lights';
  g.add(lights);
  return g;
}

// ---------- model parts (model units, before SCALE) ----------

function body() {
  const along = [0, 0, R] as [number, number, number]; // cylinders lie along x
  return [
    part(new THREE.CylinderGeometry(1.5, 1.5, 5, 10), COL.hull, [0, 0, 0], along),
    part(new THREE.CylinderGeometry(1, 1.5, 0.8, 10), COL.metal, [-2.9, 0, 0], [0, 0, R]),
    part(new THREE.CylinderGeometry(1, 1.5, 0.8, 10), COL.metal, [2.9, 0, 0], [0, 0, -R]),
    part(new THREE.CylinderGeometry(1.58, 1.58, 0.5, 10), COL.trim, [-1.2, 0, 0], along),
    part(new THREE.CylinderGeometry(1.58, 1.58, 0.25, 10), COL.dark, [1.7, 0, 0], along),
    // portholes along the top
    ...[-2, 0.2, 1.1].map((x) => part(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 10), COL.dark, [x, 1.5, 0.25])),
  ];
}

function hatch() {
  return [
    part(new THREE.BoxGeometry(2.4, 2.1, 1.6), COL.hull, [0, 0, 0.9]),
    part(new THREE.BoxGeometry(1.75, 1.4, 0.04), COL.ink, [0, -0.05, 1.71]),
    part(new THREE.BoxGeometry(2.2, 0.18, 0.5), COL.yellow, [0, 0.85, 1.9]),
    part(new THREE.BoxGeometry(2.6, 0.14, 0.9), COL.yellow, [0, -0.95, 2.05]),
  ];
}

function wings(side: 1 | -1) {
  const parts: THREE.BufferGeometry[] = [];
  const x0 = 3.6;
  for (let k = 0; k < 3; k++) {
    const cx = side * (x0 + 0.8 + k * 1.75);
    parts.push(part(new THREE.BoxGeometry(1.6, 4.4, 0.08), COL.metal, [cx, 0, 0]));
    for (const cy of [-1.6, -0.55, 0.55, 1.6]) parts.push(part(new THREE.BoxGeometry(1.4, 0.95, 0.12), COL.solar, [cx, cy, 0]));
  }
  const len = 3 * 1.75 + 0.4;
  parts.push(part(new THREE.BoxGeometry(len, 0.12, 0.12), COL.trim, [side * (x0 - 0.4 + len / 2), 0, 0.1]));
  return parts;
}

function dish() {
  // Built facing -y (convex back up), then tilted so the face looks up and out towards +z.
  const a = Math.PI / 2.6;
  const rim = 1.1 * Math.sin(a);
  const rimY = 1.1 * Math.cos(a);
  const d = merge([
    part(new THREE.SphereGeometry(1.1, 12, 4, 0, Math.PI * 2, 0, a), COL.hull),
    part(new THREE.CircleGeometry(rim, 12), COL.hull, [0, rimY, 0], [R, 0, 0]),
    part(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), COL.ink, [0, rimY - 0.45, 0]),
    part(new THREE.IcosahedronGeometry(0.14, 0), COL.trim, [0, rimY - 0.9, 0]),
  ]);
  d.translate(0, -rimY, 0).rotateX(-2.3).rotateZ(0.35).translate(-1.9, 3.7, 0.1);
  return [part(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 10), COL.metal, [-1.9, 2.5, 0]), d];
}

function arm() {
  // Dark docking arm under the counter shelf, reaching out to the dock ring.
  const z0 = 1.6;
  const z1 = STATION.dock.z / SCALE;
  return [part(new THREE.CylinderGeometry(0.16, 0.2, z1 - z0, 10), COL.dark, [0, -1.45, (z0 + z1) / 2], [R, 0, 0])];
}

/** Green wayfinding sign reading "Dock", drawn once the font is ready. */
function makeLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
    const ctx = canvas.getContext('2d')!;
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    ctx.clearRect(0, 0, 256, 112);
    ctx.fillStyle = COL.way;
    rr(0, 0, 256, 112, 22);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    rr(11, 11, 234, 90, 13);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 56px Overpass';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Dock', 128, 62); // Overpass sits high; nudge down
    tex.needsUpdate = true;
  };
  document.fonts.load('800 56px Overpass').then(draw, draw);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex }));
  sprite.scale.set(2.4, 1.05, 1);
  return sprite;
}
