// What covers the forest floor. Scanned models (Poly Haven, CC0) and things made in the page (floor.js), placed so nothing
// passes through anything else:
// - fixed over the whole valley: the logs (placed in the bake), rocks of every size half sunk in the soil (in fields and
//   clusters everywhere, thickest on the steep and rocky ground; lichen and moss on them), boulders now and then, old stumps;
//   each drawn full near, simplified in the middle distance and as a few hundred triangles far off;
// - scattered tile by tile round the camera (each tile the same every time, seeded by its place): huckleberry and
//   snowberry shrubs, bracken colonies, fallen branches, cobbles and stones, ferns in the damp shade, pinegrass where light
//   reaches the floor and sedge under the crowns, moss mounds, twigs and bark everywhere under the trees, ponderosa and
//   Douglas fir cones under their own crowns, mushrooms, and the meadow's grasses and flowers.
// Each kind grows in clumps of its own (a noise field a few metres to tens of metres across) whose density follows the light
// on the floor (the canopy's cover) and the damp (where water gathers). The plants sway in the wind; fire blackens and eats
// them and the twigs and cones where it has passed (read from the ground's fire layer); logs, stumps and rocks char, most
// on the side the fire came up against, and logs glow while they smoulder.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { creekZ } from './valleyfn.js';
import { grassTuft, bracken, twig, cone, rng } from './floor.js';
import { loadedSet } from './textures.js';
import { fitShape, settle, axisAngle, fromTo, qmul, rotate } from 'daedala/solvers/settle';
import { bakeImpostors, impostorNodes, handoff, ditherKeep } from 'daedala/nodes/impostor';
import { floor, attribute, int, uniformArray, varying, transformNormalToView, vec2 as v2, cos as tcos, sin as tsin, texture, positionLocal, positionGeometry, positionWorld, normalWorld, dot, uv, vec2, vec3, vec4, float, mix, smoothstep, step, max, min, sin, exp, time, mx_noise_float, normalMap, uniform, hash, length, abs } from 'three/tsl';

const TILE = 24, RANGE = 4;
// drawing cost (not placement): boulders and shrubs far off as Daedala impostors (baked at load from their own materials),
// handed over from the mesh pixel by pixel across a band; the small plants thinned with distance; only what is in view
// (with a margin, for shadows cast into it) drawn
const IMPC = { boulder: { at: 30, band: 10 }, shrub: { at: 22, band: 8 }, frames: 8, size: 96 };
const THIN = [[32, 1], [55, 0.5], [1e9, 0.25]];   // (beyond: share of the small plants kept)
const VIEW_MARGIN = 14;   // tiles of 24 m, 4 tiles each way round the camera (plants out to ~100 m)
const loader = new GLTFLoader();

// every mesh of a model as a piece: its geometry with the node's turn and scale, standing on its own foot at the origin
async function loadPieces(url) {
  const gltf = await loader.loadAsync(url), out = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.computeBoundingBox();
    const b = g.boundingBox, c = new THREE.Vector3(); b.getCenter(c);
    g.translate(-c.x, -b.min.y, -c.z); g.computeBoundingBox(); g.computeBoundingSphere();
    out.push({ name: o.name, geometry: g, material: o.material, size: b.getSize(new THREE.Vector3()) });
  });
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
// a piece made in the page (its colours in its vertices)
const madePiece = geometry => { geometry.computeBoundingBox(); const size = geometry.boundingBox.getSize(new THREE.Vector3()); return { geometry, material: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85 }), size }; };

export async function createCover(renderer, manifest, packs, ground, U, onProgress = () => {}, trunks = []) {
  const models = ['fern_02', 'grass_medium_01', 'grass_medium_02', 'moss_01', 'dry_branches_medium_01', 'rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'dead_tree_trunk', 'dead_tree_trunk_02', 'shrub_02', 'shrub_04', 'tree_stump_01', 'tree_stump_02', 'bark_debris_01', 'stone_01', 'rock_07'];
  const mid = ['rock_moss_set_01', 'rock_moss_set_02', 'dead_tree_trunk', 'dead_tree_trunk_02', 'tree_stump_01', 'tree_stump_02', 'stone_01', 'rock_07', 'dry_branches_medium_01', 'bark_debris_01'];
  const far = ['rock_moss_set_01', 'rock_moss_set_02', 'tree_stump_01', 'tree_stump_02', 'stone_01', 'rock_07'];
  const P = {}, L = {}, L2 = {};
  let done = 0; const total = models.length + mid.length + far.length;
  await Promise.all([
    ...models.map(async m => { P[m] = await loadPieces(`./models/${m}/${m}.gltf`); onProgress(++done / total); }),
    ...mid.map(async m => { L[m] = await loadPieces(`./models/${m}/${m}_lod1.glb`); onProgress(++done / total); }),
    ...far.map(async m => { L2[m] = await loadPieces(`./models/${m}/${m}_lod2.glb`); onProgress(++done / total); }),
  ]);
  const meshes = [], F = { tex: ground.fireTex, uv: ground.landUV, lay: ground.layTex };
  const mat = (src, opts) => coverMaterial(src, { F, U, ...opts });
  // impostor slots: a piece baked once (its foot at the origin, as loadPieces stands it), in its own material
  const impItems = [], impSlotOf = new Map();
  const impSlot = (p, opts) => {
    if (impSlotOf.has(p)) return impSlotOf.get(p);
    const b = p.geometry.boundingBox, c = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
    const R = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2 * 1.02;
    impItems.push({ object: new THREE.Mesh(p.geometry, mat(p.material, opts)), center: c, radius: R, plant: !!opts.plant });
    impSlotOf.set(p, impItems.length - 1); return impItems.length - 1;
  };
  // what the camera sees, with a margin (spheres against its frustum)
  const view = (() => { const fr = new THREE.Frustum(), PV = new THREE.Matrix4(), sp = new THREE.Sphere(); return { set(cam) { cam.updateMatrixWorld(); PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(PV); }, sees(x, y, z, r) { sp.center.set(x, y, z); sp.radius = r; return fr.intersectsSphere(sp); } }; })();

  // ---- the ground's layers where a thing would go: meadow, damp, rock, litter, the open low slope, the light reaching the
  // floor through the crowns (0 under a closed canopy, 1 in the open), the slope, and how far under a crown it is
  const [NX, NZ] = ground.dims, [ox, oz] = ground.origin, dx = ground.dx, lp = packs.land, SLOPE = manifest.plan.SLOPE, canopy = ground.canopyData;
  const cell = (x, z) => Math.min(NZ - 1, Math.max(0, Math.floor((z - oz) / dx))) * NX + Math.min(NX - 1, Math.max(0, Math.floor((x - ox) / dx)));
  const slopeAt = (x, z) => Math.hypot(ground.heightAt(x + 1, z) - ground.heightAt(x - 1, z), ground.heightAt(x, z + 1) - ground.heightAt(x, z - 1)) / 2;
  // the trees, on a coarse grid: how far a point is under a crown, and under a pine's or a Douglas fir's (for their cones)
  const TG = 8, tgrid = new Map();
  for (const t of trunks) { const k = `${Math.floor(t.x / TG)},${Math.floor(t.z / TG)}`; if (!tgrid.has(k)) tgrid.set(k, []); tgrid.get(k).push(t); }
  const crownOf = t => Math.min(6.5, 1.2 + (t.h ?? 20) * 0.14);
  const under = (x, z) => {
    let all = 0, pine = 0, fir = 0; const i = Math.floor(x / TG), k = Math.floor(z / TG);
    for (let b = k - 1; b <= k + 1; b++) for (let a = i - 1; a <= i + 1; a++) for (const t of tgrid.get(`${a},${b}`) ?? []) {
      if (t.sp === 'snag') continue;
      const R = crownOf(t), d = Math.hypot(x - t.x, z - t.z); if (d > R) continue;
      const w = 1 - d / R; all = Math.max(all, w);
      if (t.sp === 'ponderosa' || t.sp === 'lodgepole') pine = Math.max(pine, w); else if (t.sp === 'douglas') fir = Math.max(fir, w);
    }
    return { all, pine, fir };
  };
  const layerAt = (x, z) => {
    const c = cell(x, z), y = lp.height[c];
    return { meadow: lp.meadow[c], wet: lp.wet[c], rock: lp.rock[c], litter: lp.litter[c], open: Math.max(0, 1 - y / 45) * (1 - lp.rock[c]), y, light: 1 - 0.75 * Math.min(1, Math.max(0, (canopy[c] - 0.2) / 0.75)) };   // (never quite dark: sunflecks and side light)
  };
  // clumps: each kind grows in patches (a smooth noise field of its own, size metres across)
  const vnoise = (x, z, sd) => { const h = (i, k) => { let n = (i * 374761393 + k * 668265263 + sd * 1442695041) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }; const i = Math.floor(x), k = Math.floor(z), fx = x - i, fz = z - k, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz); return (h(i, k) * (1 - sx) + h(i + 1, k) * sx) * (1 - sz) + (h(i, k + 1) * (1 - sx) + h(i + 1, k + 1) * sx) * sz; };
  const clump = (x, z, ki, size, bias = 0.42) => { const v = vnoise(x / size, z / size, ki * 17 + 3) * 0.65 + vnoise(x / (size * 0.35), z / (size * 0.35), ki * 31 + 7) * 0.35; return Math.max(0, (v - bias) * 2.4) ** 1.5; };

  // ---- settling (daedala/solvers/settle): every template's volume fitted with spheres and its foot found; things set on
  // the ground (no foot floating, none buried past what is asked, tilted to the slope), never through what is already there:
  // shrunk, moved a little or left out where crowded. The trunks and the logs are fixed. Settled region by region, each
  // with what is already settled round it as fixed.
  const shapes = [], shapeIdx = new Map();
  const pointsOf = g => { const a = g.attributes.position, P = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { P[i * 3] = a.getX(i); P[i * 3 + 1] = a.getY(i); P[i * 3 + 2] = a.getZ(i); } return P; };
  const shapeOf = (g, cells = 4) => { let k = shapeIdx.get(g.uuid); if (k == null) { k = shapes.length; shapes.push(fitShape(pointsOf(g), { cells })); shapeIdx.set(g.uuid, k); } return k; };
  // a cylinder's points (radius 1 round y, from 0 to h)
  const cylinder = (h, ring = 12, rows = 9) => { const P = []; for (let j = 0; j < rows; j++) for (let k = 0; k < ring; k++) { const a = k / ring * Math.PI * 2; P.push(Math.cos(a), h * j / (rows - 1), Math.sin(a)); } return Float32Array.from(P); };
  const trunkShape = shapes.push(fitShape(cylinder(5), { cells: 5 })) - 1;
  const FG = 8, fixedGrid = new Map(), report = { kept: 0, rejected: 0, shrunk: 0, moved: 0, tilted: 0, overlaps: 0, floating: 0, buried: 0, runs: 0 };
  const addFixedThing = t => { const k = `${Math.floor(t.p[0] / FG)},${Math.floor(t.p[2] / FG)}`; if (!fixedGrid.has(k)) fixedGrid.set(k, []); fixedGrid.get(k).push(t); };
  const fixedIn = (x0, z0, x1, z1) => { const out = []; for (let b = Math.floor(z0 / FG); b <= Math.floor(z1 / FG); b++) for (let a = Math.floor(x0 / FG); a <= Math.floor(x1 / FG); a++) for (const t of fixedGrid.get(`${a},${b}`) ?? []) out.push(t); return out; };
  const settleIn = (cands, near, o) => {
    if (!cands.length) return [];
    const things = [...near.map(f => ({ p: f.p.slice(), q: f.q, s: f.s, shape: f.shape, fixed: true, onGround: false })), ...cands];
    const { report: r } = settle(things, shapes, { ground: ground.heightAt, tol: 0.01, float: 0.02, ...o });
    for (const k of ['kept', 'shrunk', 'moved', 'tilted', 'overlaps', 'floating', 'buried']) report[k] += r[k] ?? 0; report.rejected += r.rejected - 0; report.kept -= near.length; report.runs++;
    return cands.filter(c => c.kept);
  };
  const yawQ = rot => axisAngle([0, 1, 0], rot);
  const normalArr = (x, z) => { const n = [ground.heightAt(x - 0.5, z) - ground.heightAt(x + 0.5, z), 1, ground.heightAt(x, z - 0.5) - ground.heightAt(x, z + 0.5)], l = Math.hypot(...n); return n.map(v => v / l); };
  // a thing lying with the ground (twigs, stones, branches): its up turned toward the ground's normal by `lie`
  const lieQ = (x, z, rot, lie) => { if (!lie) return yawQ(rot); const t = fromTo([0, 1, 0], normalArr(x, z)), w = Math.min(1, Math.max(-1, t[3])), a = Math.acos(w) * lie, sn = Math.sin(Math.acos(w)); const part = sn < 1e-6 ? [0, 0, 0, 1] : [t[0] * Math.sin(a) / sn, t[1] * Math.sin(a) / sn, t[2] * Math.sin(a) / sn, Math.cos(a)]; return qmul(part, yawQ(rot)); };
  for (const t of trunks) addFixedThing({ p: [t.x, ground.heightAt(t.x, t.z) - 0.6, t.z], q: [0, 0, 0, 1], s: t.r + 0.06, shape: trunkShape });

  // ---- for the small soft things (grass, twigs, cones): circles on a coarse grid where something solid stands at the
  // ground, from the settled things' spheres
  const SG = 4, solid = new Map();
  const addSolid = (x, z, r, into = solid) => { const k = `${Math.floor(x / SG)},${Math.floor(z / SG)}`; if (!into.has(k)) into.set(k, []); into.get(k).push([x, z, r]); };
  const hits = (grid, x, z, r) => { const R = Math.ceil((r + 2) / SG), i = Math.floor(x / SG), k = Math.floor(z / SG); for (let b = k - R; b <= k + R; b++) for (let a = i - R; a <= i + R; a++) for (const [sx, sz, sr] of grid.get(`${a},${b}`) ?? []) if (Math.hypot(x - sx, z - sz) < r + sr) return true; return false; };
  const blocked = (x, z, r, local) => hits(solid, x, z, r) || (local ? hits(local, x, z, r) : false);
  const fits = (fp, local) => fp.every(([x, z, r]) => !blocked(x, z, r, local));
  // a settled thing's spheres that reach down to the ground, as circles
  const solidOf = (t, into = solid) => { const sh = shapes[t.shape]; for (const [x, y, z, r] of sh.spheres) { const v = rotate(t.q, [x * t.s, y * t.s, z * t.s]), wx = t.p[0] + v[0], wy = t.p[1] + v[1], wz = t.p[2] + v[2], R = r * t.s, g = ground.heightAt(wx, wz); if (wy - R < g + 0.35) addSolid(wx, wz, Math.sqrt(Math.max(0, R * R - Math.max(0, wy - g - 0.1) ** 2)) + 0.02, into); } };
  for (const t of trunks) addSolid(t.x, t.z, t.r + 0.1);
  // a footprint for a soft thing
  const footprint = (size, s, rot, x, z) => {
    const a = size.x * s, b = size.z * s, long = Math.max(a, b), short = Math.max(0.02, Math.min(a, b));
    if (long < short * 1.8) return [[x, z, long * 0.42]];
    const along = a >= b ? [Math.cos(rot), -Math.sin(rot)] : [Math.sin(rot), Math.cos(rot)], n = Math.ceil(long / short), out = [];
    for (let j = 0; j < n; j++) { const t = (j + 0.5) / n - 0.5; out.push([x + along[0] * t * long, z + along[1] * t * long, short * 0.55]); }
    return out;
  };

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const matOf = t => new THREE.Matrix4().compose(V.set(...t.p), Q.set(...t.q), typeof t.s === 'number' ? S.setScalar(t.s) : S.copy(t.s));

  // ---- fixed things over the valley, each drawn at three levels of detail by its distance
  const fixed = [];
  // groups: for each piece its meshes at each level; items: { piece, m, x, z, tint }
  function addFixed(levels, items, { near = [14, 55], cull = 420, shadow = [true, true, false], moss = 0, log = false, rock = false, imp = null } = {}) {
    const pieces = levels[0];
    pieces.forEach((p, pi) => {
      const mine = items.filter(e => e.piece === pi); if (!mine.length) return;
      const ms = levels.map((lv, li) => {
        const src = (lv?.[pi] ?? p), m = new THREE.InstancedMesh(imp && li === 0 ? withFade(src.geometry, mine.length) : src.geometry, mat(src.material, { plant: false, log, moss, rock, fade: !!imp && li === 0 }), mine.length);
        m.count = 0; m.frustumCulled = false; m.castShadow = shadow[li] ?? false; m.receiveShadow = true;
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 3), 3);
        meshes.push(m); return m;
      });
      fixed.push({ ms, items: mine, near, cull, imp: imp ? { ...imp, slot: impSlot(p, { plant: false, log, moss, rock }) } : null, r: Math.max(p.size.x, p.size.y, p.size.z) });
    });
  }
  {
    // logs: each placed as its centre, length and direction; the scanned trunk stretched to the length, scaled to the radius,
    // lying on the ground as the page draws it. Fixed for the settling (a cylinder each).
    const lg = packs.logs, n = lg.len.length, list = [], trunks2 = [P.dead_tree_trunk, P.dead_tree_trunk_02];
    for (let i = 0; i < n; i++) {
      const which = lg.rot[i] < 0.5 ? 0 : 1, piece = trunks2[which][0], len = lg.len[i], rad = lg.radius[i];
      const hx = lg.dir[i * 3] / 2, hz = lg.dir[i * 3 + 2] / 2, x = lg.P[i * 3], z = lg.P[i * 3 + 2];
      // (the ends on the ground; the middle no higher than the ground under it allows)
      const y0 = ground.heightAt(x - hx, z - hz), y1 = ground.heightAt(x + hx, z + hz), ym = ground.heightAt(x, z);
      const d = new THREE.Vector3(hx * 2, y1 - y0, hz * 2).normalize();
      const sz = piece.size, along = sz.x >= sz.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const q = new THREE.Quaternion().setFromUnitVectors(along, d);
      const thick = Math.min(sz.x, sz.z, sz.y * 2);
      const s = new THREE.Vector3(along.x ? len / sz.x : rad * 2 / thick, rad * 2 / Math.max(sz.y, 0.05), along.z ? len / sz.z : rad * 2 / thick);
      const y = Math.min((y0 + y1) / 2, ym + rad * 0.3) - rad * 0.25;
      list.push({ piece: 0, which, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, s), x, z, tint: 1 });
      // (its cylinder for the settling: along x, centred, turned to the log's direction)
      const cyl = []; const ring = 8, rows = Math.max(3, Math.ceil(len / (rad * 1.5))); for (let j = 0; j < rows; j++) for (let k = 0; k < ring; k++) { const a = k / ring * Math.PI * 2; cyl.push(-len / 2 + len * j / (rows - 1), Math.cos(a) * rad, Math.sin(a) * rad); }
      const sh = shapes.push(fitShape(Float32Array.from(cyl), { cells: Math.max(2, Math.ceil(len / (rad * 2.2))) })) - 1;
      const lt = { p: [x, y + rad, z], q: fromTo([1, 0, 0], [d.x, d.y, d.z]), s: 1, shape: sh };
      addFixedThing(lt); solidOf(lt);
    }
    addFixed([[P.dead_tree_trunk[0]], [L.dead_tree_trunk[0]]], list.filter(e => e.which === 0), { log: true, moss: 0.8, near: [40, 1e9], shadow: [true, true] });
    addFixed([[P.dead_tree_trunk_02[0]], [L.dead_tree_trunk_02[0]]], list.filter(e => e.which === 1), { log: true, moss: 0.8, near: [40, 1e9], shadow: [true, true] });
  }
  {
    // rocks: everywhere on the slope in fields and clusters, thickest where the rock layer is strong and on the steep;
    // half sunk in the soil, tilted with the ground; boulders now and then. Old cut and broken stumps in the stand.
    const r = rng(9137), sets = [...P.rock_moss_set_01.map((p, i) => ({ p, l1: L.rock_moss_set_01[i], l2: L2.rock_moss_set_01[i] })), ...P.rock_moss_set_02.map((p, i) => ({ p, l1: L.rock_moss_set_02[i], l2: L2.rock_moss_set_02[i] }))];
    const stumps = [...P.tree_stump_01, ...P.tree_stump_02];
    const BL = 48, blocks = new Map(), push = (c, what) => { const k = `${Math.floor(c.p[0] / BL)},${Math.floor(c.p[2] / BL)}`; if (!blocks.has(k)) blocks.set(k, { rock: [], stump: [] }); blocks.get(k)[what].push(c); };
    for (let t = 0; t < 260000; t++) {
      const x = ox + r() * NX * dx, z = oz + r() * NZ * dx, l = layerAt(x, z);
      if (Math.abs(z - creekZ(SLOPE, x)) < 3) continue;
      const sl = slopeAt(x, z);
      // (a field's clusters: big stones with small ones round them)
      const want = (l.rock * 0.9 + 0.16 + Math.max(0, sl - 0.4) * 0.3) * (1 - l.meadow * 0.85) * (clump(x, z, 21, 22, 0.38) * 1.4 + 0.08);
      if (r() > want * 0.9) continue;
      const rot = r() * 6.28, y = ground.heightAt(x, z);
      if (r() < 0.035) { const bp = P.boulder_01[0]; push({ p: [x, y, z], q: lieQ(x, z, rot, 0.4), s: 0.45 + r() * 1.0, shape: shapeOf(bp.geometry), kind: 'boulder', piece: 0, tint: 0.8 + r() * 0.3, minScale: 0.7 }, 'rock'); continue; }
      const k = Math.floor(r() * sets.length), big = r() < 0.18, s = big ? 0.6 + r() * 0.9 : 0.15 + r() * 0.45;
      push({ p: [x, y, z], q: lieQ(x, z, rot, 0.7), s, shape: shapeOf(sets[k].p.geometry), kind: 'rock', piece: k, tint: 0.75 + r() * 0.35, minScale: 0.6 }, 'rock');
    }
    for (let t = 0; t < 40000; t++) {
      const x = ox + r() * NX * dx, z = oz + r() * NZ * dx, l = layerAt(x, z);
      if (r() > (l.litter * 0.5 + 0.02) * (1 - l.meadow) * 0.012) continue;
      const k = Math.floor(r() * stumps.length);
      push({ p: [x, ground.heightAt(x, z), z], q: lieQ(x, z, r() * 6.28, 0.5), s: 0.55 + r() * 0.5, shape: shapeOf(stumps[k].geometry), kind: 'stump', piece: k, tint: 0.85 + r() * 0.25, minScale: 0.8 }, 'stump');
    }
    const items = [], bould = [], sl = [];
    for (const [key, b] of blocks) {
      const [bx, bz] = key.split(',').map(Number), x0 = bx * BL - 4, z0 = bz * BL - 4, x1 = bx * BL + BL + 4, z1 = bz * BL + BL + 4;
      // rocks half sunk (their foot buried up to half their height), tilted to the slope as far as 0.6 rad
      for (const t of settleIn(b.rock, fixedIn(x0, z0, x1, z1), { bury: 0.5, embed: 0.32, maxTilt: 0.6, jitter: 4, reach: 0.5, shrink: 0.85, seed: bx * 31 + bz })) {
        addFixedThing(t); solidOf(t); (t.kind === 'boulder' ? bould : items).push({ piece: t.piece, m: matOf(t), x: t.p[0], z: t.p[2], tint: t.tint });
      }
      for (const t of settleIn(b.stump, fixedIn(x0, z0, x1, z1), { bury: 0.12, embed: 0.05, maxTilt: 0.35, jitter: 4, reach: 0.6, seed: bx * 17 + bz })) {
        addFixedThing(t); solidOf(t); sl.push({ piece: t.piece, m: matOf(t), x: t.p[0], z: t.p[2], tint: t.tint });
      }
    }
    addFixed([sets.map(e => e.p), sets.map(e => e.l1), sets.map(e => e.l2)], items, { rock: true, moss: 0.5, near: [12, 55], cull: 380 });
    addFixed([P.boulder_01], bould, { rock: true, moss: 0.4, near: [1e9, 1e9], shadow: [true], imp: IMPC.boulder });
    addFixed([stumps, [...L.tree_stump_01, ...L.tree_stump_02], [...L2.tree_stump_01, ...L2.tree_stump_02]], sl, { log: true, moss: 0.6, near: [16, 60] });
  }
  let lastFixed = new THREE.Vector3(1e9, 0, 0), lastFixedQ = new THREE.Quaternion(0, 0, 0, 0);
  function updateFixed(camera, force) {
    if (!force && camera.position.distanceToSquared(lastFixed) < 4 && camera.quaternion.angleTo(lastFixedQ) < 0.12) return; lastFixed.copy(camera.position); lastFixedQ.copy(camera.quaternion);
    view.set(camera);
    impFixed.count = 0;
    for (const f of fixed) {
      for (const m of f.ms) m.count = 0;
      for (const e of f.items) {
        const d = Math.hypot(e.x - camera.position.x, e.z - camera.position.z);
        if (d > f.cull) continue;
        const el = e.m.elements, sc = Math.max(Math.hypot(el[0], el[1], el[2]), Math.hypot(el[4], el[5], el[6]), Math.hypot(el[8], el[9], el[10]));
        if (!view.sees(e.x, el[13], e.z, f.r * sc + VIEW_MARGIN)) continue;
        const fade = f.imp ? handoff(d, f.imp) : 0;
        if (fade > 0) impFixed.add(e.m, f.imp.slot, fade, e.tint);
        if (fade >= 1) continue;
        const li = d < f.near[0] ? 0 : d < f.near[1] || f.ms.length < 3 ? Math.min(1, f.ms.length - 1) : 2, m = f.ms[li];
        if (f.imp) m.geometry.getAttribute('iFade').array[m.count] = fade;
        m.setMatrixAt(m.count, e.m); m.setColorAt(m.count, C.setScalar(e.tint)); m.count++;
      }
      for (const m of f.ms) commitInstances(m);
    }
    impFixed.commit();
  }

  // ---- the plants and the small things: tiles round the camera
  const tufts = (kind, n, lod = 0) => Array.from({ length: n }, (_, j) => madePiece(grassTuft(101 + j * 7 + (kind === 'sedge' ? 500 : 0), kind, lod)));
  const made = (fn, n, ...a) => Array.from({ length: n }, (_, j) => madePiece(fn(311 + j * 13, ...a)));
  const coneMat = { pine: made(cone, 3, 'pine'), fir: made(cone, 3, 'fir') };
  const mushGeo = (() => { const st = new THREE.CylinderGeometry(0.008, 0.012, 0.06, 7).translate(0, 0.03, 0), cap = new THREE.SphereGeometry(0.035, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.058, 0); return mergeGeos([st, cap]); })();
  const flowerGeo = (() => { const g = []; for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, p = new THREE.SphereGeometry(0.012, 5, 3).scale(1, 0.3, 1.8).translate(0, 0.22, 0.014).rotateY(a); g.push(p); } g.push(new THREE.CylinderGeometry(0.0025, 0.003, 0.22, 4).translate(0, 0.11, 0)); return mergeGeos(g); })();
  const plainPiece = (geometry, color, size) => ({ geometry, material: new THREE.MeshStandardMaterial({ color, roughness: 0.8 }), size: new THREE.Vector3(...size) });
  // each kind: its pieces (and simpler ones for further off), how many it tries per square metre, where it likes to be, the
  // size of its clumps, its scale, and what it does (solid: others keep out of it; lie: on the ground's slope; consumed:
  // burned away; plant: sways)
  const kinds = [
    // huckleberry and snowberry: patches in the shade and the gaps, more where it is damp
    { pieces: [...P.shrub_02, ...P.shrub_04], density: 0.4, want: l => (l.litter * 0.6 + l.wet * 0.5) * (1 - l.rock) * (0.5 + 0.5 * l.light) * (1 - l.meadow * 0.7), clump: 14, bias: 0.33, scale: [0.35, 0.75], settle: { bury: 0.08, embed: 0.04, maxTilt: 0.2, tol: 0.06 }, plant: true, shadow: true, range: 4, cap: 1400, tint: () => 0.8 + Math.random() * 0.3, imp: IMPC.shrub },
    // bracken: colonies where the ground is moist and the crowns let light through
    { pieces: made(bracken, 6), density: 0.45, group: [2, 6, 1.6], want: l => (0.3 + l.wet * 0.9) * (0.3 + 0.7 * l.light) * (1 - l.rock) * (1 - l.meadow * 0.6), clump: 16, bias: 0.42, scale: [0.85, 1.25], settle: { bury: 0.05, embed: 0.02, maxTilt: 0.15, tol: 0.18 }, plant: true, range: 4, cap: 4500 },
    // fallen branches under the trees
    { pieces: P.dry_branches_medium_01, mid: L.dry_branches_medium_01, density: 0.12, want: l => l.litter * (0.25 + l.under * 0.9), clump: 10, scale: [0.8, 1.6], settle: { bury: 0.3, embed: 0.08, maxTilt: 0.8 }, lie: 0.9, shadow: true, range: 3, cap: 1800, tint: () => 0.75 + Math.random() * 0.35 },
    // cobbles and stones, half sunk, everywhere; more on the steep and the rocky
    { pieces: [...P.stone_01, ...P.rock_moss_set_01, ...P.rock_moss_set_02], mid: [...L.stone_01, ...L.rock_moss_set_01, ...L.rock_moss_set_02], far: [...L2.stone_01, ...L2.rock_moss_set_01, ...L2.rock_moss_set_02], density: 1.6, want: l => (0.3 + l.rock * 1.5 + Math.max(0, l.slope - 0.35) * 1.2) * (1 - l.meadow * 0.8), clump: 7, bias: 0.36, scale: [0.5, 2.6], small: [0.06, 0.3], settle: { bury: 0.5, embed: 0.3, maxTilt: 0.6 }, lie: 0.8, rock: true, shadow: true, range: 2, cap: 5000, tint: () => 0.6 + Math.random() * 0.35 },
    // ferns: damp shade
    { pieces: P.fern_02, density: 0.3, want: l => Math.max(0, l.wet - 0.15) * 1.8 * (1 - l.light * 0.5) * (1 - l.meadow), clump: 9, scale: [0.6, 1.2], radius: 0.25, plant: true, range: 3, cap: 2400 },
    // pinegrass: where light reaches the floor (a carpet under open pine, thin under closed crowns), curing in late summer
    { pieces: tufts('pinegrass', 6), mid: tufts('pinegrass', 6, 1), density: 1.4, group: [2, 7, 0.6], skew: true, want: l => (l.litter * (0.15 + 0.85 * l.light) + l.open * 0.3) * (1 - l.rock) * (1 - l.wet * 0.3) * (1 - l.meadow * 0.6), clump: 7, bias: 0.3, scale: [0.6, 1.5], radius: 0.05, plant: true, range: 3, cap: 30000, tint: () => 0.85 + Math.random() * 0.3 },
    // elk sedge: in the shade under the crowns too
    { pieces: tufts('sedge', 5), mid: tufts('sedge', 5, 1), density: 1.0, group: [2, 6, 0.5], skew: true, want: l => l.litter * (0.45 + 0.35 * (1 - l.light) + 0.3 * l.wet) * (1 - l.rock), clump: 5, bias: 0.3, scale: [0.6, 1.4], radius: 0.05, plant: true, range: 3, cap: 20000, tint: () => 0.85 + Math.random() * 0.25 },
    // the meadow's grasses (scanned clumps)
    ...P.grass_medium_01.map(p => ({ pieces: [p], density: 0.09, want: l => l.meadow * 1.6 + l.open * 0.3, clump: 9, scale: [0.7, 1.15], radius: 0.1, plant: true, range: 4, cap: 2600 })),
    ...P.grass_medium_02.map(p => ({ pieces: [p], density: 0.09, want: l => l.meadow * 0.8 + l.open * 0.25, clump: 9, scale: [0.6, 1.1], radius: 0.1, plant: true, range: 4, cap: 1600 })),
    // moss mounds: damp, by the rocks
    { pieces: P.moss_01, density: 0.12, want: l => l.wet * 0.5 * (1 - l.light * 0.5) + l.rock * 0.3, clump: 6, scale: [0.8, 2.0], radius: 0.12, range: 2, cap: 1500 },
    // bark fallen from the trunks, near them
    { pieces: P.bark_debris_01, mid: L.bark_debris_01, density: 0.05, want: l => l.under * 0.8, clump: 5, scale: [0.6, 1.2], lie: 0.9, range: 2, cap: 900, consumed: true },
    // twigs: everywhere under the trees, thickest under the crowns
    { pieces: made(twig, 8), density: 0.35, group: [1, 4, 1.2], skew: true, want: l => l.litter * (0.2 + 0.8 * l.under) * (1 - l.meadow * 0.7), clump: 4, bias: 0.3, scale: [0.6, 1.5], radius: 0.05, lie: 1, range: 2, cap: 9000, consumed: true, tint: () => 0.8 + Math.random() * 0.4 },
    // cones under their own trees: a ponderosa's, a Douglas fir's
    { pieces: coneMat.pine, density: 1.0, group: [1, 5, 0.9], want: l => l.underPine * 1.2, clump: 3, bias: 0.28, scale: [0.8, 1.25], radius: 0.05, lie: 1, range: 2, cap: 9000, consumed: true, tint: () => 0.8 + Math.random() * 0.4 },
    { pieces: coneMat.fir, density: 1.0, group: [1, 5, 0.9], want: l => l.underFir * 1.1, clump: 3, bias: 0.28, scale: [0.8, 1.25], radius: 0.04, lie: 1, range: 2, cap: 7000, consumed: true, tint: () => 0.8 + Math.random() * 0.4 },
    // mushrooms on damp ground and by the logs; wildflowers in the open
    { pieces: [plainPiece(mushGeo, 0xb59a74, [0.07, 0.08, 0.07])], density: 0.15, want: l => l.wet * 0.5 + l.litter * 0.08, clump: 3, scale: [0.7, 1.6], radius: 0.04, plant: true, range: 2, cap: 900 },
    ...[0xe8e2cc, 0xd9b632, 0x8a63b8].map((c, j) => ({ pieces: [plainPiece(flowerGeo, c, [0.06, 0.24, 0.06])], density: 0.2, want: l => l.meadow * 0.8 + l.open * 0.25 + l.light * l.litter * 0.06, clump: 5 + j * 2, scale: [0.8, 1.5], radius: 0.05, plant: true, range: 3, cap: 900 })),
  ];
  for (const k of kinds) if (k.imp) k.impSlots = k.pieces.map(p => impSlot(p, { plant: k.plant, consumed: k.consumed, rock: k.rock, moss: k.rock ? 0.35 : 0 }));
  for (const k of kinds) {
    // a mesh per piece and level (near, the middle distance, far)
    k.levels = [k.pieces, k.mid ?? null, k.far ?? null].map((lv, li) => (lv || li === 0 ? (lv ?? k.pieces).map(p => {
      const m = new THREE.InstancedMesh(k.imp && li === 0 ? withFade(p.geometry, k.cap) : p.geometry, mat(p.material, { plant: k.plant, consumed: k.consumed, rock: k.rock, moss: k.rock ? 0.35 : 0, fade: !!k.imp && li === 0 }), k.cap);
      m.count = 0; m.frustumCulled = false; m.castShadow = !!k.shadow && li < 2; m.receiveShadow = true;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(k.cap * 3).fill(1), 3);
      meshes.push(m); return m;
    }) : null));
  }
  const tiles = new Map();
  function tile(tx, tz) {
    const key = `${tx},${tz}`; if (tiles.has(key)) return tiles.get(key);
    const r = rng((tx * 73856093) ^ (tz * 19349663)), per = kinds.map(() => []), local = new Map();
    // what is fixed round the tile (trunks, logs, rocks, stumps), and what this tile settles, for the next kinds to keep out of
    const near = fixedIn(tx * TILE - 3, tz * TILE - 3, tx * TILE + TILE + 3, tz * TILE + TILE + 3);
    kinds.forEach((k, ki) => {
      const tries = Math.round(TILE * TILE * k.density), cands = [];
      for (let t = 0; t < tries; t++) {
        const x = (tx + r()) * TILE, z = (tz + r()) * TILE, l = layerAt(x, z);
        const c = clump(x, z, ki % 11, k.clump ?? 9, k.bias); if (c <= 0) { r(); continue; }
        l.slope = slopeAt(x, z); const u = under(x, z); l.under = u.all; l.underPine = u.pine; l.underFir = u.fir;
        if (r() > k.want(l) * c) continue;
        if (Math.abs(z - creekZ(SLOPE, x)) < 3.2) continue;   // not in the creek
        // (a group round the spot: grass and sedge in tussocks and swards, twigs and cones in drifts; one for the rest)
        const members = k.group ? k.group[0] + Math.floor(r() * (k.group[1] - k.group[0] + 1)) : 1;
        for (let g = 0; g < members; g++) {
          const ga = r() * Math.PI * 2, gr = g ? Math.sqrt(-2 * Math.log(1 - r() * 0.95)) * k.group[2] * 0.5 : 0, x2 = x + Math.cos(ga) * gr, z2 = z + Math.sin(ga) * gr;
          if (x2 < tx * TILE || z2 < tz * TILE || x2 >= tx * TILE + TILE || z2 >= tz * TILE + TILE) continue;
          const pi = Math.floor(r() * k.pieces.length), p = k.pieces[pi], rot = r() * Math.PI * 2;
          let s = k.scale[0] + (k.scale[1] - k.scale[0]) * r() * (k.skew ? r() : 1);
          if (k.small && p.size.x > 0.5) s = k.small[0] + (k.small[1] - k.small[0]) * r() * r();   // (a rock from the sets, shrunk to a cobble or a small rock)
          const tint = k.tint ? k.tint() : 1, tilt = k.lie ? 0 : (r() - 0.5) * 0.25;
          if (k.settle) {
            // settled below: its spheres kept out of everything solid
            const q = k.lie ? lieQ(x2, z2, rot, k.lie) : qmul(axisAngle([1, 0, 0.5].map(v => v / Math.hypot(1, 0.5)), tilt), yawQ(rot));
            cands.push({ p: [x2, ground.heightAt(x2, z2), z2], q, s, shape: shapeOf(p.geometry), pi, tint, minScale: 0.6 });
            continue;
          }
          const fp = k.radius ? [[x2, z2, k.radius * s]] : footprint(p.size, s, rot, x2, z2);
          if (!fits(fp, local)) continue;   // (not through a trunk, a log, a rock or another solid thing)
          const y = ground.heightAt(x2, z2) - (k.lie ? 0.004 : 0.03);
          const q = k.lie ? lieQ(x2, z2, rot, k.lie) : qmul(axisAngle([1, 0, 0.5].map(v => v / Math.hypot(1, 0.5)), tilt), yawQ(rot));
          per[ki].push({ pi, m: matOf({ p: [x2, y, z2], q, s }), x: x2, z: z2, tint });
        }
      }
      if (k.settle) for (const t of settleIn(cands, near, { jitter: 3, reach: 0.4, shrink: 0.85, seed: tx * 7 + tz * 13 + ki, ...k.settle })) {
        near.push(t); solidOf(t, local);
        per[ki].push({ pi: t.pi, m: matOf(t), x: t.p[0], z: t.p[2], tint: t.tint });
      }
    });
    tiles.set(key, per);
    if (tiles.size > 400) tiles.delete(tiles.keys().next().value);
    return per;
  }
  let lastTile = '', lastPlantQ = new THREE.Quaternion(0, 0, 0, 0);
  function updatePlants(camera, force) {
    const tx = Math.floor(camera.position.x / TILE), tz = Math.floor(camera.position.z / TILE), key = `${tx},${tz}`;
    if (key === lastTile && !force && camera.quaternion.angleTo(lastPlantQ) < 0.12) return; lastTile = key; lastPlantQ.copy(camera.quaternion);
    view.set(camera);
    for (const k of kinds) for (const lv of k.levels) if (lv) for (const m of lv) m.count = 0;
    impPlants.count = 0;
    const cx = camera.position.x, cz = camera.position.z, cy = ground.heightAt(cx, cz);
    for (let b = tz - RANGE; b <= tz + RANGE; b++) for (let a = tx - RANGE; a <= tx + RANGE; a++) {
      const td = Math.hypot(a - tx, b - tz); if (td > RANGE + 0.5) continue;
      // (a tile out of view, with a margin, is not drawn)
      const mx = (a + 0.5) * TILE, mz = (b + 0.5) * TILE;
      if (td > 1.2 && !view.sees(mx, ground.heightAt(mx, mz), mz, TILE * 0.75 + VIEW_MARGIN)) continue;
      const per = tile(a, b);
      per.forEach((list, ki) => {
        const k = kinds[ki];
        if (td > (k.range ?? RANGE) + 0.5) return;   // (small things only near)
        list.forEach((e, n) => {
          // (the level by distance: the middle distance from 14 m, far from 40 m)
          const d = Math.hypot(e.x - cx, e.z - cz);
          // (small plants thinned with distance, by each one's own number: the same ones stay)
          if (k.plant && !k.imp) { const keep = THIN.find(t => d < t[0])[1]; if (keep < 1 && ((n * 0.6180339 + ki * 0.31) % 1) >= keep) return; }
          const fade = k.imp ? handoff(d, k.imp) : 0;
          if (fade > 0) impPlants.add(e.m, k.impSlots[e.pi], fade, e.tint);
          if (fade >= 1) return;
          const li = k.levels[2] && d > 40 ? 2 : k.levels[1] && d > 14 ? 1 : 0, m = k.levels[li][e.pi];
          if (m.count >= k.cap) return;
          if (k.imp && li === 0) m.geometry.getAttribute('iFade').array[m.count] = fade;
          m.setMatrixAt(m.count, e.m); m.setColorAt(m.count, C.setScalar(e.tint)); m.count++;
        });
      });
    }
    for (const k of kinds) for (const lv of k.levels) if (lv) for (const m of lv) commitInstances(m);
    impPlants.commit();
    void cy;
  }

  // ---- the impostors: boulders and shrubs baked from their own materials (Daedala's bakeImpostors), one draw each for the
  // fixed things and the plants
  const atlas = bakeImpostors(renderer, impItems, { frames: IMPC.frames, size: IMPC.size, columns: Math.min(4, impItems.length) });
  for (const it of impItems) it.object.material.dispose();
  const impFixed = impostorSet(atlas, impItems, F, U, 4000, 'cover-imp-fixed'), impPlants = impostorSet(atlas, impItems, F, U, 6000, 'cover-imp-plants');
  meshes.push(impFixed.mesh, impPlants.mesh);

  return { meshes, pieces: P, coverMaterial: (src, opts) => coverMaterial(src, { F, U, ...opts }),
    // the impostors, for other parts of the page: a piece's slot (if it has one) and a new set drawn from the same atlas
    impostorSlot: piece => impSlotOf.get(piece), impostorSet: (cap, name, tints) => impostorSet(atlas, impItems, F, U, cap, name, tints), withFade, update(camera, force = false) { updatePlants(camera, force); updateFixed(camera, force); }, layerAt,
    // how many of each are drawn now (for checking)
    counts() { return kinds.map(k => k.levels.flat().filter(Boolean).reduce((a, m) => a + m.count, 0)); },
    // the settling's totals: kept, left out, shrunk, moved, tilted; overlaps, floating and buried things after it
    report: () => ({ ...report }),
    // (checking: the fixed things and the settled tile things near a point, and how far each sits above the ground)
    near(x, z, R = 6) { const out = []; for (const f of fixed) for (const e of f.items) if (Math.hypot(e.x - x, e.z - z) < R) out.push(['fixed', +(e.m.elements[13] - ground.heightAt(e.x, e.z)).toFixed(2), +e.x.toFixed(1), +e.z.toFixed(1)]); for (const [, per] of tiles) per.forEach((list, ki) => { if (!kinds[ki].settle) return; for (const e of list) if (Math.hypot(e.x - x, e.z - z) < R) out.push(['k' + ki, +(e.m.elements[13] - ground.heightAt(e.x, e.z)).toFixed(2), +e.x.toFixed(1), +e.z.toFixed(1)]); }); return out.sort((a, b) => b[1] - a[1]).slice(0, 12); },
    // whether a circle on the ground at x, z is clear of the trunks, logs, rocks and stumps (for the deer's way)
    clear: (x, z, r) => !hits(solid, x, z, r) };
}

// a piece's geometry with a per-instance fade for the hand-off to its impostor (a copy: the attribute is this mesh's own)
function withFade(geo, cap) {
  const g = geo.clone(), a = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  g.setAttribute('iFade', a); return g;
}
// one instanced quad per impostor (Daedala's impostorNodes), with the cover's fire: rocks charred on the side the fire came
// up against, plants and debris burned away; set from a thing's matrix (its foot, scale and turn)
function impostorSet(atlas, items, F, U, cap, name, tints = [[1, 1, 1]]) {
  const quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position')); geo.setAttribute('uv', quad.getAttribute('uv'));
  const A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  geo.setAttribute('iA', A); geo.setAttribute('iB', B); geo.instanceCount = 0; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const S = uniformArray(atlas.slots.map(q => new THREE.Vector4(q.center[0], q.center[1], q.center[2], q.radius)), 'vec4'), PL = uniformArray(items.map(it => (it.plant ? 1 : 0)), 'float');
  const ia = attribute('iA', 'vec4'), ib = attribute('iB', 'vec4'), sl = S.element(int(ib.y)), c = tcos(ib.x), s = tsin(ib.x);
  const center = ia.xyz.add(vec3(sl.x.mul(c).add(sl.z.mul(s)), sl.y, sl.z.mul(c).sub(sl.x.mul(s))).mul(ia.w));
  const N = impostorNodes({ atlas, center, radius: sl.w.mul(ia.w), slot: ib.y, turn: ib.x, parallax: 6 });
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  const plant = varying(PL.element(int(ib.y)), 'vCoverPlant');
  const f = texture(F.tex, F.uv(N.hit)), since = U.fireClock.sub(f.x), burnt = smoothstep(0.0, 20.0, since).mul(step(0.05, f.z));
  const upslope = smoothstep(-0.35, 0.55, dot(N.normal, vec3(0, 0.2, -1).normalize()));
  // (the tint: a scalar per thing, and a colour by index for things another part of the page tints: B.w = index * 10 + scalar)
  const TI = uniformArray(tints.map(t => new THREE.Vector3(...t)), 'vec3'), tw = varying(ib.w, 'vCoverTint'), ti = floor(tw.div(10));
  const col = N.albedo.mul(tw.sub(ti.mul(10))).mul(TI.element(int(ti)));
  const scorched = mix(col, vec3(col.r.add(col.g).add(col.b).div(3)).mul(vec3(0.55, 0.5, 0.45)), burnt);
  m.colorNode = mix(scorched, vec3(0.015, 0.013, 0.012), burnt.mul(0.9).mul(mix(float(0.45), float(1), upslope)).min(1));
  m.normalNode = transformNormalToView(N.normal); m.roughnessNode = N.roughness;
  m.maskNode = N.alpha.greaterThan(0.45).and(plant.lessThan(0.5).or(burnt.lessThan(0.4))).and(ditherKeep(varying(ib.z, 'vCoverFade'), true));
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = name;
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3();
  return {
    mesh, count: 0,
    add(mat4, slot, fade, tint, tintIndex = 0) {
      if (this.count >= cap) return; const k = this.count++;
      mat4.decompose(P, Q, Sc); const e = mat4.elements;
      A.array.set([P.x, P.y, P.z, Sc.y], k * 4); B.array.set([Math.atan2(-e[2], e[0]), slot, fade, tintIndex * 10 + Math.min(tint, 9.99)], k * 4);
    },
    commit() { geo.instanceCount = this.count; for (const a of [A, B]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.count) * 4); a.needsUpdate = true; } },
  };
}

// an instanced mesh's matrices and colours sent to the GPU once, the instances in use only (three's WebGPU renderer sends a
// DynamicDrawUsage buffer whole on every render call, shadow passes too: tens of megabytes a frame here)
function commitInstances(m) {
  for (const [a, n] of [[m.instanceMatrix, 16], [m.instanceColor, 3], [m.geometry.getAttribute('iFade'), 1]]) { if (!a) continue; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, m.count) * n); a.needsUpdate = true; }
}

// several plain geometries as one (positions and normals)
function mergeGeos(list) {
  const parts = list.map(g => (g.index ? g.toNonIndexed() : g)); let n = 0; for (const g of parts) { if (!g.attributes.normal) g.computeVertexNormals(); n += g.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.computeBoundingSphere(); return out;
}

// a scanned or made thing's material, as a node material that sways (plants), burns (char; plants, twigs and cones burned
// away), and has moss on its top where the ground is damp (logs, stumps, rocks)
function coverMaterial(src, { plant, F, U, log = false, consumed = false, moss = 0, rock = false, fade = false }) {
  const m = new THREE.MeshStandardNodeMaterial({ side: plant ? THREE.DoubleSide : THREE.FrontSide, metalness: 0, vertexColors: !!src.vertexColors });
  const t = src.map ? texture(src.map) : null;
  let col = t ? t.rgb : vec3(src.color.r, src.color.g, src.color.b);
  // moss over the tops of logs, stumps and rocks: where the ground is damp and in patches, thickest on what faces up
  if (moss > 0) {
    const set = loadedSet('moss'), lay = texture(F.lay, F.uv(positionWorld));
    const mn = mx_noise_float(positionWorld.mul(1.9)).mul(0.5).add(0.5), mn2 = mx_noise_float(positionWorld.mul(7.0)).mul(0.5).add(0.5);
    const mw = smoothstep(0.55, 0.8, normalWorld.y.mul(0.55).add(mn.mul(0.55)).add(lay.g.mul(0.35)).add(mn2.mul(0.12))).mul(moss);
    const mc = set ? texture(set.color, positionWorld.xz.mul(1.6).add(positionWorld.y.mul(0.7))).rgb.mul(vec3(0.75, 0.9, 0.6)) : vec3(0.12, 0.17, 0.06);
    col = mix(col, mc, mw);
  }
  // the fire where this stands: when it arrived, how fierce, still burning
  const f = texture(F.tex, F.uv(positionWorld)), since = U.fireClock.sub(f.x), burnt = smoothstep(0.0, plant || consumed ? 3.0 : 20.0, since).mul(step(0.05, f.z));
  const n = mx_noise_float(positionWorld.mul(3.0)).mul(0.5).add(0.5);
  // (rocks and stumps char most on the side the fire came up against, toward the slope above: black there, a brown scorch
  // on the lee side; soot streaks running up from the foot)
  const upslope = smoothstep(-0.35, 0.55, dot(normalWorld, vec3(0, 0.2, -1).normalize()));
  const side = plant || consumed ? float(1) : mix(float(0.45), float(1), upslope).mul(mix(float(0.85), float(1.15), mx_noise_float(positionWorld.mul(vec3(4, 0.8, 4))).mul(0.5).add(0.5)));
  // (the lee side scorched: the moss and lichen on it killed brown-grey, the rock or wood under it smoked)
  const scorched = mix(col, vec3(col.r.add(col.g).add(col.b).div(3)).mul(vec3(0.55, 0.5, 0.45)), burnt.mul(plant || consumed ? 0 : 1));
  let c = mix(scorched, vec3(0.015, 0.013, 0.012), burnt.mul(plant || consumed ? 1 : 0.9).mul(side).min(1));
  if (log) c = mix(c, vec3(0.012), smoothstep(0.0, 60.0, since).mul(step(0.05, f.z)));
  m.colorNode = c;
  if (src.normalMap) m.normalNode = normalMap(texture(src.normalMap), vec2(src.normalScale?.x ?? 1, src.normalScale?.y ?? 1));
  m.roughnessNode = src.roughnessMap ? texture(src.roughnessMap).g.mul(src.roughness ?? 1) : float(src.roughness ?? 0.9);
  const alpha = t ? t.a : float(1);
  // plants, twigs and cones burn away (in patches from the top), leaving nothing; logs and rocks stay, logs glowing as
  // they smoulder
  const eaten = plant || consumed ? burnt.mul(1.2).greaterThan(n.add(positionGeometry.y.mul(0.1))) : float(0).greaterThan(1);
  m.maskNode = alpha.greaterThan(src.alphaTest > 0 ? src.alphaTest : 0.5).and(eaten.not());
  // (handing over to the impostor: the mesh dithered out by its instance's fade, the impostor in by the same)
  if (fade) m.maskNode = m.maskNode.and(ditherKeep(attribute('iFade', 'float')));
  // (a thin glowing edge where a plant is burning away: orange, not white)
  const edge = plant || consumed ? smoothstep(0.12, 0.0, burnt.mul(1.2).sub(n)).mul(step(0.001, burnt)).mul(step(since, 8.0)) : float(0);
  const smoulder = log ? smoothstep(0.6, 0.9, mx_noise_float(positionWorld.mul(2.2).add(vec3(0, time.mul(0.2), 0)))).mul(exp(max(since, 0.0).negate().div(900.0))).mul(step(0.0, since)).mul(step(0.05, f.z)) : float(0);
  m.emissiveNode = vec3(1.0, 0.3, 0.06).mul(edge.mul(0.9).add(smoulder.mul(1.5)));
  if (plant) {
    // sway: more the higher up the plant, each its own phase
    const y = positionGeometry.y, ph = positionLocal.x.mul(0.37).add(positionLocal.z.mul(0.61));
    const sw = sin(time.mul(1.7).add(ph)).mul(0.6).add(sin(time.mul(3.1).add(ph.mul(1.7))).mul(0.25)).mul(y.mul(y)).mul(0.05).mul(length(U.wind).mul(0.25).add(0.3));
    m.positionNode = positionLocal.add(vec3(U.wind.x, 0, U.wind.z).normalize().mul(sw));
  }
  void rock; void abs;
  return m;
}
