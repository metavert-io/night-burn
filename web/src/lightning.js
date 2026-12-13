// Lightning: a bolt grown by Daedala's dielectric-breakdown leader (daedala/solvers/lightning) from the cloud base down to
// whatever the field picks (the tallest thing near the cloud's middle: the old snag on its knoll, more often than not), drawn
// as glowing ribbons: the stepped leader feeling its way down, branch by branch, then the return stroke lighting the whole
// channel white, then the restrikes flickering down the same path. The sky and the valley flash with each stroke; thunder
// follows, late by the distance (the speed of sound).
import * as THREE from 'three/webgpu';
import { createLightning, thunderDelay } from 'daedala/solvers/lightning';
import { attribute, positionGeometry, cameraPosition, vec3, vec4, float, normalize, cross, mix, smoothstep, step, uniform, max, exp, abs } from 'three/tsl';

export function createBolts(scene, { ground, forest, manifest }) {
  const U = { t: uniform(-1), slow: uniform(250), stroke: uniform(0) };   // t: ms since the leader set out (slowed `slow` times to be seen)
  let mesh = null, bolt = null, startedAt = -1, onStrike = null, struck = false, strokeTimes = [];
  // (the leader kept under the cloud's centre over the knoll: the old snag, the tallest thing on the spur, takes it)
  const opts = { cloud: 420, radius: 18, reach: 160, pull: 0.8 };
  function make(target, seed = 3) {
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    // what stands up near the target: the tallest trees round it, which ground the field
    const conductors = [];
    forest.list.forEach((t, i) => { const d = Math.hypot(t.x - target[0], t.z - target[1]); if (d > opts.reach) return; const H = manifest.trees[t.variant].height * t.scale; if (H < 18 && t.kind !== 1) return; conductors.push({ x: t.x, z: t.z, y0: t.y, top: t.y + H, radius: 0.6, tree: i }); });
    const y0 = ground.heightAt(target[0], target[1]);
    bolt = createLightning({ cloud: { y: y0 + opts.cloud, center: target, radius: opts.radius, pull: opts.pull }, groundAt: (x, z) => ground.heightAt(x, z), conductors, bounds: { min: [target[0] - 220, y0 - 40, target[1] - 220], max: [target[0] + 220, y0 + opts.cloud + 10, target[1] + 220] }, cell: 4, seed, current: 35 });
    bolt.conductors = conductors;
    // ribbons: four corners a segment, expanded across the view in the shader
    const n = bolt.points.length / 3, segs = [];
    for (let i = 0; i < n; i++) if (bolt.parent[i] >= 0) segs.push([bolt.parent[i], i]);
    const S = segs.length, A = new Float32Array(S * 4 * 3), B = new Float32Array(S * 4 * 3), side = new Float32Array(S * 4), W = new Float32Array(S * 4 * 3), idx = [];
    segs.forEach(([a, b], k) => {
      for (let c = 0; c < 4; c++) {
        const j = k * 4 + c;
        A.set(bolt.points.subarray(a * 3, a * 3 + 3), j * 3); B.set(bolt.points.subarray(b * 3, b * 3 + 3), j * 3);
        side[j] = c < 2 ? -1 : 1;
        W[j * 3] = bolt.width[b]; W[j * 3 + 1] = bolt.time[b]; W[j * 3 + 2] = bolt.main[b];
      }
      idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2);
    });
    // which end each corner is at (0 the parent end, 1 the child end)
    const end = new Float32Array(S * 4); for (let k = 0; k < S; k++) { end[k * 4] = 0; end[k * 4 + 1] = 1; end[k * 4 + 2] = 0; end[k * 4 + 3] = 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S * 4 * 3), 3));
    g.setAttribute('segA', new THREE.BufferAttribute(A, 3)); g.setAttribute('segB', new THREE.BufferAttribute(B, 3)); g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    g.setAttribute('wtm', new THREE.BufferAttribute(W, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1)); g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(target[0], y0 + 200, target[1]), 600);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const a = attribute('segA', 'vec3'), b = attribute('segB', 'vec3'), sd = attribute('side', 'float'), w = attribute('wtm', 'vec3'), e = attribute('end', 'float');
    const p = mix(a, b, e), dir = normalize(b.sub(a)), view = normalize(cameraPosition.sub(p)), across = normalize(cross(dir, view));
    const isMain = w.z, width = mix(float(0.12), float(0.55), isMain).mul(w.x.max(0.25)).mul(U.stroke.mul(1.5).add(1));
    m.positionNode = p.add(across.mul(sd).mul(width));
    // the leader reaches each point at its time; the strokes light the main channel; branches fade after the first stroke
    const reached = step(w.y.mul(U.slow), U.t);
    const leaderGlow = reached.mul(mix(float(0.6), float(0.25), isMain)).mul(exp(U.t.sub(w.y.mul(U.slow)).negate().div(900.0)).mul(0.7).add(0.3));
    const strokeGlow = U.stroke.mul(mix(float(0.15), float(1.0), isMain));
    // across the ribbon: a white-hot core and a blue-violet edge
    const across01 = attribute('side', 'float'), core = exp(across01.mul(across01).mul(-6.0));
    const tint = mix(vec3(0.45, 0.5, 1.0), vec3(1.0, 1.0, 1.0), core);
    m.colorNode = tint.mul(core.mul(0.8).add(0.2)).mul(leaderGlow.mul(2.0).add(strokeGlow.mul(14.0))).mul(w.x.max(0.3));
    mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.visible = false; scene.add(mesh);
    return bolt;
  }
  return {
    U, opts, make, get bolt() { return bolt; }, get mesh() { return mesh; },
    // strike at [x, z] (the field picks the exact spot); onStrike(strike, bolt) when the return stroke connects
    // prefer: a tree index the bolt should take (the director's take: seeds are tried until the field picks it, at most 16)
    strike(target, seed, cb, clockMs, prefer = -1) {
      // (prefer: a function of the struck conductor, or a tree index)
      const wants = typeof prefer === 'function' ? prefer : c => prefer < 0 || c?.tree === prefer;
      for (let k = 0; k < 16; k++) { make(target, seed + k); if (wants(bolt.conductors[bolt.strike.conductor])) break; }
      onStrike = cb; struck = false; startedAt = clockMs; mesh.visible = true;
      const leader = bolt.timing.leaderMs * U.slow.value;
      strokeTimes = [leader, ...bolt.timing.restrikes.map(r => leader + r * 2)];
      return bolt;
    },
    thunderDelay,
    // returns the flash (0..1) for the sky and the light
    update(clockMs) {
      if (!mesh || startedAt < 0) return 0;
      const ms = clockMs - startedAt; U.t.value = ms;
      let flash = 0;
      for (const st of strokeTimes) { const d = ms - st; if (d >= 0 && d < 260) flash = Math.max(flash, Math.exp(-d / 70) * (d < 40 ? 1 : 0.8 + 0.2 * Math.sin(d * 0.3))); }
      U.stroke.value = flash;
      if (!struck && ms >= strokeTimes[0]) { struck = true; onStrike?.(bolt.strike, bolt); }
      if (ms > strokeTimes[strokeTimes.length - 1] + 1500) { mesh.visible = false; startedAt = -1; }
      return flash;
    },
  };
}
