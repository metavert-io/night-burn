// The trees: every grown variant (Daedala's conifer op, baked) drawn as two instanced meshes, its bark and its needle cards,
// one instance per tree standing in the forest. The wind moves them in layers (the trunk bends, limbs bob and twist, needles
// flutter); fire moves through them as a state each tree carries (when it caught, how much of its crown goes up, how high
// the scorch reaches): needles brown ahead of the flame, flare and are eaten away from their tips, twigs burn through, limbs
// and trunk char black with cracks that glow while they are hot.
import * as THREE from 'three/webgpu';
import { int, uniformArray, varying, Fn, attribute, positionGeometry, positionLocal, normalLocal, normalWorld, transformNormalToView, cameraViewMatrix, atan, asin, uv, vec2, vec3, vec4, float, mix, smoothstep, step, clamp, max, min, abs, sin, cos, fract, floor, dot, normalize, texture, uniform, hash, length, pow, exp, log2, fwidth, mx_noise_float, mx_worley_noise_float, normalMap, Discard, If, select, instanceIndex, time, cameraPosition, positionWorld, sign } from 'three/tsl';
import { needleAtlas } from './needles.js';
import { loadedSet } from './textures.js';
import { treeWind } from 'daedala/nodes/trees';
import { charShade } from 'daedala/nodes/char';
import { bakeImpostors, impostorNodes, handoff, ditherKeep } from 'daedala/nodes/impostor';

// retardant's colour (iron oxide in it, so the line shows from the air)
const RET = vec3(0.5, 0.085, 0.075);
// bark per species; needle tint (linear) per species
const BARK = { douglas: 'douglas', ponderosa: 'ponderosa', subalpine: 'greybark', lodgepole: 'greybark', snag: 'snagwood', sapling: 'douglas' };
// (dark: conifer needles are a deep green, Douglas fir's a little yellow, subalpine fir's blue-green, the pines' lighter)
const TINT = { douglas: [0.036, 0.074, 0.036], ponderosa: [0.075, 0.1, 0.036], subalpine: [0.028, 0.066, 0.055], lodgepole: [0.06, 0.088, 0.036], snag: [0, 0, 0], sapling: [0.04, 0.085, 0.042] };
const BARK_TILE = { douglas: [0.55, 1.2], ponderosa: [0.7, 1.4], greybark: [0.45, 1.0], snagwood: [0.5, 1.4] };

// the shared state every tree material reads
const DEBUG = new URLSearchParams(location.search).get('debug');
// the scene's samples a pixel (alpha to coverage for the needles when more than one)
export const A2C = false;   // (alpha to coverage needs a multisampled pass; the page antialiases after instead: SMAA)
export const FIRE = { clock: uniform(0), wind: uniform(new THREE.Vector3(1, 0, 0.3)), gust: uniform(0.35), years: uniform(0) };

// expand needle points (base P, axis, N, size) into quads with uv, the card's normal bent to the crown's, its atlas cell and
// depth in the crown (packed: cell + depth / 2), its height and a seed
function cardGeometry(pack, width, H) {
  const n = pack.size.length, pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), uvs = new Float32Array(n * 8), cell = new Float32Array(n * 4), h = new Float32Array(n * 4), seed = new Float32Array(n * 4), idx = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const P = pack.P.subarray(i * 3, i * 3 + 3), A = pack.axis.subarray(i * 3, i * 3 + 3), N = pack.N.subarray(i * 3, i * 3 + 3), L = pack.size[i], W = L * width;
    const sx = A[1] * N[2] - A[2] * N[1], sy = A[2] * N[0] - A[0] * N[2], sz = A[0] * N[1] - A[1] * N[0], sl = Math.hypot(sx, sy, sz) || 1;
    const S = [sx / sl * W / 2, sy / sl * W / 2, sz / sl * W / 2];
    const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
    // the crown's shading: each card's normal bent toward the crown's own normal there (out from the trunk, turning up toward
    // the top; from the bake), so the crown shades as one mass, not as flat cards
    let out;
    if (pack.Nc) out = pack.Nc.subarray(i * 3, i * 3 + 3);
    else { const ox = P[0], oy = (P[1] - H * 0.55) * 0.35, oz = P[2], ol = Math.hypot(ox, oy, oz) || 1; out = [ox / ol, oy / ol + 0.3, oz / ol]; }
    const up = N[1] < 0 ? -1 : 1;
    const B = [N[0] * up * 0.15 + out[0] * 0.85, N[1] * up * 0.15 + out[1] * 0.85, N[2] * up * 0.15 + out[2] * 0.85], bl = Math.hypot(...B) || 1;
    corners.forEach(([u, v], k) => {
      const j = i * 4 + k;
      for (let c = 0; c < 3; c++) { pos[j * 3 + c] = P[c] + S[c] * u + A[c] * L * v; nor[j * 3 + c] = B[c] / bl; }
      uvs[j * 2] = (u + 1) / 2; uvs[j * 2 + 1] = v; cell[j] = pack.variant[i] + (pack.depth ? pack.depth[i] * 0.5 : 0.15); h[j] = pack.h[i]; seed[j] = (i * 0.6180339) % 1;
    });
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const card = new Float32Array(n * 12); for (let j = 0; j < n * 4; j++) { card[j * 3] = cell[j]; card[j * 3 + 1] = h[j]; card[j * 3 + 2] = seed[j]; }
  g.setAttribute('card', new THREE.BufferAttribute(card, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
  return g;
}
function woodGeometry(pack, tile) {
  // packed to keep under WebGPU's eight vertex buffers: uv (bark texture coordinates: round the tube in whole repeats of the
  // bark's width, along it in metres), wa (radius, height, limb id, dead)
  const n = pack.pscale.length, uvs = new Float32Array(n * 2), wa = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const r = pack.pscale[i], reps = Math.max(1, Math.floor(Math.max(r * 6.2832, 0.04) / tile[0]));
    uvs[i * 2] = pack.curvev[i] * reps; uvs[i * 2 + 1] = pack.arc[i] / tile[1];
    wa.set([r, pack.height[i], pack.branch[i], pack.dead[i]], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pack.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(pack.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setAttribute('wa', new THREE.BufferAttribute(wa, 4));
  g.setIndex(new THREE.BufferAttribute(pack.index, 1)); g.computeBoundingSphere();
  return g;
}


// LOD: full trees near, the same skeleton with fewer and larger sprays in the middle distance, and beyond `mid` Daedala's
// octahedral impostors (each variant's middle level baked at load from its own bark and needle materials, 8 x 8 views over
// the upper hemisphere in tall frames), handed over pixel by pixel across `band` metres (a dither: each pixel drawn once)
export const LOD = { full: 34, mid: 95, band: 12 };
{ const qs = new URLSearchParams(location.search); if (qs.has('lodmid')) LOD.mid = +qs.get('lodmid'); if (qs.has('lodfull')) LOD.full = +qs.get('lodfull'); if (qs.has('lodband')) LOD.band = +qs.get('lodband'); }
const IMP = { frames: 8, size: 48, height: 192, columns: 11 };

// list: [{ variant, x, y, z, rot, scale, kind }] -> { meshes, update(camera), setFire(i, ignite, crown, scorch), fireOf(i) }
export function createForest(renderer, manifest, packs, list, { imp: shared = null } = {}) {
  const atlases = { spray: needleAtlas('spray'), tuft: needleAtlas('tuft'), sprayClump: needleAtlas('spray', { clump: true }), tuftClump: needleAtlas('tuft', { clump: true }) };
  const names = [...new Set(list.map(p => p.variant))].sort();
  const N = list.length, fire = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) fire.set([1e9, 0, 0, 0], i * 4);
  const byVariant = new Map(names.map(n => [n, []])); list.forEach((p, i) => byVariant.get(p.variant).push(i));
  const meshes = [], V = {};
  const mk = (geo, mat, cap, name, shadow) => {
    const iFire = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), iInfo = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    geo.setAttribute('iFire', iFire); geo.setAttribute('iInfo', iInfo);
    const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false;
    m.castShadow = shadow; m.receiveShadow = true; m.name = name; meshes.push(m);
    return { mesh: m, iFire, iInfo };
  };
  for (const name of names) {
    const info = manifest.trees[name], sp = info.species, H = info.height, cap = byVariant.get(name).length;
    const v = V[name] = { info, H, levels: [] };
    const full = [mk(woodGeometry(packs[`tree_${name}_wood`], BARK_TILE[BARK[sp] ?? 'douglas']), barkMaterial(sp, H), cap, `${name}_wood`, true)];
    if (packs[`tree_${name}_needles`]) full.push(mk(cardGeometry(packs[`tree_${name}_needles`], info.style === 'tuft' ? 0.62 : 0.55, H), needleMaterial(sp, H, atlases[info.style]), cap, `${name}_needles`, true));
    const mid = [mk(woodGeometry(packs[`tree_${name}_wood_mid`], BARK_TILE[BARK[sp] ?? 'douglas']), barkMaterial(sp, H), cap, `${name}_wood_mid`, true)];
    if (packs[`tree_${name}_needles_mid`]) mid.push(mk(cardGeometry(packs[`tree_${name}_needles_mid`], info.style === 'tuft' ? 0.75 : 0.7, H), needleMaterial(sp, H, atlases[`${info.style}Clump`]), cap, `${name}_needles_mid`, true));
    v.levels = [full, mid];
    v.frame = frameOf(packs[`tree_${name}_wood_mid`], packs[`tree_${name}_needles_mid`], H);
  }
  // ---- impostors: bake every variant's middle level from 8 directions at two elevations
  // (a second forest, the regrowth, shares the first one's atlas: names must be the same set, in the same order)
  const allNames = Object.keys(manifest.trees).sort();
  const imp = shared ?? bakeForestImpostors(renderer, allNames, Object.fromEntries(allNames.map(n => [n, V[n] ?? { info: manifest.trees[n], H: manifest.trees[n].height, frame: frameOf(packs[`tree_${n}_wood_mid`], packs[`tree_${n}_needles_mid`], manifest.trees[n].height) }])), packs, atlases);
  const impGeo = new THREE.InstancedBufferGeometry();
  // (a unit quad centred on the origin: Daedala's impostor nodes stand it facing the camera on each tree's sphere)
  impGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  impGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  impGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), iImp = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), iFireImp = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    impGeo.setAttribute('iPos', iPos); impGeo.setAttribute('iImp', iImp); impGeo.setAttribute('iFire', iFireImp); impGeo.instanceCount = 0;
  impGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const impostors = new THREE.Mesh(impGeo, impostorMaterial(imp)); impostors.frustumCulled = false; impostors.receiveShadow = true; impostors.castShadow = true; impostors.name = 'impostors';
  meshes.push(impostors);
  const cellOf = Object.fromEntries(allNames.map((n, k) => [n, k]));

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const frustum = new THREE.Frustum(), PV = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const counts = new Map();
  let lastPos = new THREE.Vector3(1e9, 0, 0), lastQuat = new THREE.Quaternion(), dirty = true;
  function update(camera, force = false) {
    if (!force && !dirty && camera.position.distanceToSquared(lastPos) < 0.25 && camera.quaternion.angleTo(lastQuat) < 0.02) return;
    lastPos.copy(camera.position); lastQuat.copy(camera.quaternion); dirty = false;
    PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(PV);
    for (const name of names) for (const lv of V[name].levels) for (const part of lv) part.mesh.count = 0;
    let ni = 0;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const FQ = new THREE.Quaternion(), AX = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const p = list[i];
      if (!(p.scale > 0)) continue;
      const v = V[p.variant], h = v.H * p.scale;
      sphere.center.set(p.x, p.y + h * 0.5, p.z); sphere.radius = h * 0.6;
      if (!frustum.intersectsSphere(sphere)) continue;
      const d = Math.hypot(p.x - cx, p.y + h * 0.4 - cy, p.z - cz);
      const f = fire.subarray(i * 4, i * 4 + 4);
      // (0: the mesh alone .. 1: the impostor alone; a falling tree is always its mesh)
      const fade = p.fall > 0.02 ? 0 : handoff(d, { at: LOD.mid, band: LOD.band });
      if (fade < 1) {
        const lv = v.levels[d < LOD.full ? 0 : 1];
        Q.setFromAxisAngle(UP, p.rot);
        // a tree that has fallen (or is falling) turns about its foot toward its fall direction
        if (p.fall > 0) { AX.set(Math.sin(p.fallDir), 0, -Math.cos(p.fallDir)); FQ.setFromAxisAngle(AX, p.fall * (p.fallTo ?? Math.PI * 0.5 * 0.985)); Q.premultiply(FQ); }
        M.compose(P3.set(p.x, p.y, p.z), Q, S3.setScalar(p.scale));
        for (const part of lv) {
          const k = part.mesh.count++;
          part.mesh.setMatrixAt(k, M); part.iFire.array.set(f, k * 4); part.iInfo.array.set([(i * 0.618034) % 1, p.scale, h, fade], k * 4);
        }
      }
      if (fade > 0) {
        iPos.array.set([p.x, p.y, p.z, p.scale], ni * 4); iImp.array.set([cellOf[p.variant], p.rot, fade, (i * 0.618034) % 1], ni * 4); iFireImp.array.set(f, ni * 4); ni++;
      }
    }
    // (the instances in use only, once when they change: see cover.js's commitInstances)
    for (const name of names) for (const lv of V[name].levels) for (const part of lv) if (part.mesh.count) for (const [a, w] of [[part.mesh.instanceMatrix, 16], [part.iFire, 4], [part.iInfo, 4]]) { a.clearUpdateRanges(); a.addUpdateRange(0, part.mesh.count * w); a.needsUpdate = true; }
    impGeo.instanceCount = ni; for (const a of [iPos, iImp, iFireImp]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, ni) * 4); a.needsUpdate = true; }
    counts.set('impostors', ni);
  }
  return {
    meshes, list, update, counts, imp,
    // ignite: fire clock time the fire reached the tree's foot (1e9 never); crown: share of the crown that goes up (0 surface
    // fire only .. 1 torching); scorch: how high (m) the needles are scorched brown
    setFire(i, ignite, crown = 1, scorch = 0) { fire.set([ignite, crown, scorch, fire[i * 4 + 3]], i * 4); dirty = true; },
    // retardant on a tree's crown (0..1)
    setStain(i, v) { fire[i * 4 + 3] = v; dirty = true; },
    fireOf: i => fire.subarray(i * 4, i * 4 + 4),
    shiftFire(dt) { for (let i = 0; i < N; i++) if (fire[i * 4] < 1e8) fire[i * 4] += dt; dirty = true; },
    resetFire() { for (let i = 0; i < N; i++) { fire.set([1e9, 0, 0, 0], i * 4); list[i].fall = 0; } dirty = true; },
    invalidate() { dirty = true; },
  };
}

// a variant's frame for its impostor: its reach from the trunk (half the frame's width) and its height
function frameOf(wood, needles, H) {
  let r = 0, top = 0;
  for (const P of [wood.position, needles?.P].filter(Boolean)) for (let i = 0; i < P.length; i += 3) { r = Math.max(r, Math.hypot(P[i], P[i + 2])); top = Math.max(top, P[i + 1]); }
  r *= 1.04; top *= 1.03;
  return { r, top, H: top };
}

// every variant's middle level baked from its own materials (Daedala's bakeImpostors: albedo, normal, depth, roughness and
// how much light it lets through, the needles' 1 and the bark's 0); slot k is names[k]
function bakeForestImpostors(renderer, names, V, packs, atlases) {
  const one = (geo, H) => { geo.setAttribute('iFire', new THREE.InstancedBufferAttribute(new Float32Array([1e9, 0, 0, 0]), 4)); geo.setAttribute('iInfo', new THREE.InstancedBufferAttribute(new Float32Array([0.5, 1, H, 0]), 4)); return geo; };
  const items = names.map(name => {
    const v = V[name], sp = v.info.species, fr = v.frame, o = new THREE.Group();
    const w = new THREE.InstancedMesh(one(woodGeometry(packs[`tree_${name}_wood_mid`], BARK_TILE[BARK[sp] ?? 'douglas']), v.H), barkMaterial(sp, v.H), 1); w.setMatrixAt(0, new THREE.Matrix4()); o.add(w);
    if (packs[`tree_${name}_needles_mid`]) { const n = new THREE.InstancedMesh(one(cardGeometry(packs[`tree_${name}_needles_mid`], v.info.style === 'tuft' ? 0.75 : 0.7, v.H), v.H), needleMaterial(sp, v.H, atlases[`${v.info.style}Clump`]), 1); n.setMatrixAt(0, new THREE.Matrix4()); o.add(n); }
    const R = Math.hypot(fr.top / 2, fr.r) * 1.01;
    return { object: o, center: [0, fr.top / 2, 0], radius: R, extent: [Math.max(fr.r, R / 4), R] };
  });
  const atlas = bakeImpostors(renderer, items, IMP);
  for (const it of items) it.object.traverse(m => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
  return atlas;
}

function impostorMaterial(imp) {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  const pos = attribute('iPos', 'vec4'), I = attribute('iImp', 'vec4'), fire = attribute('iFire', 'vec4');
  // per variant: its sphere's centre and radius, and the frame's half width (from the bake)
  const S = uniformArray(imp.slots.map(q => new THREE.Vector4(q.center[0], q.center[1], q.center[2], q.radius)), 'vec4'), X = uniformArray(imp.slots.map(q => q.extent[0]), 'float');
  const sl = S.element(int(I.x)), sc = pos.w, c = cos(I.y), s = sin(I.y);
  const center = pos.xyz.add(vec3(sl.x.mul(c).add(sl.z.mul(s)), sl.y, sl.z.mul(c).sub(sl.x.mul(s))).mul(sc));
  const qs = new URLSearchParams(location.search), par = qs.has('imppar') ? +qs.get('imppar') : 6, bl = qs.has('impblend') ? +qs.get('impblend') : 4;
  const N = impostorNodes({ atlas: imp, center, radius: sl.w.mul(sc), extent: vec2(X.element(int(I.x)), sl.w).mul(sc), slot: I.x, turn: I.y, parallax: par, blend: bl });
  m.positionNode = N.position;
  m.normalNode = transformNormalToView(N.normal);
  m.roughnessNode = N.roughness;
  // burnt: the needles gone (their pixels: the bake's translucency marks them), the wood black; burning: glowing
  const burnt = smoothstep(10.0, 30.0, FIRE.clock.sub(fire.x)).mul(fire.y);
  const isNeedle = step(0.5, N.translucency);
  const A = N.albedo;
  m.colorNode = mix(mix(A.mul(I.w.mul(0.3).add(0.85)), RET.mul(A.g.mul(2.0).add(0.5)), fire.w.mul(0.55).mul(exp(FIRE.years.mul(-1.4)))), vec3(0.02), burnt);
  m.maskNode = N.alpha.greaterThan(0.42).and(burnt.lessThan(0.5).or(isNeedle.lessThan(0.5))).and(ditherKeep(varying(I.z, 'vTreeFade'), true));
  const burning = smoothstep(0.0, 1.0, FIRE.clock.sub(fire.x)).mul(smoothstep(40.0, 15.0, FIRE.clock.sub(fire.x)));
  // (a far burning crown: a dull ember glow under its flames; the flames themselves are drawn by the fire)
  m.emissiveNode = vec3(1.0, 0.3, 0.06).mul(burning.mul(0.55)).mul(isNeedle.mul(0.5).add(0.5));
  return m;
}
// when a part at height y (m) of a tree catches, given the tree's state: the crown fire climbs from the base in about 12 s
// (a torching tree goes up all at once), parts above the share that burns never catch
const ignitionAt = (fire, y, H, jitter) => {
  const rel = y.div(H);
  const climb = float(1.5).add(rel.mul(11.0)).add(jitter.mul(2.5));
  // (the top of what burned ragged, not a level line round the trunk)
  return select(rel.greaterThan(fire.y.mul(1.02).add(jitter.sub(0.5).mul(0.08))), float(1e9), fire.x.add(climb));
};

function barkMaterial(species, H, mode = 'shade') {
  const set = loadedSet(BARK[species]), tile = BARK_TILE[BARK[species]];
  // (physical, for its specular control: char is nearly matte, and a low sun on standard rough bark read as brown)
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0 });
  const fire = attribute('iFire', 'vec4'), info = attribute('iInfo', 'vec4');
  const wa = attribute('wa', 'vec4'), r = wa.x, y = wa.y, br = wa.z, dead = wa.w;
  // bark runs round the tube and along it in metres, so plates keep their size on thick and thin wood
  const q = uv();
  const col = texture(set.color, q).rgb, orm = texture(set.orm, q);
  // the burn: when this part caught, how long it has burned; thin wood burns through, thick wood chars
  const seedN = mx_noise_float(positionGeometry.mul(vec3(3.1, 0.7, 3.1))).mul(0.5).add(0.5);
  const tIgn = ignitionAt(fire, y, info.z.div(info.y), seedN).toVar();
  const since = FIRE.clock.sub(tIgn).toVar();
  const c = charShade({ since, radius: r, position: positionGeometry, crackScale: float(26.0).div(max(r.mul(8), 0.6)), scorch: fire.z, y, years: FIRE.years });
  m.positionNode = positionLocal.add(treeWind({ position: positionGeometry, height: y, H: info.z.div(info.y), reach: length(positionGeometry.xz), seed: info.x, branch: br, wind: FIRE.wind, gust: FIRE.gust, time }));
  // dead wood is silver-grey; the snag's whole surface is weathered
  const deadTint = mix(vec3(1), vec3(0.85, 0.82, 0.78), dead.mul(0.6));
  // retardant: a red film on the upper wood where the drop came through the crown (rinsed off in a year or two)
  const ret = fire.w.mul(smoothstep(0.45, 0.8, mx_noise_float(positionGeometry.mul(2.3)).mul(0.5).add(0.5).add(y.div(info.z.div(info.y)).mul(0.35)))).mul(exp(FIRE.years.mul(-1.4)));
  // in the crown the wood is in the needles' shade
  const cb = { douglas: 0.32, ponderosa: 0.5, subalpine: 0.05, lodgepole: 0.6, sapling: 0.02 }[species] ?? 2;
  const shade = mix(float(1), float(0.4), smoothstep(float(cb * H), float(cb * H + 3), y).mul(float(1).sub(c.char)));
  // soot above the char where the fire reached this tree: the bark smoked dark for a couple of metres over what burned,
  // fading up the trunk in streaks (no bright bark straight above a black band)
  const Ht = info.z.div(info.y), relY = y.div(Ht), reached = step(fire.x, 1e8);
  const soot = reached.mul(float(1).sub(smoothstep(0.0, 0.18, relY.sub(fire.y).sub(seedN.mul(0.06))))).mul(float(1).sub(c.char)).mul(0.85);
  const barkC = mix(col.mul(deadTint).mul(shade), vec3(0.03, 0.027, 0.025), soot);
  m.colorNode = mix(mix(barkC, c.color, c.char), RET, ret.mul(0.8));
  m.roughnessNode = mix(orm.g.mul(0.3).add(0.68), float(1.0), c.char);
  // (char has its own lumpy blocks, not the bark's plates; and almost no shine)
  m.normalNode = normalMap(texture(set.normal, q), vec2(mix(float(1.2), float(0.25), c.char)));
  m.metalnessNode = float(0);
  m.specularIntensityNode = mix(float(0.55), float(0.12), max(c.char, soot));
  m.aoNode = orm.r;
  // (thin wood's glow toned down: a far crown of burning twigs otherwise reads as a glowing outline, not a fire under flames)
  // (cracks glow mostly low on the trunk, where the fire sat longest, and in a few patches higher up; thin wood less)
  const glowAt = max(smoothstep(4.0, 0.5, y), smoothstep(0.62, 0.78, mx_noise_float(positionGeometry.mul(vec3(1.3, 0.35, 1.3))).mul(0.5).add(0.5)));
  m.emissiveNode = c.glow.mul(mix(float(0.18), float(1), smoothstep(0.015, 0.08, r))).mul(glowAt);
  // twigs and limbs burn through: thinner first, eaten in patches
  // (handing over to the impostor: dithered out by the fade in iInfo.w, the impostor dithered in by the same)
  m.maskNode = c.keep.and(ditherKeep(info.w));
  if (DEBUG === 'char') m.outputNode = vec4(c.char, since.div(30000).clamp(0, 1), tIgn.greaterThan(1e8).select(float(1), float(0)), 1);
  if (mode === 'albedo' || DEBUG === 'bark') m.outputNode = vec4(col.mul(deadTint).mul(orm.r.mul(0.5).add(0.5)), 1);
  if (mode === 'normal') m.outputNode = vec4(normalWorld.mul(0.5).add(0.5), 0);
  return m;
}

function needleMaterial(species, H, atlas, mode = 'shade') {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, metalness: 0 });
  const fire = attribute('iFire', 'vec4'), info = attribute('iInfo', 'vec4');
  const card = attribute('card', 'vec3'), cell = floor(card.x), depth = fract(card.x).mul(2), th = card.y, cs = card.z;
  const uvc = uv(), au = vec2(uvc.x.add(cell.mod(2)).mul(0.5), uvc.y.oneMinus().add(floor(cell.div(2))).mul(0.5));
  const t = texture(atlas.map, au), tn = texture(atlas.normalMap, au);
  const tint = vec3(...TINT[species]).mul(cs.mul(0.3).add(0.85)).mul(mix(float(0.8), float(1.1), th));
  const yRel = th.mul(info.z.div(info.y));
  const tIgn = ignitionAt(fire, yRel, info.z.div(info.y), cs).toVar();
  const s = FIRE.clock.sub(tIgn).div(4.0).toVar();   // a card burns in about 4 s
  // scorched: needles below the scorch height, and ahead of the flame (heated by it), turn rust and brown
  const heated = smoothstep(-6.0, -0.2, s).max(step(yRel, fire.z).mul(step(fire.x, FIRE.clock)));
  const rust = mix(vec3(0.16, 0.06, 0.018), vec3(0.09, 0.05, 0.025), cs);
  // inside the crown little light gets in: the cards there darker (and the outer ones' tips catch the light)
  const ao = mix(float(1.0), float(0.26), pow(depth, float(0.8)));
  // (and clumpy: the shoots in a spray catch the light unevenly, so a far card is never one flat colour)
  const cn = mx_noise_float(positionGeometry.mul(3.2)).mul(0.5).add(0.5), clumps = pow(clamp(cn.add(mx_noise_float(positionGeometry.mul(9.0)).mul(0.18)), 0.0, 1.0), float(1.6)).mul(1.25).add(0.32);
  const base = mix(tint.mul(t.r.mul(0.45).add(0.75)).mul(clumps), rust.mul(t.r.mul(1.3)), heated).mul(ao);
  // retardant: the cards the drop came through coated red, most on the top of the crown, in patches
  const ret = fire.w.mul(smoothstep(0.5, 0.85, mx_noise_float(vec3(au.mul(5.0), cs.mul(11.0))).mul(0.5).add(0.5).add(th.mul(0.3)))).mul(exp(FIRE.years.mul(-1.4)));
  m.colorNode = mix(base, RET.mul(t.r.mul(1.4).add(0.3)), ret.mul(0.75));
  // burning: each card eaten from its tips toward the twig with a glowing edge; then gone
  const edge = uvc.y.mul(0.7).add(mx_noise_float(vec3(au.mul(24.0), cs.mul(10))).mul(0.3)).toVar();
  const front = float(1).sub(s.mul(1.15)).toVar();
  const rim = smoothstep(0.12, 0.0, abs(edge.sub(front))).mul(step(0.0, s)).mul(step(s, 1.2));
  const hot = step(0.0, s).mul(step(s, 1.0)).mul(float(1).sub(s).mul(0.6).add(0.4));
  m.emissiveNode = vec3(2.2, 0.45, 0.06).mul(rim.mul(0.55).add(hot.mul(0.05))).mul(t.a);
  m.roughnessNode = float(0.88);
  // the alpha of the needle strokes, its cut-off lowered as the texture is seen smaller (the mips average thin needles away:
  // far off a card keeps its coverage instead of thinning to nothing), and the part the flame has eaten
  const lod = clamp(log2(max(fwidth(au.x), fwidth(au.y)).mul(1024.0)).div(5.0), 0.0, 1.0);
  // (and broken up a little, finer than a card, so a far card's outline reads as needles, not as a leaf's edge)
  const fuzz = mx_noise_float(positionGeometry.mul(11.0)).mul(0.35).mul(lod);
  const alpha = t.a.mul(1.45).sub(0.05).add(lod.mul(0.12)).add(fuzz);
  // (scorched needles drop in the year after the fire)
  const keep = edge.lessThan(front).or(s.lessThan(0.0)).and(heated.lessThan(0.5).or(FIRE.years.lessThan(0.7)));
  if (A2C && mode === 'shade') {
    // with the scene drawn at 4 samples a pixel, the alpha becomes coverage (alpha to coverage): the needles' edges are
    // smooth and a far card's thin needles stay as a fine grain instead of a hard cut-out outline
    m.alphaToCoverage = true;
    m.opacityNode = clamp(alpha.sub(0.5).div(max(fwidth(alpha), 1e-4)).add(0.5), 0.0, 1.0).mul(select(keep, float(1), float(0)));
  } else m.maskNode = alpha.greaterThan(0.5).and(keep).and(ditherKeep(info.w));
  m.positionNode = positionLocal.add(treeWind({ position: positionGeometry, height: yRel, H: info.z.div(info.y), reach: length(positionGeometry.xz), seed: info.x, branch: cs.mul(97.0), wind: FIRE.wind, gust: FIRE.gust, time, flutter: float(1) }));
  void tn;
  if (mode === 'albedo') m.outputNode = vec4(base, 1);
  if (mode === 'normal') m.outputNode = vec4(normalWorld.mul(0.5).add(0.5), 1);
  return m;
}
