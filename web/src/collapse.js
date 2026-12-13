// What the fire brings down while it burns. Limbs burned through break off the burning crowns and fall as rigid bodies
// (Daedala's rigid solver over Rapier: each a charred limb that tumbles through the air, hits the slope, bounces and rolls
// and comes to rest, glowing as it cools). Trees whose base has burned through topple: each a rigid rod about its foot
// (theta'' = 3 g sin(theta) / 2 H, the rate a falling pole gathers), coming to rest along the slope, with a crack and a burst
// of embers where the crown lands.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createRigidWorld } from 'daedala/solvers/rigid';
import { attribute, vec3, float, mix, smoothstep, exp, mx_noise_float, positionGeometry, time, max } from 'three/tsl';

export async function createCollapse(scene, { ground, forest, manifest, clock, audio, embers }) {
  await RAPIER.init();
  const world = createRigidWorld(RAPIER, { gravity: 9.81, size: 0.5, dt: 1 / 120, friction: 0.7, restitution: 0.15, linearDamping: 0.05, angularDamping: 0.6 });
  // the ground as a static mesh at 2 m over the burnable part of the valley (round the slope above the creek)
  const [NX, NZ] = ground.dims, [ox, oz] = ground.origin, S = 2, x0 = -200, x1 = 200, z0 = -260, z1 = 120;
  const nx = Math.floor((x1 - x0) / S) + 1, nz = Math.floor((z1 - z0) / S) + 1, V = new Float32Array(nx * nz * 3), I = new Uint32Array((nx - 1) * (nz - 1) * 6);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = x0 + i * S, z = z0 + k * S; V.set([x, ground.heightAt(x, z), z], (k * nx + i) * 3); }
  let q = 0; for (let k = 0; k + 1 < nz; k++) for (let i = 0; i + 1 < nx; i++) { const a = k * nx + i; I.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], q); q += 6; }
  world.addStatic(V, I);
  void NX; void NZ; void ox; void oz;

  // ---- limbs: a short charred cylinder each, instanced
  const CAP = 90;
  const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 7, 1);
  const iHot = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1); limbGeo.setAttribute('iHot', iHot);
  const limbMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const hot = attribute('iHot', 'float');
  const cracks = smoothstep(0.55, 0.8, mx_noise_float(positionGeometry.mul(vec3(18, 3, 18))).mul(0.5).add(0.5));
  limbMat.colorNode = mix(vec3(0.025, 0.022, 0.02), vec3(0.05, 0.045, 0.04), cracks);
  limbMat.emissiveNode = vec3(1.0, 0.3, 0.05).mul(cracks.mul(2.5).add(0.25)).mul(hot).mul(mx_noise_float(positionGeometry.mul(4).add(time.mul(0.7))).mul(0.3).add(0.85));
  const limbs = new THREE.InstancedMesh(limbGeo, limbMat, CAP); limbs.count = 0; limbs.frustumCulled = false; limbs.castShadow = true; limbs.name = 'falling-limbs';
  scene.add(limbs);
  const pieces = [];   // { k (rigid index), len, r, born }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(), Ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  function dropLimb(t, H, i) {
    if (pieces.length >= CAP) return;
    const len = 1.2 + Math.random() * 2.8, r = 0.035 + Math.random() * 0.06, a = Math.random() * Math.PI * 2, rr = H * (0.06 + Math.random() * 0.1), y = t.y + H * (0.35 + Math.random() * 0.45);
    // a limb along x (its points round an axis), set in the world at a random heading
    const pts = []; for (const s of [-0.5, 0.5]) for (let j = 0; j < 6; j++) { const b = j / 6 * Math.PI * 2; pts.push(s * len, Math.cos(b) * r, Math.sin(b) * r); }
    const local = Float32Array.from(pts), c = [t.x + Math.cos(a) * rr, y, t.z + Math.sin(a) * rr];
    const [k] = world.addPieces([{ local, c, density: 450 }], { velocity: [Math.cos(a) * 1.5, -0.5, Math.sin(a) * 1.5], angular: [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3] });
    pieces.push({ k, len, r, born: clock.value, tree: i, heading: a });
    audio?.crack?.(c, 0.25 + r * 3);
  }

  // ---- toppling trees
  const falling = [];   // { i, theta, omega, H, to }
  const rnd = i => ((Math.sin(i * 127.1) * 43758.5453) % 1 + 1) % 1;
  function topple(i, now) {
    const t = forest.list[i]; if (t.toppled) return;
    const H = manifest.trees[t.variant].height * t.scale;
    const windA = forest.windDir ?? 0, dir = windA + (rnd(i * 3.1) - 0.5) * 2.2;
    // at rest along the slope: the angle at which its top half meets the ground (see after.js)
    const h = H * 0.6, gx = t.x + Math.cos(dir) * h, gz = t.z + Math.sin(dir) * h, s = (ground.heightAt(gx, gz) - t.y) / h;
    t.toppled = true; t.fallDir = dir; t.fallTo = Math.max(0.5, Math.min(2.2, Math.PI / 2 - Math.atan(s) - 0.03)); t.fall = 0;
    falling.push({ i, theta: 0.03, omega: 0, H, to: t.fallTo, t0: now });
  }

  let acc = 0;
  return {
    limbs,
    get count() { return pieces.length; },
    // (for looking at them: the newest limb's place, the trees falling now)
    get lastLimb() { const p = pieces[pieces.length - 1]; if (!p) return null; const { t } = world.transform(p.k); return [t.x, t.y, t.z]; },
    get toppling() { return falling.map(F => F.i); },
    // bring down a burned tree near (x, z) now (for looking at one); returns its index or -1
    toppleNear(x, z) { let best = -1, bd = 1e9; forest.list.forEach((t, i) => { const f = forest.fireOf(i); if (f[0] > 1e8 || t.toppled || t.kind === 2) return; const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; best = i; } }); if (best >= 0) topple(best, clock.value); return best; },
    reset() {
      // (bodies stay in the world, parked far below: the next burn's limbs are new ones)
      for (const p of pieces) p.gone = true;
      pieces.length = 0; limbs.count = 0; falling.length = 0;
      for (const t of forest.list) { t.toppled = false; }
    },
    step(dt, now) {
      // limbs off the crowns burning now (a few a second over a crown run), trees that have burned through falling
      forest.list.forEach((t, i) => {
        const f = forest.fireOf(i); if (f[0] > 1e8) return;
        const since = now - f[0];
        if (f[1] >= 0.5 && since > 4 && since < 26 && Math.random() < dt * 0.035) dropLimb(t, manifest.trees[t.variant].height * t.scale, i);
        // about one burned tree in eight comes down (snags more), a minute or so after the fire reached it
        if (!t.toppled && since > 25 && f[1] >= 0.5 && rnd(i) < (t.kind === 1 ? 0.3 : 0.12) && since > 30 + rnd(i * 7.7) * 70) topple(i, now);
      });
      for (let k = falling.length - 1; k >= 0; k--) {
        const F = falling[k], t = forest.list[F.i];
        F.omega += 1.5 * 9.81 / F.H * Math.sin(F.theta) * dt; F.theta += F.omega * dt;
        if (F.theta >= F.to) {
          F.theta = F.to; t.fall = 1; falling.splice(k, 1);
          const L = F.H * 0.7, at = [t.x + Math.cos(t.fallDir) * L, ground.heightAt(t.x + Math.cos(t.fallDir) * L, t.z + Math.sin(t.fallDir) * L) + 1, t.z + Math.sin(t.fallDir) * L];
          audio?.crack?.(at, 1.6);
          embers?.throw(at, 40, 6, F.H * 0.15);
        } else t.fall = F.theta / F.to;
        forest.invalidate();
      }
      // the rigid world, at its own fixed step
      if (pieces.length) {
        acc += Math.min(dt, 0.05);
        while (acc >= 1 / 120) { world.step(); acc -= 1 / 120; }
        let n = 0;
        for (const p of pieces) {
          const { t: tt, q: qq } = world.transform(p.k);
          P.set(tt.x, tt.y, tt.z); Q.set(qq.x, qq.y, qq.z, qq.w);
          Q.multiply(Ry);   // (the cylinder stands along y; the limb lies along x)
          M.compose(P, Q, Sc.set(p.r, p.len, p.r));
          limbs.setMatrixAt(n, M); iHot.array[n] = Math.exp(-(now - p.born) / 25); n++;
        }
        limbs.count = n; limbs.instanceMatrix.needsUpdate = true; iHot.needsUpdate = true;
      }
    },
  };
}
