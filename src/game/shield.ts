import * as THREE from 'three';
import { COL } from '../engine/lowpoly';
import { SHIELD } from './world';

const vertex = /* glsl */ `
out vec3 vNormal;
out vec3 vPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Nearly clear face-on, brighter at the rim, with a slow band sweeping up it.
const fragment = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uRadius;
in vec3 vNormal;
in vec3 vPos;
out vec4 fragColor;
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(cameraPosition - vPos)));
  float rim = pow(1.0 - facing, 3.0);
  float band = smoothstep(0.92, 1.0, sin(vPos.y / uRadius * 6.0 - uTime * 0.8));
  fragColor = vec4(uColor, 0.015 + 0.3 * rim + 0.05 * band);
}
`;

/**
 * The shield bubble round the station. Only a look: the scrap's orbits are bent around it in the
 * field's own maths (debris.ts / debrisPoints.ts), and you and the rocket fly straight through.
 */
export class Shield {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private grid: THREE.LineBasicMaterial;
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uColor: { value: new THREE.Color(COL.beam) }, uTime: { value: 0 }, uRadius: { value: SHIELD.radius } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.mat);
    this.grid = new THREE.LineBasicMaterial({ color: COL.beam, transparent: true, opacity: 0.06, depthWrite: false });
    const grid = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.002, 3)), this.grid);
    shell.renderOrder = grid.renderOrder = 2;
    this.group.add(shell, grid);
    this.group.position.copy(SHIELD.center);
    this.group.scale.setScalar(SHIELD.radius);
    scene.add(this.group);
  }

  update(dt: number) {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.grid.opacity = 0.05 + 0.02 * Math.sin(this.time * 1.3);
    this.group.rotation.y += dt * 0.01;
    // It grows with the station (Station.update sets the size).
    this.group.scale.setScalar(SHIELD.radius);
    this.mat.uniforms.uRadius.value = SHIELD.radius;
  }
}
