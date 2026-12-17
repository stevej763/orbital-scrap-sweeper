import * as THREE from 'three';
import { PLANET, PLANET_MODEL_RADIUS, PLANET_TILT, STATION_ORBIT, planetLand } from '../game/world';

export interface Engine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  render(): void;
  /** Turn the planet, sun and stars for the station's orbit, `time` seconds in. */
  setOrbitTime(time: number): void;
  /** The planet's surface mesh (model radius 70, tilted and turning). Colony parts hang off it. */
  planetMesh: THREE.Mesh;
  sun: THREE.DirectionalLight;
}

export function createEngine(container: HTMLElement): Engine {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, /[?&]touch=1\b/.test(location.search) || matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping; // hex values stay true
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 4000);
  scene.add(camera); // so first-person viewmodels parented to the camera get rendered

  const sun = new THREE.DirectionalLight('#FFFFFF', 3.1);
  const sunHome = new THREE.Vector3(-280, 360, 240);
  sun.position.copy(sunHome);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight('#DCEBF0', '#B79F86', 1.5));

  addSky(scene);
  const stars = addStarfield(scene);
  const { spin: planet, mesh: planetMesh } = addPlanet(scene);

  // iOS reports a stale window size for a moment after the phone turns, so measure again a few times.
  const fit = () => {
    const vv = window.visualViewport;
    const w = Math.round(vv?.width || document.documentElement.clientWidth || window.innerWidth);
    const h = Math.round(vv?.height || document.documentElement.clientHeight || window.innerHeight);
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const fitSoon = () => {
    fit();
    for (const ms of [100, 300, 600, 1200]) setTimeout(fit, ms);
  };
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', fitSoon);
  window.visualViewport?.addEventListener('resize', fit);

  // The game runs in the station's frame, so as the station goes round, everything else turns the
  // other way about the planet's axis (rotation.y = +angle is a turn of -angle in atan2(z, x)).
  const up = new THREE.Vector3(0, 1, 0);
  const setOrbitTime = (time: number) => {
    const a = (STATION_ORBIT.omega * time) % (Math.PI * 2);
    stars.rotation.y = a;
    planet.rotation.y = a;
    sun.position.copy(sunHome).applyAxisAngle(up, a);
  };

  return { renderer, scene, camera, render: () => renderer.render(scene, camera), setOrbitTime, planetMesh, sun };
}

/**
 * Keep a backdrop centred on the camera, so it never comes nearer or goes past the far plane
 * (4000) however far out you fly: the sky was centred on the station, and from ~500 m out its far
 * side was clipped, leaving a black disc. Three builds the model-view matrix after onBeforeRender.
 */
function followCamera(obj: THREE.Object3D) {
  obj.frustumCulled = false;
  obj.onBeforeRender = (_r, _s, camera) => {
    camera.getWorldPosition(obj.position);
    obj.updateMatrixWorld();
  };
}

function addSky(scene: THREE.Scene) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3500, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // #1C4656 near the horizon, #0E2430 above
      fragmentShader: `varying vec3 d; void main() { gl_FragColor = vec4(mix(vec3(.110, .275, .337), vec3(.055, .141, .188), smoothstep(-.25, .55, normalize(d).y)), 1.0); }`,
    }),
  );
  sky.renderOrder = -2; // stars are -1
  followCamera(sky);
  scene.add(sky);
}

function addStarfield(scene: THREE.Scene) {
  const n = 1500;
  const pos = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.randomDirection().multiplyScalar(2500);
    v.toArray(pos, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#FFFFFF', size: 1.6, sizeAttenuation: false, depthWrite: false }));
  stars.renderOrder = -1;
  followCamera(stars);
  scene.add(stars);
  return stars;
}

function addPlanet(scene: THREE.Scene) {
  const geo = new THREE.IcosahedronGeometry(PLANET_MODEL_RADIUS, 64);
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  const t = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    v.set(0, 0, 0);
    for (let j = 0; j < 3; j++) v.add(t.fromBufferAttribute(p, i + j));
    v.divideScalar(3);
    const h = planetLand(v.x, v.y, v.z);
    // Clouds float above the surface (planetView.ts), so the ground shows through between them.
    const ice = Math.abs(v.y) / PLANET_MODEL_RADIUS + 0.04 * Math.sin(v.x * 0.3 + v.z * 0.2) > 0.92;
    c.set(ice ? (h > 0.75 ? '#FFFFFF' : '#DDEFF1') : h > 1.75 ? '#C98B3D' : h > 0.95 ? '#E3B45C' : h > 0.75 ? '#F0D58C' : h > 0.35 ? '#3FB2B5' : h > -1.2 ? '#1F8C9C' : '#18798A');
    for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3); // one colour per face
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const planet = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  planet.rotation.set(...PLANET_TILT);

  const air = new THREE.Mesh(
    new THREE.SphereGeometry(72.5, 96, 64),
    new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 n; varying vec3 q; void main() { n = normalMatrix * normal; vec4 m = modelViewMatrix * vec4(position, 1.0); q = m.xyz; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec3 n; varying vec3 q; void main() { float f = abs(dot(normalize(n), normalize(q))); gl_FragColor = vec4(.62, .9, .95, smoothstep(0.0, .3, f) * .75); }`,
    }),
  );
  // The surface turns beneath the station as it orbits; the tilt stays on the inner mesh.
  const spin = new THREE.Group();
  spin.add(planet);
  const g = new THREE.Group();
  g.add(spin, air);
  // Built at radius 70; scaled to the planet the scrap rings orbit.
  g.scale.setScalar(PLANET.radius / PLANET_MODEL_RADIUS);
  g.position.copy(PLANET.center);
  scene.add(g);
  return { spin, mesh: planet };
}
