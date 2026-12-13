// Birds: a flock of swallows hawking insects over the clearing in the evening (Daedala's boids: apart, in line, together,
// milling round a point over the trees, carried a little by the wind), gone to roost by night; the fire puts them to flight
// (its head is a predator to them); in the years after the burn they come back, more each year, wheeling over the open
// ground and the snags (woodpeckers and flycatchers follow a burn: the snags are full of beetles).
import * as THREE from 'three/webgpu';
import { attribute, vec3, float, mix, sin, cos, time, smoothstep, abs, instanceIndex, hash, uniform, length, normalize, cross, max, clamp, transformNormalToView, mx_noise_float } from 'three/tsl';
import { createBoids } from 'daedala/solvers/boids';

export function createBirds(renderer, { heightAt, centre, count = 70 }) {
  const [cx, cz] = centre, gy = heightAt(cx, cz);
  const flock = (at, r) => ({
    count, cruise: 8, minSpeed: 5, maxSpeed: 13, maxForce: 9, speedRate: 0.9, radius: 8, separation: 1.6, separate: 1.5, cohere: 0.25, align: 0.5,
    goal: at, goalWeight: 1, goalRadius: r, vortex: at, vortexRadius: r * 0.8, vortexSpeed: 7, vortexHeight: 8, vortexWeight: 0.5,
    floor: at[1] - 10, ceiling: at[1] + 22, wander: 2.2, fleeRadius: 60, flee: 6, beat: 0.9, idleBeat: 6, drift: 0.3,
  });
  const home = [cx, gy + 22, cz];
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const start = new Float32Array(count * 3); for (let k = 0; k < count; k++) start.set([cx + (rnd() - 0.5) * 40, home[1] + (rnd() - 0.5) * 10, cz + (rnd() - 0.5) * 40], k * 3);
  const W = { wind: uniform(new THREE.Vector3()) };
  const boids = createBoids(renderer, { species: [flock(home, 30)], positions: start, flow: () => W.wind, seed: 5 });
  // a swallow: slim body, forked tail, long pointed wings that beat from the shoulder; dark blue back, pale throat
  const geo = (() => {
    const body = new THREE.SphereGeometry(0.03, 8, 5).scale(0.8, 0.7, 2.6), head = new THREE.SphereGeometry(0.022, 7, 5).translate(0, 0.008, 0.07);
    const tail = s => new THREE.ConeGeometry(0.012, 0.09, 3).rotateX(-Math.PI / 2).rotateY(s * 0.25).scale(1, 0.3, 1).translate(s * 0.015, 0, -0.1);
    const wing = s => { const g = new THREE.BufferGeometry(), P = [0, 0, 0.03, s * 0.08, 0, 0.035, s * 0.19, -0.01, -0.03, s * 0.08, 0, -0.025, 0, 0, -0.025]; g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(s > 0 ? [0, 1, 3, 0, 3, 4, 1, 2, 3] : [0, 3, 1, 0, 4, 3, 1, 3, 2]); g.computeVertexNormals(); g.setAttribute('wing', new THREE.BufferAttribute(new Float32Array(5).fill(1), 1)); return g; };
    const parts = [body, head, tail(1), tail(-1)].map(g => { g = g.toNonIndexed(); g.computeVertexNormals(); g.setAttribute('wing', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1)); return g; });
    const all = [...parts, wing(1).toNonIndexed(), wing(-1).toNonIndexed()];
    const n = all.reduce((a, g) => a + g.attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), Wg = new Float32Array(n);
    let o = 0; for (const g of all) { if (!g.attributes.normal) g.computeVertexNormals(); P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); Wg.set(g.attributes.wing.array, o); o += g.attributes.position.count; }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('wing', new THREE.BufferAttribute(Wg, 1));
    return out;
  })();
  // drawn from the solver's buffers: along its velocity, banked by its turn, wings beating with its phase, gliding now and then
  // (drawn three times life size: a 30 cm bird is a speck at the distances the flock keeps)
  const bp = boids.buffers.pos.element(instanceIndex), bv = boids.buffers.vel.element(instanceIndex), ba = boids.buffers.aux.element(instanceIndex);
  const speed = length(bv.xyz), fwd = normalize(bv.xyz.div(max(speed, 1e-3)).add(vec3(0, 1e-4, 0)));
  const right0 = normalize(cross(fwd, vec3(0, 1, 0))), up0 = cross(right0, fwd);
  const bank = clamp(ba.x.mul(-0.35), -0.9, 0.9), cb = cos(bank), sb = sin(bank);
  const right = right0.mul(cb).add(up0.mul(sb)), up = up0.mul(cb).sub(right0.mul(sb));
  const L = attribute('position', 'vec3').mul(3), wingA = attribute('wing', 'float'), span = abs(L.x);
  const glide = smoothstep(0.4, 0.6, mx_noise_float(vec3(time.mul(0.4), hash(instanceIndex).mul(40.0), 0)).mul(0.5).add(0.5));
  const flap = sin(bv.w).mul(mix(float(0.9), float(0.08), glide));
  const ly = L.y.add(span.mul(flap).mul(wingA));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  m.positionNode = bp.xyz.add(right.mul(L.x)).add(up.mul(ly)).add(fwd.mul(L.z));
  const Ln = attribute('normal', 'vec3');
  m.normalNode = transformNormalToView(normalize(right.mul(Ln.x).add(up.mul(Ln.y)).add(fwd.mul(Ln.z))));
  m.colorNode = mix(vec3(0.03, 0.04, 0.07), vec3(0.55, 0.45, 0.38), smoothstep(-0.01, -0.03, L.y).mul(float(1).sub(wingA)));
  const mesh = new THREE.Mesh(geo, m); mesh.count = count; mesh.frustumCulled = false; mesh.name = 'birds';
  let shown = count, homeAt = null;
  return {
    mesh, boids,
    // each frame: how many are about (0..1 of the flock), where the fire's head is (they flee it), the wind; a new home to
    // wheel over (the years after: over the burn)
    step(dt, { share = 1, fire = null, wind = [0, 0], at = null } = {}) {
      const n = Math.round(count * Math.max(0, Math.min(1, share)));
      if (n !== shown) { mesh.count = shown = n; }
      mesh.visible = n > 0;
      if (!n) return;
      if (at && (!homeAt || Math.hypot(at[0] - homeAt[0], at[1] - homeAt[1]) > 1)) { homeAt = at; boids.setSpecies(0, flock([at[0], heightAt(at[0], at[1]) + 24, at[1]], 40)); }
      if (!at && homeAt) { homeAt = null; boids.setSpecies(0, flock(home, 30)); }
      if (fire) boids.setPredator(0, [fire[0], heightAt(fire[0], fire[1]) + 10, fire[1]], 80, [0, 0, 0]); else boids.setPredator(0, [0, -1e4, 0], 0, [0, 0, 0]);
      W.wind.value.set(wind[0] * 0.3, 0, wind[1] * 0.3);
      boids.step(Math.min(dt, 1 / 30));
    },
  };
}
