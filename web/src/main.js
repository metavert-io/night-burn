// Night Burn: the page. Loads the baked valley and its forest, then runs the light, the wind, the creek, the life in the
// forest, the fire and the years after it live. ?test=torch runs the single-tree torching test instead.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, emissive, vec3, vec4, float, uniform, positionWorld, cameraPosition, length, exp, mix, max, dot, normalize, pow, smoothstep, fog } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { depthAwareBlend } from 'three/addons/tsl/display/depthAwareBlend.js';
import { loadData } from './data.js';
import { loadSets } from './textures.js';
import { createForest, FIRE } from './trees.js';
import { createGround } from './terrain.js';
import { createSky, lightState, createEnvironment } from './sky.js';
import { createCover } from './cover.js';
import { createCreek } from './creek.js';
import { createExplore } from './explore.js';
import { createBurn } from './burn.js';
import { createFireGrids } from './firegrids.js';
import { createEmberField } from './embers.js';
import { createTanker } from './tanker.js';
import { createBirds } from './birds.js';
import { createPlume } from './plume.js';
import { createCollapse } from './collapse.js';
import { createWhirls } from './whirls.js';
import { createDeer } from './deer.js';
import { createBolts } from './lightning.js';
import { createAfter } from './after.js';
import { createUI } from './ui.js';
import { createAudio } from './audio.js';
import { createDirector } from './director.js';
import { creekZ } from './valleyfn.js';

const q = new URLSearchParams(location.search);
if (q.get('test') === 'torch') { await import('./testtorch.js'); throw new Error('torch test'); }
const shot = q.has('shot');
if (shot) document.body.classList.add('shot');
const fail = msg => { const e = document.getElementById('err'); e.style.display = 'flex'; e.textContent = msg; };
window.__demo = { ready: false, fps: 0, frame: 0, clock: 0 };

const renderer = new THREE.WebGPURenderer({ antialias: false, trackTimestamp: q.has('gpu') });
await renderer.init();
if (!renderer.backend.isWebGPUBackend) fail('This page needs WebGPU (Chrome, Edge or Safari 26+).');
renderer.setPixelRatio(q.has('scale') ? +q.get('scale') : Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 9000);
// the first view: across the stand from above the clearing, at golden hour
const cam = (q.get('cam') ?? '-75,52,95,-10,42,10').split(',').map(Number);
const camTarget = new THREE.Vector3(cam[3], cam[4], cam[5]);
camera.position.set(cam[0], cam[1], cam[2]); camera.lookAt(camTarget);

// ---- the light
const U = { fireClock: FIRE.clock, years: FIRE.years, wind: FIRE.wind, tod: uniform(+(q.get('tod') ?? 0)), haze: uniform(new THREE.Color()), hazeK: uniform(0.002), glow: uniform(new THREE.Color()), sunDir: uniform(new THREE.Vector3()) };
const sky = createSky(); scene.add(sky.dome);
const env = createEnvironment(renderer, sky);
const sun = new THREE.DirectionalLight(0xffffff, 1); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.08;
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 900 });
const moon = new THREE.DirectionalLight(0x9fb4e0, 0); scene.add(moon, moon.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1); scene.add(hemi);
// the haze: thicker low in the valley, the sky's horizon colour, warmer toward the sun
{
  const p = positionWorld, d = length(p.sub(cameraPosition)), view = normalize(p.sub(cameraPosition));
  const low = exp(max(p.y.sub(20.0), 0).div(-120.0)).mul(0.75).add(0.25);
  const factor = float(1).sub(exp(d.mul(U.hazeK).mul(low).negate())).mul(0.97);
  const col = U.haze.add(U.glow.mul(pow(max(dot(view, U.sunDir), 0), 6.0)).mul(0.6));
  scene.fogNode = fog(col, factor);
}
function setLight(t) {
  const L = lightState(t);
  sky.U.sun.value.copy(L.sunDir); sky.U.moon.value.copy(L.moonDir); sky.U.zenith.value.copy(L.zenith); sky.U.horizon.value.copy(L.horizon); sky.U.glow.value.copy(L.glow); sky.U.stars.value = L.stars; sky.U.moonI.value = L.moonI;
  // one key light: the sun while it is up, the moon after (its shadows and shafts carry on)
  const sunUp = Math.max(0, Math.min(1, L.sunDir.y * 12 + 0.3)), byMoon = L.sunDir.y < 0.0;
  L.keyDir = byMoon ? L.moonDir : L.sunDir;
  if (byMoon) { sun.color.setRGB(0.55, 0.66, 0.95); sun.intensity = L.moonI * 1.1; } else { sun.color.copy(L.sunCol); sun.intensity = L.sunI * sunUp; }
  moon.intensity = 0; hemi.color.copy(L.sky); hemi.groundColor.copy(L.ground); hemi.intensity = L.hemiI * 1.7 * +(q.get('hemi') ?? 1);
  U.haze.value.copy(L.haze); U.hazeK.value = q.has('nohaze') ? 0 : L.hazeK; U.glow.value.copy(L.glow); U.sunDir.value.copy(L.sunDir);
  renderer.toneMappingExposure = L.exposure * +(q.get('exposure') ?? 1);
  if (typeof shafts !== 'undefined') { if (L.sunDir.y > 0) shafts.value.copy(L.sunCol).multiplyScalar(Math.max(0, Math.min(1, L.sunDir.y * 10)) * (t > 1.5 ? 0.45 : 0.8)); else shafts.value.setRGB(0.25, 0.3, 0.45).multiplyScalar(L.moonI * 0.5); }
  sun.castShadow = true; moon.castShadow = false;
  return L;
}
let light;
moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 900 }); moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.1;
// shadows follow the camera's view: the box centred a little ahead of it
const aim = new THREE.Vector3();
function placeShadows() {
  camera.getWorldDirection(aim); aim.multiplyScalar(45).add(camera.position);
  for (const [l, dir] of [[sun, light.keyDir], [moon, light.moonDir]]) { l.target.position.copy(aim); l.position.copy(aim).addScaledVector(dir, 400); l.target.updateMatrixWorld(); }
}

// ---- the valley
const state = { phase: 'start', tod: +(q.get('tod') ?? 0), todTarget: +(q.get('tod') ?? 0), wind: 4, toward: 270, drought: 0.9, pace: 10, years: 0, playing: false, tankerReady: false, burned: false };
const ui = createUI({
  state,
  onStart: p => start(p), onHome: () => home(), onWalk: () => { explore.setMode(explore.mode === 'walk' ? 'orbit' : 'walk'); },
  onMute: m => audio.setMuted(m), onLight: v => { state.todTarget = v; }, onWind: v => setWind(v, state.toward), onToward: v => setWind(state.wind, v),
  onDrought: v => { state.drought = v; burn.setDrought(v); }, onPace: v => { state.pace = v; burn.pace = v; },
  onLightning: () => strikeAndBurn(1 + Math.floor(Math.random() * 50)), onTanker: () => callTanker(1000), onMode: m => { mode = m; },
  onYears: v => { state.years = v; after.setYear(v, camera); }, onPlay: on => { state.playing = on; },
});
let mode = null;
ui.progress(0.02, 'Fetching the valley…');
const { manifest, packs } = await loadData('./data/', (got, total) => ui.progress(0.3 * got / total, `Fetching the valley… ${Math.round(100 * got / total)} %`));
ui.progress(0.32, 'Photo-scanned bark, ground and rock…');
await loadSets(['douglas', 'ponderosa', 'greybark', 'snagwood', 'duff', 'needles', 'mossy', 'mossground', 'soil', 'burned', 'rock', 'moss']);
const ground = createGround(manifest, packs.land, U);
scene.add(...ground.meshes);
// camg=x,dy,z,tx,tdy,tz: a camera dy above the ground looking at a point tdy above the ground
if (q.has('camg')) { const c = q.get('camg').split(',').map(Number); camera.position.set(c[0], ground.heightAt(c[0], c[2]) + c[1], c[2]); camTarget.set(c[3], ground.heightAt(c[3], c[5]) + c[4], c[5]); camera.lookAt(camTarget); }
window.__heightAt = ground.heightAt;
const F = packs.forest, order = manifest.order, list = [];
for (let i = 0; i < F.species.length; i++) list.push({ variant: `${order[F.species[i]]}_${F.variant[i]}`, x: F.P[i * 3], y: F.P[i * 3 + 1], z: F.P[i * 3 + 2], rot: F.rot[i], scale: F.scale[i], kind: F.kind[i] });
// each tree stood on the ground as the page draws it (smoothed from the bake's): at the lowest point round its foot, so no
// trunk stands on air on the downhill side
for (const t of list) { const r = (manifest.trees[t.variant]?.radius ?? 0.3) * t.scale; let y = ground.heightAt(t.x, t.z); for (let a = 0; a < 6; a++) y = Math.min(y, ground.heightAt(t.x + Math.cos(a * 1.047) * r, t.z + Math.sin(a * 1.047) * r)); t.y = y - 0.04; }
ui.progress(0.4, 'Growing the forest: every tree drawn from sixteen sides for the far slopes…');
await new Promise(r => setTimeout(r, 30));
const forest = createForest(renderer, manifest, packs, list);
if (!q.has('notrees')) scene.add(...forest.meshes);
window.__forest = forest;
const explore = createExplore(camera, renderer.domElement, { heightAt: ground.heightAt, trunks: list.map(t => ({ x: t.x, z: t.z, r: (manifest.trees[t.variant]?.radius ?? 0.3) * t.scale })) });
explore.lookFrom(camera.position.clone(), camTarget);
if (q.get('mode') === 'walk') explore.setMode('walk');
window.__explore = explore;
const burn = createBurn(renderer, { manifest, packs, ground, forest, U, scene });
ground.setCanopy(burn.canopy.cover);
window.__burn = burn;
const grids = q.has('nogrids') ? null : createFireGrids(renderer, { burn, forest, ground, manifest, scene });
const plume = createPlume(scene, { burn, forest, manifest, clock: FIRE.clock });
window.__grids = grids;
const embers = q.has('noembers') ? null : createEmberField(renderer, { ground, grids, scene });
window.__embersField = embers;
const bolts = createBolts(scene, { ground, forest, manifest });
window.__bolts = bolts;
// the old snag on the knoll (the lightning's mark)
const snagIndex = list.findIndex(t => t.kind === 1 && Math.hypot(t.x - manifest.plan.SNAG.x, t.z - manifest.plan.SNAG.z) < 1);
function strikeAndBurn(seed = 3) {
  const S = manifest.plan.SNAG;
  bolts.strike([S.x, S.z], seed, (hit, bolt) => {
    // the tree struck (if any) goes up; the fire starts at its foot
    const c = hit.conductor >= 0 ? bolt.conductors[hit.conductor] : null;
    if (c) forest.setFire(c.tree, FIRE.clock.value, 1, 30);
    burn.start(camera); burn.ignite(hit.x, hit.z); state.burned = true; director.setFocus(hit.x, hit.z);
    const P = [], b = bolt; for (let i = 0; i < b.main.length; i++) if (b.main[i]) P.push(b.points[i * 3], b.points[i * 3 + 1], b.points[i * 3 + 2]);
    audio.thunder(Float32Array.from(P), camera.position.toArray(), [hit.x, hit.y + 100, hit.z]);
  }, FIRE.clock.value * 1000, c => c && (c.tree === snagIndex || (list[c.tree].kind === 1 && Math.hypot(c.x - manifest.plan.SNAG.x, c.z - manifest.plan.SNAG.z) < 90)));
}
// the air tanker called: a line across the wind just ahead of the fire's head, its near edge on the flames
function callTanker(approach = 1000, ahead = 7) {
  const h = burn.head(); if (!h || tanker.active) return false;
  const a = state.toward * Math.PI / 180, w = [Math.cos(a), Math.sin(a)], n = [-w[1], w[0]], c = [h[0] + w[0] * ahead, h[1] + w[1] * ahead];
  return tanker.call({ A: [c[0] - n[0] * 180, c[1] - n[1] * 180], B: [c[0] + n[0] * 180, c[1] + n[1] * 180], approach, from: [camera.position.x, camera.position.z] });
}
ui.progress(0.55, 'Ferns, grass, rocks and fallen logs…');
const cover = await createCover(renderer, manifest, packs, ground, U, () => {}, list.map(t => ({ x: t.x, z: t.z, r: (manifest.trees[t.variant]?.radius ?? 0.3) * t.scale, sp: manifest.trees[t.variant]?.species, h: (manifest.trees[t.variant]?.height ?? 20) * t.scale })));
window.__cover = cover;
if (!q.has('nocover')) scene.add(...cover.meshes);
const creek = createCreek(renderer, ground, manifest.plan, U, env);
scene.add(creek.mesh);
window.__creek = creek;
ui.progress(0.7, 'Filling the creek…');
await creek.settle(+(q.get('settle') ?? 90), f => ui.progress(0.7 + 0.15 * f, `Filling the creek… ${Math.round(f * 100)} %`));
const after = createAfter(renderer, { manifest, ground, forest, burn, scene, cover, U });
window.__after = after; window.__FIRE = FIRE; window.__state = state;
const birds = createBirds(renderer, { heightAt: ground.heightAt, centre: [-50, 30] });
scene.add(birds.mesh);
ui.progress(0.88, 'Loading the air tanker…');
const tanker = createTanker(renderer, { scene, ground, forest, manifest, burn, U });
window.__tanker = tanker; window.__callTanker = (...a) => callTanker(...a); window.__cam = camera;
const audio = createAudio();
const collapse = await createCollapse(scene, { ground, forest, manifest, clock: FIRE.clock, audio, embers });
const whirls = createWhirls({ burn, embers, ground, clock: FIRE.clock });
const deer = createDeer(scene, { heightAt: ground.heightAt, home: [-48, 26], clear: (x, z, r) => cover.clear(x, z, r) });
window.__collapse = collapse; window.__whirls = whirls; window.__deer = deer;
// the middle of what is flaming now (the creeping fire's shot follows it)
// the front of the fire now: the middle of the cells that caught most recently, and the way it is going
function fireFront() {
  const NXg = ground.dims[0], cells = [...burn.burningCells().entries()]; if (!cells.length) return null;
  cells.sort((a, b) => b[1].t0 - a[1].t0); const k = Math.max(1, Math.ceil(cells.length * 0.25)); let x = 0, z = 0, ox = 0, oz = 0;
  for (let j = 0; j < k; j++) { const c = cells[j][0]; x += ground.origin[0] + (c % NXg) + 0.5; z += ground.origin[1] + Math.floor(c / NXg) + 0.5; }
  for (const [c] of cells) { ox += ground.origin[0] + (c % NXg) + 0.5; oz += ground.origin[1] + Math.floor(c / NXg) + 0.5; }
  x /= k; z /= k; ox /= cells.length; oz /= cells.length; const dl = Math.hypot(x - ox, z - oz) || 1;
  return { at: [x, z], dir: [(x - ox) / dl, (z - oz) / dl] };
}
function fireCentre() { let n = 0, x = 0, z = 0; const NXg = ground.dims[0]; for (const c of burn.burningCells().keys()) { x += ground.origin[0] + (c % NXg) + 0.5; z += ground.origin[1] + Math.floor(c / NXg) + 0.5; n++; } return n ? [x / n, z / n] : null; }
const director = createDirector({ camera, heightAt: ground.heightAt, plan: manifest.plan, act: (a, j) => act(a, j), tanker, fireAt: fireCentre, frontAt: fireFront, trunks: list.map(t => ({ x: t.x, z: t.z, r: (manifest.trees[t.variant]?.radius ?? 0.3) * t.scale })) });
window.__director = director; window.__act = (a, j) => act(a, j);
window.__burnedHa = () => { let n = 0; for (let c = 0; c < ground.fireData.length / 4; c++) if (ground.fireData[c * 4] < 1e8) n++; return n / 1e4; };

// ---- the picture
const post = new THREE.RenderPipeline(renderer);
const scenePass = pass(scene, camera);
scenePass.setMRT(mrt({ output, emissive }));
let col = scenePass.getTextureNode('output');
const depth = scenePass.getTextureNode('depth');
// sun shafts through the canopy and the haze: ray marched against the sun's shadow map at half resolution, blurred, added
// in the sun's colour (none once it has set)
const shafts = uniform(new THREE.Color()), shaftsScale = uniform(1);
if (!q.has('norays')) {
  const gr = godrays(depth, camera, sun); gr.density.value = 0.45; gr.maxDensity.value = 0.38; gr.distanceAttenuation.value = 3;
  const blur = bilateralBlur(gr.getTextureNode());
  col = depthAwareBlend(col, blur.getTextureNode(), depth, camera, { blendColor: shafts.mul(shaftsScale), edgeRadius: 2, edgeStrength: 2 });
}
light = setLight(U.tod.value);
env.update();
const bp = (q.get('bloom') ?? '0.25,0.3,0.95').split(',').map(Number);
post.outputNode = q.has('nobloom') ? col : col.add(bloom(col, bp[0], bp[1], bp[2]));
// antialiased (SMAA, on the linear picture before its tone mapping): no stair-stepped edges on the needles, the thin wood, the
// fire's speckle or the falling retardant
if (!q.has('noaa')) post.outputNode = smaa(post.outputNode);
if (q.has('atlas')) { const { texture, screenUV, vec2 } = await import('three/tsl'); post.outputNode = texture(q.get('atlas') === 'n' ? forest.imp.normal : forest.imp.albedo, vec2(screenUV.x, screenUV.y.oneMinus())); }

// ---- the phases
function setWind(speed, towardDeg) { state.wind = speed; state.toward = towardDeg; forest.windDir = towardDeg * Math.PI / 180; burn.setWind(speed, towardDeg * Math.PI / 180); grids?.setWind([Math.cos(towardDeg * Math.PI / 180) * speed, 0, Math.sin(towardDeg * Math.PI / 180) * speed]); }
function view(c, l) { camera.position.set(c[0], ground.heightAt(c[0], c[2]) + c[1], c[2]); camTarget.set(l[0], ground.heightAt(l[0], l[2]) + l[1], l[2]); explore.lookFrom(camera.position.clone(), camTarget); }
const S0 = manifest.plan.SNAG;
const TITLES = {
  forest: ['The forest', 'Drag to look round, scroll to move in. Walk to go in among the trees (W A S D, mouse; F to fly).'],
  burn: ['The burn', 'Lightning, or light a fire yourself: click the ground. Change the wind and the drought; dig a firebreak by dragging.'],
  after: ['After the burn', 'Move the years on: fireweed, shrubs and seedlings, the snags falling, the forest coming back.'],
};
function resetFire() { burn.reset(); burn.extraFlames.length = 0; grids?.reset(); plume.reset(); collapse.reset(); whirls.reset(); deer.reset(); tanker.reset(); after.show(false); FIRE.years.value = 0; state.burned = false; }
// the light set at once (not drifted to)
function setTod(t) { state.tod = state.todTarget = t; light = setLight(t); env.update(); }
async function enterForest() { resetFire(); setTod(0.05); setWind(4, 300); view([-34, 1.8, 66], [-60, 7, 28]); }
async function enterBurn() {
  if (q.has('keepcam')) { resetFire(); state.todTarget = 1; state.tod = Math.max(state.tod, 0.9); setWind(12, 268); burn.setDrought(state.drought); burn.pace = state.pace; burn.start(camera); return; } resetFire(); state.todTarget = 1; state.tod = Math.max(state.tod, 0.9); setWind(12, 268); burn.setDrought(state.drought); burn.pace = state.pace; burn.start(camera); view([-40, 12, 50], [S0.x, 26, S0.z]); }
let afterHome = [S0.x, S0.z - 30];
async function enterAfter() {
  let inside = [S0.x - 10, S0.z + 10], ahead = [S0.x, S0.z - 60];
  if (!state.burned) { setWind(10, 268); burn.setDrought(1); const r = burn.burnOut(S0.x, S0.z, 6); inside = r.inside; ahead = r.ahead; state.burned = true; }
  burn.stop?.(); tanker.dry(); setTod(2); explore.setMode('orbit');
  ui.status('The years after: growing them (a minute or so of the model)…');
  const r = await after.prepare();
  if (r && !after.regrow) { const reg = createForest(renderer, manifest, packs, after.regrowList, { imp: forest.imp }); scene.add(...reg.meshes); after.attachRegrow(reg); after.regrow = reg; }
  if (q.has('years')) { state.years = +q.get('years'); ui.setYears(state.years); }
  after.setYear(state.years, camera); after.show(true);
  // looking across the middle of where the crowns burned, from downslope and to the side
  // standing in the burn, looking up the way the crown fire ran
  afterHome = [(inside[0] + ahead[0]) / 2, (inside[1] + ahead[1]) / 2]; deer.reset(afterHome);
  if (!q.has('keepcam')) view([inside[0] - 6, 2.2, inside[1] + 8], [ahead[0], 8, ahead[1]]);
}
async function start(p) {
  audio.start(); ui.hideStart(); director.stop(); ui.touring(false);
  state.phase = p === 'tour' ? 'forest' : p;
  if (p === 'tour') { ui.touring(true); await enterForest(); ui.phase('forest', ...TITLES.forest); director.start(cap => ui.caption(cap?.[0], cap?.[1]), () => { ui.touring(false); ui.phase('after', ...TITLES.after); state.phase = 'after'; }); return; }
  if (p === 'forest') await enterForest(); else if (p === 'burn') await enterBurn(); else await enterAfter();
  ui.phase(state.phase, ...TITLES[state.phase]); ui.hint(TITLES[state.phase][1]);
}
function home() { director.stop(); ui.touring(false); ui.showStart(); }
// what the tour does as it goes
async function act(a, jumpBy) {
  if (a === 'forest') return;
  if (a === 'night') { setTod(Math.max(state.tod, 0.55)); state.todTarget = 1; state.todRate = 0.1; setWind(8, 268); return; }
  if (a === 'strike') { state.phase = 'burn'; setTod(1); burn.setDrought(0.95); burn.pace = 26; burn.start(camera); strikeAndBurn(3); return; }
  if (a === 'creep') { burn.pace = 3; return; }
  if (a === 'torch') {
    burn.pace = 36;
    // a tree by the front, near where the fire started, goes up: the surface fire has reached its ladder fuels. Of those, the
    // one that can be seen whole from forty metres off (fewest crowns in the way, from one of eight sides), and from that side
    const F = director.focus, cells = [...burn.burningCells().keys()], NXg = ground.dims[0];
    const H = t => (manifest.trees[t.variant]?.height ?? 20) * t.scale;
    let best = -1, bd = 1e9, bestDir = [-0.85, 0.53];
    list.forEach((t, i) => {
      if (t.kind !== 0 || forest.fireOf(i)[0] < 1e8 || H(t) < 14) return;
      const dF = Math.hypot(t.x - F.x, t.z - F.z + 10); if (dF > 45) return;
      let near = 1e9; for (let k = 0; k < cells.length; k += 3) { const c = cells[k], x = ground.origin[0] + (c % NXg) + 0.5, z = ground.origin[1] + Math.floor(c / NXg) + 0.5; near = Math.min(near, Math.hypot(x - t.x, z - t.z)); }
      if (near > 14) return;
      const others = list.filter(o => o !== t && Math.abs(o.x - t.x) < 45 && Math.abs(o.z - t.z) < 45);
      for (let a = 0; a < 8; a++) {
        const dir = [Math.cos(a * Math.PI / 4), Math.sin(a * Math.PI / 4)], cx = t.x + dir[0] * 40, cz = t.z + dir[1] * 40;
        // (crowns near the line of sight between the camera and the tree's middle)
        let block = 0;
        for (const o of others) { const dx = t.x - cx, dz = t.z - cz, u = ((o.x - cx) * dx + (o.z - cz) * dz) / (dx * dx + dz * dz); if (u < 0 || u > 0.9) continue; const off = Math.hypot(o.x - cx - dx * u, o.z - cz - dz * u), R = H(o) * 0.16 + 0.6; if (off < R && H(o) > H(t) * 0.4 * u) block += 1 - off / R; }
        const score = dF * 0.3 + block * 10;
        if (score < bd) { bd = score; best = i; bestDir = dir; }
      }
    });
    if (best >= 0) { forest.setFire(best, FIRE.clock.value - 0.5, 1, 30); director.setTorch(list[best].x, list[best].z, bestDir, H(list[best])); }
    return;
  }
  if (a === 'run') {
    // the crown run: the fire run on out of sight so that a big front is running up the slope through the crowns when the
    // shot opens; the shot framed on where its head is then
    burn.pace = 45; setWind(13, 268); burn.jump(jumpBy ?? 800, 45);
    const fr = fireFront(); if (fr) director.setRun(fr.at[0], fr.at[1]);
    // (its smoke column risen already: the grids stepped a while where the fire is now, the column's puffs let rise)
    director.update(0); grids?.warm(90, camera, FIRE.clock.value);
    for (let k = 0; k < 60; k++) plume.step(0.25, [U.wind.value.x * 1.4, U.wind.value.z * 1.4], camera);
    return;
  }
  if (a === 'tanker') { burn.pace = 4; setTod(Math.max(state.tod, 1.75)); state.todTarget = 1.97; state.todRate = 0.08; callTanker(220, 40); return; }
  if (a === 'dawn') {
    state.phase = 'after'; state.burned = true; await tanker.settle(22); tanker.flush(); tanker.finish();
    const scar = burn.finishNow(6); tanker.dry(); grids?.reset(); whirls.reset(); collapse.reset(); burn.extraFlames.length = 0;
    // the morning after: the scar framed, thin smoke off it, the deer and the birds to come back to it
    director.setScar(scar);
    // (where the red line came down, for the shot to look at)
    { const st = tanker.debugStain(); director.setStain(st.cells > 20 ? st : null); }
    if (scar) { afterHome = scar.centre; deer.reset(scar.severe); }
    plume.smoulder(scar, (x, z) => { const i = Math.floor(x - ground.origin[0]), k = Math.floor(z - ground.origin[1]), c = k * ground.dims[0] + i; return c >= 0 && c < ground.fireData.length / 4 && ground.fireData[c * 4] < 1e8 ? ground.heightAt(x, z) : null; });
    await enterAfterQuiet(); return;
  }
  if (a === 'years') { state.playing = false; return; }
}
async function enterAfterQuiet() { setTod(2); const r = await after.prepare(); if (r && !after.regrow) { const reg = createForest(renderer, manifest, packs, after.regrowList, { imp: forest.imp }); scene.add(...reg.meshes); after.attachRegrow(reg); after.regrow = reg; } after.setYear(0, camera); after.show(true); }
// the ground under the pointer (marching the height field along the ray)
const ray = new THREE.Raycaster();
function pickGround(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  for (let t = 0.5; t < 1500; t += Math.max(0.25, t * 0.01)) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y < ground.heightAt(x, z)) return [x, z]; }
  return null;
}
let digging = null;
renderer.domElement.addEventListener('pointerdown', ev => {
  if (state.phase !== 'burn' || !mode) return;
  const g = pickGround(ev); if (!g) return;
  if (mode === 'ignite') { burn.start(camera); burn.ignite(g[0], g[1]); state.burned = true; }
  if (mode === 'dig') { digging = [g]; explore.orbit.enabled = false; }
});
renderer.domElement.addEventListener('pointermove', ev => { if (!digging) return; const g = pickGround(ev); if (g && Math.hypot(g[0] - digging.at(-1)[0], g[1] - digging.at(-1)[1]) > 1.5) digging.push(g); });
addEventListener('pointerup', () => { if (!digging) return; if (digging.length > 1) { burn.firebreak(digging, 4); drawBreak(digging); } digging = null; explore.orbit.enabled = explore.mode !== 'walk'; });
// a dug break: a strip of bare soil on the ground
const breakMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b2c20, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 });
function drawBreak(pts) {
  const P = [], I = [];
  pts.forEach((p, i) => { const q2 = pts[Math.min(i + 1, pts.length - 1)], q0 = pts[Math.max(i - 1, 0)], dx = q2[0] - q0[0], dz = q2[1] - q0[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * 2, nz = dx / l * 2;
    for (const s of [-1, 1]) { const x = p[0] + nx * s, z = p[1] + nz * s; P.push(x, ground.heightAt(x, z) + 0.06, z); } if (i) { const b = i * 2; I.push(b - 2, b, b - 1, b - 1, b, b + 1); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  const m = new THREE.Mesh(g, breakMat); m.receiveShadow = true; scene.add(m);
}

let last = performance.now(), frames = 0, acc = 0;
const TMPC = new THREE.Color();
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  explore.update(dt);
  director.update(dt);
  { const above = camera.position.y - ground.heightAt(camera.position.x, camera.position.z), k = Math.max(0, Math.min(1, 1 - (above - 12) / 40)); shaftsScale.value = k; }   // (shafts are seen from in among the trees; from above they only wash the view)
  // the light drifts toward where it is asked to be (the slider, or the tour's moonrise)
  if (Math.abs(state.tod - state.todTarget) > 1e-4) { state.tod += Math.sign(state.todTarget - state.tod) * Math.min(Math.abs(state.todTarget - state.tod), dt * (state.todRate ?? 0.08)); light = setLight(state.tod); if (window.__demo.frame % 20 === 0) env.update(); }
  // the years passing (in the tour, the years its shot asks for, eased toward)
  { const want = director.yearsWanted; if (want != null && state.phase === 'after' && Math.abs(state.years - want) > 0.02) { state.years += (want - state.years) * Math.min(1, dt * 3); after.setYear(state.years, camera); ui.setYears(state.years); } }
  if (state.phase === 'after') after.update(camera);
  if (state.phase === 'after' && state.playing) { state.years = Math.min(60, state.years + dt * (state.years < 3 ? 0.6 : 1.6)); after.setYear(state.years, camera); ui.setYears(state.years); if (state.years >= 60) state.playing = false; }
  // lightning: the sky and the valley flash with each stroke
  const flash = bolts.update(FIRE.clock.value * 1000);
  sky.U.flash.value = flash * 0.9; hemi.intensity = light.hemiI * 1.7 * +(q.get('hemi') ?? 1) + flash * 6;
  placeShadows();
  forest.update(camera);
  after.regrow?.update(camera);
  cover.update(camera);
  creek.step(1 / 60);
  if (burn.active && burn.burningCount > 0) state.burned = true;
  if (burn.active) { whirls.step(1 / 60); collapse.step(1 / 60, FIRE.clock.value); }
  if (burn.active) { FIRE.clock.value += 1 / 60; burn.step(1 / 60); if (grids) { grids.step(1 / 60, camera, FIRE.clock.value); burn.setHeroBox(grids.box.min, grids.box.size); }
    if (embers) { burn.throwEmbers(embers); embers.step(1 / 60, l => burn.spot(l.x, l.z)); } }
  // the swallows: over the clearing at evening, gone to roost by night, put up by the fire, back over the burn as the years pass
  {
    const night = state.tod <= 1.5 ? Math.min(1, Math.max(0, (state.tod - 0.5) / 0.35)) : 0;
    const share = state.phase === 'after' ? Math.min(1, 0.1 + state.years / 5) : state.phase === 'start' ? 0 : (1 - night) * (state.tod > 1.5 ? 0.3 : 1);
    birds.step(dt, { share, fire: burn.active && burn.burningCount > 0 ? burn.head() : null, wind: [U.wind.value.x, U.wind.value.z], at: state.phase === 'after' ? afterHome : null });
  }
  // the deer: about in the forest and through the burn (until the fire puts them to flight), back after a few years
  deer.step(Math.min(dt, 0.05), { eye: camera.position, fire: burn.active && burn.burningCount > 0 ? (burn.head() ?? null) : null, present: state.phase === 'forest' || state.phase === 'burn' || (state.phase === 'after' && state.years >= 3) });
  // the smoke column over the fire
  if (embers) embers.mesh.visible = burn.active;   // (embers are stepped only while the fire burns: after it they would hang still)
  if (state.phase === 'after' && state.years > 0.3 && plume.count) plume.reset();
  if (burn.active || state.phase === 'burn' || (state.phase === 'after' && state.years <= 0.3)) { plume.U.ambient.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.3).add(TMPC.copy(sun.color).multiplyScalar(sun.intensity * 0.05)); plume.step(Math.min(dt, 0.05), [U.wind.value.x * 1.4, U.wind.value.z * 1.4], camera); }
  // (the fire grids' smoke lit by the sky as it is: dark at night, grey-blue at first light, not black against the dawn)
  if (grids && window.__demo.frame % 10 === 0) for (const v of [grids.fineVol, grids.coarseVol]) { const L = v.U.smokeLight.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.25).add(TMPC.copy(sun.color).multiplyScalar(light.sunDir.y > 0 ? sun.intensity * 0.02 : 0)); L.setRGB(Math.max(L.r, 0.02), Math.max(L.g, 0.025), Math.max(L.b, 0.035)); }
  if (tanker.active) {
    // the curtain lit by the sky and the key light, and from below by the fire
    tanker.U.light.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.3).add(TMPC.copy(sun.color).multiplyScalar(sun.intensity * 0.06));
    tanker.U.glow.value.setRGB(1, 0.35, 0.08).multiplyScalar(Math.min(1, burn.burningCount / 2500) * 0.5);
    tanker.update(Math.min(dt, 0.05), camera);
  }
  if (state.phase === 'burn' && window.__demo.frame % 15 === 0) { const ready = burn.burningCount > 30 && !tanker.active; if (ready !== state.tankerReady) { state.tankerReady = ready; ui.tankerReady(ready); } }
  post.render();
  // the sound: levels from the scene round the camera
  if (audio.started && window.__demo.frame % 2 === 0) {
    let fire = 0, near = 0;
    for (const [c] of burn.burningCells()) { const i = c % ground.dims[0], k = (c - i) / ground.dims[0], x = ground.origin[0] + i + 0.5, z = ground.origin[1] + k + 0.5, d2 = (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2; const w = burn.spread.intensity[c] / 3000 / (1 + d2 / 900); fire += w; if (d2 < 900) near += 0.05; }
    const cx = Math.max(-150, Math.min(150, camera.position.x)), cd = Math.hypot(camera.position.x - cx, camera.position.z - creekZ(manifest.plan.SLOPE, cx), camera.position.y - ground.heightAt(cx, creekZ(manifest.plan.SLOPE, cx)));
    audio.update(camera, { wind: state.wind, creekDist: cd, fire: Math.min(1.5, fire * 0.08), fireNear: Math.min(1, near), night: Math.min(1, Math.max(0, (state.tod - 0.3) / 0.6)), dt: dt * 2, plane: tanker.sound, birdAt: () => [camera.position.x + (Math.random() - 0.5) * 60, camera.position.y + 8 + Math.random() * 12, camera.position.z + (Math.random() - 0.5) * 60] });
  }
  // the status line
  if (window.__demo.frame % 30 === 0 && state.phase !== 'start') {
    if (state.phase === 'burn') { let ha = 0; for (let c = 0; c < ground.fireData.length / 4; c++) if (ground.fireData[c * 4] < 1e8) ha++; ui.status(`Burned ${(ha / 1e4).toFixed(2)} ha · ${burn.burningCount} m² flaming · ${burn.spots} spot fires · fire time ${Math.floor(burn.fireTime / 60)} min`); }
    else if (state.phase === 'after') ui.status(state.years < 0.05 ? 'The morning after.' : `${state.years.toFixed(state.years < 10 ? 1 : 0)} years after the fire`);
    else ui.status(state.tod < 0.3 ? 'Golden hour' : state.tod < 0.7 ? 'Dusk' : 'Night');
  }
  frames++; acc += dt; window.__demo.frame++;
  if (acc > 1) { window.__demo.fps = Math.round(frames / acc); frames = 0; acc = 0; window.__demo.impostors = forest.counts.get('impostors'); }
  // GPU time per frame (render and compute passes), with ?gpu: the measure that other work on the machine disturbs least
  if (q.has('gpu') && window.__demo.frame % 10 === 0) Promise.all([renderer.resolveTimestampsAsync('render'), renderer.resolveTimestampsAsync('compute')]).then(([r, c]) => { const g = window.__demo; g.gpuRender = +(renderer.info.render.timestamp ?? 0).toFixed(2); g.gpuCompute = +(renderer.info.compute.timestamp ?? 0).toFixed(2); });
  if (window.__demo.frame > 5) window.__demo.ready = true;
  window.__demo.clock = FIRE.clock.value; window.__demo.burning = burn.burningCount; window.__demo.fireTime = Math.round(burn.fireTime);
});
await tanker.warm(camera);
ui.progress(1, 'Ready');
ui.ready();
if (q.has('phase')) start(q.get('phase'));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
