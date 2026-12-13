// The fire as gas: two of Daedala's combustion grids. A fine one (30 cm cells, 19 x 38 x 19 m) goes where the fire is
// nearest the middle of the view and burns what burns there for real: the crowns of the trees in it as stacks of fuel
// capsules climbing as their crowns go up, the ground fire as a layer at the foot of the box. A coarse one (4 m cells,
// 320 x 192 x 320 m) round the whole fire carries the smoke column up from everything burning, and takes in the fine grid's
// gas where the two overlap (nested), so the plume above a torching tree rises on. Both drawn by the ray march: the fine
// one's flames, the coarse one's smoke lit orange from below by the fire's lights.
import * as THREE from 'three/webgpu';
import { createCombustion, createNest } from 'daedala/solvers/combustion';
import { createFireVolume } from 'daedala/nodes/fire';

const FINE = { dims: [64, 128, 64], dx: 0.3 }, COARSE = { dims: [80, 48, 80], dx: 4 };

export function createFireGrids(renderer, { burn, forest, ground, manifest, scene }) {
  const groundFor = (origin, dims, dx) => { const h = new Float32Array(dims[0] * dims[2]); for (let k = 0; k < dims[2]; k++) for (let i = 0; i < dims[0]; i++) h[k * dims[0] + i] = ground.heightAt(origin[0] + (i + 0.5) * dx, origin[2] + (k + 0.5) * dx); return h; };
  const fsz = FINE.dims.map(d => d * FINE.dx), csz = COARSE.dims.map(d => d * COARSE.dx);
  let fineO = [0, 0, 0], coarseO = [0, 0, 0];
  // the look tuned in the torching test: slower burning, so flames stand tall; turbulent and ragged
  const fine = createCombustion(renderer, { nx: FINE.dims[0], ny: FINE.dims[1], nz: FINE.dims[2], dx: FINE.dx, origin: fineO, ground: groundFor(fineO, FINE.dims, FINE.dx), iterations: 24,
    burnRate: 5, stoich: 0.9, airReturn: 2, vorticity: 0.45, wind: [2, 0, -1] });
  const coarse = createCombustion(renderer, { nx: COARSE.dims[0], ny: COARSE.dims[1], nz: COARSE.dims[2], dx: COARSE.dx, origin: coarseO, ground: groundFor(coarseO, COARSE.dims, COARSE.dx), iterations: 16,
    burnRate: 2, stoich: 0.9, airReturn: 1, vorticity: 0.25, turbulence: 6, turbulenceScale: 14, disturbance: 2, maxSpeed: 24, buoyancy: 0.01, mixing: 0.15, cooling: 300, smokeLoss: 0.003, sootYield: 0.3, wind: [2, 0, -1], groundDepth: 1 });
  const nest = createNest(renderer, fine, coarse);
  const fineVol = createFireVolume({ tex: fine.texture, origin: fine.origin, size: fsz, dx: FINE.dx, steps: 128 });
  const coarseVol = createFireVolume({ tex: coarse.texture, origin: coarse.origin, size: csz, dx: COARSE.dx, steps: 64 });
  fineVol.U.emission.value = 0.45; fineVol.U.smokeAlbedo.value = 0.22; fineVol.U.near.value = 8; fineVol.U.density.value = 0.6;   // (the smoke thinned within 8 m of the eye, and lighter: walking beside the fire sees the flames, not a wall of fog; the coarse grid carries the column)
  coarseVol.U.emission.value = 0.25; coarseVol.U.density.value = 1.6; coarseVol.U.smokeAlbedo.value = 0.4; coarseVol.U.detail.value = 0.6;
  scene.add(fineVol.mesh, coarseVol.mesh); fineVol.mesh.visible = coarseVol.mesh.visible = false;
  const NX = ground.dims[0], [gox, goz] = ground.origin, gdx = ground.dx;
  const fineSrc = new Float32Array(FINE.dims[0] * FINE.dims[2] * 4), coarseSrc = new Float32Array(COARSE.dims[0] * COARSE.dims[2] * 4);
  let on = false, t = 0, lastFocus = -10, lastCoarse = -30;

  // where the fine grid should be: the burning thing nearest the line of sight, within 90 m
  const dir = new THREE.Vector3(), tmp = new THREE.Vector3();
  function pickFocus(camera) {
    camera.getWorldDirection(dir);
    let best = null, bs = Infinity;
    const score = (x, y, z, w) => { tmp.set(x - camera.position.x, y - camera.position.y, z - camera.position.z); const d = tmp.length(); if (d > 170 || d < 3) return; const off = tmp.normalize().dot(dir); if (off < 0.6) return; const s = d * (2.2 - off) / w; if (s < bs) { bs = s; best = [x, y, z]; } };
    forest.list.forEach((tr, i) => { const f = forest.fireOf(i); const since = t - f[0]; if (f[0] > 1e8 || since < 0 || since > 30 || f[1] < 0.5) return; score(tr.x, tr.y + 6, tr.z, 3); });
    for (const [c] of burn.burningCells()) { const i = c % NX, k = (c - i) / NX; const x = gox + (i + 0.5) * gdx, z = goz + (k + 0.5) * gdx; score(x, ground.heightAt(x, z), z, 1); }
    return best;
  }
  function place(camera) {
    if (t - lastFocus > 2.5) {
      lastFocus = t;
      const f = pickFocus(camera);
      if (f) {
        const o = [f[0] - fsz[0] / 2, f[1] - 4, f[2] - fsz[2] / 2];
        const moved = Math.hypot(o[0] - fineO[0], o[2] - fineO[2]);
        if (moved > 4) {
          // a jump: start clean there; a short move: slide the gas along
          if (moved > 12) { fine.reset(o); fine.setGround(groundFor(o, FINE.dims, FINE.dx)); }
          else fine.recenter(o, groundFor(o, FINE.dims, FINE.dx));
          fineO = [fine.origin.value.x, fine.origin.value.y, fine.origin.value.z];
        }
      }
    }
    if (t - lastCoarse > 8) {
      lastCoarse = t;
      // the coarse grid round the middle of what burns, a little downwind
      let sx = 0, sz = 0, n = 0; for (const [c] of burn.burningCells()) { sx += c % NX; sz += Math.floor(c / NX); n++; }
      if (n) {
        const cx = gox + (sx / n) * gdx, cz = goz + (sz / n) * gdx, o = [cx - csz[0] / 2, ground.heightAt(cx, cz) - 30, cz - csz[2] / 2 - 40];
        if (Math.hypot(o[0] - coarseO[0], o[2] - coarseO[2]) > 16) { coarse.recenter(o, groundFor(o, COARSE.dims, COARSE.dx)); coarseO = [coarse.origin.value.x, coarse.origin.value.y, coarse.origin.value.z]; }
      }
    }
  }
  // what burns inside each box
  function sources() {
    // fine: the crowns of the trees in it (capsule stacks), and the ground fire per column
    let k = 0;
    forest.list.forEach((tr, i) => {
      if (k >= 60) return;
      const f = forest.fireOf(i); if (f[0] > 1e8 || f[1] < 0.5) return;
      if (tr.x < fineO[0] - 3 || tr.x > fineO[0] + fsz[0] + 3 || tr.z < fineO[2] - 3 || tr.z > fineO[2] + fsz[2] + 3) return;
      const info = manifest.trees[tr.variant], H = info.height * tr.scale, cb = H * 0.3, R = H * 0.15;
      for (let s = 0; s < 8 && k < 60; s++) {
        const f0 = s / 8, y0 = tr.y + cb + (H - cb) * f0, y1 = tr.y + cb + (H - cb) * (s + 1) / 8, since = t - (f[0] + 1.5 + (y0 - tr.y) / H * 11);
        const rate = since < 0 ? 0 : (since < 0.8 ? since / 0.8 : Math.exp(-(since - 0.8) / 5)) + (since > 0 ? 0.1 * Math.exp(-since / 40) : 0);
        if (rate < 0.01) continue;
        const ph = k * 1.618, fl = 0.55 + 0.45 * Math.sin(t * 5.3 + ph * 7) * Math.sin(t * 2.1 + ph * 3) + 0.25 * Math.sin(t * 11.7 + ph * 13), cr = R * Math.max(0.2, 1 - f0 * 0.9), ang = s * 2.4 + i;
        fine.setEmitter(k++, { a: [tr.x + Math.cos(ang) * cr * 0.4, y0, tr.z + Math.sin(ang) * cr * 0.4], b: [tr.x, y1, tr.z], radius: cr * 0.85, fuel: 5 * rate * fl, heat: 600 * rate * fl, soot: 0.15 * rate, speed: 5 * Math.min(1, rate * 2) });
      }
    });
    for (; k < 64; k++) fine.setEmitter(k, null);
    fineSrc.fill(0); coarseSrc.fill(0);
    for (const [c, b] of burn.burningCells()) {
      const i = c % NX, kk = (c - i) / NX, x = gox + (i + 0.5) * gdx, z = goz + (kk + 0.5) * gdx;
      const age = t - b.t0, life = Math.min(1, age / 1.5) * Math.max(0, Math.min(1, (b.dur - age) / 4)), I = Math.min(1, burn.spread.intensity[c] / 2500) * life;
      if (I <= 0) continue;
      // fine: the 1 m cell covers about 3 x 3 columns
      const fi = Math.floor((x - fineO[0]) / FINE.dx), fk = Math.floor((z - fineO[2]) / FINE.dx);
      for (let b2 = fk - 2; b2 <= fk + 2; b2++) for (let a2 = fi - 2; a2 <= fi + 2; a2++) {
        if (a2 < 0 || b2 < 0 || a2 >= FINE.dims[0] || b2 >= FINE.dims[2]) continue;
        const q = (b2 * FINE.dims[0] + a2) * 4, w = 0.5 + 0.5 * Math.sin(a2 * 1.7 + b2 * 2.3 + t * 3.1);
        // (the ground's low flames are drawn as flame sheets; here only heat and smoke from them, no burning gas: a burning
        // layer one cell deep read as a flat bright slab on the ground)
        fineSrc[q] = 0; fineSrc[q + 1] = Math.max(fineSrc[q + 1], 250 * I * w); fineSrc[q + 2] = 0.04 * I; fineSrc[q + 3] = 1.5 * I;   // (thin smoke: a lit layer of it over the litter read as an orange slab)
      }
      // coarse: heat and smoke from all of it
      const ci = Math.floor((x - coarseO[0]) / COARSE.dx), ck = Math.floor((z - coarseO[2]) / COARSE.dx);
      if (ci >= 0 && ck >= 0 && ci < COARSE.dims[0] && ck < COARSE.dims[2]) { const q = (ck * COARSE.dims[0] + ci) * 4; coarseSrc[q + 1] += 90 * I; coarseSrc[q + 2] += 0.12 * I; coarseSrc[q + 3] = Math.max(coarseSrc[q + 3], 3 * I); }
    }
    // the coarse grid: burning crowns anywhere as hot, smoky capsules (the strongest 64)
    const crowns = [];
    forest.list.forEach((tr, i) => { const f = forest.fireOf(i); const since = t - f[0]; if (f[0] > 1e8 || f[1] < 0.5 || since < 0 || since > 60) return; crowns.push([since < 14 ? 1 : Math.exp(-(since - 14) / 12), tr, i]); });
    crowns.sort((a, b) => b[0] - a[0]);
    for (let j = 0; j < 64; j++) {
      const e = crowns[j]; if (!e) { coarse.setEmitter(j, null); continue; }
      const [w, tr] = e, H = manifest.trees[tr.variant].height * tr.scale;
      coarse.setEmitter(j, { a: [tr.x, tr.y + H * 0.4, tr.z], b: [tr.x, tr.y + H * 1.2, tr.z], radius: 5, fuel: 0, heat: 160 * w, soot: 0.25 * w, speed: 6 * w });
    }
    fine.setGroundSource(fineSrc); coarse.setGroundSource(coarseSrc);
  }
  return {
    fine, coarse, fineVol, coarseVol,
    get box() { return { min: fineO, size: fsz }; },
    // (the volumes hidden while there is no fire: their textures keep the last smoke otherwise)
    reset() { on = false; fine.reset(); coarse.reset(); for (let k = 0; k < 64; k++) { fine.setEmitter(k, null); coarse.setEmitter(k, null); } fineVol.mesh.visible = coarseVol.mesh.visible = false; },
    setWind(w) { fine.U.wind.value.set(w[0], 0, w[2]); coarse.U.wind.value.set(w[0], 0, w[2]); },
    // after the fire is run on at once: both grids put where it is now, and stepped a while so the smoke column has risen
    warm(steps, camera, clock) { lastFocus = -10; lastCoarse = -30; for (let k = 0; k < steps; k++) { t = clock; if (k === 0 || k % 20 === 0) { place(camera); sources(); } nest.step(1 / 30); } fineVol.sync(); coarseVol.sync(); },
    step(dt, camera, clock) {
      t = clock;
      if (!on) { if (burn.burningCount === 0) return; on = true; lastFocus = -10; lastCoarse = -30; fineVol.mesh.visible = coarseVol.mesh.visible = true; }
      place(camera); sources();
      nest.step(dt);
      fineVol.sync(); coarseVol.sync();
      // the fire's light on the smoke: the burn's brightest light
      const L = burn.lights.find(l => l.intensity > 0);
      for (const v of [fineVol, coarseVol]) { if (L) { v.U.lightPos.value.copy(L.position); v.U.lightPower.value = L.intensity / (v === fineVol ? 500 : 120); } else v.U.lightPower.value = 0; }
    },
  };
}
