// After the burn: the years, from Daedala's succession run over the burned ground (in a worker): fireweed on the ash, lupine
// and grass, morels the first springs, snowbrush from the seed bank, aspen suckering from its roots, lodgepole seedlings
// thick where the serotinous cones opened, the other conifers seeding in from the survivors and the unburned edge, all
// growing and crowding and dying year by year; the dead snags falling over the years where the model says. The page draws
// the plants alive at the year on the slider, growing between whole years, flowering in their season.
import * as THREE from 'three/webgpu';
import { handoff } from 'daedala/nodes/impostor';
import { attribute, positionGeometry, positionLocal, uv, vec2, vec3, float, mix, smoothstep, step, texture, sin, time, normalize } from 'three/tsl';

const KINDS = ['douglas', 'ponderosa', 'subalpine', 'lodgepole', 'aspen', 'snowbrush', 'fireweed', 'lupine', 'grass', 'morel'];

// fireweed and lupine as crossed cards: a stem with leaves, the flowers at the top (pink racemes, purple whorls)
function flowerAtlas() {
  const W = 256, H = 512, c = document.createElement('canvas'); c.width = W * 2; c.height = H;
  const g = c.getContext('2d'), r = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);
  for (let k = 0; k < 2; k++) {
    const ox = k * W;
    for (let s = 0; s < 3; s++) {
      const x0 = ox + W * (0.3 + 0.2 * s) + (r() - 0.5) * 20, top = H * (0.05 + r() * 0.15);
      g.strokeStyle = k ? '#3d5a2a' : '#6a3a3a'; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, H); g.quadraticCurveTo(x0 + (r() - 0.5) * 30, H * 0.5, x0, top); g.stroke();
      // leaves: fireweed's long narrow alternate leaves; lupine's palmate fans low down
      for (let y = H * 0.95; y > top + H * 0.35; y -= 26 + r() * 10) {
        const side = (y / 30) % 2 < 1 ? 1 : -1;
        g.fillStyle = k ? `hsl(${100 + r() * 20},35%,${28 + r() * 10}%)` : `hsl(${95 + r() * 25},40%,${24 + r() * 10}%)`;
        g.save(); g.translate(x0, y); g.rotate(side * (k ? 0.9 : 0.6) - Math.PI / 2 * 0);
        if (k) for (let f = 0; f < 7; f++) { g.save(); g.rotate((f - 3) * 0.32); g.beginPath(); g.ellipse(0, -18, 3.5, 18, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
        else { g.beginPath(); g.ellipse(side * 22, -10, 30, 5, side * -0.5, 0, Math.PI * 2); g.fill(); }
        g.restore();
      }
      // the flowers: a tapering spike of blossoms, opening from the bottom up
      for (let y = top + H * 0.36; y > top; y -= 9) {
        const f = (y - top) / (H * 0.36), w = 8 + 16 * f;
        for (let j = 0; j < 3; j++) {
          const fx = x0 + (r() - 0.5) * w * 2, fy = y + (r() - 0.5) * 6;
          g.fillStyle = k ? `hsl(${255 + r() * 25},${55 + r() * 20}%,${48 + r() * 18}%)` : `hsl(${318 + r() * 20},${65 + r() * 20}%,${55 + r() * 15}%)`;
          g.beginPath(); g.arc(fx, fy, 4 + r() * 3 + f * 2, 0, Math.PI * 2); g.fill();
        }
      }
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function crossedCards() {
  const g = new THREE.BufferGeometry(), P = [], UV = [], N = [], I = [];
  for (let k = 0; k < 2; k++) {
    const a = k * Math.PI / 2, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5, b = P.length / 3;
    P.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz); UV.push(0, 0, 1, 0, 1, 1, 0, 1); for (let j = 0; j < 4; j++) N.push(-Math.sin(a), 0.3, Math.cos(a));
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  return g;
}

export function createAfter(renderer, { manifest, ground, forest, burn, scene, cover, U }) {
  const flowers = flowerAtlas();
  const meshes = {}, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const inst = (name, geo, mat, cap, shadow = false) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; m.visible = false; scene.add(m); meshes[name] = m; return m; };
  // flowers: one card set, the atlas cell (0 fireweed, 1 lupine) by an instance attribute; green until they bloom
  const fGeo = crossedCards(), bloomA = new THREE.InstancedBufferAttribute(new Float32Array(20000 * 2), 2); fGeo.setAttribute('iFlower', bloomA);
  const fm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, metalness: 0, roughness: 0.8 });
  { const a = attribute('iFlower', 'vec2'), q = vec2(uv().x.add(a.x).mul(0.5), uv().y.oneMinus()), t = texture(flowers, q);
    // before they bloom the spike is green buds; after, fireweed's seed down (white)
    const bud = vec3(0.12, 0.2, 0.06), blooming = smoothstep(0.1, 0.5, a.y);
    const isFlower = step(0.62, uv().y);
    fm.colorNode = mix(t.rgb, mix(bud, t.rgb, blooming), isFlower);
    fm.maskNode = t.a.greaterThan(0.5);
    const y = positionGeometry.y; fm.positionNode = positionLocal.add(vec3(sin(time.mul(1.9).add(positionLocal.x.mul(0.7))).mul(y.mul(y)).mul(0.05), 0, 0)); }
  inst('flowers', fGeo, fm, 20000);
  // grass, snowbrush, aspen suckers, morels: scanned and simple shapes
  const grassPiece = cover.pieces.grass_medium_02[0], shrub = cover.pieces.shrub_04[0], aspen = cover.pieces.shrub_02[0];
  const tinted = (piece, tint) => { const m = cover.coverMaterial(piece.material, { plant: true }); const c0 = m.colorNode; m.colorNode = c0.mul(vec3(...tint)); return m; };
  inst('grass', grassPiece.geometry, tinted(grassPiece, [0.9, 1.15, 0.7]), 12000);
  // (snowbrush and aspen far off as the cover's impostors of the same scans, handed over by a dither; tinted the same)
  const tintedF = (piece, tint) => { const m = cover.coverMaterial(piece.material, { plant: true, fade: true }); const c0 = m.colorNode; m.colorNode = c0.mul(vec3(...tint)); return m; };
  inst('snowbrush', cover.withFade(shrub.geometry, 6000), tintedF(shrub, [0.7, 0.95, 0.7]), 6000, true);
  inst('aspen', cover.withFade(aspen.geometry, 6000), tintedF(aspen, [1.1, 1.25, 0.7]), 6000, true);
  const shrubImp = cover.impostorSet(12000, 'regrowth-shrubs', [[1, 1, 1], [0.7, 0.95, 0.7], [1.1, 1.25, 0.7]]);
  shrubImp.mesh.visible = false; scene.add(shrubImp.mesh); meshes.shrubImp = shrubImp.mesh;
  const placed = { snowbrush: [], aspen: [] }, SHRUB_LOD = { at: 22, band: 8 };
  let lodAt = new THREE.Vector3(1e9, 0, 0);
  // the year's shrubs split by distance: near as meshes (dithered out across the band), far as impostors
  function updateShrubs(camera, force = false) {
    if (!force && camera.position.distanceToSquared(lodAt) < 4) return; lodAt.copy(camera.position);
    shrubImp.count = 0;
    for (const s of ['snowbrush', 'aspen']) {
      const mesh = meshes[s], fadeA = mesh.geometry.getAttribute('iFade'), slot = cover.impostorSlot(s === 'aspen' ? aspen : shrub);
      mesh.count = 0;
      for (const e of placed[s]) {
        const fade = slot === undefined ? 0 : handoff(Math.hypot(e.x - camera.position.x, e.z - camera.position.z), SHRUB_LOD);
        if (fade > 0) shrubImp.add(e.m, slot, fade, 1, s === 'aspen' ? 2 : 1);
        if (fade >= 1 || mesh.count >= 6000) continue;
        mesh.setMatrixAt(mesh.count, e.m); fadeA.array[mesh.count] = fade; mesh.count++;
      }
      for (const [a, w] of [[mesh.instanceMatrix, 16], [fadeA, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, mesh.count) * w); a.needsUpdate = true; }
    }
    shrubImp.commit();
  }
  const morelGeo = new THREE.ConeGeometry(0.03, 0.12, 7).translate(0, 0.06, 0);
  const mm = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }); mm.colorNode = mix(vec3(0.07, 0.05, 0.03), vec3(0.22, 0.17, 0.11), step(0.5, positionGeometry.y.mul(80).sin().mul(0.5).add(0.5)));
  inst('morel', morelGeo, mm, 3000);
  // the young conifers: their own small forest of saplings and young trees, scaled to each plant's height
  let result = null, worker = null;
  const regrowList = [];
  let regrow = null;
  async function prepare(onProgress) {
    // the burned ground: the bounding box of what burned, plus a margin of unburned forest round it (its seed source)
    const sp = burn.spread, [NX, NZ] = ground.dims, [ox, oz] = ground.origin, dx = ground.dx;
    let i0 = NX, i1 = 0, k0 = NZ, k1 = 0;
    for (let c = 0; c < sp.severity.length; c++) if (sp.severity[c] > 0.05) { const i = c % NX, k = (c - i) / NX; i0 = Math.min(i0, i); i1 = Math.max(i1, i); k0 = Math.min(k0, k); k1 = Math.max(k1, k); }
    if (i1 < i0) return null;
    const m = 40; i0 = Math.max(0, i0 - m); i1 = Math.min(NX - 1, i1 + m); k0 = Math.max(0, k0 - m); k1 = Math.min(NZ - 1, k1 + m);
    const nx = i1 - i0 + 1, nz = k1 - k0 + 1, sev = new Float32Array(nx * nz), hgt = new Float32Array(nx * nz);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = (k + k0) * NX + i + i0; sev[k * nx + i] = sp.severity[c]; hgt[k * nx + i] = ground.heights[c]; }
    const before = [], x0 = ox + i0 * dx, z0 = oz + k0 * dx;
    forest.list.forEach((t, idx) => {
      if (t.x < x0 || t.z < z0 || t.x > x0 + nx * dx || t.z > z0 + nz * dx) return;
      const species = t.variant.split('_')[0], spName = species === 'sapling' ? 'douglas' : species === 'snag' ? 'douglas' : species;
      before.push({ x: t.x, z: t.z, species: spName, height: manifest.trees[t.variant].height * t.scale, alive: t.kind !== 1, tree: idx });
    });
    const opts = { nx, nz, dx, origin: [x0, z0], severity: sev, height: hgt, before: before.map(({ tree, ...b }) => b), seed: 11, maxPlants: 40000, edges: 'continue' };
    onProgress?.('The years after: growing them…');
    worker ??= new Worker(new URL('./succworker.js', import.meta.url), { type: 'module' });
    result = await new Promise(res => { worker.onmessage = e => res(e.data); worker.postMessage({ opts, years: 60 }); });
    result.before = before;
    // the regrowing conifers: a forest of their own, built once for the most of them at any year
    const conifers = new Map();
    // (survivors, origin 3, are the old forest's own trees: drawn by it, not again)
    for (const yr of result.years) for (let j = 0; j < yr.count; j++) {
      const s = yr.species[j]; if (s > 3 || yr.origin?.[j] === 3) continue;
      const c = conifers.get(yr.id[j]); if (c) c.top = Math.max(c.top, yr.height[j]); else conifers.set(yr.id[j], { s, x: yr.x[j], z: yr.z[j], top: yr.height[j] });
    }
    // a drawing budget: the ones that grow tallest (seedlings that never get past knee height are left to the ground's green)
    if (conifers.size > 14000) { const keep = [...conifers.entries()].sort((a, b) => b[1].top - a[1].top).slice(0, 14000); conifers.clear(); for (const [k, v] of keep) conifers.set(k, v); }
    regrowList.length = 0;
    const idOf = new Map();
    for (const [id, c] of conifers) {
      const sp2 = KINDS[c.s], y = ground.heightAt(c.x, c.z);
      const k = Math.abs(id * 2654435761 % 3);
      idOf.set(id, regrowList.length);
      // two entries: the sapling it is while young, the tree it grows into (each shown at its own heights)
      const grown = `${sp2}_${Math.abs(id * 40503) % (sp2 === 'lodgepole' ? 3 : 4)}`;
      regrowList.push({ variant: `sapling_${k}`, x: c.x, y: y - 0.05, z: c.z, rot: (id * 0.618 % 1) * 6.28, scale: 0, kind: 2, id, young: true });
      regrowList.push({ variant: grown, x: c.x, y: y - 0.1, z: c.z, rot: (id * 0.618 % 1) * 6.28, scale: 0, kind: 0, id, young: false });
    }
    result.idOf = idOf;
    // snags: the burned trees, each to fall in the year the model gives (matched by place)
    const byPlace = new Map(); result.before.forEach(b => byPlace.set(`${Math.round(b.x * 2)},${Math.round(b.z * 2)}`, b.tree));
    result.snagTree = result.snags.map(s => byPlace.get(`${Math.round(s.x * 2)},${Math.round(s.z * 2)}`) ?? -1);
    return result;
  }
  function show(on) { for (const m of Object.values(meshes)) m.visible = on; if (regrow) for (const m of regrow.meshes) m.visible = on; }
  function setYear(year, camera) {
    if (!result) return;
    U.years.value = year;
    const Y = Math.min(result.years.length - 1, Math.floor(year)), f = year - Y, a = result.years[Y], b = result.years[Math.min(result.years.length - 1, Y + 1)];
    const nextH = new Map(); for (let j = 0; j < b.count; j++) nextH.set(b.id[j], b.height[j]);
    for (const m of Object.values(meshes)) m.count = 0;
    placed.snowbrush.length = 0; placed.aspen.length = 0;
    const season = (year % 1 + 0.62) % 1;   // the burn was late summer
    for (let j = 0; j < a.count; j++) {
      const s = KINDS[a.species[j]], x = a.x[j], z = a.z[j], h = a.height[j] + ((nextH.get(a.id[j]) ?? a.height[j]) - a.height[j]) * f;
      // (the morning after nothing has come up yet: the first shoots in the weeks after, the first summer's growth by year one)
      if (h <= 0.01 || year < 0.15) continue;
      const y = ground.heightAt(x, z), stems = Math.min(8, Math.max(1, Math.round(a.stems[j]))), spread = a.spread[j], rot = (a.id[j] * 0.618) % 1 * 6.28;
      if (s === 'fireweed' || s === 'lupine') {
        for (let k = 0; k < stems && meshes.flowers.count < meshes.flowers.instanceMatrix.count; k++) {
          const ang = k * 2.39 + rot, r = spread * Math.sqrt((k + 0.5) / stems), px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
          const n = meshes.flowers.count++;
          meshes.flowers.setMatrixAt(n, M.compose(V.set(px, ground.heightAt(px, pz) - 0.02, pz), Q.setFromAxisAngle(UP, ang), S.set(h * 0.45, h * (0.8 + 0.4 * ((k * 0.37) % 1)), h * 0.45)));
          bloomA.array[n * 2] = s === 'lupine' ? 1 : 0; bloomA.array[n * 2 + 1] = a.bloom[j] > 0.05 ? a.bloom[j] : (s === 'fireweed' && season > 0.7 ? 0 : 0);
        }
      } else if (s === 'grass') {
        for (let k = 0; k < Math.min(stems, 4) && meshes.grass.count < 12000; k++) { const ang = k * 2.39 + rot, r = spread * Math.sqrt((k + 0.5) / stems), px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r; meshes.grass.setMatrixAt(meshes.grass.count++, M.compose(V.set(px, ground.heightAt(px, pz) - 0.03, pz), Q.setFromAxisAngle(UP, ang), S.setScalar(Math.max(0.3, h / 0.6)))); }
      } else if (s === 'morel') {
        if (meshes.morel.count < 3000) meshes.morel.setMatrixAt(meshes.morel.count++, M.compose(V.set(x, y - 0.01, z), Q.setFromAxisAngle(UP, rot), S.setScalar(1)));
      } else if (s === 'snowbrush' || s === 'aspen') {
        const piece = s === 'aspen' ? aspen : shrub, sc = h / Math.max(piece.size.y, 0.1);
        placed[s].push({ x, z, m: M.compose(V.set(x, y - 0.05, z), Q.setFromAxisAngle(UP, rot), S.set(sc * (s === 'aspen' ? 0.7 : 1.2), sc, sc * (s === 'aspen' ? 0.7 : 1.2))).clone() });
      }
    }
    for (const m of Object.values(meshes)) if (m.instanceMatrix) m.instanceMatrix.needsUpdate = true;
    bloomA.needsUpdate = true;
    if (camera) updateShrubs(camera, true);
    // the young conifers: their heights this year (0: not yet, or dead)
    const hNow = new Map(); for (let j = 0; j < a.count; j++) if (a.species[j] <= 3) hNow.set(a.id[j], a.height[j] + ((nextH.get(a.id[j]) ?? a.height[j]) - a.height[j]) * f);
    for (const e of regrowList) {
      const h = hNow.get(e.id) ?? 0, H = manifest.trees[e.variant].height;
      e.scale = e.young ? (h > 0.15 && h < 7 ? h / H : 0) : (h >= 7 ? h / H : 0);
    }
    regrow?.invalidate();
    // snags fall in their year, toward the direction the model gave
    result.snags.forEach((sn, k) => {
      const ti = result.snagTree[k]; if (ti < 0) return;
      const t = forest.list[ti], p = Math.min(1, Math.max(0, (year - sn.fall) / 0.08));
      t.fall = p * p;
      if (t.fallDir !== sn.direction || t.fallTo === undefined) {
        // it comes to rest on the slope: the angle at which its top half meets the ground, held up a little by its limbs
        t.fallDir = sn.direction;
        const h = manifest.trees[t.variant].height * t.scale * 0.6, gx = t.x + Math.cos(sn.direction) * h, gz = t.z + Math.sin(sn.direction) * h;
        const s = (ground.heightAt(gx, gz) - t.y) / h;
        t.fallTo = Math.max(0.5, Math.min(2.2, Math.PI / 2 - Math.atan(s) - 0.03));
      }
    });
    forest.invalidate();
  }
  return {
    meshes, KINDS, prepare, setYear, show, get result() { return result; }, regrowList,
    // (each frame in the after phase: the shrubs near the camera as meshes, the rest as impostors)
    update(camera) { updateShrubs(camera); },
    attachRegrow(r) { regrow = r; },
    cover(year) { if (!result) return null; const c = result.cover; return year < 20 ? c[0] : year < 45 ? c[1] : c[2]; },
  };
}
