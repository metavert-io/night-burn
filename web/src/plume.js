// The smoke column above the fire: a crown fire's convection column rises hundreds of metres, far above what the coarse
// combustion grid holds, leaning downwind as the wind aloft takes it. Drawn as large soft puffs released over the burning
// crowns (and the front), rising fast at first and slowing, growing as they entrain air, drifting with a wind that
// strengthens with height; dark grey-brown, lit orange from below by the fire where they are low and dense.
import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, cameraPosition, uv, vec2, vec3, vec4, float, normalize, cross, dot, mix, smoothstep, exp, clamp, max, uniform, time, select, mx_fractal_noise_float, perspectiveDepthToViewZ, viewportDepthTexture, screenUV, cameraNear, cameraFar, positionView } from 'three/tsl';

export function createPlume(scene, { burn, forest, manifest, clock }) {
  const CAP = 320;
  const U = { ambient: uniform(new THREE.Color(0.2, 0.2, 0.22)), fire: uniform(0), glow: uniform(new THREE.Color(1.0, 0.38, 0.1)) };
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const iP = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), iQ = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); geo.setAttribute('iP', iP); geo.setAttribute('iQ', iQ); geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const A = attribute('iP', 'vec4'), Q = attribute('iQ', 'vec4'), c = A.xyz, R = A.w, f = Q.x, seed = Q.y, heat = Q.z, low = Q.w;
  const toCam = normalize(cameraPosition.sub(c)), right = normalize(cross(vec3(0, 1, 0), toCam)), up = cross(toCam, right);
  m.positionNode = c.add(right.mul(positionGeometry.x.mul(R))).add(up.mul(positionGeometry.y.mul(R)));
  const q = uv().mul(2).sub(1), r2 = dot(q, q);
  // a billow: fractal noise drifting slowly, cut by a soft round edge
  const n = mx_fractal_noise_float(vec3(q.mul(1.6).add(seed.mul(17.0)), time.mul(0.04).add(seed)), 4, 2.0, 0.55).mul(0.5).add(0.5);
  const dens = smoothstep(0.25, 0.75, n.sub(r2.mul(0.55))).mul(smoothstep(1.0, 0.55, r2));
  const fadeIn = smoothstep(0.0, 0.06, f), fadeOut = smoothstep(1.0, 0.55, f);
  // the fire's light from below: strongest low in the column, on the puffs' undersides
  const under = smoothstep(0.4, -0.8, q.y).mul(0.6).add(0.4);
  const lit = vec3(U.glow).mul(U.fire).mul(max(heat, 0.0)).mul(low).mul(under).mul(2.2);
  const smoke = mix(vec3(0.1, 0.09, 0.08), vec3(0.2, 0.19, 0.18), n).mul(vec3(U.ambient).mul(2.0).add(0.03));
  const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).x, cameraNear, cameraFar);
  const soft = clamp(positionView.z.sub(sceneZ).div(R.mul(0.5)), 0, 1);
  // (heat below zero: a thin morning wisp, pale in the sun, a third as dense)
  const thin = heat.lessThan(0.0);
  m.colorNode = vec4(select(thin, vec3(0.36, 0.35, 0.34).mul(vec3(U.ambient).mul(2.2).add(0.04)), smoke.add(lit)), dens.mul(fadeIn).mul(fadeOut).mul(select(thin, float(0.07), float(0.55))).mul(soft));
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'plume';
  scene.add(mesh);
  const puffs = [];
  let acc = 0, smoulder = null;   // (the morning after: thin, low smoke off the burned ground, no fire under it)
  function sources() {
    // the burning crowns (and a few front cells): where the column is fed
    const out = [], now = clock.value;
    forest.list.forEach((t, i) => { const fr = forest.fireOf(i); if (fr[0] > 1e8 || fr[1] < 0.5) return; const s = now - fr[0]; if (s < 0 || s > 50) return; out.push([t.x, t.y + manifest.trees[t.variant].height * t.scale, t.z, s < 16 ? 1 : Math.exp(-(s - 16) / 12)]); });
    return out;
  }
  return {
    mesh, U, get count() { return puffs.length; },
    reset() { puffs.length = 0; geo.instanceCount = 0; smoulder = null; },
    // the morning after: wisps rising slowly off the burned ground (burnedAt(x, z) says where it burned) and lying low
    smoulder(scar, burnedAt) { puffs.length = 0; smoulder = scar ? { scar, burnedAt } : null; },
    step(dt, wind, camera) {
      if (smoulder) {
        const { scar, burnedAt } = smoulder;
        acc += dt * 1.5;
        while (acc > 1 && puffs.length < CAP) {
          acc -= 1;
          for (let k = 0; k < 8; k++) {
            const x = scar.min[0] + Math.random() * (scar.max[0] - scar.min[0]), z = scar.min[1] + Math.random() * (scar.max[1] - scar.min[1]);
            if (!burnedAt(x, z)) continue;
            const y = burnedAt(x, z);
            puffs.push({ x, y: y + 0.5, z, y0: y, age: 0, life: 30 + Math.random() * 25, r: 1.5 + Math.random() * 1.5, seed: Math.random(), heat: 0, thin: true }); break;
          }
        }
      }
      const src = smoulder ? [] : sources();
      U.fire.value = Math.min(1.5, src.length / 40);
      // released at a rate set by how many crowns burn (the column's strength), a few a second at most
      acc += dt * Math.min(6, src.length * 0.12 + (burn.burningCount > 200 ? 0.6 : 0));
      while (acc > 1 && src.length && puffs.length < CAP) {
        acc -= 1;
        const s = src[Math.floor(Math.random() * src.length)];
        puffs.push({ x: s[0] + (Math.random() - 0.5) * 10, y: s[1] + 8, z: s[2] + (Math.random() - 0.5) * 10, y0: s[1], age: 0, life: 70 + Math.random() * 40, r: 14 + Math.random() * 8, seed: Math.random(), heat: s[3] });
      }
      if (!src.length && !smoulder) acc = 0;
      let n = 0;
      for (let k = puffs.length - 1; k >= 0; k--) {
        const p = puffs[k]; p.age += dt;
        if (p.age > p.life) { puffs.splice(k, 1); continue; }
        // buoyant rise slowing with height (entraining air), the wind stronger aloft carrying it over
        const hgt = p.y - p.y0, rise = p.thin ? 0.7 * Math.exp(-p.age / 30) + 0.25 : 2 + 13 * Math.exp(-p.age / 22), aloft = p.thin ? 0.7 : 1 + hgt / 250;
        p.y += rise * dt; p.x += wind[0] * aloft * dt; p.z += wind[1] * aloft * dt;
        p.r = p.thin ? Math.min(9, p.r + dt * 0.18) : Math.min(170, p.r + dt * (1.6 + hgt * 0.012));
      }
      // drawn back to front (farther first), so the soft puffs layer properly
      const C = camera.position; for (const p of puffs) p.d = (p.x - C.x) ** 2 + (p.y - C.y) ** 2 + (p.z - C.z) ** 2;
      const order = puffs.slice().sort((a, b) => b.d - a.d);
      for (const p of order) { if (n >= CAP) break; iP.array.set([p.x, p.y, p.z, p.r], n * 4); iQ.array.set([p.age / p.life, p.seed, p.thin ? -1 : p.heat, Math.exp(-(p.y - p.y0) / 160)], n * 4); n++; }
      geo.instanceCount = n; iP.needsUpdate = iQ.needsUpdate = true;
    },
  };
}
