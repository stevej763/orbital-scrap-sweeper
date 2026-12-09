import * as THREE from 'three';
import { PLANET, SHIELD } from './world';

/** Pieces with a smaller radius than this use uNear, the rest uNearBig. Must match SMALL_SIZE in debris.ts. */
export const DOT_SMALL_SIZE = 0.12;

/** Cluster params live in two float textures, CLUSTER_TEX x CLUSTER_TEX texels each. */
export const CLUSTER_TEX = 128;
export const MAX_CLUSTERS = CLUSTER_TEX * CLUSTER_TEX;
/** Amplitude (m) of each piece's small bob inside its cluster. Shared with the CPU maths. */
export const WOBBLE = 0.05;
/** Dot diameter as a multiple of a piece's size (its bounding radius). */
export const DOT_SCALE = 1.2;

// Keep this in step with DebrisField.posInto: picking must hit what is drawn.
const vertex = /* glsl */ `
#define DOT_SCALE ${DOT_SCALE.toFixed(2)}
uniform float uTime;
uniform float uNear;
uniform float uNearBig;
/** Shield bubble: centre and radius, and how far out its push reaches. Mirrors shieldPush() in world.ts. */
uniform vec4 uShield;
uniform float uShieldReach;
uniform float uScale;
uniform vec3 uAxis;
uniform sampler2D uOrbit;
uniform sampler2D uExtra;
in float cluster;
in float psize;
in vec3 pcolor;
in float taken;
out vec3 vColor;
out float vSize;

void main() {
  if (taken > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  int ci = int(cluster + 0.5);
  ivec2 uv = ivec2(ci % ${CLUSTER_TEX}, ci / ${CLUSTER_TEX});
  vec4 orb = texelFetch(uOrbit, uv, 0);   // r, y, a0, omega
  vec4 ext = texelFetch(uExtra, uv, 0);   // birth, expand
  float ang = orb.z + orb.w * uTime;
  float spin = orb.w * uTime;
  float s = 1.0 + ext.y * (1.0 - exp(-max(uTime - ext.x, 0.0) * 0.5));
  vec3 o = position * s + ${WOBBLE.toFixed(3)} * vec3(
    sin(uTime * 0.7 + position.x * 5.0),
    sin(uTime * 0.6 + position.y * 5.0),
    sin(uTime * 0.8 + position.z * 5.0));
  float cs = cos(spin);
  float sn = sin(spin);
  vec3 p = vec3(uAxis.x + orb.x * cos(ang) + o.x * cs - o.z * sn, orb.y + o.y, uAxis.z + orb.x * sin(ang) + o.x * sn + o.z * cs);
  // Bent out around the station's shield.
  vec3 sd = p - uShield.xyz;
  float sl = length(sd);
  if (sl < uShieldReach) {
    float k = 1.0 - sl / uShieldReach;
    p = sl < 1e-4 ? uShield.xyz + vec3(0.0, uShield.w, 0.0) : uShield.xyz + sd * ((sl + uShield.w * k * k) / sl);
  }
  // Pieces close to the camera are drawn as real meshes instead.
  if (distance(p, cameraPosition) < (psize < ${DOT_SMALL_SIZE.toFixed(3)} ? uNear : uNearBig)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Models are thinner than their bounding radius, so a dot of ~1.2x the radius matches their look.
  float px = DOT_SCALE * psize * uScale / max(-mv.z, 0.01);
  vSize = clamp(px, 1.0, 32.0);
  gl_PointSize = vSize;
  vColor = pcolor;
}
`;

const fragment = /* glsl */ `
in vec3 vColor;
in float vSize;
out vec4 fragColor;
void main() {
  if (vSize > 3.0 && length(gl_PointCoord - 0.5) > 0.5) discard;
  fragColor = vec4(vColor, 1.0);
}
`;

function clusterTexture() {
  const t = new THREE.DataTexture(new Float32Array(MAX_CLUSTERS * 4), CLUSTER_TEX, CLUSTER_TEX, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Far layer: every piece in the field as a flat-coloured dot, moved entirely on the GPU. */
export class DebrisPoints {
  readonly orbit = clusterTexture();
  readonly extra = clusterTexture();
  readonly points: THREE.Points;
  readonly taken: THREE.BufferAttribute;
  /** Sizes change as Stardust Clusters empty. */
  readonly psize: THREE.BufferAttribute;
  readonly material: THREE.ShaderMaterial;

  constructor(off: Float32Array, cluster: Uint16Array, size: Float32Array, color: Uint8Array, taken: Uint8Array) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(off, 3));
    geo.setAttribute('cluster', new THREE.BufferAttribute(cluster, 1));
    this.psize = new THREE.BufferAttribute(size, 1);
    this.psize.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('psize', this.psize);
    geo.setAttribute('pcolor', new THREE.BufferAttribute(color, 3, true));
    this.taken = new THREE.BufferAttribute(taken, 1);
    this.taken.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('taken', this.taken);
    geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uTime: { value: 0 },
        uNear: { value: 0 },
        uNearBig: { value: 0 },
        uShield: { value: new THREE.Vector4(SHIELD.center.x, SHIELD.center.y, SHIELD.center.z, SHIELD.radius) },
        uShieldReach: { value: SHIELD.reach },
        uScale: { value: 500 },
        uAxis: { value: PLANET.center },
        uOrbit: { value: this.orbit },
        uExtra: { value: this.extra },
      },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  /** Every piece attribute changed (new field / load). */
  refreshAll(count: number) {
    const g = this.points.geometry;
    g.setDrawRange(0, count);
    for (const name of ['position', 'cluster', 'psize', 'pcolor', 'taken']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
    this.orbit.needsUpdate = true;
    this.extra.needsUpdate = true;
  }

  /** Pieces [from, to) were added (an event). */
  refreshRange(from: number, to: number) {
    const g = this.points.geometry;
    g.setDrawRange(0, to);
    for (const name of ['position', 'cluster', 'psize', 'pcolor', 'taken']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.addUpdateRange(from * a.itemSize, (to - from) * a.itemSize);
      a.needsUpdate = true;
    }
    this.orbit.needsUpdate = true;
    this.extra.needsUpdate = true;
  }
}
