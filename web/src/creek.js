// The creek: Daedala's shallow water over a band along the valley floor, live. Springs feed it at the west end, it runs
// down its bed to the east and drains away there; it pools behind the bumps in its bed and riffles over the shallows, white
// where it runs fast and steep. Drawn as a surface over the wet cells: clear, brown-green with depth, the bed seen through
// it (bent by the surface), the sky and the trees mirrored at grazing angles, the sun's glint, ripples that run with the
// current.
import * as THREE from 'three/webgpu';
import { createSWE } from 'daedala/solvers/swe';
import { creekZ, channelCut } from './valleyfn.js';
import { Fn, attribute, vertexIndex, positionLocal, positionWorld, cameraPosition, screenUV, viewportSharedTexture, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar,
  varying, vec2, vec3, vec4, float, int, select, mix, max, min, clamp, abs, exp, pow, smoothstep, normalize, length, dot, reflect, time, mx_noise_float, mx_noise_vec3, uniform, positionView, transformNormalToView } from 'three/tsl';

export function createCreek(renderer, ground, plan, U, env) {
  const C = plan.CREEK, S = plan.SLOPE, dx = 0.5;
  const cz = x => creekZ(S, x);
  const x0 = C.x0, x1 = C.x1, z0 = S.creekZ - 36, z1 = S.creekZ + 36;
  const NX = Math.round((x1 - x0) / dx), NZ = Math.round((z1 - z0) / dx), N = NX * NZ;
  const bed = new Float32Array(N), source = new Float32Array(N), hold = new Float32Array(N).fill(-1), water = new Float32Array(N);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    const c = k * NX + i, x = x0 + (i + 0.5) * dx, z = z0 + (k + 0.5) * dx, d = Math.abs(z - cz(x));
    bed[c] = ground.heightAt(x, z) - channelCut(S, x, z) * 0.15;   // (heightAt already has the cut at 1 m; this sharpens it between)
    if (x < x0 + 5 && d < 2.5) source[c] = 0.5 / (5 * 5);   // half a cubic metre a second from the springs
    if (x > x1 - 3) hold[c] = 0.04;                          // it drains away at the east end
  }
  // start with the channel's low cells wet, so it settles quickly
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { const c = k * NX + i, x = x0 + (i + 0.5) * dx; if (Math.abs(z0 + (k + 0.5) * dx - cz(x)) < 1.5) water[c] = 0.15; }
  const sim = createSWE(renderer, { nx: NX, nz: NZ, dx, bed, water, source, hold, manning: 0.045, order: 2, dry: 1e-3, origin: [x0, z0], foam: { make: 0.6, life: 3, froude: [0.7, 1.4], slope: [0.15, 0.4] } });

  // the surface: a vertex per cell, at bed + depth where wet, tucked under the bed where dry
  const P = new Float32Array(N * 3), idx = [];
  for (let c = 0; c < N; c++) { P[c * 3] = x0 + ((c % NX) + 0.5) * dx; P[c * 3 + 1] = bed[c]; P[c * 3 + 2] = z0 + (Math.floor(c / NX) + 0.5) * dx; }
  // only the cells near the channel (the band is wider than the water ever gets)
  for (let k = 0; k + 1 < NZ; k++) for (let i = 0; i + 1 < NX; i++) { const x = x0 + (i + 1) * dx, z = z0 + (k + 1) * dx; if (Math.abs(z - cz(x)) > 9) continue; const a = k * NX + i; idx.push(a, a + NX, a + 1, a + 1, a + NX, a + NX + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('bed', new THREE.BufferAttribute(bed, 1)); geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, 0, S.creekZ), 220);
  const cellAt = (i, k) => clamp(k, 0, NZ - 1).mul(NX).add(clamp(i, 0, NX - 1));
  const vi = int(vertexIndex), ci = vi.mod(NX), ck = vi.div(NX), here = sim.watA.element(vi), h = here.x, b0 = attribute('bed', 'float');
  const wet = h.greaterThan(0.004);
  const etaAt = c => { const w = sim.watA.element(c); return select(w.x.greaterThan(0.004), sim.bed.element(c).add(w.x), float(-99)); };
  let sumE = float(0), sumW = float(0);
  for (const [a, b, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [1, -1, 1], [-1, 1, 1], [-1, -1, 1]]) {
    const e = etaAt(cellAt(ci.add(a), ck.add(b))), on = select(e.greaterThan(-50), float(w), float(0));
    sumE = sumE.add(e.mul(on)); sumW = sumW.add(on);
  }
  const eta = sumE.div(max(sumW, 1e-3));
  const y = select(wet, max(eta, b0.add(h.mul(0.5))), select(sumW.greaterThan(0), eta.sub(0.02), b0.sub(0.25)));
  const vDepth = varying(h, 'vDepth'), vVel = varying(select(wet, here.yz.div(max(h, 0.01)), vec2(0)), 'vVel'), vFoam = varying(select(wet, clamp(here.w.div(max(h, 1e-4)), 0, 1), float(0)), 'vFoam');
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: true, metalness: 0, roughness: 0.05, envMap: env?.texture ?? null });
  m.positionNode = vec3(positionLocal.x, y, positionLocal.z);
  // ripples that run with the current: two layers of noise advected along the flow, plus the wind's ruffle
  const flow = vVel, sp = length(flow);
  const q = positionWorld.xz, r1 = mx_noise_vec3(vec3(q.sub(flow.mul(time.mul(0.9))).mul(1.6), time.mul(0.6))), r2 = mx_noise_vec3(vec3(q.sub(flow.mul(time.mul(1.3))).mul(4.3), time.mul(1.1).add(7.0)));
  const rough = sp.mul(0.25).add(0.05).min(0.4);
  const nW = normalize(vec3(r1.x.mul(rough).add(r2.x.mul(0.06)), 1.0, r1.z.mul(rough).add(r2.z.mul(0.06))));
  m.normalNode = transformNormalToView(nW);
  // through the water: the bed, bent by the surface and darkened and tinted by the depth the light crosses
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fres = pow(float(1).sub(max(dot(viewDir, nW), 0)), 5.0).mul(0.9).add(0.03);
  const off = nW.xz.mul(0.04).mul(smoothstep(0.0, 0.3, vDepth));
  const behind = viewportSharedTexture(screenUV.add(off)).rgb;
  const absorb = exp(vDepth.mul(vec3(-3.2, -1.6, -1.3)));
  const deep = vec3(0.02, 0.035, 0.03);
  const under = mix(deep, behind, absorb);
  const foam = smoothstep(0.15, 0.6, vFoam.mul(mx_noise_float(vec3(q.sub(flow.mul(time)).mul(3.0), time)).mul(0.6).add(0.7)));
  m.colorNode = mix(vec3(0), vec3(0.75, 0.78, 0.76), foam);
  m.emissiveNode = under.mul(float(1).sub(fres)).mul(float(1).sub(foam));
  m.roughnessNode = mix(float(0.04), float(0.6), foam);
  m.opacityNode = smoothstep(0.003, 0.03, vDepth);
  const mesh = new THREE.Mesh(geo, m); mesh.name = 'creek'; mesh.renderOrder = 3; mesh.frustumCulled = false; mesh.receiveShadow = true;
  let snap = null, reading = false, frame = 0;
  return {
    sim, mesh,
    // the creek run before the first frame until it has filled its bed and found its course
    async settle(seconds, onProgress) {
      const steps = Math.round(seconds * 20);
      for (let k = 0; k < steps; k++) { sim.step(1 / 20, 12); if (k % 40 === 39) { await renderer.backend.device?.queue.onSubmittedWorkDone(); onProgress?.(k / steps); } }
    },
    step(dt) {
      sim.step(dt, 4);
      if (++frame % 30 === 0 && !reading) { reading = true; sim.readback().then(s => { snap = s; reading = false; }); }
    },
    // depth and flow at a point, from the last readback (for sound and for things carried)
    at(x, z) {
      if (!snap) return null;
      const i = Math.floor((x - x0) / dx), k = Math.floor((z - z0) / dx);
      if (i < 0 || k < 0 || i >= NX || k >= NZ) return null;
      const c = k * NX + i, hh = snap.h[c]; return { depth: hh, u: hh > 0.01 ? snap.hu[c] / hh : 0, v: hh > 0.01 ? snap.hv[c] / hh : 0 };
    },
    nearest(x, z) { return { x: Math.min(x1, Math.max(x0, x)), z: cz(Math.min(x1, Math.max(x0, x))) }; },
  };
}
