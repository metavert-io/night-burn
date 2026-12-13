// The fire over the valley: Daedala's Rothermel spread (daedala/solvers/firespread) on the ground's 1 m grid, over a fuel
// map made from the land (needle litter under the pines and firs, grass on the meadow, timber understory where it is damp,
// bare rock and the creek that cannot burn) and a canopy made from the trees themselves (where their crowns are, how low,
// how dense). It runs faster than real time (the fire's own pace is slow to watch); what it does is drawn in real time as
// it happens: each cell's arrival and fierceness written to the ground's fire layer (the ground chars, glows at the front,
// smoulders behind), each tree told when the fire reached its foot and whether its crown goes up, flames drawn at the front
// and on every burning tree, embers thrown ahead, and the fire's light cast round it.
import * as THREE from 'three/webgpu';
import { createSpread } from 'daedala/solvers/firespread';
import { attribute, positionGeometry, positionView, viewportDepthTexture, screenUV, perspectiveDepthToViewZ, cameraNear, cameraFar, cameraPosition, uv, vec2, vec3, vec4, float, mix, max, min, smoothstep, step, pow, exp, abs, clamp, normalize, time, mx_noise_float, mx_fractal_noise_float, uniform, sin, length, Fn } from 'three/tsl';
import { blackbodyChroma } from 'daedala/nodes/fire';
import { creekZ } from './valleyfn.js';

// fuel models used (Scott and Burgan 2005): index in this list per cell
export const MODELS = ['NB9', 'NB8', 'GR2', 'TL8', 'TU5', 'TL3', 'TU1', 'TL5'];
const IDX = Object.fromEntries(MODELS.map((m, i) => [m, i]));

export function createBurn(renderer, { manifest, packs, ground, forest, U, scene }) {
  const [NX, NZ] = ground.dims, [ox, oz] = ground.origin, dx = ground.dx, N = NX * NZ, lp = packs.land, S = manifest.plan.SLOPE;
  // ---- fuel by cell
  const fuel = new Uint8Array(N), height = new Float32Array(N);
  for (let c = 0; c < N; c++) {
    const x = ox + ((c % NX) + 0.5) * dx, z = oz + (Math.floor(c / NX) + 0.5) * dx, y = lp.height[c];
    height[c] = y;
    if (Math.abs(z - creekZ(S, x)) < 1.6) { fuel[c] = IDX.NB8; continue; }
    if (lp.rock[c] > 0.75) { fuel[c] = IDX.NB9; continue; }
    if (lp.meadow[c] > 0.45) { fuel[c] = IDX.GR2; continue; }
    // under the trees: long-needle litter on the pine slope, moderate conifer litter higher, understory where it is damp
    fuel[c] = lp.wet[c] > 0.92 ? IDX.TU1 : y < 40 ? IDX.TL8 : y < 125 ? IDX.TU5 : IDX.TL5;
  }
  // ---- the canopy from the trees: each crown's disc fills its cells with cover, base, top and bulk density
  const base = new Float32Array(N).fill(1e9), top = new Float32Array(N), dens = new Float32Array(N), cover = new Float32Array(N);
  const treesAt = new Map();   // cell -> trees standing in it
  forest.list.forEach((t, i) => {
    const info = manifest.trees[t.variant]; if (!info) return;
    // the canopy's base: where the fire can climb in, by the dead limbs and the young trees under them (ladder fuels), lower
    // than the live crown's base
    const H = info.height * t.scale, cbh = H * ({ douglas: 0.14, ponderosa: 0.28, subalpine: 0.04, lodgepole: 0.3, snag: 0.3, sapling: 0.02 }[info.species] ?? 0.2);
    const R = H * ({ douglas: 0.17, ponderosa: 0.2, subalpine: 0.11, lodgepole: 0.1, snag: 0.08, sapling: 0.2 }[info.species] ?? 0.15);
    const mass = (info.needles?.mass ?? 0) * 0.3 * t.scale * t.scale, vol = Math.PI * R * R * (H - cbh) / 3 + 1e-3;   // (the cards' mass overstates real foliage about threefold)
    const ci = Math.floor((t.x - ox) / dx), ck = Math.floor((t.z - oz) / dx), r = Math.ceil(R / dx);
    for (let b = ck - r; b <= ck + r; b++) for (let a = ci - r; a <= ci + r; a++) {
      if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
      const d = Math.hypot((a - ci) * dx, (b - ck) * dx); if (d > R) continue;
      const c = b * NX + a; cover[c] = Math.min(1, cover[c] + 0.85); base[c] = Math.min(base[c], cbh); top[c] = Math.max(top[c], H); dens[c] += mass / vol;
    }
    const c = ck * NX + ci; if (!treesAt.has(c)) treesAt.set(c, []); treesAt.get(c).push(i);
  });
  for (let c = 0; c < N; c++) { if (base[c] > 1e8) base[c] = 0; dens[c] = Math.min(0.25, dens[c]); }
  const P = { wind: { speed: 8, toward: 0 }, moisture: { d1: 0.04, d10: 0.05, d100: 0.07, herb: 0.35, woody: 0.7, foliar: 0.9 } };
  const makeSpread = () => createSpread({ nx: NX, nz: NZ, dx, origin: [ox, oz], height, fuel, models: MODELS, canopy: { base, density: dens, cover, height: top }, moisture: P.moisture, wind: P.wind, seed: 7, brands: 0.35, windReduction: 0.35 });   // (a steep, broken slope: the wind gets in under the trees)
  let spread = makeSpread();

  // ---- running it: fire time runs `pace` times real time; the page's clock (FIRE.clock) is real seconds since the burn began
  let fireT = 0, pace = 12, active = false, spots = 0;
  const fireTex = ground.fireTex, fd = ground.fireData;
  // cells whose flames are drawn, with when they caught (page clock) and how long they flame for: drawn by the page's own
  // clock, so a cell the fast-forwarded fire passes in a moment still flames a while where you can see it
  const burning = new Map();
  const extraFlames = [];   // flames others ask for this frame (the fire whirls): [x, y, z, height, width, t0, kind, seed]
  const treeL = new Float32Array(forest.list.length);   // each burning crown's flame length (Thomas, from its cell's intensity)
  let dirtyTex = false, texTimer = 0;
  const events = [];
  function onEvent(e, ago = 0) {
    const c = e.cell, now = U.fireClock.value - ago;
    if (e.kind === 'out') return;
    const I = spread.intensity[c], dur = 5 + Math.min(14, I / 150) + Math.random() * 3;
    if (ago < dur) burning.set(c, { t0: now, dur });
    fd[c * 4] = now; fd[c * 4 + 1] = spread.intensity[c] / 10000; fd[c * 4 + 2] = spread.severity[c]; fd[c * 4 + 3] = 1; dirtyTex = true;
    // trees standing here: the fire has reached their foot; a torching or crowning cell takes their crowns
    const ts = treesAt.get(c);
    if (ts) for (const i of ts) {
      const f = forest.fireOf(i); if (f[0] < 1e8) continue;
      const crownGoes = e.kind === 'crown' || e.kind === 'torch' ? 1 : 0, scorch = Math.min(30, spread.flame[c] * 4.5);
      forest.setFire(i, now + Math.random() * 1.5, crownGoes ? 1 : Math.min(0.9, scorch / 40), scorch);
      if (crownGoes) treeL[i] = spread.flame[c];
    }
    events.push(e);
  }
  function step(dt) {
    if (!active) return;
    fireT += dt * pace;
    for (const e of spread.advance(fireT)) onEvent(e);
    // flames out after their time; the ground's layer told it no longer flames there
    const now = U.fireClock.value;
    for (const [c, b] of burning) if (now - b.t0 > b.dur) { burning.delete(c); fd[c * 4 + 3] = 0; dirtyTex = true; }
    texTimer += dt;
    if (dirtyTex && texTimer > 0.25) { fireTex.needsUpdate = true; dirtyTex = false; texTimer = 0; }
    updateFlames();
    updateLights();
  }

  // ---- flames drawn at the front and on burning trees: instanced billboards with a procedural flame (noise-built tongues,
  // coloured by temperature, licking upward), added to the picture
  const CAP = 6000, geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const iA = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), iB = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); geo.setAttribute('iA', iA); geo.setAttribute('iB', iB); geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const flames = new THREE.Mesh(geo, flameMaterial()); flames.frustumCulled = false; flames.renderOrder = 8; flames.name = 'flames';
  scene.add(flames);
  function updateFlames() {
    let n = 0;
    const now = U.fireClock.value;
    // the front: one flame per 2 x 2 block of burning cells, as tall as the fire's flame length there
    const seen = new Set();
    for (const [c, b] of burning) {
      const i = c % NX, k = (c - i) / NX, key = (k >> 1) * 100000 + (i >> 1);
      if (seen.has(key) || n >= CAP - 400) continue; seen.add(key);
      const age = now - b.t0, life = Math.min(1, age / 1.2) * Math.min(1, (b.dur - age) / 3);
      const L = Math.max(0.3, Math.min(6, spread.flame[c])) * Math.max(0.15, life);
      const x = ox + (i + 0.5) * dx, z = oz + (k + 0.5) * dx;
      // (broken along the front: some blocks without a flame now, heights varying, so it is tongues and gaps, not a band)
      const hsh = ((c * 2654435761) >>> 0) / 4294967296, gap = (hsh + now * 0.15 * (0.5 + hsh)) % 1;
      if (L < 1.5 && gap < 0.35) continue;
      const hL = L * (0.7 + 0.6 * ((hsh * 7.3) % 1));
      iA.array.set([x, height[c] - 0.15, z, hL * 1.25 + 0.25], n * 4); iB.array.set([hL * 0.75 + 0.35, fd[c * 4], 1, ((c * 0.618) % 1)], n * 4); n++;
      void age;
    }
    // burning trees: flame sheets on the crown while it burns, reaching above it as far as the crown fire's flame length there
    // (Thomas 1963: 0.0266 I^(2/3) m, I in kW/m, from the spread), leaning with the wind (in the shader); three sheets a tree,
    // out of step, so a crown run's flames merge into a wall
    forest.list.forEach((t, i) => {
      const f = forest.fireOf(i); if (f[0] > 1e8 || f[1] < 0.5 || n >= CAP - 3) return;
      const since = now - f[0]; if (since < 1 || since > 40) return;
      const info = manifest.trees[t.variant], H = info.height * t.scale;
      const climb = Math.min(1, (since - 1) / 11), fade = since < 14 ? 1 : Math.exp(-(since - 14) / 8);
      const cbh = H * 0.3, top = cbh + (H - cbh) * climb;
      const Lc = Math.min(45, Math.max(H * 0.35, treeL[i] || H * 0.5)) * Math.min(1, climb * 1.4);
      const tall = (top - cbh * 0.7 + Lc * 0.75) * Math.max(0.2, fade);
      for (let k = 0; k < 3 && n < CAP; k++) {
        const a = i * 2.4 + k * 2.1, off = k ? H * 0.1 : 0;
        if (k === 0) {
          // the sheet through the crown
          iA.array.set([t.x, t.y + cbh * 0.7, t.z, tall], n * 4); iB.array.set([H * 0.46, f[0], 2, (i * 0.618) % 1], n * 4);
        } else {
          // tongues licking above the crown's top as far as the flame length, leaning with the wind (in the shader)
          const L = Lc * (0.75 + 0.3 * ((i * 7 + k) % 5) / 4) * Math.max(0.2, fade);
          iA.array.set([t.x + Math.sin(a) * off, t.y + top - H * 0.12, t.z + Math.cos(a) * off, L + H * 0.12], n * 4); iB.array.set([H * 0.28, f[0] + k * 0.4, 2, (i * 0.618 + k * 0.377) % 1], n * 4);
        }
        n++;
      }
    });
    for (const e of extraFlames) { if (n >= CAP) break; iA.array.set([e[0], e[1], e[2], e[3]], n * 4); iB.array.set([e[4], e[5], e[6], e[7]], n * 4); n++; }
    geo.instanceCount = n; iA.needsUpdate = iB.needsUpdate = true;
  }

  // ---- the fire's light: a few point lights at the fiercest burning near the camera
  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff7a30, 0, 90, 2); scene.add(l); return l; });
  let camRef = null;
  function updateLights() {
    if (!camRef) return;
    // the burning cells nearest the camera and fiercest, clustered into three
    const cand = [];
    for (const c of burning.keys()) { const i = c % NX, k = (c - i) / NX, x = ox + (i + 0.5) * dx, z = oz + (k + 0.5) * dx, d = Math.hypot(x - camRef.position.x, z - camRef.position.z); cand.push([spread.intensity[c] / (1 + d * d * 0.01), x, z, c]); }
    cand.sort((a, b) => b[0] - a[0]);
    const picked = [];
    for (const e of cand) { if (picked.length >= 3) break; if (picked.every(p => Math.hypot(p[1] - e[1], p[2] - e[2]) > 25)) picked.push(e); }
    const t = performance.now() / 1000;
    lights.forEach((l, j) => {
      const p = picked[j];
      if (!p) { l.intensity = 0; return; }
      const I = Math.min(1, spread.intensity[p[3]] / 3000), fl = 0.85 + 0.15 * Math.sin(t * 11 + j * 3) * Math.sin(t * 5.3 + j);
      l.position.set(p[1], height[p[3]] + 1.2 + I * 8, p[2]); l.intensity = (18 + 640 * I * I) * fl;   // (a creeping fire lights a few metres round it; a crown fire the slope)   // (enough to light the trunks and smoke orange; more flared the needles near it white)
    });
  }

  return {
    get spread() { return spread; }, flames, lights, events, P, canopy: { base, top, dens, cover }, treesAt, extraFlames,
    get active() { return active; }, get fireTime() { return fireT; }, get pace() { return pace; }, set pace(v) { pace = v; },
    get burningCount() { return burning.size; },
    burningCells: () => burning,
    isBurning: c => burning.has(c),
    // the fire's head: the flaming cell furthest down the wind (x, z), or null
    head() {
      const wx = Math.cos(P.wind.toward), wz = Math.sin(P.wind.toward); let best = null, bd = -Infinity;
      for (const c of burning.keys()) { const i = c % NX, k = (c - i) / NX, x = ox + (i + 0.5) * dx, z = oz + (k + 0.5) * dx, d = x * wx + z * wz; if (d > bd) { bd = d; best = [x, z]; } }
      return best;
    },
    // retardant on the ground ([{ cell, coverage L/m^2 }]): where it is thick enough for the fuel the line holds and the
    // flames it lands on go out (Daedala's spread decides)
    douse(list) {
      const r = spread.suppress(list, fireT);
      for (const e of r.out) { burning.delete(e.cell); fd[e.cell * 4 + 3] = 0; }
      if (r.out.length) dirtyTex = true;
      return r;
    },
    fuelAt(x, z) { const i = Math.floor((x - ox) / dx), k = Math.floor((z - oz) / dx), c = k * NX + i; return { model: MODELS[fuel[c]], base: base[c], top: top[c], dens: dens[c], cover: cover[c] }; },
    start(camera) { active = true; camRef = camera; },
    // the fire run on by `fireSeconds` at once, as if it had been burning all along at the pace `showPace` (fire seconds per
    // page second): what caught long ago has burned out and charred, what caught lately still flames (the tour's crown run
    // starts with the front already big and running)
    jump(fireSeconds, showPace = pace) {
      const target = fireT + fireSeconds;
      for (const e of spread.advance(target)) onEvent(e, Math.max(0, (target - e.t) / showPace));
      fireT = target; fireTex.needsUpdate = true;
    },
    stop() { active = false; },
    // the fire in progress finished at once, as if all this had happened `hoursAgo` hours ago (the tour's dawn)
    finishNow(hoursAgo = 6) {
      const shift = hoursAgo * 3600, now = U.fireClock.value;
      for (let c = 0; c < N; c++) if (fd[c * 4] < 1e8) { fd[c * 4] -= shift; fd[c * 4 + 3] = 0; }
      forest.shiftFire(-shift);
      for (const e of spread.advance(fireT + 3 * 3600)) {
        if (e.kind === 'out') continue;
        const c = e.cell, t = now - shift + (e.t - fireT) / 20;
        fd[c * 4] = t; fd[c * 4 + 1] = spread.intensity[c] / 10000; fd[c * 4 + 2] = spread.severity[c]; fd[c * 4 + 3] = 0;
        const ts = treesAt.get(c);
        if (ts) for (const i of ts) { const f = forest.fireOf(i); if (f[0] < 1e8) continue; const crownGoes = e.kind === 'crown' || e.kind === 'torch' || spread.severity[c] > 0.45 ? 1 : 0, sc = Math.min(30, spread.flame[c] * 4.5); forest.setFire(i, t, crownGoes ? 1 : Math.min(0.9, sc / 40), sc); }
      }
      // (by morning the crowns that were scorched through are bare: where the burn was severe, the trees stand as snags)
      // inside the burn every tree stands as a black snag (its needles burned or scorched and fallen); within 10 m of the
      // unburned edge they are scorched rust-brown instead
      const burnedAt = (ci, ck) => ci >= 0 && ck >= 0 && ci < NX && ck < NZ && fd[(ck * NX + ci) * 4] < 1e8;
      forest.list.forEach((tr, i) => {
        const f = forest.fireOf(i); if (f[0] > 1e8) return;
        const ci = Math.floor((tr.x - ox) / dx), ck = Math.floor((tr.z - oz) / dx);
        let edge = false; for (let b = -10; b <= 10 && !edge; b += 5) for (let a = -10; a <= 10 && !edge; a += 5) if (!burnedAt(ci + a, ck + b)) edge = true;
        if (edge) forest.setFire(i, f[0], Math.min(f[1], 0.4), 30); else forest.setFire(i, f[0], 1, 30);
      });
      burning.clear(); geo.instanceCount = 0; for (const l of lights) l.intensity = 0; active = false;
      fireTex.needsUpdate = true;
      return this.scar();
    },
    // the burned ground: its middle (weighted by severity), its extent, and the most severe part's middle
    scar() {
      let n = 0, sx = 0, sz = 0, hx = 0, hz = 0, hn = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let c = 0; c < N; c++) { if (fd[c * 4] > 1e8) continue; const x = ox + (c % NX) + 0.5, z = oz + Math.floor(c / NX) + 0.5, sv = fd[c * 4 + 2]; n++; sx += x; sz += z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); if (sv > 0.6) { hx += x; hz += z; hn++; } }
      if (!n) return null;
      return { centre: [sx / n, sz / n], severe: hn ? [hx / hn, hz / hn] : [sx / n, sz / n], min: [x0, z0], max: [x1, z1], cells: n };
    },
    // back to before any fire: a fresh spread, the ground's fire layer cleared, every tree whole
    reset() {
      spread = makeSpread(); fireT = 0; active = false; spots = 0; burning.clear(); events.length = 0;
      for (let c = 0; c < N; c++) { fd[c * 4] = 1e9; fd[c * 4 + 1] = 0; fd[c * 4 + 2] = 0; fd[c * 4 + 3] = 0; }
      fireTex.needsUpdate = true; geo.instanceCount = 0; for (const l of lights) l.intensity = 0;
      forest.resetFire();
    },
    // a whole fire at once (for the years after when none was watched): lit at (x, z), run until it goes out, everything it
    // reached put down as having burned `hoursAgo` hours before the page's clock
    burnOut(x, z, hoursAgo = 8) {
      this.reset(); this.ignite(x, z); active = false;
      const all = spread.advance(3 * 3600);
      const base = U.fireClock.value - hoursAgo * 3600;
      for (const e of all) {
        if (e.kind === 'out') continue;
        const c = e.cell, t = base + e.t / 20;
        fd[c * 4] = t; fd[c * 4 + 1] = spread.intensity[c] / 10000; fd[c * 4 + 2] = spread.severity[c]; fd[c * 4 + 3] = 0;
        const ts = treesAt.get(c);
        if (ts) for (const i of ts) { const crownGoes = e.kind === 'crown' || e.kind === 'torch' ? 1 : 0, sc = Math.min(30, spread.flame[c] * 4.5); forest.setFire(i, t, crownGoes ? 1 : Math.min(0.9, sc / 40), sc); }
      }
      fireTex.needsUpdate = true;
      // where the crowns burned (the middle of it), for the camera
      let cx = 0, cz = 0, n = 0; const crowns = []; for (const e of all) if (e.kind === 'crown') { cx += e.x; cz += e.z; n++; crowns.push(e); }
      // a point inside the crown fire's path, part way along it, and the direction it ran
      const mid = crowns[Math.floor(crowns.length * 0.35)] ?? { x, z }, far2 = crowns[Math.floor(crowns.length * 0.8)] ?? mid;
      return { events: all.length, crowns: n, centre: n ? [cx / n, cz / n] : [x, z], inside: [mid.x, mid.z], ahead: [far2.x, far2.z] };
    },
    // light it at (x, z), or at the nearest cell round it that can burn and has burnable ground round it
    ignite(x, z) {
      active = true;
      const ok = (cx, cz) => {
        const i = Math.floor((cx - ox) / dx), k = Math.floor((cz - oz) / dx); let n = 0;
        for (let b = k - 2; b <= k + 2; b++) for (let a = i - 2; a <= i + 2; a++) if (a >= 0 && b >= 0 && a < NX && b < NZ && fuel[b * NX + a] > IDX.NB8) n++;
        return n >= 18;
      };
      for (let r = 0; r < 30; r++) for (let a = 0; a < Math.max(1, r * 6); a++) {
        const ang = a / Math.max(1, r * 6) * Math.PI * 2, px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
        if (!ok(px, pz)) continue;
        const c = spread.ignite(px, pz, fireT);
        if (c >= 0) return c;
      }
      return -1;
    },
    setHeroBox(min, size) { HERO.min.value.set(min[0] + 1, min[1], min[2] + 1); HERO.max.value.set(min[0] + size[0] - 1, min[1] + size[1], min[2] + size[2] - 1); },
    setWind(speed, toward) { const k = Math.min(0.32, speed / 32); LEAN.value.set(Math.cos(toward) * k, 0, Math.sin(toward) * k); P.wind.speed = speed; P.wind.toward = toward; spread.setWind({ speed, toward }); U.wind.value.set(Math.cos(toward) * speed, 0, Math.sin(toward) * speed); },
    // (foliar moisture: late-summer foliage after weeks of drought, about 75 %, ripe for crowning)
    setDrought(d) { const m = { d1: 0.03 + 0.09 * (1 - d), d10: 0.04 + 0.1 * (1 - d), d100: 0.06 + 0.12 * (1 - d), herb: 0.3 + 0.9 * (1 - d), woody: 0.6 + 0.8 * (1 - d), foliar: 0.72 + 0.5 * (1 - d) }; Object.assign(P.moisture, m); spread.setMoisture(m); },
    firebreak(polyline, width = 3) { return spread.removeFuel(polyline, width); },
    // an ember landed hot at (x, z): the spread decides whether it catches (Schroeder's probability)
    get spreadNow() { return spread; },
    spot(x, z) { const r = spread.spot(x, z, fireT); if (r?.ignited) spots++; return r; },
    get spots() { return spots; },
    // embers off the burning crowns (many while they flare) and a few off the front
    throwEmbers(ef) {
      const now = U.fireClock.value;
      forest.list.forEach((t, i) => {
        const f = forest.fireOf(i); if (f[0] > 1e8 || f[1] < 0.5) return;
        const since = now - f[0]; if (since < 2 || since > 30) return;
        const H = manifest.trees[t.variant].height * t.scale, rate = since < 14 ? 1 : Math.exp(-(since - 14) / 6);
        if (Math.random() < rate * 0.5) ef.throw([t.x, t.y + H * (0.5 + 0.5 * Math.min(1, (since - 1) / 11)), t.z], Math.ceil(6 * rate), 10 + H * 0.3, H * 0.12);
      });
      let k = 0; for (const c of burning.keys()) { if (k++ > 40) break; if (Math.random() < 0.012 * Math.min(1, spread.intensity[c] / 800)) { const i = c % NX, kk = (c - i) / NX; ef.throw([ox + (i + 0.5) * dx, height[c] + 0.5, oz + (kk + 0.5) * dx], 1, 4, 0.6); } }
    },
    step,
  };
}

// a flame: a teardrop of noise-built tongues licking upward, white-yellow at its root, orange, red at its ragged tips;
// kind 1 a ground flame (wide, low), kind 2 a crown flame (tall, columnar)
const HERO = { min: uniform(new THREE.Vector3(1e9, 1e9, 1e9)), max: uniform(new THREE.Vector3(-1e9, -1e9, -1e9)) };
// the flames lean with the wind (their tops carried downwind: about tan = U / sqrt(g L), held under 40 degrees or so here)
const LEAN = uniform(new THREE.Vector3());
function flameMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4'), base = A.xyz, H = A.w, W = B.x, seed = B.w;
  const toCam = cameraPosition.sub(base), flat = normalize(vec3(toCam.x, 0, toCam.z)), right = vec3(flat.z, 0, flat.x.negate());
  const g = positionGeometry;
  // a crown's flame stands in front of the crown (toward the eye by half its width), so the needles do not hide it
  const fwd = flat.mul(W.mul(0.45).mul(step(1.5, B.z)));
  m.positionNode = base.add(fwd).add(right.mul(g.x.mul(W))).add(vec3(0, g.y.mul(H), 0)).add(LEAN.mul(H).mul(g.y.mul(g.y)));
  m.colorNode = Fn(() => {
    const p = uv(), t = time.mul(1.0).add(seed.mul(30.0)), kind = B.z;
    // the flame's body: narrowing as it rises, its edge eaten by noise scrolling up (tongues breaking off), flickering
    const n1 = mx_fractal_noise_float(vec3(p.x.mul(3.2).add(seed.mul(7.0)), p.y.mul(2.4).sub(t.mul(2.6)), t.mul(0.5)), 4, 2.0, 0.55);
    // (the fine tongues only where the flame is big on the screen: far off they would alias into glitter)
    const detail = smoothstep(40.0, 12.0, length(cameraPosition.sub(base)).div(max(H, 0.5)));
    const n2 = mx_noise_float(vec3(p.x.mul(10.0), p.y.mul(7.0).sub(t.mul(6.0)), seed.mul(3.0))).mul(detail);
    const x = p.x.sub(0.5).mul(2.0).add(n1.mul(0.45).mul(p.y.add(0.2)));
    const width = float(1).sub(p.y).pow(0.55).mul(0.9);
    // (fading in over its lower part: a crown's tongues stand in the crown, and their foot must never show as an edge)
    const body = smoothstep(width, width.mul(0.35), abs(x)).mul(smoothstep(0.0, mix(float(0.06), float(0.3), kind.sub(1).clamp(0, 1)), p.y));
    const cut = p.y.add(n2.mul(0.3)).add(n1.mul(0.35));
    const shape = body.mul(smoothstep(0.95, 0.35, cut)).max(0);
    // hottest low in the middle, cooling to red at the ragged tips
    const T = mix(float(850.0), float(1350.0), shape.mul(float(1).sub(p.y).pow(0.8)));
    const flick = sin(t.mul(9.0).add(seed.mul(20.0))).mul(0.12).add(0.9);
    // soft where it meets the ground or a trunk (no hard line where the card cuts into them)
    const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).x, cameraNear, cameraFar);
    // (soft over a metre for the litter's flames, several for a crown's: where a big flame sheet passes into a crown or the
    // slope it fades instead of being cut along a line)
    const soft = clamp(positionView.z.sub(sceneZ).div(mix(float(0.9), float(4.0), kind.sub(1).clamp(0, 1))), 0, 1);
    // inside the fine grid's box the gas itself is the flame: these step aside
    const b0 = A.xyz;
    const inside = step(HERO.min.x, b0.x).mul(step(b0.x, HERO.max.x)).mul(step(HERO.min.z, b0.z)).mul(step(b0.z, HERO.max.z));
    // (only near: from afar the fine grid's flames are too small to stand in for these)
    const near = smoothstep(90.0, 45.0, length(cameraPosition.sub(b0)));
    // the front's flames overlap (one a 2 m block, each wider than that): each one fainter, so the wall of them is not white
    return blackbodyChroma(T.add(290.0)).mul(shape.mul(shape)).mul(mix(mix(float(0.42), float(0.6), smoothstep(3.0, 1.0, H)), float(2.6), kind.sub(1)))   /* (a creeping fire's low flames stand alone: brighter each) */.mul(flick).mul(soft).mul(float(1).sub(inside.mul(near).mul(step(kind, 1.5)).mul(0.0)));   // (the fine grid no longer burns the ground's gas: the flame sheets always draw)   // (crown flames always: the fine grid is too small for a crown run)
  })();
  return m;
}
