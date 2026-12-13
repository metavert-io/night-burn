// Fire whirls: where the fire's heat meets the wind's shear (the flanks of a running fire, where the ambient wind slides past
// the hot updraft and the shear between them is tilted upright into a spinning column) a whirl stands up now and then: a
// twisting column of flame 20 to 40 m tall, a few metres across, spinning a couple of times a second, wandering downwind for
// ten or fifteen seconds and flinging embers out of its top. Drawn as flame sheets stacked up a helix that turns, and fed
// to the embers.
export function createWhirls({ burn, embers, ground, clock }) {
  const whirls = [];
  let next = 8;
  const [NX] = ground.dims, [ox, oz] = ground.origin;
  return {
    get count() { return whirls.length; }, get list() { return whirls; },
    reset() { whirls.length = 0; next = 8; },
    step(dt) {
      const now = clock.value, P = burn.P, w = P.wind, cells = burn.burningCells();
      // a new one on a flank, if the fire is big and the wind strong enough
      next -= dt;
      if (next <= 0 && cells.size > 120 && w.speed > 5 && whirls.length < 2) {
        next = 10 + Math.random() * 14;
        const wx = Math.cos(w.toward), wz = Math.sin(w.toward);
        let cx = 0, cz = 0, n = 0; for (const c of cells.keys()) { cx += c % NX; cz += Math.floor(c / NX); n++; } cx /= n; cz /= n;
        let best = -1, bs = -1;
        for (const c of cells.keys()) { const i = c % NX, k = Math.floor(c / NX), lat = Math.abs((i - cx) * -wz + (k - cz) * wx) * (0.7 + 0.6 * Math.random()); if (lat > bs) { bs = lat; best = c; } }
        if (best >= 0) {
          const x = ox + (best % NX) + 0.5, z = oz + Math.floor(best / NX) + 0.5;
          whirls.push({ x, z, t0: now, life: 10 + Math.random() * 6, H: 28 + Math.random() * 18, r: 1.4 + Math.random() * 1.2, spin: (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 5), seed: Math.random() });
        }
      }
      const extra = burn.extraFlames; extra.length = 0;
      for (let k = whirls.length - 1; k >= 0; k--) {
        const W = whirls[k], age = now - W.t0;
        if (age > W.life) { whirls.splice(k, 1); continue; }
        W.x += Math.cos(w.toward) * w.speed * 0.3 * dt + Math.sin(age * 0.7 + W.seed * 9) * 0.8 * dt;
        W.z += Math.sin(w.toward) * w.speed * 0.3 * dt + Math.cos(age * 0.6 + W.seed * 7) * 0.8 * dt;
        // grows, stands, then collapses
        const life = Math.min(1, age / 2.5) * Math.min(1, (W.life - age) / 3), H = W.H * life, y0 = ground.heightAt(W.x, W.z);
        // a thin column: flame sheets stacked up a turning helix, narrow at the foot, a little wider and wavering above
        const N = 16;
        for (let j = 0; j < N; j++) {
          const f = j / N, r = W.r * (0.5 + f * 1.4), a = W.spin * age + f * 7.0;
          extra.push([W.x + Math.cos(a) * r * 0.5, y0 + f * H, W.z + Math.sin(a) * r * 0.5, H / N * 2.4, 0.7 + f * 1.4, W.t0 + j * 0.11, 2, (W.seed + j * 0.37) % 1]);
        }
        // embers flung from the spinning top
        if (embers && Math.random() < dt * 8 * life) {
          const a = W.spin * age, top = [W.x, y0 + H * 0.9, W.z];
          embers.em.emit({ at: top, spread: [W.r, 2, W.r], velocity: [-Math.sin(a) * 9, 10, Math.cos(a) * 9], velocitySpread: [3, 4, 3], size: [0.004, 0.025], temperature: 950, life: [5, 14], n: 6 });
        }
      }
    },
  };
}
