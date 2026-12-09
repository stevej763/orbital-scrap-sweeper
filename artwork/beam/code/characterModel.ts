import * as THREE from 'three';
import { COL, part, partsMesh } from '../engine/lowpoly';
import { ball, box, cylX, cylY, cylZ, hoopY, pipe, rod, type Geo, type V3 } from '../engine/shapes';
import type { ToolId } from './economy';
import { buildTool, type ToolModel } from './toolModels';

/**
 * The contractor, for third person: suit, hard-hat helmet, hi-vis tabard, jetpack and a hold sack.
 * The right hand is the first-person tool model (without its sleeve), so both views always match.
 *
 * - `group` origin is at eye height, where the first-person camera sits. The character faces -z.
 * - Turn the whole group to the player's yaw; `pose()` handles lean, legs, arms and aim pitch.
 */
export interface CharacterPose {
  /** Seconds. */
  time: number;
  dt: number;
  /** Thrust in the character's own frame, each axis -1 to 1: x right, y up, z back (so -1 is forward). */
  thrust: THREE.Vector3;
  /** Aim pitch in radians, up is positive. */
  aim: number;
  /** 0 open, 1 fully closed. Peaks halfway through a grab. */
  grab: number;
  /** 0 idle, 1 beam fully on. */
  fire: number;
}

export interface Character {
  group: THREE.Group;
  setTool(id: ToolId): void;
  /** Wrist gauge lamps and how full the sack looks. 0 to 1. */
  setHold(fraction: number): void;
  pose(p: CharacterPose): void;
  /** World position of the beam muzzle, if the tool in hand has one. */
  muzzle(out: THREE.Vector3): THREE.Vector3 | null;
}

const R = Math.PI / 2;
const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _x = new THREE.Vector3();
const _m = new THREE.Matrix4();
/** Where the left elbow points when reaching: down and out. */
const POLE = new THREE.Vector3(-0.6, -1, 0.2).normalize();
const EMPTY = '#3A4246';

function joint(parent: THREE.Object3D, at: V3, parts: Geo[] = []) {
  const o = new THREE.Group();
  o.position.set(...at);
  if (parts.length) o.add(partsMesh(parts));
  parent.add(o);
  return o;
}

const sphere = (r: number, c: string, p: V3, w = 10, h = 8, t0 = 0, tl = Math.PI, p0 = 0, pl = Math.PI * 2) =>
  part(new THREE.SphereGeometry(r, w, h, p0, pl, t0, tl), c, p);

// ---------- body parts, in the coordinates of the joint they hang from ----------

function helmet(): Geo[] {
  const c: V3 = [0, 0.2, 0.02];
  const front = (3 * Math.PI) / 2; // -z
  return [
    sphere(0.205, COL.hull, c, 12, 9),
    // visor in a dark frame
    sphere(0.209, COL.ink, c, 12, 6, 1.0, 1.0, front - 1.0, 2.0),
    sphere(0.213, COL.solar, c, 12, 5, 1.1, 0.78, front - 0.88, 1.76),
    sphere(0.215, COL.hull, c, 12, 2, 1.12, 0.06, front - 0.86, 1.72),
    // hard hat: dome, band, peak, ridge and lamp
    sphere(0.226, COL.yellow, [0, 0.215, 0.02], 12, 5, 0, 1.05),
    cylY(0.226, 0.232, 0.035, COL.ink, [0, 0.34, 0.02], 12),
    cylY(0.24, 0.24, 0.022, COL.yellow, [0, 0.328, -0.05], 12),
    cylY(0.236, 0.236, 0.024, COL.yellow, [0, 0.329, 0.03], 12),
    box(0.05, 0.04, 0.3, COL.yellow, [0, 0.435, 0.02]),
    cylZ(0.04, 0.045, 0.06, COL.dark, [0, 0.37, -0.17], 8),
    cylZ(0.03, 0.03, 0.02, COL.beam, [0, 0.37, -0.2], 8),
    // comms pucks and a stub aerial
    cylX(0.06, 0.06, 0.05, COL.metal, [-0.205, 0.19, 0.03], 8),
    cylX(0.06, 0.06, 0.05, COL.metal, [0.205, 0.19, 0.03], 8),
    rod([0.225, 0.22, 0.05], [0.25, 0.42, 0.09], 0.008, COL.ink, 4),
    ball(0.018, COL.trim, [0.25, 0.42, 0.09], 0),
    // neck ring
    cylY(0.15, 0.16, 0.06, COL.dark, [0, 0, 0.02], 12),
    cylY(0.165, 0.165, 0.03, COL.cuff, [0, -0.025, 0.02], 12),
  ];
}

function torso(): Geo[] {
  const p: Geo[] = [
    cylX(0.13, 0.13, 0.46, COL.hull, [0, -0.27, 0.02], 10),
    box(0.44, 0.38, 0.28, COL.hull, [0, -0.44, 0.02]),
    // waist bellows and hips
    box(0.34, 0.16, 0.24, COL.dark, [0, -0.68, 0.02]),
    box(0.37, 0.025, 0.26, COL.hull, [0, -0.645, 0.02]),
    box(0.37, 0.025, 0.26, COL.hull, [0, -0.705, 0.02]),
    box(0.4, 0.15, 0.27, COL.hull, [0, -0.83, 0.02]),
    // tool belt with a buckle and pouches
    box(0.42, 0.06, 0.29, COL.ink, [0, -0.77, 0.02]),
    box(0.08, 0.05, 0.02, COL.yellow, [0, -0.77, -0.13]),
    box(0.09, 0.1, 0.07, COL.dark, [0.16, -0.8, -0.11]),
    box(0.09, 0.025, 0.075, COL.trim, [0.16, -0.75, -0.11]),
    // hi-vis tabard, front and back, with reflective stripes and braces
    box(0.42, 0.34, 0.03, COL.trim, [0, -0.43, -0.135]),
    box(0.42, 0.34, 0.03, COL.trim, [0, -0.43, 0.175]),
    box(0.1, 0.035, 0.34, COL.trim, [-0.13, -0.155, 0.02]),
    box(0.1, 0.035, 0.34, COL.trim, [0.13, -0.155, 0.02]),
  ];
  for (const z of [-0.148, 0.188]) {
    p.push(box(0.43, 0.035, 0.01, COL.cuff, [0, -0.5, z]), box(0.43, 0.035, 0.01, COL.cuff, [0, -0.57, z]));
    p.push(box(0.035, 0.3, 0.01, COL.cuff, [-0.13, -0.41, z]), box(0.035, 0.3, 0.01, COL.cuff, [0.13, -0.41, z]));
  }
  // chest unit: dark box, two buttons, and a hose up to the helmet
  p.push(
    box(0.15, 0.08, 0.06, COL.dark, [0, -0.32, -0.175]),
    box(0.11, 0.035, 0.01, COL.ink, [0, -0.315, -0.207]),
    box(0.035, 0.025, 0.02, COL.yellow, [-0.03, -0.315, -0.21]),
    box(0.025, 0.025, 0.02, COL.trim, [0.03, -0.315, -0.21]),
    pipe([[0.07, -0.29, -0.2], [0.12, -0.23, -0.2], [0.14, -0.16, -0.13], [0.12, -0.14, -0.04]], 0.018, COL.trim, 8),
  );
  return p;
}

function upperArm(): Geo[] {
  return [
    ball(0.11, COL.trim, [0, 0, 0], 1),
    cylY(0.08, 0.072, 0.28, COL.hull, [0, -0.15, 0], 8),
    cylY(0.078, 0.078, 0.03, COL.dark, [0, -0.29, 0], 8),
  ];
}

function forearm(): Geo[] {
  return [
    cylY(0.072, 0.064, 0.2, COL.hull, [0, -0.1, 0], 8),
    cylY(0.066, 0.066, 0.025, COL.dark, [0, -0.2, 0], 8),
    cylY(0.071, 0.071, 0.035, COL.cuff, [0, -0.23, 0], 8),
  ];
}

function thigh(): Geo[] {
  return [cylY(0.092, 0.08, 0.36, COL.hull, [0, -0.17, 0], 8), cylY(0.094, 0.094, 0.05, COL.cuff, [0, -0.12, 0], 8)];
}

function shin(): Geo[] {
  return [
    ball(0.088, COL.trim, [0, 0, -0.025], 1),
    cylY(0.08, 0.07, 0.3, COL.hull, [0, -0.17, 0], 8),
    cylY(0.082, 0.082, 0.04, COL.cuff, [0, -0.13, 0], 8),
    cylY(0.086, 0.086, 0.08, COL.dark, [0, -0.32, 0], 8),
  ];
}

function boot(): Geo[] {
  return [
    box(0.13, 0.12, 0.26, COL.dark, [0, -0.04, -0.05]),
    box(0.135, 0.075, 0.07, COL.yellow, [0, -0.06, -0.16]),
    box(0.14, 0.03, 0.27, COL.ink, [0, -0.105, -0.05]),
    box(0.14, 0.025, 0.03, COL.yellow, [0, -0.0, 0.07]),
  ];
}

/** Matches artwork/gear/jetpack.png: white body, orange tanks, dark nozzles, yellow plate. Origin at the back plate. */
function jetpack(): Geo[] {
  const p: Geo[] = [
    box(0.34, 0.5, 0.05, COL.dark, [0, 0, 0.02]),
    box(0.3, 0.42, 0.14, COL.hull, [0, 0.02, 0.1]),
    box(0.26, 0.13, 0.02, COL.yellow, [0, 0.12, 0.175]),
    ...[-0.07, 0, 0.07].map((x) => box(0.04, 0.09, 0.01, COL.ink, [x, 0.12, 0.188])),
    box(0.22, 0.12, 0.03, COL.ink, [0, -0.1, 0.18]),
    box(0.1, 0.05, 0.01, COL.cuff, [-0.04, -0.1, 0.197]),
    ...[0.05, 0.09].map((x) => box(0.025, 0.025, 0.012, COL.trim, [x, -0.1, 0.197])),
    // steering jets on the corners
    ...[-0.15, 0.15].flatMap((x) => [box(0.05, 0.05, 0.05, COL.metal, [x, 0.22, 0.15]), box(0.03, 0.03, 0.02, COL.ink, [x, 0.22, 0.18])]),
    // aerial and helmet hose
    rod([0.12, 0.2, 0.06], [0.14, 0.5, 0.08], 0.008, COL.metal, 4),
    pipe([[-0.1, 0.2, 0.05], [-0.13, 0.32, 0.0], [-0.11, 0.4, -0.1]], 0.02, COL.ink, 8),
  ];
  for (const s of [-1, 1]) {
    const x = s * 0.17;
    p.push(
      cylY(0.085, 0.085, 0.42, COL.trim, [x, -0.02, 0.12], 10),
      sphere(0.085, COL.trim, [x, 0.19, 0.12], 10, 4, 0, R),
      cylY(0.089, 0.089, 0.03, COL.hull, [x, 0.08, 0.12], 10),
      cylY(0.089, 0.089, 0.02, COL.ink, [x, -0.12, 0.12], 10),
      cylY(0.02, 0.02, 0.05, COL.metal, [x, 0.29, 0.12], 6),
      cylY(0.05, 0.08, 0.1, COL.dark, [x, -0.28, 0.12], 10),
      cylY(0.085, 0.085, 0.015, COL.ink, [x, -0.335, 0.12], 10),
    );
  }
  return p;
}

// ---------- the character ----------

export function buildCharacter(): Character {
  const group = new THREE.Group();
  /** Turns about the middle of the body, so leaning doesn't swing the legs wildly. */
  const body = joint(group, [0, -0.6, 0]);
  const inner = joint(body, [0, 0.6, 0], torso());

  const head = joint(inner, [0, -0.18, 0], helmet());

  // Jetpack with its two flames and a beacon
  const pack = joint(inner, [0, -0.45, 0.2], jetpack());
  const flames = [-1, 1].map((s) => {
    const g = joint(pack, [s * 0.17, -0.343, 0.12]);
    const cone = (r: number, len: number, c: string) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, len, 8).rotateX(Math.PI).translate(0, -len / 2, 0), new THREE.MeshBasicMaterial({ color: c }));
      g.add(m);
      return m;
    };
    cone(0.075, 0.45, COL.trim);
    cone(0.05, 0.6, COL.yellow).position.y = -0.01;
    cone(0.03, 0.72, COL.beam).position.y = -0.02;
    return g;
  });
  const beaconOn = new THREE.MeshBasicMaterial({ color: COL.yellow });
  const beaconOff = new THREE.MeshBasicMaterial({ color: COL.dark });
  const beacon = new THREE.Mesh(new THREE.IcosahedronGeometry(0.026, 0), beaconOff);
  beacon.position.set(0.14, 0.51, 0.08);
  pack.add(beacon);

  // Hold sack on the left hip: swells as the hold fills
  const sackAt = joint(inner, [-0.25, -0.83, 0.02], [box(0.04, 0.08, 0.03, COL.ink, [0.03, 0.03, 0]), hoopY(0.05, 0.012, COL.yellow, [-0.02, -0.03, 0], 10, 4)]);
  const sack = joint(sackAt, [-0.02, -0.03, 0], [
    sphere(0.1, COL.metal, [0, -0.09, 0], 9, 6),
    sphere(0.102, COL.ink, [0, -0.09, 0], 9, 6, 1.4, 0.15),
    ball(0.035, COL.trim, [0.03, -0.01, -0.02], 0),
    ball(0.03, COL.yellow, [-0.03, 0.0, 0.02], 0),
    ball(0.028, COL.hull, [0.0, 0.0, 0.03], 0),
  ]);

  // Legs
  const legs = [-1, 1].map((s) => {
    const hip = joint(inner, [s * 0.11, -0.88, 0.02], thigh());
    const knee = joint(hip, [0, -0.36, 0], shin());
    const ankle = joint(knee, [0, -0.37, 0], boot());
    return { hip, knee, ankle, s };
  });

  // Arms. The right hand is a tool model; the left is the bare glove, mirrored.
  const arm = (s: number) => {
    const shoulder = joint(inner, [s * 0.29, -0.27, 0.02], upperArm());
    const elbow = joint(shoulder, [0, -0.3, 0], forearm());
    const wrist = joint(elbow, [0, -0.27, 0]);
    wrist.rotation.x = -R; // the tools point along -z from the wrist
    return { shoulder, elbow, wrist };
  };
  const right = arm(1);
  const left = arm(-1);

  const glove = buildTool('hand', false);
  glove.group.scale.x = -1;
  left.wrist.add(glove.group);

  // Wrist gauge on the back of the left forearm, where the camera can see it
  left.elbow.add(partsMesh([box(0.075, 0.1, 0.02, COL.yellow, [0, -0.12, 0.07]), box(0.058, 0.08, 0.006, COL.ink, [0, -0.12, 0.082])]));
  const lampOn = new THREE.MeshBasicMaterial({ color: COL.trim });
  const lampOff = new THREE.MeshBasicMaterial({ color: EMPTY });
  const lampGeo = new THREE.BoxGeometry(0.042, 0.01, 0.004);
  const lamps = Array.from({ length: 5 }, (_, i) => {
    const m = new THREE.Mesh(lampGeo, lampOff);
    m.position.set(0, -0.148 + i * 0.014, 0.086);
    left.elbow.add(m);
    return m;
  });

  const tools = new Map<ToolId, ToolModel>();
  let tool: ToolModel | null = null;
  let toolId: ToolId = 'hand';
  const setTool = (id: ToolId) => {
    if (tool) right.wrist.remove(tool.group);
    let t = tools.get(id);
    if (!t) {
      t = buildTool(id, false);
      t.group.position.copy(t.wrist).negate();
      tools.set(id, t);
    }
    tool = t;
    toolId = id;
    right.wrist.add(t.group);
  };
  setTool('hand');

  // Smoothed pose state
  const lean = new THREE.Vector2();
  let flame = 0;
  const ease = (from: number, to: number, dt: number, rate = 6) => from + (to - from) * (1 - Math.exp(-rate * dt));
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;

  return {
    group,
    setTool,
    setHold(f) {
      lamps.forEach((m, i) => (m.material = f > 0 && f * 5 > i + 0.001 ? lampOn : lampOff));
      sack.scale.setScalar(0.55 + 0.75 * Math.min(1, f));
    },
    muzzle(out) {
      if (!tool?.muzzle) return null;
      return tool.group.localToWorld(out.copy(tool.muzzle));
    },
    pose({ time, dt, thrust, aim, grab, fire }) {
      const fwd = Math.max(0, -thrust.z);
      const back = Math.max(0, thrust.z);
      const up = Math.max(0, thrust.y);
      const down = Math.max(0, -thrust.y);
      const go = Math.min(1, thrust.length());

      // Lean into the thrust, like leaning into a run
      lean.x = ease(lean.x, -0.55 * fwd + 0.3 * back - 0.1 * up + 0.15 * down, dt, 4);
      lean.y = ease(lean.y, -0.35 * thrust.x, dt, 4);
      body.rotation.set(lean.x + Math.sin(time * 0.9) * 0.03, 0, lean.y + Math.sin(time * 0.7) * 0.02);
      head.rotation.x = aim * 0.5 - lean.x * 0.6;

      // Legs dangle when idle, trail behind going forward, tuck going up
      for (const { hip, knee, ankle, s } of legs) {
        const sway = Math.sin(time * 1.1 + s * 1.3) * 0.08;
        hip.rotation.x = mix(0.3, -0.25, fwd) + 0.5 * up - 0.15 * down + sway + s * 0.06;
        hip.rotation.z = s * (0.06 + 0.04 * up);
        knee.rotation.x = mix(-0.55, -0.2, fwd) - 0.6 * up + 0.3 * down - sway * 0.5;
        ankle.rotation.x = mix(-0.25, -0.55, fwd);
      }

      // Right arm aims the tool; the left steadies the long ones
      const twoHand = toolId === 'claw' || toolId === 'beam';
      const sh = { hand: [1.25, 0.35, -0.12], claw: [0.95, 0.55, -0.1], scoop: [1.1, 0.45, -0.14], beam: [0.78, 0.85, -0.38] }[toolId];
      right.shoulder.rotation.set(sh[0] + aim * 0.7 + grab * 0.25, 0, sh[2]);
      right.elbow.rotation.x = sh[1] - grab * 0.3;
      if (tool?.frontGrip) {
        // Reach the front grip with a two-bone solve: shoulder to elbow 0.3 m, elbow to grip 0.31 m.
        group.updateMatrixWorld(true);
        tool.group.localToWorld(_t.copy(tool.frontGrip));
        inner.worldToLocal(_t);
        _d.copy(_t).sub(left.shoulder.position);
        const a = 0.3;
        const b = 0.31;
        const dist = Math.min(a + b - 0.005, Math.max(0.12, _d.length()));
        _d.normalize();
        const alpha = Math.acos(THREE.MathUtils.clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1));
        const elbowIn = Math.acos(THREE.MathUtils.clamp((a * a + b * b - dist * dist) / (2 * a * b), -1, 1));
        _w.copy(POLE).addScaledVector(_d, -POLE.dot(_d)).normalize();
        _u.copy(_d).multiplyScalar(Math.cos(alpha)).addScaledVector(_w, Math.sin(alpha)); // upper arm
        _v.copy(_d).addScaledVector(_u, -_d.dot(_u)).normalize(); // the way the forearm bends
        // Upper arm runs along local -y, and the elbow bends towards local -z.
        _x.crossVectors(_u.clone().negate(), _v.clone().negate());
        _m.makeBasis(_x, _u.clone().negate(), _v.clone().negate());
        left.shoulder.quaternion.setFromRotationMatrix(_m);
        left.elbow.rotation.x = Math.PI - elbowIn;
        left.wrist.rotation.set(-R, 0, 0.6);
      } else if (twoHand) {
        left.wrist.rotation.set(-R, 0, 0);
        left.shoulder.rotation.set(0.9 + aim * 0.6, 0, 0.5);
        left.elbow.rotation.x = 1.0;
      } else {
        left.wrist.rotation.set(-R, 0, 0);
        left.shoulder.rotation.set(mix(0.25, -0.3, fwd) + Math.sin(time * 0.8) * 0.05, 0, -0.25 - 0.1 * up);
        left.elbow.rotation.x = 0.45;
      }
      glove.pose({ grab: twoHand ? 0.75 : 0.35, fire: 0, time, dt });
      tool?.pose({ grab, fire, time, dt });

      // Jetpack: flames grow with thrust and flicker; the beacon blinks
      flame = ease(flame, go, dt, 10);
      for (const [i, f] of flames.entries()) {
        f.visible = flame > 0.03;
        const k = flame * (0.85 + 0.15 * Math.sin(time * 37 + i * 2));
        f.scale.set(0.7 + 0.3 * flame, k, 0.7 + 0.3 * flame);
      }
      beacon.material = Math.sin(time * 4) > 0.6 ? beaconOn : beaconOff;
    },
  };
}
