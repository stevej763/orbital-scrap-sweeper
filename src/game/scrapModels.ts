import * as THREE from 'three';
import { ITEMS, type ItemId } from './economy';
import { COL, flatMat, merge, part } from '../engine/lowpoly';

/** Gold variants are drawn in sign yellow, whole model. */
export const GOLD = '#FFC51F';

export interface ScrapModel {
  geo: THREE.BufferGeometry;
  /** Normal look (vertex colours, or instance-tinted for dust). */
  mat: THREE.Material;
  /** Rare gold variant. */
  goldMat: THREE.Material;
  /** Per-instance tint (dust only); r is a seeded random in [0, 1). */
  tint?: (c: THREE.Color, r: number) => void;
  spins: boolean;
  /** Size pulse of +/-10% so the jackpot item reads as special from far away. */
  pulse?: boolean;
}

export function makeModels(): Record<ItemId, ScrapModel> {
  const vcMat = flatMat('#FFFFFF', true);
  const goldMat = flatMat(GOLD);
  const std = (geo: THREE.BufferGeometry, pulse = false): ScrapModel => ({ geo, mat: vcMat, goldMat, spins: true, pulse });

  // Tier 1: paint fleck. Basic material so flecks stay visible at distance.
  const dustGeo = new THREE.TetrahedronGeometry(1, 0);
  const dust: ScrapModel = {
    geo: dustGeo,
    mat: new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
    goldMat: new THREE.MeshBasicMaterial({ color: GOLD }),
    tint: (c, r) => c.set(r < 0.7 ? ITEMS.dust.color : COL.metal),
    spins: false,
  };

  // Tier 2: bolt. 6-sided head on an 8-sided shaft.
  const boltCol = ITEMS.bolt.color;
  const boltGeo = merge(
    [
      part(new THREE.CylinderGeometry(0.45, 0.45, 0.34, 6), boltCol, [0, 0.745, 0]),
      part(new THREE.CylinderGeometry(0.2, 0.2, 1.15, 8), boltCol),
    ],
    true,
  );
  const bolt = std(boltGeo);

  // Tier 3: solar panel shard. Yellow frame with six cells standing proud of one face.
  const shardParts = [part(new THREE.BoxGeometry(1.5, 1.05, 0.1), ITEMS.shard.color)];
  for (let cx = -1; cx <= 1; cx++)
    for (const cy of [-0.23, 0.23]) shardParts.push(part(new THREE.BoxGeometry(0.41, 0.42, 0.02), COL.solar, [cx * 0.46, cy, 0.06]));
  const shard = std(merge(shardParts, true));

  // Tier 4 (jackpot): pink satellite with solar wings and an aerial.
  const coreGeo = merge(
    [
      part(new THREE.BoxGeometry(0.62, 0.72, 0.62), ITEMS.core.color),
      part(new THREE.BoxGeometry(0.26, 0.26, 0.02), COL.ink, [0, 0, 0.32]),
      part(new THREE.BoxGeometry(0.62, 0.5, 0.07), COL.solar, [-0.62, 0, 0]),
      part(new THREE.BoxGeometry(0.62, 0.5, 0.07), COL.solar, [0.62, 0, 0]),
      part(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 6, 1, true), COL.metal, [0, 0.56, 0]),
      part(new THREE.IcosahedronGeometry(0.08, 0), COL.trim, [0, 0.8, 0]),
    ],
    true,
  );
  const core = std(coreGeo, true);

  // Tier 1: hex nut with a round hole.
  const hex = new THREE.Shape();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    k === 0 ? hex.moveTo(Math.cos(a), Math.sin(a)) : hex.lineTo(Math.cos(a), Math.sin(a));
  }
  hex.holes.push(new THREE.Path().absarc(0, 0, 0.48, 0, Math.PI * 2, true));
  const nutGeo = merge([part(extrude(hex, 0.55, 8), ITEMS.nut.color)], true);
  const nut = std(nutGeo);

  // Tier 2: drinks can. Orange, dark band, metal lids.
  const canGeo = merge(
    [
      part(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 10), ITEMS.can.color),
      part(new THREE.CylinderGeometry(0.52, 0.52, 0.3, 10), COL.dark),
      part(new THREE.CylinderGeometry(0.44, 0.5, 0.1, 10), COL.metal, [0, 0.65, 0]),
      part(new THREE.CylinderGeometry(0.5, 0.44, 0.1, 10), COL.metal, [0, -0.65, 0]),
    ],
    true,
  );
  const can = std(canGeo);

  // Tier 2: ten-tooth gear with a hole.
  const cog = new THREE.Shape();
  const teeth = 10;
  for (let k = 0; k < teeth * 4; k++) {
    const a = (k / (teeth * 4)) * Math.PI * 2;
    const r = k % 4 < 2 ? 1 : 0.78; // two points on the tooth tip, two in the gap
    k === 0 ? cog.moveTo(Math.cos(a) * r, Math.sin(a) * r) : cog.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  cog.holes.push(new THREE.Path().absarc(0, 0, 0.32, 0, Math.PI * 2, true));
  const gear = std(merge([part(extrude(cog, 0.3, 8), ITEMS.gear.color)], true));

  // Tier 3: fuel tank. Yellow ball with a dark belt and a metal neck.
  const ball = new THREE.IcosahedronGeometry(0.55, 1).scale(1, 0.92, 1);
  const tankGeo = merge(
    [
      part(ball, ITEMS.tank.color),
      part(new THREE.TorusGeometry(0.56, 0.05, 4, 12), COL.dark, [0, 0, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.12, 0.16, 0.3, 10), COL.metal, [0, 0.6, 0]),
      part(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 10), COL.metal, [0, 0.76, 0]),
    ],
    true,
  );
  const tank = std(tankGeo);

  // Tier 4: pink dish with a feed arm and orange tip.
  const da = Math.PI / 2.6;
  const dishGeo = merge(
    [
      part(new THREE.SphereGeometry(1, 12, 4, 0, Math.PI * 2, 0, da), ITEMS.dish.color),
      part(new THREE.CircleGeometry(Math.sin(da), 12), ITEMS.dish.color, [0, Math.cos(da), 0], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), COL.ink, [0, Math.cos(da) - 0.3, 0]),
      part(new THREE.IcosahedronGeometry(0.11, 0), COL.trim, [0, Math.cos(da) - 0.62, 0]),
    ],
    true,
  );
  const dish = std(dishGeo);

  return { dust, nut, bolt, can, gear, shard, tank, dish, core };
}

/** Flat extrusion centred on z, no bevel. */
function extrude(shape: THREE.Shape, depth: number, curveSegments: number) {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments }).translate(0, 0, -depth / 2);
}

/** Nudge each vertex in or out by up to `amt` (same nudge for vertices that share a spot), for a lumpy look. */
function lumpy(geo: THREE.BufferGeometry, amt: number, seed: number) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = Math.round(v.x * 97) * 73856093 ^ Math.round(v.y * 97) * 19349663 ^ Math.round(v.z * 97) * 83492791 ^ seed;
    const r = ((Math.imul(key, 0x9e3779b1) >>> 0) % 1000) / 1000;
    v.multiplyScalar(1 + (r - 0.5) * 2 * amt);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stardust Cluster looks, by how full it is: a whole lumpy clump, a broken one with a bite out,
 * and a few loose wisps. Flat, matte, Stardust white with metal flecks; scaled to radius 1.
 */
export function makeBundleModels(): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const mat = flatMat('#FFFFFF', true);
  const W = ITEMS.dust.color;
  const M = COL.metal;
  const lump = (r: number, detail: number, seed: number) => lumpy(new THREE.IcosahedronGeometry(r, detail), 0.18, seed);
  const fleck = (r: number) => new THREE.TetrahedronGeometry(r, 0);

  const full = merge(
    [
      part(lump(1, 1, 1), W),
      part(lump(0.45, 0, 2), W, [0.7, 0.35, 0.2]),
      part(lump(0.4, 0, 3), M, [-0.55, -0.45, 0.4]),
      part(lump(0.35, 0, 4), W, [0.1, 0.55, -0.7]),
      part(fleck(0.18), M, [0.95, -0.4, -0.3]),
    ],
    true,
  );
  const broken = merge(
    [
      part(lump(0.8, 1, 5), W, [-0.25, 0, 0]),
      part(lump(0.5, 0, 6), M, [0.6, 0.3, 0.15]),
      part(fleck(0.2), W, [0.85, -0.45, -0.2]),
      part(fleck(0.15), W, [0.2, -0.75, 0.45]),
    ],
    true,
  );
  const wisps = merge(
    [
      part(lump(0.4, 0, 7), W, [0, 0, 0]),
      part(fleck(0.28), M, [0.6, 0.25, -0.2]),
      part(fleck(0.24), W, [-0.55, 0.3, 0.3]),
      part(fleck(0.2), W, [0.15, -0.6, 0.35]),
      part(fleck(0.18), M, [-0.3, -0.35, -0.6]),
    ],
    true,
  );
  return [full, broken, wisps].map((geo) => ({ geo, mat }));
}
