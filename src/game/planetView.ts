import * as THREE from 'three';
import { COL, flatMat, partsMesh } from '../engine/lowpoly';
import { box, cylY, hoopY, type Geo } from '../engine/shapes';
import { BUILDING_COLOURS, LAUNCH_FROM, buildLayout, revealed, type Dir, type Layout } from './planetDev';
import { signTexture } from './station';
import { PLANET, PLANET_MODEL_RADIUS } from './world';

/**
 * Draws the colony on the planet (planetDev.ts says where and when) and the things round it:
 * buildings, roads and night lights hang off the planet's surface mesh, so they share its tilt and
 * spin. Launch rockets and the run satellites live in the scene (station frame).
 */

const R = PLANET_MODEL_RADIUS;
/** World metres per model unit. */
const SCALE = PLANET.radius / R;
/** Seconds a new building takes to grow out of the ground. */
const GROW_TIME = 1.2;
/** Most buildings that grow at once; any more just appear. */
const MAX_GROWING = 240;

const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _origin = new THREE.Vector3();

const vec = (d: Dir) => _n.set(d[0], d[1], d[2]);

/** Matrix for something standing on the surface at `d`, turned `yaw` about the normal. */
function standOn(d: Dir, yaw: number, sx: number, sy: number, sz: number, lift = -0.08) {
  vec(d);
  _q.setFromUnitVectors(_up, _n);
  _q2.setFromAxisAngle(_up, yaw);
  _q.multiply(_q2);
  _p.copy(_n).multiplyScalar(R + lift);
  return _m.compose(_p, _q, _s.set(sx, sy, sz));
}

interface Launch {
  obj: THREE.Group;
  flame: THREE.Object3D;
  trail: THREE.Mesh;
  dir: THREE.Vector3;
  bend: THREE.Vector3;
  speed: number;
  age: number;
}

interface Satellite {
  obj: THREE.Group;
  axis: THREE.Vector3;
  start: THREE.Vector3;
  speed: number;
}

export class PlanetView {
  readonly layout: Layout;
  private colony = new THREE.Group();
  private buildings: THREE.InstancedMesh;
  private roads: THREE.InstancedMesh;
  private lights: THREE.Points;
  private lightMat: THREE.ShaderMaterial;
  private ports: THREE.Group[] = [];
  private pulses: { mesh: THREE.Mesh; t: number }[] = [];
  private monuments = new THREE.Group();
  private sats: Satellite[] = [];
  private launches: Launch[] = [];
  private launchT = 10;
  private shownB = -1;
  private growing: { i: number; t: number }[] = [];
  private d = 0;
  private time = 0;

  constructor(
    private planet: THREE.Mesh,
    private scene: THREE.Scene,
    private sun: THREE.DirectionalLight,
    pixelRatio: number,
  ) {
    this.layout = buildLayout();
    const L = this.layout;
    planet.add(this.colony);

    // Buildings: unit boxes standing on their base, tinted per instance.
    const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.buildings = new THREE.InstancedMesh(boxGeo, flatMat('#FFFFFF'), L.buildings.length);
    L.buildings.forEach((b, i) => {
      this.buildings.setMatrixAt(i, standOn(b.n, b.yaw, b.w, b.h + 0.08, b.d));
      this.buildings.setColorAt(i, _c.set(BUILDING_COLOURS[b.colour]));
    });
    this.buildings.count = 0;
    this.buildings.frustumCulled = false;

    // Roads: thin dark strips laid along each stretch.
    const roadGeo = new THREE.BoxGeometry(1, 1, 1);
    this.roads = new THREE.InstancedMesh(roadGeo, flatMat(COL.dark), L.roads.length);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    L.roads.forEach((r, i) => {
      a.set(...r.a);
      b.set(...r.b);
      mid.addVectors(a, b).normalize();
      fwd.subVectors(b, a);
      const len = fwd.length() * R;
      fwd.addScaledVector(mid, -fwd.dot(mid)).normalize();
      right.crossVectors(mid, fwd);
      _m.makeBasis(right, mid, fwd);
      _m.scale(_s.set(0.6, 0.08, len + 0.1));
      _m.setPosition(mid.multiplyScalar(R + 0.01));
      this.roads.setMatrixAt(i, _m);
    });
    this.roads.count = 0;
    this.roads.frustumCulled = false;

    // Lights: dots that show faintly by day and brightly on the night side.
    const pos = new Float32Array(L.lights.length * 3);
    const warm = new Float32Array(L.lights.length);
    L.lights.forEach((l, i) => {
      vec(l.n).multiplyScalar(R + l.up).toArray(pos, i * 3);
      warm[i] = (i * 7919) % 3 === 0 ? 1 : 0;
    });
    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lightGeo.setAttribute('warm', new THREE.BufferAttribute(warm, 1));
    this.lightMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uSize: { value: 3.6 * pixelRatio } },
      vertexShader: `
        uniform vec3 uSun; uniform float uSize; attribute float warm; varying float vNight; varying float vWarm;
        void main() {
          vNight = smoothstep(0.12, -0.2, dot(normalize(position), uSun));
          vWarm = warm;
          gl_PointSize = uSize * mix(0.75, 1.0, vNight);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      // #FFF3A8 and #FFC51F: the brief's beam and sign yellows.
      fragmentShader: `
        varying float vNight; varying float vWarm;
        void main() {
          if (length(gl_PointCoord - 0.5) > 0.5) discard;
          vec3 c = mix(vec3(1.0, .953, .659), vec3(1.0, .773, .122), vWarm);
          gl_FragColor = vec4(c, mix(0.3, 1.0, vNight));
        }`,
    });
    this.lights = new THREE.Points(lightGeo, this.lightMat);
    this.lights.geometry.setDrawRange(0, 0);
    this.lights.frustumCulled = false;

    this.colony.add(this.buildings, this.roads, this.lights, this.monuments);

    // Spaceports: a pad with hazard tape and a control tower.
    L.ports.forEach((p) => {
      const g = new THREE.Group();
      g.add(partsMesh(portParts()));
      g.applyMatrix4(standOn(p.n, 0, 1, 1, 1, -0.05));
      g.visible = false;
      this.colony.add(g);
      this.ports.push(g);
    });
  }

  /** How developed the colony is. The first call shows it at once; later rises grow in. */
  setDevelopment(d: number) {
    if (d === this.d && this.shownB >= 0) return;
    this.d = d;
    const L = this.layout;
    const nb = revealed(L.buildings, d);
    if (this.shownB < 0) {
      this.buildings.count = nb;
    } else if (nb > this.shownB) {
      for (let i = Math.max(this.shownB, nb - MAX_GROWING); i < nb; i++) this.growing.push({ i, t: 0 });
      this.buildings.count = nb;
      for (const g of this.growing) this.poseBuilding(g.i, 0);
    } else if (nb < this.shownB) {
      // Only the dev override goes backwards.
      this.buildings.count = nb;
      this.growing = this.growing.filter((g) => g.i < nb);
    }
    this.shownB = nb;
    this.buildings.instanceMatrix.needsUpdate = true;
    this.roads.count = revealed(L.roads, d);
    this.lights.geometry.setDrawRange(0, revealed(L.lights, d));
    this.ports.forEach((g, k) => (g.visible = d >= L.ports[k].t));
  }

  /** Spaceports open now. */
  get openPorts() {
    return this.ports.filter((g) => g.visible).length;
  }

  /** Where port k's pad is, and its up direction, in the scene (station frame). */
  portWorld(k: number, outPos: THREE.Vector3, outUp: THREE.Vector3) {
    const n = this.layout.ports[k].n;
    this.planet.updateWorldMatrix(true, false);
    outPos.set(n[0], n[1], n[2]).multiplyScalar(R + 0.35);
    this.planet.localToWorld(outPos);
    outUp.set(n[0], n[1], n[2]).transformDirection(this.planet.matrixWorld);
    return outPos;
  }

  /** The open port whose pad faces the station most squarely. */
  bestPort(towards: THREE.Vector3) {
    let best = 0;
    let bestDot = -Infinity;
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let k = 0; k < this.layout.ports.length; k++) {
      if (!this.ports[k].visible) continue;
      this.portWorld(k, pos, up);
      const dd = up.dot(pos.sub(towards).negate().normalize());
      if (dd > bestDot) {
        bestDot = dd;
        best = k;
      }
    }
    return best;
  }

  /** A freighter just landed at port k: a ring of light sweeps out across the pad. */
  pulse(k: number) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    mesh.applyMatrix4(standOn(this.layout.ports[k].n, 0, 1, 1, 1, 0.12));
    this.colony.add(mesh);
    this.pulses.push({ mesh, t: 0 });
  }

  /** One monument by the first port, and one satellite in orbit, for each run before this one. */
  setRuns(past: number) {
    this.monuments.clear();
    const spots = this.layout.monuments;
    for (let k = 0; k < Math.min(past, spots.length); k++) {
      const m = partsMesh(monumentParts());
      m.applyMatrix4(standOn(spots[k], k * 0.4, 1, 1, 1, -0.05));
      this.monuments.add(m);
    }
    for (const s of this.sats) this.scene.remove(s.obj);
    this.sats = [];
    for (let k = 0; k < past; k++) this.sats.push(this.makeSatellite(k));
  }

  update(dt: number) {
    this.time += dt;
    // Sun direction in the planet's own space, for the night-side lights.
    this.planet.updateWorldMatrix(true, false);
    const u = this.lightMat.uniforms.uSun.value as THREE.Vector3;
    u.copy(this.sun.position).normalize();
    _q.setFromRotationMatrix(this.planet.matrixWorld).invert();
    u.applyQuaternion(_q);

    if (this.growing.length) {
      for (const g of this.growing) {
        g.t = Math.min(1, g.t + dt / GROW_TIME);
        this.poseBuilding(g.i, g.t);
      }
      this.growing = this.growing.filter((g) => g.t < 1);
      this.buildings.instanceMatrix.needsUpdate = true;
    }

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt / 1.6;
      p.mesh.scale.setScalar(1 + p.t * 9);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - p.t;
      if (p.t >= 1) {
        this.colony.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.pulses.splice(i, 1);
      }
    }

    for (const s of this.sats) {
      s.obj.position.copy(s.start).applyAxisAngle(s.axis, this.time * s.speed).add(PLANET.center);
      s.obj.rotateY(dt * 0.2);
    }

    this.updateLaunches(dt);
  }

  private poseBuilding(i: number, t: number) {
    const b = this.layout.buildings[i];
    // Ease out with a small overshoot.
    const k = t - 1;
    const grow = Math.max(0.02, 1 + 2.2 * k * k * k + 1.2 * k * k);
    this.buildings.setMatrixAt(i, standOn(b.n, b.yaw, b.w, (b.h + 0.08) * grow, b.d));
  }

  // ---------- rockets to the stars ----------

  private updateLaunches(dt: number) {
    if (this.d >= LAUNCH_FROM && this.openPorts > 0) {
      this.launchT -= dt;
      if (this.launchT <= 0) {
        const k = (this.d - LAUNCH_FROM) / (1 - LAUNCH_FROM);
        this.launchT = THREE.MathUtils.lerp(40, 6, Math.min(1, k)) * (0.7 + Math.random() * 0.6);
        // Mostly from the port facing the station, so they are seen.
        this.launch(Math.random() < 0.6 ? this.bestPort(_origin) : Math.floor(Math.random() * this.openPorts));
      }
    }
    for (let i = this.launches.length - 1; i >= 0; i--) {
      const l = this.launches[i];
      l.age += dt;
      // A slow climb off the pad, building to a long burn out past the rings.
      l.speed = Math.min(170, l.speed + dt * (3 + l.age * 1.4));
      // Straight up off the pad, then leaning over towards its heading.
      l.dir.lerp(l.bend, Math.min(1, dt * 0.25 * Math.min(1, l.age / 6))).normalize();
      l.obj.position.addScaledVector(l.dir, l.speed * dt);
      l.obj.quaternion.setFromUnitVectors(_up, l.dir);
      l.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
      l.trail.scale.set(1, Math.min(70, 3 + l.age * 3), 1);
      if (l.obj.position.distanceTo(PLANET.center) > 2400 || l.age > 50) {
        this.scene.remove(l.obj);
        this.launches.splice(i, 1);
      }
    }
  }

  private launch(k: number) {
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3();
    this.portWorld(k, pos, up);
    const obj = launchRocket();
    obj.position.copy(pos);
    // Each heads off on its own course, leaning away from the planet's axis and sideways.
    const side = new THREE.Vector3().crossVectors(up, _up).normalize();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    const bend = up
      .clone()
      .multiplyScalar(1.2)
      .addScaledVector(side, (Math.random() - 0.5) * 1.6)
      .addScaledVector(_up, (Math.random() - 0.5) * 0.8)
      .normalize();
    this.scene.add(obj);
    this.launches.push({
      obj,
      flame: obj.getObjectByName('flame')!,
      trail: obj.getObjectByName('trail') as THREE.Mesh,
      dir: up.clone(),
      bend,
      speed: 2,
      age: 0,
    });
  }

  // ---------- run satellites ----------

  private makeSatellite(k: number): Satellite {
    const obj = new THREE.Group();
    const body = partsMesh(satelliteParts());
    body.scale.setScalar(1.8);
    obj.add(body);
    const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`Run ${k + 1}`, COL.yellow, COL.ink) }));
    plate.scale.set(26, 11.4, 1);
    plate.position.y = 14;
    obj.add(plate);
    this.scene.add(obj);
    // Orbits tipped at different angles, just outside the air, well inside the rings.
    const tilt = 0.35 + ((k * 0.61) % 1) * 0.9;
    const spin = k * 2.4;
    const axis = new THREE.Vector3(Math.sin(tilt) * Math.cos(spin), Math.cos(tilt), Math.sin(tilt) * Math.sin(spin)).normalize();
    const start = new THREE.Vector3(1, 0, 0).cross(axis).normalize().multiplyScalar(PLANET.airRadius + 22 + k * 6);
    return { obj, axis, start, speed: (Math.PI * 2) / (420 + k * 60) };
  }
}

/** Pad, tape and tower for a spaceport, in model units (Y up from the surface). */
function portParts(): Geo[] {
  const p: Geo[] = [cylY(2.4, 2.6, 0.3, COL.metal, [0, 0.15, 0], 16), cylY(1.9, 1.9, 0.06, COL.dark, [0, 0.32, 0], 16), hoopY(2.2, 0.12, COL.yellow, [0, 0.33, 0], 20)];
  p.push(box(0.7, 2.4, 0.7, COL.hull, [3.2, 1.2, 0]), box(1.1, 0.5, 1.1, COL.solar, [3.2, 2.5, 0]), box(1.2, 0.1, 1.2, COL.trim, [3.2, 2.8, 0]));
  p.push(box(0.9, 0.5, 1.4, COL.metal, [-2.9, 0.25, 1.2]), box(0.9, 0.5, 1.4, COL.metal, [-2.9, 0.25, -1.2]));
  return p;
}

/** A tall marker for a past run: white obelisk, orange band, yellow cap. */
function monumentParts(): Geo[] {
  return [
    box(0.9, 0.3, 0.9, COL.dark, [0, 0.15, 0]),
    cylY(0.22, 0.38, 3.6, COL.hull, [0, 2.1, 0], 4),
    cylY(0.36, 0.36, 0.25, COL.trim, [0, 1.2, 0], 4),
    cylY(0.0, 0.24, 0.5, COL.yellow, [0, 4.15, 0], 4),
  ];
}

/** A run satellite, in metres: a drum with two solar wings and a yellow ring. */
function satelliteParts(): Geo[] {
  return [
    cylY(1.4, 1.4, 2.6, COL.hull, [0, 0, 0], 8),
    cylY(1.45, 1.45, 0.4, COL.trim, [0, 0.6, 0], 8),
    hoopY(2.2, 0.18, COL.yellow, [0, 0, 0], 20),
    box(5, 0.12, 2, COL.solar, [-4.3, 0, 0]),
    box(5, 0.12, 2, COL.solar, [4.3, 0, 0]),
    box(1.4, 0.2, 0.2, COL.metal, [-1.9, 0, 0]),
    box(1.4, 0.2, 0.2, COL.metal, [1.9, 0, 0]),
    cylY(0.15, 0.9, 0.6, COL.metal, [0, 1.6, 0], 8),
  ];
}

/** A colony rocket leaving for the stars, in metres, nose along +y. */
function launchRocket(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    partsMesh([
      cylY(0.9, 0.9, 7, COL.hull, [0, 0, 0], 8),
      cylY(0.0, 0.9, 2.4, COL.trim, [0, 4.7, 0], 8),
      cylY(0.95, 0.95, 0.5, COL.trim, [0, 1.5, 0], 8),
      cylY(0.6, 0.9, 1, COL.dark, [0, -4, 0], 8),
      ...[0, 1, 2, 3].map((k) => box(0.12, 1.8, 1.2, COL.dark, [Math.cos(k * 1.571) * 1.1, -3, Math.sin(k * 1.571) * 1.1], [0, -k * 1.571, 0])),
    ]),
  );
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 4, 8).rotateX(Math.PI).translate(0, -6.5, 0), new THREE.MeshBasicMaterial({ color: COL.yellow }));
  flame.name = 'flame';
  const trail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 1.6, 1, 8, 1, true).translate(0, -0.5, 0),
    new THREE.MeshBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  trail.position.y = -8;
  trail.name = 'trail';
  g.add(flame, trail);
  // Big heavy lifters, scaled so they read from the station.
  g.scale.setScalar(SCALE * 1.1);
  return g;
}
