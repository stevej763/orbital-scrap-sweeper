import * as THREE from 'three';
import { COL, flatMat, partsMesh } from '../engine/lowpoly';
import { box, cylY, hoopY, type Geo } from '../engine/shapes';
import { PAD_TOP, buildingGeometry, cloudGeometry, peakGeometry, portGeometry } from './colonyParts';
import { BUILDING_COLOURS, KIND_COUNT, LAUNCH_FROM, buildLayout, frame, padCount, portTier, revealed, type Building, type Dir, type Layout } from './planetDev';
import { signTexture } from './station';
import { PLANET, PLANET_MODEL_RADIUS, planetCloud } from './world';
import { mulberry32 } from './fieldsave';

/**
 * Draws the colony on the planet (planetDev.ts says where and when) and the things round it:
 * spaceports, buildings, streets and highways, night lights, mountains and clouds hang off the
 * planet's surface mesh, so they share its tilt and spin. Launch rockets and the run satellites
 * live in the scene (station frame). The models are in colonyParts.ts.
 */

const R = PLANET_MODEL_RADIUS;
/** World metres per model unit. */
const SCALE = PLANET.radius / R;
/** Seconds a new building takes to grow out of the ground. */
const GROW_TIME = 1.2;
/** Most buildings that grow at once; any more just appear. */
const MAX_GROWING = 240;
/** Cloud layer height above the surface, model units. */
const CLOUD_UP = 7;

const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _origin = new THREE.Vector3();
const _bu = new THREE.Vector3();
const _bv = new THREE.Vector3();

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

/**
 * Matrix for something on the surface at `d`, squared up with planetDev's frame(d, yaw): its x runs
 * along the street grid's u, its z along -v. Towns and ports use this, so buildings line up with streets.
 */
function place(d: Dir, yaw: number, sx: number, sy: number, sz: number, lift = -0.08) {
  const [u, v] = frame(d, yaw);
  vec(d);
  _bu.set(...u);
  _bv.set(-v[0], -v[1], -v[2]);
  _m.makeBasis(_bu.multiplyScalar(sx), _n.clone().multiplyScalar(sy), _bv.multiplyScalar(sz));
  _m.setPosition(_p.copy(_n).multiplyScalar(R + lift));
  return _m;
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

/** One building shape: its body (tinted per building) and trim, with the buildings that use it in reveal order. */
interface Kind {
  body: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
  list: Building[];
}

export class PlanetView {
  readonly layout: Layout;
  private colony = new THREE.Group();
  private kinds: Kind[] = [];
  /** For each building (layout order): its shape and its index within that shape. */
  private slot: { kind: number; i: number }[] = [];
  private roads: THREE.InstancedMesh;
  private dashes: THREE.InstancedMesh;
  private dashList: { t: number }[] = [];
  private lights: THREE.Points;
  private lightMat: THREE.ShaderMaterial;
  private ports: THREE.Group[] = [];
  /** Each port's model at each tier; one shows at a time. */
  private portTiers: THREE.Group[][] = [];
  /** The tier each port shows (-1 before it opens). */
  private shownTier: number[] = [];
  /** Port tiers growing out of the ground. */
  private portGrowing: { g: THREE.Group; t: number }[] = [];
  private clouds = new THREE.Group();
  private pulses: { mesh: THREE.Mesh; t: number }[] = [];
  private monuments = new THREE.Group();
  private sats: Satellite[] = [];
  private launches: Launch[] = [];
  private launchT = 10;
  private shownB = -1;
  private growing: { i: number; t: number }[] = [];
  /** Buildings that get replaced, in the order they come down, and how many are down. */
  private gone: number[] = [];
  private shownGone = 0;
  /** Replaced buildings still standing while their replacement grows; then they go. */
  private leaving = new Map<number, number>();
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

    // Buildings: one pair of instanced meshes per shape.
    const bodyMat = flatMat('#FFFFFF', true);
    const trimMat = flatMat('#FFFFFF', true);
    for (let k = 0; k < KIND_COUNT; k++) {
      const geo = buildingGeometry(k);
      const list = L.buildings.filter((b) => b.kind === k);
      const n = Math.max(1, list.length);
      const kind = { body: new THREE.InstancedMesh(geo.body, bodyMat, n), trim: new THREE.InstancedMesh(geo.trim, trimMat, n), list };
      list.forEach((b, i) => kind.body.setColorAt(i, _c.set(BUILDING_COLOURS[b.colour])));
      for (const m of [kind.body, kind.trim]) {
        m.count = 0;
        m.frustumCulled = false;
        this.colony.add(m);
      }
      this.kinds.push(kind);
    }
    const seen = new Array(KIND_COUNT).fill(0);
    for (const b of L.buildings) this.slot.push({ kind: b.kind, i: seen[b.kind]++ });
    L.buildings.forEach((_, i) => this.poseBuilding(i, 1));
    this.gone = L.buildings.map((_, i) => i).filter((i) => L.buildings[i].until < Infinity);
    this.gone.sort((a, b) => L.buildings[a].until - L.buildings[b].until);

    // Roads: dark strips laid along each stretch; highways wider, with a dashed yellow centre line.
    // Highways are dark tarmac; town streets are pale concrete, so towns read light from orbit.
    this.roads = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), flatMat('#FFFFFF'), L.roads.length);
    const wide = L.roads.filter((r) => r.wide);
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), flatMat(COL.yellow), Math.max(1, wide.length));
    this.dashList = wide;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    let j = 0;
    L.roads.forEach((r, i) => {
      a.set(...r.a);
      b.set(...r.b);
      mid.addVectors(a, b).normalize();
      fwd.subVectors(b, a);
      const len = fwd.length() * R;
      fwd.addScaledVector(mid, -fwd.dot(mid)).normalize();
      right.crossVectors(mid, fwd);
      _m.makeBasis(right, mid, fwd);
      _m.scale(_s.set(r.wide ? 1.0 : 0.62, 0.08, len + (r.wide ? 0.1 : 0.62)));
      _m.setPosition(_p.copy(mid).multiplyScalar(R + 0.01));
      this.roads.setMatrixAt(i, _m);
      this.roads.setColorAt(i, _c.set(r.wide ? COL.dark : COL.metal));
      if (r.wide) {
        _m.makeBasis(right, mid, fwd);
        _m.scale(_s.set(0.1, 0.04, len * 0.45));
        _m.setPosition(_p.copy(mid).multiplyScalar(R + 0.06));
        this.dashes.setMatrixAt(j++, _m);
      }
    });
    for (const m of [this.roads, this.dashes]) {
      m.count = 0;
      m.frustumCulled = false;
    }

    // Lights: dots that show faintly by day and brightly on the night side.
    const pos = new Float32Array(L.lights.length * 3);
    const warm = new Float32Array(L.lights.length);
    const until = new Float32Array(L.lights.length);
    L.lights.forEach((l, i) => {
      vec(l.n).multiplyScalar(R + l.up).toArray(pos, i * 3);
      warm[i] = (i * 7919) % 3 === 0 ? 1 : 0;
      until[i] = l.until ?? 9;
    });
    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lightGeo.setAttribute('warm', new THREE.BufferAttribute(warm, 1));
    lightGeo.setAttribute('until', new THREE.BufferAttribute(until, 1));
    this.lightMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uSize: { value: 3.6 * pixelRatio }, uDev: { value: 0 } },
      vertexShader: `
        uniform vec3 uSun; uniform float uSize; uniform float uDev; attribute float warm; attribute float until;
        varying float vNight; varying float vWarm;
        void main() {
          vNight = smoothstep(0.12, -0.2, dot(normalize(position), uSun));
          vWarm = warm;
          // A light whose mast has come down (the port grew past it) goes out.
          gl_PointSize = uDev >= until ? 0.0 : uSize * mix(0.75, 1.0, vNight);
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

    this.colony.add(this.roads, this.dashes, this.lights, this.monuments, this.clouds);

    // Spaceports: one model per tier (a launch pad growing into a three-pad complex), each with its port number.
    const portMat = flatMat('#FFFFFF', true);
    L.ports.forEach((p, k) => {
      const g = new THREE.Group();
      const signMat = new THREE.MeshBasicMaterial({ map: signTexture(`Port ${k + 1}`, COL.yellow, COL.ink), transparent: true });
      const tiers = [0, 1, 2, 3].map((tier) => {
        const t = new THREE.Group();
        t.add(new THREE.Mesh(portGeometry(tier), portMat));
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.95), signMat);
        if (tier < 2) {
          // On its own posts beside the pad: off the slab at the launch pad, on it at the airstrip.
          const base = tier === 0 ? 0 : 0.25;
          const z = tier === 0 ? -4.2 : -3.4;
          const x = tier === 0 ? 0 : 1.7;
          sign.position.set(x, base + 1.75, z);
          t.add(sign, partsMesh([cylY(0.04, 0.04, 1.4, COL.dark, [x - 0.9, base + 0.7, z - 0.05], 4), cylY(0.04, 0.04, 1.4, COL.dark, [x + 0.9, base + 0.7, z - 0.05], 4)]));
        } else {
          // On the terminal roof.
          sign.position.set(0.1, 2.05, -5.0);
          t.add(sign, partsMesh([cylY(0.04, 0.04, 0.7, COL.dark, [-0.8, 1.6, -5.05], 4), cylY(0.04, 0.04, 0.7, COL.dark, [1.0, 1.6, -5.05], 4)]));
        }
        t.visible = false;
        g.add(t);
        return t;
      });
      g.applyMatrix4(place(p.n, p.yaw, 1, 1, 1, 0));
      g.visible = false;
      this.colony.add(g);
      this.ports.push(g);
      this.portTiers.push(tiers);
      this.shownTier.push(-1);
    });

    // Mountains: hills, and snow-capped peaks on the highest ground. Always there.
    const peaks = L.peaks;
    const hills = peaks.filter((p) => p.h < 5.5);
    const tall = peaks.filter((p) => p.h >= 5.5);
    const rockMat = flatMat('#FFFFFF', true);
    for (const [list, snow] of [
      [hills, false],
      [tall, true],
    ] as const) {
      const m = new THREE.InstancedMesh(peakGeometry(snow), rockMat, Math.max(1, list.length));
      list.forEach((p, i) => m.setMatrixAt(i, standOn(p.n, p.yaw, p.r, p.h, p.r * (0.75 + 0.25 * Math.sin(p.yaw * 7)), -0.4)));
      m.count = list.length;
      m.frustumCulled = false;
      this.colony.add(m);
    }

    // Clouds: puffs floating over the cloudy patches (which planetDev keeps clear of buildings).
    this.buildClouds();
  }

  private buildClouds() {
    const rand = mulberry32(11);
    const spots: Dir[] = [];
    for (let i = 0; i < 40000 && spots.length < 90; i++) {
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      const n: Dir = [r * Math.cos(a), z, r * Math.sin(a)];
      if (!planetCloud(n[0] * R, n[1] * R, n[2] * R)) continue;
      if (spots.some((m) => (m[0] - n[0]) ** 2 + (m[1] - n[1]) ** 2 + (m[2] - n[2]) ** 2 < 0.012)) continue;
      spots.push(n);
    }
    const mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', vertexColors: true, flatShading: true, roughness: 1, transparent: true, opacity: 0.94 });
    for (let v = 0; v < 3; v++) {
      const list = spots.filter((_, i) => i % 3 === v);
      const m = new THREE.InstancedMesh(cloudGeometry(v + 1), mat, Math.max(1, list.length));
      list.forEach((n, i) => {
        const s = 0.9 + ((i * 37) % 10) / 14;
        m.setMatrixAt(i, standOn(n, i * 1.3, s, s * 0.6, s, CLOUD_UP + ((i * 13) % 5) * 0.4));
      });
      m.count = list.length;
      m.frustumCulled = false;
      this.clouds.add(m);
    }
  }

  /** How developed the colony is. The first call shows it at once; later rises grow in. */
  setDevelopment(d: number) {
    if (d === this.d && this.shownB >= 0) return;
    this.d = d;
    const L = this.layout;
    const nb = revealed(L.buildings, d);
    const first = this.shownB < 0;
    if (first) {
      // Everything shows at full size at once.
    } else if (nb > this.shownB) {
      for (let i = Math.max(this.shownB, nb - MAX_GROWING); i < nb; i++) {
        this.growing.push({ i, t: 0 });
        this.poseBuilding(i, 0);
      }
    } else if (nb < this.shownB) {
      // Only the dev override goes backwards.
      this.growing = this.growing.filter((g) => g.i < nb);
      for (let i = nb; i < this.shownB; i++) this.poseBuilding(i, 1);
    }
    this.shownB = nb;
    // Buildings pulled down for what replaces them: they go once the new one has grown.
    let ng = 0;
    while (ng < this.gone.length && L.buildings[this.gone[ng]].until <= d) ng++;
    if (ng > this.shownGone) {
      for (let k = this.shownGone; k < ng; k++) {
        const i = this.gone[k];
        if (first) this.poseBuilding(i, 1);
        else this.leaving.set(i, GROW_TIME);
      }
    } else if (ng < this.shownGone) {
      for (let k = ng; k < this.shownGone; k++) {
        this.leaving.delete(this.gone[k]);
        this.poseBuilding(this.gone[k], 1);
      }
    }
    this.shownGone = ng;
    for (const k of this.kinds) {
      const n = revealed(k.list, d);
      k.body.count = n;
      k.trim.count = n;
      k.body.instanceMatrix.needsUpdate = true;
      k.trim.instanceMatrix.needsUpdate = true;
    }
    this.roads.count = revealed(L.roads, d);
    this.dashes.count = revealed(this.dashList, d);
    this.lights.geometry.setDrawRange(0, revealed(L.lights, d));
    this.lightMat.uniforms.uDev.value = d;
    this.ports.forEach((g, k) => {
      const p = L.ports[k];
      g.visible = d >= p.t;
      const tier = g.visible ? portTier(p, d) : -1;
      const was = this.shownTier[k];
      if (tier === was) return;
      this.portTiers[k].forEach((t, i) => (t.visible = i === tier));
      // A port that grows (or opens) while you watch rises out of the ground with a pulse across its pad.
      if (!first && tier > was && tier >= 0) {
        const t = this.portTiers[k][tier];
        t.scale.y = 0.01;
        this.portGrowing = this.portGrowing.filter((pg) => !this.portTiers[k].includes(pg.g));
        this.portGrowing.push({ g: t, t: 0 });
        this.pulse(k);
      } else for (const t of this.portTiers[k]) t.scale.y = 1;
      this.shownTier[k] = tier;
    });
  }

  /** Spaceports open now. */
  get openPorts() {
    return this.ports.filter((g) => g.visible).length;
  }

  /**
   * Where a pad at port k is, and its up direction, in the scene (station frame). Pad 0 is the main
   * pad; freighter slots 1 and 2 land on the pads either side.
   */
  portWorld(k: number, outPos: THREE.Vector3, outUp: THREE.Vector3, pad = 0) {
    const p = this.layout.ports[k];
    const n = p.pads[pad % p.pads.length];
    // The pads sit on the flat apron, so the outer ones stand a little higher off the curved ground.
    const off = pad % p.pads.length ? Math.hypot(R + PAD_TOP, 4.4) - R : PAD_TOP;
    this.planet.updateWorldMatrix(true, false);
    outPos.set(n[0], n[1], n[2]).multiplyScalar(R + off);
    this.planet.localToWorld(outPos);
    outUp.set(n[0], n[1], n[2]).transformDirection(this.planet.matrixWorld);
    return outPos;
  }

  /** The open port with a pad for freighter `slot` whose main pad faces the station most squarely. */
  bestPort(towards: THREE.Vector3, slot = 0) {
    let best = 0;
    let bestDot = -Infinity;
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let k = 0; k < this.layout.ports.length; k++) {
      if (padCount(this.layout.ports[k], this.d) <= slot) continue;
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
    mesh.applyMatrix4(standOn(this.layout.ports[k].n, 0, 2.6, 1, 2.6, PAD_TOP + 0.05));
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

    const dirty = this.growing.length > 0 || this.leaving.size > 0;
    if (this.growing.length) {
      for (const g of this.growing) {
        g.t = Math.min(1, g.t + dt / GROW_TIME);
        this.poseBuilding(g.i, g.t);
      }
      this.growing = this.growing.filter((g) => g.t < 1);
    }
    for (const [i, left] of this.leaving) {
      if (left - dt > 0) this.leaving.set(i, left - dt);
      else {
        this.leaving.delete(i);
        this.poseBuilding(i, 1);
      }
    }
    if (dirty) {
      for (const k of this.kinds) {
        k.body.instanceMatrix.needsUpdate = true;
        k.trim.instanceMatrix.needsUpdate = true;
      }
    }

    for (const pg of this.portGrowing) {
      pg.t = Math.min(1, pg.t + dt / (GROW_TIME * 2));
      pg.g.scale.y = Math.max(0.01, 1 - (1 - pg.t) ** 3);
    }
    this.portGrowing = this.portGrowing.filter((pg) => pg.t < 1);

    // The clouds drift slowly round the planet's axis.
    this.clouds.rotation.y = Math.sin(this.time * 0.01) * 0.01;

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt / 1.6;
      p.mesh.scale.setScalar(1 + p.t * 4);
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
    const { kind, i: j } = this.slot[i];
    if (b.until <= this.d && !this.leaving.has(i)) {
      // Pulled down: nothing left on the plot but what replaced it.
      _m.makeScale(0, 0, 0);
      this.kinds[kind].body.setMatrixAt(j, _m);
      this.kinds[kind].trim.setMatrixAt(j, _m);
      return;
    }
    // Ease out with a small overshoot.
    const k = t - 1;
    const grow = Math.max(0.02, 1 + 2.2 * k * k * k + 1.2 * k * k);
    place(b.n, b.yaw, b.w, (b.h + 0.08) * grow, b.d, -0.08);
    this.kinds[kind].body.setMatrixAt(j, _m);
    this.kinds[kind].trim.setMatrixAt(j, _m);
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
