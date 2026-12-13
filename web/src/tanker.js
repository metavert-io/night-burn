// The air tanker. A four-engine tanker comes in low over the slope, opens its doors over a line laid ahead of the fire and
// lets its load go. The load is Daedala's 3D liquid (daedala/solvers/liquid): it pours from the doors as a coherent column,
// and in the air going past at 60 m/s it streams back behind the plane, stretches, thins and breaks into ligaments and drops
// by itself. That runs in the plane's own frame (it flies straight and level while the doors are open, so its frame is as
// good as the ground's; the air going by is a steady push backward), in a box of 12 x 14 x 5 m under the belly, and is
// drawn where the plane is. Each drop that leaves the box is handed to a pool of GPU particles (daedala/solvers/particles)
// as a few drops of the curtain, which fall with quadratic drag toward their terminal speed (big drops 9 m/s, fine ones 4,
// mist hanging in the air), are stripped to finer drops and mist by the airflow while it is fast, drift with the wind, are
// slowed and caught by the crowns they fall through (and drip on through them), and land. Where they land and what they
// catch on is counted on the GPU: that is the red stain on the ground and the trees, the coverage in litres per square
// metre that Daedala's fire spread uses to decide whether the line holds (the coverage each fuel needs, by the levels air
// tankers are asked for), and where it lands on flames, steam.
import * as THREE from 'three/webgpu';
import {
  Fn, If, float, int, uint, vec2, vec3, vec4, uniform, instancedArray, uv, cameraViewMatrix, cameraProjectionMatrix, cameraNear, cameraFar,
  select, clamp, max, min, mix, smoothstep, length, dot, exp, hash, floor, atomicAdd, Discard, screenUV, viewportDepthTexture,
  perspectiveDepthToViewZ, varying, instanceIndex,
} from 'three/tsl';
import { createLiquid } from 'daedala/solvers/liquid';
import { createLiquidSurface } from 'daedala/solvers/liquid-surface';
import { createParticles } from 'daedala/solvers/particles';

const SPEED = 62;                       // m/s over the ground while it drops
const DXL = 0.25, NXL = 48, NYL = 36, NZL = 20, COPIES = 4;
const DOOR_L = [1.6, 8.0, 2.5];        // the doors in the box (x back from the doors, y up, z across)
const DOOR_P = [0, -2.7, -0.9];        // the doors on the plane (its nose toward +z)
const DRAG_BACK = 7;                   // m/s^2: the air going by, pushing the falling column back (in the plane's frame)
const K = { big: 0.121, fine: 0.61, mist: 40, steam: 0.17 };   // quadratic drag g / v_terminal^2 (1/m): 9, 4, 0.5 m/s; steam rises ~2.7 m/s
const RET = [0.5, 0.085, 0.075];

export function createTanker(renderer, { scene, ground, forest, manifest, burn, U: PU }) {
  const [NX, NZ] = ground.dims, [ox, oz] = ground.origin, dx = ground.dx, [SX, SZ] = ground.stainDims;
  const U = {
    door: uniform(new THREE.Vector3()), back: uniform(new THREE.Vector3(-1, 0, 0)), across: uniform(new THREE.Vector3(0, 0, 1)), planeVel: uniform(new THREE.Vector3()),
    fdt: uniform(1 / 60), dt: uniform(1 / 60), time: uniform(0), wind: uniform(new THREE.Vector3()), pix: uniform(0.002),
    light: uniform(new THREE.Color(0.2, 0.2, 0.22)), glow: uniform(new THREE.Color(0, 0, 0)),
  };

  // ---- the plane
  const plane = makePlane();
  plane.visible = false; scene.add(plane);

  // ---- the load: the liquid in the plane's frame
  const liquid = createLiquid(renderer, {
    nx: NXL, ny: NYL, nz: NZL, dx: DXL, origin: [0, 0, 0], particles: 24000, pressure: 'multigrid', cycles: 3,
    gravity: [DRAG_BACK, -9.81, 0], sides: { x0: 'open', x1: 'open', y0: 'open', y1: 'open', z0: 'open', z1: 'open' }, maxSubsteps: 4,
  });
  // (a very large air tanker's load, about 28 m^3 over the line: some 8 m^3/s through the doors)
  const jet = liquid.addJet({ centre: DOOR_L, velocity: [0.6, -4.5, 0], radius: 0.75, on: false });
  // drawn where the plane is: its particles moved to the world each frame
  const NPL = liquid.NP, wpos = instancedArray(NPL, 'vec4');
  const doorL = vec3(...DOOR_L);
  const toWorld = l => U.door.add(U.back.mul(l.x)).add(vec3(0, l.y, 0)).add(U.across.mul(l.z));
  const place = Fn(() => {
    const P = liquid.buffers.pos.element(instanceIndex), l = P.xyz.sub(doorL);
    wpos.element(instanceIndex).assign(vec4(toWorld(l), P.w));
  })().compute(NPL);
  const surface = createLiquidSurface(renderer, { dx: DXL, NP: NPL, buffers: { pos: wpos } }, {
    color: [0.62, 0.1, 0.09], absorption: [2.0, 8, 8], refraction: 0.02, roughness: 0.3, radius: DXL * 1.1, smooth: DXL * 3, scale: 1.0,
  });
  surface.mesh.visible = false; scene.add(surface.mesh);

  // ---- the curtain: drops, fine drops, mist and steam (kinds 0..3)
  const heights = instancedArray(Float32Array.from(ground.heights), 'float').toReadOnly();
  const can = new Float32Array(NX * NZ * 2); for (let c = 0; c < NX * NZ; c++) { can[c * 2] = burn.canopy.top[c] > 0 ? burn.canopy.base[c] : 1e4; can[c * 2 + 1] = burn.canopy.top[c]; }
  const canopy = instancedArray(can, 'vec2').toReadOnly();
  const gStain = instancedArray(SX * SZ, 'uint').toAtomic(), cStain = instancedArray(SX * SZ, 'uint').toAtomic();
  const kOf = kind => select(kind.lessThan(0.5), float(K.big), select(kind.lessThan(1.5), float(K.fine), select(kind.lessThan(2.5), float(K.mist), float(K.steam))));
  const rnd = p => hash(p.x.mul(91.7).add(p.y.mul(13.3)).add(p.z.mul(57.1)).add(U.time.mul(7.77)));
  const pool = createParticles(renderer, {
    count: 150000, gravity: 9.81, onGround: 'die', batch: 2048,
    ground: { height: ground.heights, nx: NX, nz: NZ, dx, origin: [ox, 0, oz] },
    windNode: () => U.wind,
    // quadratic drag toward the wind (as a rate, held below 1/dt so the finest stay stable); steam rises
    forceNode: (p, v, kind) => {
      const sp = length(v.sub(U.wind)), rate = min(kOf(kind).mul(sp), float(0.9).div(U.dt));
      return vec4(select(kind.greaterThan(2.5), vec3(0, 9.81 + 1.2, 0), vec3(0)), rate);
    },
    // the airflow strips the big drops to fine ones and mist while it is fast (the first second or two)
    kindNode: (p, v, kind) => {
      const rel = length(v.sub(U.wind)), r = rnd(p);
      const r01 = smoothstep(14, 40, rel).mul(0.5).mul(U.dt), r02 = smoothstep(18, 45, rel).mul(1.0).mul(U.dt), r12 = smoothstep(10, 30, rel).mul(0.4).mul(U.dt);
      return select(kind.lessThan(0.5), select(r.lessThan(r02), float(2), select(r.lessThan(r02.add(r01)), float(1), float(0))),
        select(kind.lessThan(1.5), select(r.lessThan(r12), float(2), float(1)), kind));
    },
    // the crowns: drops slowed by the needles, some caught there (the trees' stain), the rest dripping through; landing on
    // the ground: counted where (the ground's stain and the coverage), then gone
    collideNode: (p, v, kind) => {
      const fi = floor(p.x.sub(ox).div(dx)), fk = floor(p.z.sub(oz).div(dx));
      If(fi.greaterThanEqual(0).and(fi.lessThan(NX)).and(fk.greaterThanEqual(0)).and(fk.lessThan(NZ)).and(kind.lessThan(2.5)), () => {
        const c = int(fk).mul(NX).add(int(fi)), h = p.y.sub(heights.element(c)), cn = canopy.element(c);
        const c2 = int(floor(fk.mul(0.5))).mul(SX).add(int(floor(fi.mul(0.5)))), r = rnd(p), drop = kind.lessThan(1.5);
        If(h.lessThan(0.25), () => {
          If(drop, () => { atomicAdd(gStain.element(c2), uint(1)); });
          p.y.assign(-1e4);
        }).ElseIf(h.greaterThan(cn.x).and(h.lessThan(cn.y)), () => {
          v.mulAssign(exp(select(drop, float(4.5), float(2.5)).mul(U.dt).negate()));
          const caught = select(kind.lessThan(0.5), float(0.3), select(drop, float(0.8), float(0.9))).mul(U.dt);
          If(r.lessThan(caught), () => { If(drop, () => { atomicAdd(cStain.element(c2), uint(1)); }); p.y.assign(-1e4); })
            .ElseIf(drop.and(r.lessThan(caught.add(U.dt.mul(1.2)))), () => { atomicAdd(cStain.element(c2), uint(1)); });
        });
      });
    },
  });
  // each drop leaving the liquid's box becomes a few drops of the curtain, where it is in the world, at its speed there
  const lo = DXL, hi = [NXL * DXL - DXL, NYL * DXL - DXL, NZL * DXL - DXL];
  const handOff = pool.emitter((k, rand) => {
    const i = k.div(COPIES), P = liquid.buffers.pos.element(i), Vl = liquid.buffers.vel.element(i), x = P.xyz, q = x.add(Vl.xyz.mul(U.fdt));
    const inside = x.x.greaterThan(lo).and(x.y.greaterThan(lo)).and(x.z.greaterThan(lo)).and(x.x.lessThan(hi[0])).and(x.y.lessThan(hi[1])).and(x.z.lessThan(hi[2]));
    const leaving = q.x.lessThan(lo).or(q.y.lessThan(lo)).or(q.z.lessThan(lo)).or(q.x.greaterThan(hi[0])).or(q.y.greaterThan(hi[1])).or(q.z.greaterThan(hi[2]));
    const l = x.add(vec3(rand(2), rand(3), rand(4)).sub(0.5).mul(DXL)).sub(doorL);
    const vel = U.back.mul(Vl.x).add(vec3(0, Vl.y, 0)).add(U.across.mul(Vl.z)).add(U.planeVel)
      // the wake's turbulence and the wingtips' vortices spread the curtain sideways (a line 15 to 25 m wide on the ground)
      .add(U.across.mul(rand(5).add(rand(8)).sub(1).mul(6))).add(vec3(rand(6), rand(7), rand(9)).sub(0.5).mul(vec3(2.5, 2, 2.5)));
    // (spread over the frame along its way: the drops leave all through it, not in one clump per frame)
    return { chance: select(P.w.greaterThan(0.5).and(inside).and(leaving), float(1), float(0)), at: toWorld(l).add(vel.mul(rand(10).sub(0.5).mul(U.fdt))), velocity: vel };
  }, { tries: NPL * COPIES, life: [30, 40], kind: 0 });
  // and the mist torn off it at once by the air going by: half as many again, as mist
  const handOffMist = pool.emitter((k, rand) => {
    const i = k.div(2), P = liquid.buffers.pos.element(i), Vl = liquid.buffers.vel.element(i), x = P.xyz, q = x.add(Vl.xyz.mul(U.fdt));
    const inside = x.x.greaterThan(lo).and(x.y.greaterThan(lo)).and(x.z.greaterThan(lo)).and(x.x.lessThan(hi[0])).and(x.y.lessThan(hi[1])).and(x.z.lessThan(hi[2]));
    const leaving = q.x.lessThan(lo).or(q.y.lessThan(lo)).or(q.z.lessThan(lo)).or(q.x.greaterThan(hi[0])).or(q.y.greaterThan(hi[1])).or(q.z.greaterThan(hi[2]));
    const l = x.add(vec3(rand(2), rand(3), rand(4)).sub(0.5).mul(DXL * 3)).sub(doorL);
    const vel = U.back.mul(Vl.x).add(vec3(0, Vl.y, 0)).add(U.across.mul(Vl.z)).add(U.planeVel.mul(0.55)).add(vec3(rand(5), rand(6), rand(7)).sub(0.5).mul(8));
    return { chance: select(P.w.greaterThan(0.5).and(inside).and(leaving), float(1), float(0)), at: toWorld(l), velocity: vel };
  }, { tries: NPL * 2, life: [20, 32], kind: 2 });
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), curtainMaterial(pool, U));
  curtain.count = pool.count; curtain.frustumCulled = false; curtain.renderOrder = 9; curtain.name = 'retardant'; curtain.visible = false;
  scene.add(curtain);

  // ---- flying it: a line on the ground [A, B] to cover; the path and the release worked out from where a drop lands
  let run = null, last = null, curtainTime = 0, busy = false, readTimer = 0, douseTimer = 0;
  const vol = liquid.Vp * 1000 / COPIES;   // litres a curtain drop carries
  const prevG = new Uint32Array(SX * SZ), prevC = new Uint32Array(SX * SZ), coverage = new Float32Array(SX * SZ), pending = new Set();
  // a big drop's fall: in the plane's frame through the box, then with drag in the wind; where it lands from the release
  function trajectory(alt, d, wind) {
    let t = 0, x = 0, y = 0, vx = 0.6, vy = -4.5;   // in the box: x back, y up (from the doors)
    while (y > -(DOOR_L[1] - lo) && t < 5) { vx += DRAG_BACK / 60; vy -= 9.81 / 60; x += vx / 60; y += vy / 60; t += 1 / 60; }
    const P = [SPEED * t - x, y + DOOR_P[1]], V = [SPEED - vx, vy];   // along the track (the plane's own way, less what it fell back), height from the plane
    let px = d[0] * P[0], pz = d[1] * P[0], py = alt + P[1], ux = d[0] * V[0], uz = d[1] * V[0], uy = V[1];
    const h = 1 / 60; let T = t;
    while (py > 0 && T < 60) {
      const rx = ux - wind[0], ry = uy, rz = uz - wind[2], s = Math.hypot(rx, ry, rz), k = (T - t < 1 ? K.big : 0.2) * s;   // (a share are stripped to finer drops in the first second)
      ux -= k * rx * h; uy -= (9.81 + k * ry) * h; uz -= k * rz * h; px += ux * h; py += uy * h; pz += uz * h; T += h;
    }
    // and a second or two dripping through the crowns, drifting
    return { dx: px + wind[0] * 1.5, dz: pz + wind[2] * 1.5, time: T + 1.5 };
  }
  function call({ A, B, approach = 1100, from = null } = {}) {
    if (run) return false;
    let d = [B[0] - A[0], B[1] - A[1]]; const L = Math.hypot(...d); d = d.map(v => v / L);
    // fly the line in the direction that brings it across the camera's view, if asked
    if (from && (from[0] - A[0]) * -d[1] + (from[1] - A[1]) * d[0] < 0) { [A, B] = [B, A]; d = d.map(v => -v); }
    // as high over the crowns as tankers drop (about 40 m), level along the whole line
    let top = 0; for (let s = 0; s <= L; s += 4) { const x = A[0] + d[0] * s, z = A[1] + d[1] * s, f = burn.fuelAt(x, z); top = Math.max(top, ground.heightAt(x, z) + Math.max(f.top, 30)); }
    const alt = top + 40, gLine = ground.heightAt(A[0] + d[0] * L / 2, A[1] + d[1] * L / 2);
    U.wind.value.copy(PU.wind.value).multiplyScalar(1.3);
    const w = U.wind.value, tr = trajectory(alt - gLine, d, [w.x, 0, w.z]);
    // released early by the drop's own throw and upwind by its drift, so it lands on the line
    const F = [A[0] - tr.dx, A[1] - tr.dz];
    run = last = { A, B, d, L, F, alt, s: -approach, t: 0, landT: tr.time, done: false };
    plane.visible = true; curtain.visible = true; curtainTime = 0; pending.clear();
    return true;
  }
  // the plane on its path: down the approach, level over the drop and for a few seconds after, then climbing away
  function pathAt(s) {
    const r = run, x = r.F[0] + r.d[0] * s, z = r.F[1] + r.d[1] * s, sc = r.L + SPEED * 3.2;
    let y = r.alt, slope = 0;
    if (s < -260) { const e = -260 - s; y += 0.11 * e * e / (e + 120); slope = -0.11 * e * (e + 240) / (e + 120) ** 2; }
    if (s > sc) { const e = s - sc; y += 0.0011 * e * e; slope = 0.0022 * e; }
    return { x, y, z, slope };
  }
  const tmp = new THREE.Vector3(), fwd = new THREE.Vector3();
  const dbs = new THREE.Vector2();
  function update(dt, camera) {
    U.time.value += dt; U.dt.value = dt; U.fdt.value = dt;
    U.wind.value.copy(PU.wind.value).multiplyScalar(1.3);   // (the wind over the crowns: stronger than at 20 ft)
    renderer.getDrawingBufferSize(dbs); U.pix.value = 2 / (dbs.y * camera.projectionMatrix.elements[5]);
    if (curtain.visible) { pool.step(dt); curtainTime += dt; }
    if (run) {
      const r = run; r.s += SPEED * dt; r.t += dt;
      const p = pathAt(r.s);
      plane.position.set(p.x, p.y, p.z);
      fwd.set(r.d[0], p.slope, r.d[1]).normalize();
      plane.lookAt(tmp.copy(plane.position).add(fwd));
      plane.userData.spin(dt, U.time.value);
      // the doors open over the line
      const open = r.s >= 0 && r.s <= r.L;
      jet.on = open;
      r.door = Math.max(0, Math.min(1, (r.door ?? 0) + (r.s >= -40 && r.s <= r.L + 60 ? 1 : -1) * dt * 2.5)); plane.userData.doors(r.door);
      const live = r.s >= -2 && r.s <= r.L + SPEED * 2.6;
      if (live) {
        U.door.value.set(p.x, p.y + DOOR_P[1], p.z).addScaledVector(fwd.set(r.d[0], 0, r.d[1]), DOOR_P[2]);
        U.back.value.set(-r.d[0], 0, -r.d[1]); U.across.value.crossVectors(U.back.value, new THREE.Vector3(0, 1, 0));
        U.planeVel.value.set(r.d[0] * SPEED, 0, r.d[1] * SPEED);
        handOff(); handOffMist();
        liquid.step(dt, 'auto');
        renderer.compute(place);
        surface.mesh.visible = true; surface.update(camera);
      } else surface.mesh.visible = false;
      if (r.s > r.L + 1600) { plane.visible = false; run = null; }
    }
    // what has landed: read back a few times a second while the curtain falls
    if (curtain.visible) {
      readTimer += dt; douseTimer += dt;
      if (readTimer > 0.3 && !busy) { readTimer = 0; readStains(); }
      if (douseTimer > 1.0 && pending.size) { douseTimer = 0; douse(); }
      if (!run && curtainTime > 45) { curtain.visible = false; douse(); }
    }
  }
  async function readStains() {
    busy = true;
    const [gb, cb] = await Promise.all([renderer.getArrayBufferAsync(gStain.value), renderer.getArrayBufferAsync(cStain.value)]);
    const g = new Uint32Array(gb), c = new Uint32Array(cb), sd = ground.stainData, now = PU.fireClock.value;
    // the deposit smoothed over a few metres (drops land in clusters; what covers the fuel is the spread of them): a 5 x 5
    // binomial blur of the counts
    const sm = smoothCounts(g);
    let changed = false;
    const steamAt = [];
    for (let j = 0; j < SX * SZ; j++) {
      if (g[j] !== prevG[j]) {
        const n = g[j] - prevG[j]; prevG[j] = g[j]; changed = true;
        coverage[j] = sm[j] * vol / 4;   // litres on a 2 x 2 m cell
        sd[j * 4] = coverage[j]; if (sd[j * 4 + 1] > 1e8) sd[j * 4 + 1] = now;
        pending.add(j);
        // on flames: steam
        const i2 = j % SX, k2 = (j - i2) / SX;
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const cc = (k2 * 2 + b) * NX + i2 * 2 + a; if (burn.isBurning(cc)) { steamAt.push([j, n]); break; } }
      }
      if (c[j] !== prevC[j]) { prevC[j] = c[j]; changed = true; }
    }
    if (changed) {
      // (the blur spreads each landing to its neighbours: refresh every cell the smoothed deposit reaches)
      for (let j = 0; j < SX * SZ; j++) if (sm[j] > 0 && Math.abs(sm[j] * vol / 4 - coverage[j]) > 1e-3) { coverage[j] = sm[j] * vol / 4; sd[j * 4] = coverage[j]; if (sd[j * 4 + 1] > 1e8) sd[j * 4 + 1] = now; pending.add(j); }
      ground.stainTex.needsUpdate = true; stainTrees(c);
    }
    for (const [j, n] of steamAt.slice(0, 60)) {
      const i2 = j % SX, k2 = (j - i2) / SX, x = ox + (i2 * 2 + 1) * dx, z = oz + (k2 * 2 + 1) * dx;
      pool.emit({ at: [x, ground.heightAt(x, z) + 0.4, z], spread: [1, 0.2, 1], velocity: [0, 1.5, 0], velocitySpread: [0.6, 0.5, 0.6], life: [7, 13], kind: 3, n: Math.min(10, 2 + n) });
      steamCount += Math.min(10, 2 + n);
    }
    busy = false;
  }
  let steamCount = 0;
  // the trees the drop came through: their crowns' share of what was caught round them
  const near = [];
  function stainTrees(c) {
    if (!near.length) forest.list.forEach((t, i) => near.push(i));
    for (const i of near) {
      const t = forest.list[i]; if (!(t.scale > 0)) continue;
      const i2 = Math.floor((t.x - ox) / dx / 2), k2 = Math.floor((t.z - oz) / dx / 2); if (i2 < 1 || k2 < 1 || i2 >= SX - 1 || k2 >= SZ - 1) continue;
      let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) n += c[(k2 + b) * SX + i2 + a];
      if (n > 0) forest.setStain(i, Math.min(1, n * vol / 36 / 5));
    }
  }
  // the coverage to the fire's spread (Daedala decides where it is enough): each 2 m cell's four cells
  const smA = new Float32Array(SX * SZ), smB = new Float32Array(SX * SZ), Kb = [1, 4, 6, 4, 1].map(v => v / 16);
  function smoothCounts(g) {
    for (let k = 0; k < SZ; k++) for (let i = 0; i < SX; i++) { let a = 0; for (let d = -2; d <= 2; d++) { const ii = Math.min(SX - 1, Math.max(0, i + d)); a += g[k * SX + ii] * Kb[d + 2]; } smA[k * SX + i] = a; }
    for (let k = 0; k < SZ; k++) for (let i = 0; i < SX; i++) { let a = 0; for (let d = -2; d <= 2; d++) { const kk = Math.min(SZ - 1, Math.max(0, k + d)); a += smA[kk * SX + i] * Kb[d + 2]; } smB[k * SX + i] = a; }
    return smB;
  }
  function douse() {
    if (!pending.size) return;
    const list = [];
    for (const j of pending) { const i2 = j % SX, k2 = (j - i2) / SX; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const ii = i2 * 2 + a, kk = k2 * 2 + b; if (ii < NX && kk < NZ) list.push({ cell: kk * NX + ii, coverage: coverage[j] }); } }
    pending.clear();
    const r = burn.douse(list); held += r.held; out += r.out.length;
  }
  let held = 0, out = 0;
  // the stain dried (the morning after)
  function dry() { const sd = ground.stainData; for (let j = 0; j < SX * SZ; j++) if (sd[j * 4 + 1] < 1e8) sd[j * 4 + 1] = -1e7; ground.stainTex.needsUpdate = true; }
  function reset() {
    run = null; plane.visible = false; curtain.visible = false; surface.mesh.visible = false; jet.on = false; pending.clear();
    const sd = ground.stainData; for (let j = 0; j < SX * SZ; j++) { sd[j * 4] = 0; sd[j * 4 + 1] = 1e9; } ground.stainTex.needsUpdate = true;
    coverage.fill(0); held = out = steamCount = 0;
    // (the GPU's counts only go up: what is there now becomes "nothing yet")
    Promise.all([renderer.getArrayBufferAsync(gStain.value), renderer.getArrayBufferAsync(cStain.value)]).then(([gb, cb]) => { prevG.set(new Uint32Array(gb)); prevC.set(new Uint32Array(cb)); });
  }
  // the shaders and the solver's passes built now (a stall in the middle of the burn otherwise)
  async function warm(camera) {
    liquid.step(1e-4, 1); handOff(); handOffMist(); renderer.compute(place); pool.step(1e-4);
    pool.emit({ at: [0, -9000, 0], n: 1, kind: 3, life: [0.01, 0.01] });
    surface.mesh.visible = true; curtain.visible = true; plane.visible = true;
    plane.position.copy(camera.position).add(new THREE.Vector3(0, -2000, 0));
    surface.update(camera);
    await renderer.compileAsync(scene, camera);
    surface.mesh.visible = false; curtain.visible = false; plane.visible = false;
  }
  return {
    plane, liquid, pool, surface, curtain, U, call, update, reset, dry, warm,
    // what has landed so far given to the fire at once (before the tour jumps to the morning)
    flush() { douse(); },
    // the drop over: the plane gone, the curtain and the load put away (what landed stays on the ground and the trees)
    finish() { run = null; plane.visible = false; curtain.visible = false; surface.mesh.visible = false; jet.on = false; pending.clear(); },
    // the curtain still in the air brought down at once (the tour cuts to the morning before it would have landed): its
    // particles stepped on quickly, then what landed read
    async settle(seconds = 12) { if (!curtain.visible) return; for (let k = 0; k < seconds / 0.1; k++) pool.step(0.1); busy = true; busy = false; await readStains(); },
    get active() { return !!run || curtain.visible; }, get run() { return run; }, get last() { return last; },
    // where the stain is (for checking the aim): cells over 0.3 L/m^2, litres on the ground, their extent and middle
    debugStain() {
      let n = 0, sum = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, cx = 0, cz = 0;
      for (let j = 0; j < SX * SZ; j++) { const c = coverage[j]; if (c <= 0) continue; const i2 = j % SX, k2 = (j - i2) / SX, x = ox + (i2 * 2 + 1) * dx, z = oz + (k2 * 2 + 1) * dx; sum += c * 4; cx += x * c; cz += z * c; if (c > 0.3) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } }
      const st = liquid.stats ? null : null; void st;
      return { cells: n, litres: Math.round(sum), x: [x0, x1], z: [z0, z1], mid: [cx / (sum / 4 || 1), cz / (sum / 4 || 1)], line: last && [(last.A[0] + last.B[0]) / 2, (last.A[1] + last.B[1]) / 2] };
    },
    get stats() { return { held, out, steam: steamCount, coverageMax: coverage.reduce((a, b) => Math.max(a, b), 0) }; },
    // where the plane is and how it moves (for its sound)
    get sound() {
      if (!run || !plane.visible) return null;
      // the load coming down: from a little before the first drops reach the crowns until the last have
      const tOpen = run.s / SPEED, k = Math.max(0, Math.min(1, (tOpen - run.landT * 0.7) / 1.5, (run.landT + run.L / SPEED + 4 - tOpen) / 3));
      const M = [(run.A[0] + run.B[0]) / 2, (run.A[1] + run.B[1]) / 2];
      return { pos: plane.position.toArray(), vel: [run.d[0] * SPEED, 0, run.d[1] * SPEED], doors: run.s >= 0 && run.s <= run.L, rain: k > 0 ? [M[0], ground.heightAt(M[0], M[1]) + 15, M[1], k] : null };
    },
  };
}

// The curtain drawn: drops as short streaks along their motion (never thinner than a pixel or so, so the curtain reads from
// afar), mist as wide soft puffs growing as they drift, steam as larger white puffs rising off the fire, all lit by the sky
// and by the fire under them, soft where they meet the ground.
function curtainMaterial(pool, U) {
  const P = pool.buffers.pos.toAttribute(), V = pool.buffers.vel.toAttribute(), Kd = pool.buffers.kind.toAttribute();
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const alive = V.w.greaterThan(0), age = P.w, f = clamp(age.div(max(V.w, 0.1)), 0, 1);
  const big = Kd.lessThan(0.5), drop = Kd.lessThan(1.5), mist = Kd.lessThan(2.5);
  const vc = cameraViewMatrix.mul(vec4(P.xyz, 1)).xyz, px = vc.z.negate().mul(U.pix);
  const size = select(big, max(float(0.05), px.mul(3.0)), select(drop, max(float(0.035), px.mul(2.2)), select(mist, min(age.mul(0.5).add(1.6), 8.0), min(age.mul(0.5).add(0.6), 7.0))));
  const vz = varying(vc.z, 'vRetZ'), vsz = varying(size, 'vRetSize');
  m.vertexNode = Fn(() => {
    const q = uv().mul(2).sub(1);
    const vv = cameraViewMatrix.mul(vec4(V.xyz, 0)).xyz.xy, sp = length(vv), dir = select(sp.greaterThan(1e-3), vv.div(max(sp, 1e-3)), vec2(0, 1));
    const streak = select(drop, max(size, sp.mul(0.03)), size);
    const side = vec2(dir.y.negate(), dir.x), off = dir.mul(q.y.mul(streak)).add(side.mul(q.x.mul(size)));
    return select(alive, cameraProjectionMatrix.mul(vec4(vc.add(vec3(off, 0)), 1)), vec4(0, 0, -2, 1));
  })();
  m.colorNode = Fn(() => {
    const q = uv().mul(2).sub(1), r2 = dot(q, q);
    If(r2.greaterThan(1), () => { Discard(); });
    const disc = float(1).sub(r2), puff = disc.mul(disc);
    // (the slurry is opaque and pale: it catches what light there is, the dawn sky's and the fire's)
    const ret = vec3(...RET), L = dot(vec3(U.light), vec3(0.3, 0.6, 0.1)), light = vec3(L, L, L).mul(3.2).add(0.12), glow = vec3(U.glow);
    const col = select(drop, ret.mul(light.mul(2.2)).add(glow.mul(0.5)), select(mist, mix(ret, vec3(0.95, 0.8, 0.8), 0.35).mul(light.mul(1.5)).add(glow.mul(0.35)), vec3(0.75, 0.75, 0.78).mul(light.mul(1.6)).add(glow.mul(float(1).sub(f).mul(1.6)))));
    // soft where a puff meets the ground or a trunk
    const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).x, cameraNear, cameraFar);
    const soft = clamp(vz.sub(sceneZ).div(max(vsz.mul(0.6), 0.05)), 0, 1);
    const a = select(big, disc.mul(0.85), select(drop, disc.mul(0.6), select(mist, puff.mul(0.24).mul(float(1).sub(f)).mul(smoothstep(0, 0.06, f)), puff.mul(0.16).mul(float(1).sub(f)).mul(smoothstep(0, 0.05, f)))));
    return vec4(col, a.mul(select(drop, float(1), soft)));
  })();
  return m;
}

// A four-engine high-wing tanker (no one's in particular): white over red, a red band at the tail, the tank's fairing
// under the belly, props as blurred discs, nav lights and strobes. Its nose is +z.
function makePlane() {
  const g = new THREE.Group(); g.name = 'tanker';
  // (livery: dark grey, lighter grey underneath, a red band round the tail and red wingtips; no markings)
  const white = new THREE.Color(0.11, 0.115, 0.12), red = new THREE.Color(0.42, 0.035, 0.03), dark = new THREE.Color(0.02, 0.025, 0.03), grey = new THREE.Color(0.2, 0.205, 0.21);
  const paint = (geo, fn) => { const p = geo.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) fn(p.getX(i), p.getY(i), p.getZ(i)).toArray(c, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); return geo; };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  // the fuselage: a lathe along z, the tail cone swept up
  const prof = [[0, 15], [0.7, 14.7], [1.35, 14.0], [1.8, 12.8], [2.0, 11.0], [2.05, 6], [2.05, -5], [1.85, -8], [1.4, -11], [0.8, -13.6], [0.35, -14.8], [0, -15.1]];
  const fus = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  fus.rotateX(Math.PI / 2);   // lathe axis y -> z (nose at +z)
  { const p = fus.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < -5) p.setY(i, p.getY(i) + (-5 - z) * 0.14); } fus.computeVertexNormals(); }
  paint(fus, (x, y, z) => (z > 11.2 && z < 13.4 && y > 0.55 && y < 1.4 ? dark : z < -8.5 && z > -10.5 ? red : y < -0.6 ? grey : white));
  g.add(new THREE.Mesh(fus, mat));
  // the wing: tapered, a little dihedral, on top of the fuselage
  const wing = new THREE.BoxGeometry(40, 0.5, 4.4, 24, 1, 1);
  { const p = wing.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), a = Math.abs(x) / 20, ch = 1 - 0.5 * a; p.setZ(i, p.getZ(i) * ch - a * 0.9); p.setY(i, p.getY(i) * (1 - 0.4 * a) + a * 0.7); } wing.computeVertexNormals(); }
  wing.translate(0, 2.05, 1.2); paint(wing, (x) => (Math.abs(x) > 18.5 ? red : white));
  g.add(new THREE.Mesh(wing, mat));
  // tail: fin and stabiliser
  const finShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-6.0, 0), new THREE.Vector2(-7.4, 6.8), new THREE.Vector2(-4.6, 6.8)]);
  const fin = new THREE.ExtrudeGeometry(finShape, { depth: 0.36, bevelEnabled: false }); fin.rotateY(-Math.PI / 2); fin.translate(0.18, 2.6, -8.2);
  paint(fin, (x, y) => (y > 7.6 ? red : white)); g.add(new THREE.Mesh(fin, mat));
  const stab = new THREE.BoxGeometry(15, 0.3, 3.0, 8, 1, 1);
  { const p = stab.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.abs(p.getX(i)) / 7.5; p.setZ(i, p.getZ(i) * (1 - 0.4 * a) - a * 1.0); } stab.computeVertexNormals(); }
  stab.translate(0, 3.4, -13.2); paint(stab, () => white); g.add(new THREE.Mesh(stab, mat));
  // the tank's fairing and its doors
  // the tank: a long rounded fairing under the belly, its doors two panels along the bottom that swing open to let the load go
  const tankProf = [[0, -5.6], [0.6, -5.2], [1.05, -4.2], [1.2, -2], [1.2, 2.6], [1.0, 4.0], [0.55, 4.8], [0, 5.0]];
  const tank = new THREE.LatheGeometry(tankProf.map(([r, z]) => new THREE.Vector2(r, z)), 18); tank.rotateX(Math.PI / 2); tank.scale(1.15, 0.55, 1); tank.translate(0, -2.0, -0.6);
  paint(tank, () => grey); g.add(new THREE.Mesh(tank, mat));
  const doors = [];
  for (const sd of [-1, 1]) {
    const hinge = new THREE.Group(); hinge.position.set(sd * 0.55, -2.62, -0.9); g.add(hinge);
    const panel = new THREE.BoxGeometry(0.55, 0.06, 5.2); panel.translate(-sd * 0.275, 0, 0); paint(panel, () => grey);
    hinge.add(new THREE.Mesh(panel, mat)); doors.push({ hinge, sd });
  }
  // four engines, their props as blurred discs
  const props = [];
  const discMat = new THREE.MeshBasicMaterial({ color: 0x202020, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  for (const x of [-12.4, -6.3, 6.3, 12.4]) {
    const nac = new THREE.CylinderGeometry(0.62, 0.78, 6.2, 16); nac.rotateX(Math.PI / 2); nac.translate(x, 1.35, 2.2); paint(nac, () => white); g.add(new THREE.Mesh(nac, mat));
    const sp = new THREE.ConeGeometry(0.5, 1.1, 16); sp.rotateX(Math.PI / 2); sp.translate(x, 1.35, 5.85); paint(sp, () => grey); g.add(new THREE.Mesh(sp, mat));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.25, 32), discMat); disc.position.set(x, 1.35, 5.6); g.add(disc);
    const hub = new THREE.Group(); hub.position.set(x, 1.35, 5.55);
    for (let b = 0; b < 4; b++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.05), bladeMat); bl.position.y = 1.1; const arm = new THREE.Group(); arm.rotation.z = b * Math.PI / 2; arm.add(bl); hub.add(arm); }
    g.add(hub); props.push(hub);
  }
  // lights: red on the left wingtip (+x with the nose at +z), green on the right, white strobes, a red beacon
  const lamp = (c, p, r = 0.18) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color: c })); m.position.set(...p); g.add(m); return m; };
  lamp(new THREE.Color(6, 0.2, 0.1), [20.1, 2.75, 0.2]); lamp(new THREE.Color(0.1, 5, 0.6), [-20.1, 2.75, 0.2]);
  const strobes = [lamp(new THREE.Color(1, 1, 1), [20.2, 2.75, -0.6], 0.14), lamp(new THREE.Color(1, 1, 1), [-20.2, 2.75, -0.6], 0.14), lamp(new THREE.Color(1, 1, 1), [0, 9.45, -15.2], 0.14)];
  const beacon = lamp(new THREE.Color(1, 0.1, 0.05), [0, -1.4, -4], 0.2);
  const landing = [lamp(new THREE.Color(8, 7.5, 6.5), [3.2, 1.6, 3.6], 0.22), lamp(new THREE.Color(8, 7.5, 6.5), [-3.2, 1.6, 3.6], 0.22)];
  for (const m of g.children) if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; }
  g.userData.doors = open => { for (const d of doors) d.hinge.rotation.z = d.sd * open * 1.3; };
  g.userData.spin = (dt, t) => {
    for (const p of props) p.rotation.z += dt * 2 * Math.PI * 17.3 * 0.37;   // (blades strobing near the frame rate: drawn slower than they turn)
    const on = (t % 1.1) < 0.06 || ((t + 0.15) % 1.1) < 0.06;
    for (const s of strobes) s.material.color.setScalar(on ? 30 : 0.2);
    beacon.material.color.setRGB(Math.max(0, Math.sin(t * 6)) * 8 + 0.1, 0.1, 0.05);
    void landing;
  };
  return g;
}
