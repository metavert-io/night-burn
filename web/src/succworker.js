// The years after the fire, run off the page's main thread: Daedala's succession over the burned ground, then every year's
// plants (and the snags' fall years) sent back.
import { createSuccession } from 'daedala/solvers/succession';
self.onmessage = e => {
  const o = e.data, t0 = performance.now();
  const sim = createSuccession(o.opts);
  sim.run(o.years);
  // the plants alive each year (fractional years are read in the page by growing between whole years)
  const years = [];
  for (let y = 0; y <= o.years; y++) years.push(sim.atArrays(y));
  self.postMessage({ years, snags: sim.snags, species: sim.species.map(s => s.name ?? s), ms: performance.now() - t0, cover: [10, 30, 60].map(y => sim.cover(Math.min(y, o.years), 'burned')) });
};
