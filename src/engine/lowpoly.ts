import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Brief palette for 3D materials. */
export const COL = {
  hull: '#F2F0E8',
  dark: '#2B3338',
  trim: '#FF6A13',
  yellow: '#FFC51F',
  metal: '#B9C4C8',
  solar: '#23507A',
  glove: '#FF6A13',
  cuff: '#E9F06A',
  beam: '#FFF3A8',
  ink: '#15191B',
  white: '#FFFFFF',
  way: '#0B6B4F',
} as const;

/** The one material recipe: flat, matte, one colour per face. */
export function flatMat(color: THREE.ColorRepresentation = '#FFFFFF', vertexColors = false) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, vertexColors });
}

const _c = new THREE.Color();

/**
 * A coloured, positioned part ready for merge(): non-indexed, with position/normal/color only,
 * so every part has identical attributes.
 */
export function part(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  g.translate(pos[0], pos[1], pos[2]);
  _c.set(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) _c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Merge parts; optionally recentre and scale so the longest half-extent is 1. */
export function merge(parts: THREE.BufferGeometry[], normalize = false): THREE.BufferGeometry {
  const g = mergeGeometries(parts)!;
  if (normalize) {
    g.computeBoundingBox();
    const box = g.boundingBox!;
    const c = box.getCenter(new THREE.Vector3());
    g.translate(-c.x, -c.y, -c.z);
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const s = 1 / Math.max(half.x, half.y, half.z);
    g.scale(s, s, s);
  }
  g.computeBoundingSphere();
  return g;
}

/** Shorthand mesh from parts, with the vertex-colour flat material. */
export function partsMesh(parts: THREE.BufferGeometry[]) {
  return new THREE.Mesh(merge(parts), flatMat('#FFFFFF', true));
}
