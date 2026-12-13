// A flat patch of forest floor for the test scenes: needle duff, moss in places.
import * as THREE from 'three/webgpu';
import { texture, positionWorld, vec2, mix, smoothstep, mx_noise_float, normalMap, vec3 } from 'three/tsl';
import { loadedSet } from './textures.js';
export function createTestGround() {
  const duff = loadedSet('duff'), moss = loadedSet('mossground');
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const q = positionWorld.xz.div(2.2), q2 = positionWorld.xz.div(3.0);
  const k = smoothstep(0.55, 0.7, mx_noise_float(vec3(positionWorld.x.mul(0.08), 0, positionWorld.z.mul(0.08))).mul(0.5).add(0.5));
  m.colorNode = mix(texture(duff.color, q).rgb.mul(vec3(0.62, 0.6, 0.62)), texture(moss.color, q2).rgb.mul(0.8), k);
  m.roughnessNode = mix(texture(duff.orm, q).g, texture(moss.orm, q2).g, k);
  m.normalNode = normalMap(texture(duff.normal, q), vec2(1.0));
  const g = new THREE.Mesh(new THREE.CircleGeometry(120, 96).rotateX(-Math.PI / 2), m); g.receiveShadow = true;
  return { meshes: [g] };
}
