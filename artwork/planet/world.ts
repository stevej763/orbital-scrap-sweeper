import * as THREE from 'three';

/**
 * The big picture: a planet with Saturn-style scrap rings, and the station (at the origin) sitting
 * in the middle ring. Everything orbits the planet's vertical axis.
 */
export const PLANET = {
  center: new THREE.Vector3(0, 0, -450),
  radius: 180,
  /** The pale atmosphere shell drawn around it. */
  airRadius: 186,
};

/** The planet mesh is built at this radius, then scaled up to PLANET.radius. */
export const PLANET_MODEL_RADIUS = 70;

/** The planet model's tilt (Euler XYZ, radians). renderer.ts turns the mesh by it; planetDev.ts uses it to face the home port at the station. */
export const PLANET_TILT: [number, number, number] = [-0.2, -2.54, 0.2];

/**
 * Height of the planet's surface pattern at a point on the model (radius 70, before its tilt):
 * above 0.75 is land (0.35–0.75 shallows), above 1.5 high ground and above 2.2 mountains.
 * A few broad continents (the slow terms) with ragged coasts and islands (the old quick terms).
 * Shared by the mesh colours and the colony layout.
 */
export function planetLand(x: number, y: number, z: number) {
  const continents = Math.sin(x * 0.045 + 0.8 * Math.sin(z * 0.05 + 1)) + Math.sin(z * 0.052 + y * 0.04 + 0.5) + 0.8 * Math.sin(y * 0.06 - x * 0.03 + 2);
  const detail =
    Math.sin(x * 0.16 + 1.3 * Math.sin(z * 0.11)) + Math.sin(z * 0.19 + y * 0.13 + 2) + 0.7 * Math.sin(x * 0.37 + z * 0.31) + 0.4 * Math.sin(z * 0.7 - x * 0.5);
  return 0.9 * continents + 0.5 * detail + 0.45;
}

/** Whether the model has a cloud over this point. */
export function planetCloud(x: number, _y: number, z: number) {
  return Math.sin(x * 0.22 + 9 + Math.sin(z * 0.2)) * Math.sin(z * 0.33 + x * 0.12) > 0.72;
}

/** Land you can build on: not sea, not under a cloud. */
export const LAND_MIN = 0.75;

/**
 * The station orbits with the scrap in its ring, like any real orbit: scrap beside it hardly
 * moves, the inner rings slowly overtake it and the outer rings slowly fall behind (Kepler).
 * The game runs in the station's frame (the station stays at the origin): every orbit's angular
 * speed has `omega` taken off, and the planet, sun and stars turn the other way.
 */
export const STATION_ORBIT = {
  /** The station's speed along its orbit (m/s), the same as the scrap at its radius. */
  speed: 0.25,
  /** Radians a second; one lap takes 2π / omega seconds (about 3 hours). */
  omega: 0,
};
STATION_ORBIT.omega = STATION_ORBIT.speed / Math.hypot(PLANET.center.x, PLANET.center.z);

/** Ring bands as [inner, outer] distance from the planet's axis, with gaps between them. */
export const RING_BANDS: [number, number][] = [
  [250, 370],
  [395, 520],
  [545, 660],
];

/**
 * The station's shield bubble. Scrap never enters it: every piece's orbit is bent smoothly out
 * around it (see shieldPush, mirrored in the dots' shader), so the field flows past the station.
 * It grows with the station: Station.update eases it towards a size that covers every part built.
 */
export const SHIELD = {
  center: new THREE.Vector3(0, 0, 0),
  /** Smallest it gets: the starter kiosk, its dock, and you at the spawn point. */
  minRadius: 15,
  radius: 15,
  /** Pieces closer than this to the centre are pushed out; the push fades to nothing here. */
  reach: 15 * 2.5,
};

/** Resize the bubble (its push reaches 2.5 radii out). */
export function setShieldRadius(r: number) {
  SHIELD.radius = r;
  SHIELD.reach = r * 2.5;
}

/** Whether p is inside the shield bubble, where nothing can be collected. */
export function insideShield(p: THREE.Vector3) {
  return p.distanceTo(SHIELD.center) < SHIELD.radius;
}

/**
 * How far from the shield's centre a piece at distance d really sits: never inside the bubble,
 * unchanged beyond `reach`, and smooth and order-keeping in between.
 */
export function shieldPush(d: number) {
  if (d >= SHIELD.reach) return d;
  const k = 1 - d / SHIELD.reach;
  return d + SHIELD.radius * k * k;
}

/** How far out from the planet the player may fly. */
export const PLAY_RADIUS = RING_BANDS[RING_BANDS.length - 1][1] + 120;
