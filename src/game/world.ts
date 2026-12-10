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
