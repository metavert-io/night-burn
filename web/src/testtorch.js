// Night Burn: the torching test (?test=torch): one fir going up among its neighbours on a flat patch of forest floor.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, emissive, vec3, uniform } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadData } from './data.js';
import { loadSets } from './textures.js';
import { createForest, FIRE } from './trees.js';
import { createTestGround } from './testground.js';
import { createFire } from './fire.js';
import { createFireSlice } from './firevolume.js';

const q = new URLSearchParams(location.search), shot = q.has('shot');
const fail = msg => { const e = document.getElementById('err'); e.style.display = 'flex'; e.textContent = msg; };
window.__demo = { ready: false, fps: 0, frame: 0 };

const renderer = new THREE.WebGPURenderer({ antialias: false });
await renderer.init();
if (!renderer.backend.isWebGPUBackend) fail('This page needs WebGPU (Chrome, Edge or Safari 26+).');
renderer.setPixelRatio(q.has('scale') ? +q.get('scale') : Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = q.get('tone') === 'agx' ? THREE.AgXToneMapping : q.get('tone') === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = +(q.get('exposure') ?? 1.0);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const night = q.get('light') !== 'day';
scene.background = new THREE.Color(night ? 0x05070b : 0x8fa3b8);
scene.fog = new THREE.FogExp2(scene.background, night ? 0.012 : 0.006);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 3000);
const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
const cam = (q.get('cam') ?? '16,5,18,0,9,0').split(',').map(Number);
camera.position.set(cam[0], cam[1], cam[2]); controls.target.set(cam[3], cam[4], cam[5]); controls.update();

const moon = new THREE.DirectionalLight(night ? 0x8fa6d8 : 0xffd2a0, night ? 0.35 : 2.2); moon.position.set(-60, 80, 40); scene.add(moon, moon.target);
moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 40, bottom: -10, near: 1, far: 300 }); moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.05;
const hemi = new THREE.HemisphereLight(night ? 0x223044 : 0x9fb3c8, 0x0d0b08, night ? 0.25 : 0.8); scene.add(hemi);

const { manifest, packs } = await loadData('./data/');
await loadSets(['douglas', 'ponderosa', 'greybark', 'snagwood', 'duff', 'mossground', 'soil', 'burned']);
scene.add(...createTestGround().meshes);
// the stand: a hero fir in the middle, neighbours round it
const place = [['douglas_0', 0, 0, 0.3], ['douglas_1', 7, -4, 1.9], ['ponderosa_0', -6, -5, 0.7], ['subalpine_1', -5, 6, 2.2], ['douglas_2', 9, 6, 4.1], ['snag_0', -11, 1, 1.0], ['lodgepole_1', 2, -11, 2.0], ['douglas_3', -2, 13, 5.1], ['ponderosa_2', 14, -9, 3.3]];
const placements = place.map(([variant, x, z, rot]) => ({ variant, x, y: 0, z, rot, scale: 1, kind: 0 }));
const forest = createForest(renderer, manifest, packs, placements);
forest.update(camera, true);
if (!q.has("notrees")) scene.add(...forest.meshes);
const igniteAt = +(q.get('ignite') ?? 3);
forest.setFire(0, igniteAt, 1, 0);
if (q.has('clock')) FIRE.clock.value = +q.get('clock');
const fire = q.has('nofire') ? null : createFire(renderer, {});
if (fire) {
  window.__fire = fire;
  // tuning from the address: u_<name>=value for the solver's uniforms, v_<name> for the volume's
  for (const [k, v] of q) { const U = k.startsWith('u_') ? fire.sim.U : k.startsWith('v_') ? fire.volume.U : null; const u = U?.[k.slice(2)]; if (u && typeof u.value === 'number') u.value = +v; }
  if (q.has('slice')) { const sl = createFireSlice({ tex: fire.sim.texture, origin: fire.sim.origin, size: [fire.sim.NX * fire.sim.dx, fire.sim.NY * fire.sim.dx, fire.sim.NZ * fire.sim.dx], field: q.get('slice') }); sl.sync(); scene.add(sl.mesh); }
  else scene.add(fire.mesh);
  scene.add(...fire.lights);
  const v = manifest.trees.douglas_0;
  fire.addTree({ x: 0, y: 0, z: 0, H: v.height, crownBase: v.height * 0.3, radius: v.height * 0.17, ignite: igniteAt, seed: 1 });
}

const post = new THREE.RenderPipeline(renderer);
const scenePass = pass(scene, camera);
scenePass.setMRT(mrt({ output, emissive }));
const col = scenePass.getTextureNode('output');
const bp = (q.get('bloom') ?? '0.3,0.25,0.9').split(',').map(Number);
const bl = bloom(col, bp[0], bp[1], bp[2]);
post.outputNode = q.has('nobloom') ? col : col.add(bl);

let last = performance.now(), frames = 0, acc = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!q.has("freeze")) FIRE.clock.value += 1 / 60;
  if (fire && !q.has('freeze')) { fire.update(FIRE.clock.value); fire.step(1 / 60); }
  controls.update();
  forest.update(camera);
  post.render();
  frames++; acc += dt; window.__demo.frame++;
  if (acc > 1) { window.__demo.fps = Math.round(frames / acc); frames = 0; acc = 0; }
  if (window.__demo.frame > 5) window.__demo.ready = true;
  window.__demo.clock = FIRE.clock.value;
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
