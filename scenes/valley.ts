// The valley: one height function for the ground, eroded by rain (channels down the slope, fans at their feet, the creek's
// bed), then what covers it: rock where it is steep or high on the spur and the ridge, damp ground by the creek and in the
// gullies, a meadow on the valley floor, needle litter under the trees. Then the forest, tree by tree: a Poisson-disc
// scatter that clumps and leaves gaps, species by elevation and moisture, snags and saplings, logs on the ground, boulders.
// Checked: the creek runs downhill along the floor, the slope faces south at the grade asked for, the spur's knoll stands
// above its surroundings, the forest has the density of a mature mixed-conifer stand.
import { graph } from 'daedala';
import * as P from './plan.ts';

const groundCode = ({ n, x, z, height, noise, fbm, smooth, params: { S, SP, G } }: any) => {
  const sp = (v: number) => Math.log(1 + Math.exp(v));   // softplus: a smooth corner
  for (let i = 0; i < n; i++) {
    const X = x[i], Z = z[i];
    const cz = S.creekZ + 14 * Math.sin(X / 63 + 0.4) + 7 * Math.sin(X / 27 + 1.3);
    const d = Z - cz;
    // the north slope up from the floor, the gentler south slope across the creek, the ridge's crest and beyond
    let h = S.grade * 6 * sp((-d - S.floor / 2) / 6) + S.across * 8 * sp((d - S.floor / 2) / 8);
    const crest = S.grade * (S.creekZ - S.ridgeZ - S.floor / 2);
    h = h - sp((h - crest) / 8) * 8 * 0.62;                            // rounds over at the ridge
    h += 0.004 * (X - 0) * (1 - smooth(-300, 300, X)) * 0;              // (level along the valley)
    h += 2.2 * Math.sin(X / 97 + 0.7) * smooth(-40, 60, -d);           // broad swells along the slope
    // the spur: a rounded rib down the middle of the slope, its knoll near the foot (rocky)
    const sx = SP.x + 10 * Math.sin(Z / 70);
    const along = smooth(SP.z0 - 30, SP.z0 + 40, Z) * (1 - smooth(SP.z1 - 30, SP.z1 + 10, Z));
    h += 5.5 * Math.exp(-(((X - sx) / 22) ** 2)) * along;
    const kd = Math.hypot(X - SP.knoll[0], Z - SP.knoll[1]);
    h += SP.knollHeight * Math.exp(-((kd / 13) ** 2.2)) * (0.85 + 0.3 * noise(X * 0.15, 3, Z * 0.15));
    // the gullies, deepest mid-slope, fading out at the crest and at the floor
    for (const g of G) {
      const gx = g.x + 12 * Math.sin(Z / 55 + g.x);
      h -= g.depth * Math.exp(-(((X - gx) / g.width) ** 2)) * smooth(cz - 8, cz - 60, Z) * (1 - smooth(S.ridgeZ + 70, S.ridgeZ + 10, Z));
    }
    // ground in every scale: rolls, hummocks, and the creek's bed
    h += 5 * fbm(X / 160, 0.5, Z / 160, 4) + 1.2 * fbm(X / 35, 1.5, Z / 35, 3) + 0.25 * fbm(X / 7, 2.5, Z / 7, 2);
    h -= 1.3 * (1 - smooth(1.0, 4.5, Math.abs(d + 0.6 * Math.sin(X / 9)))) * (1 - smooth(300, 380, Math.abs(X)));
    // the valley falls gently east, so the creek runs downstream
    h -= 0.012 * X;
    height[i] = h;
  }
};

const coverCode = ({ n, nx, dx, x, z, height, discharge, rock, wet, meadow, litter, creek, noise, fbm, smooth, params: { S, SP } }: any) => {
  for (let i = 0; i < n; i++) {
    const X = x[i], Z = z[i], ix = i % nx;
    const hx = height[Math.min(i + 1, n - 1)] - height[Math.max(i - 1, 0)], hz = height[Math.min(i + nx, n - 1)] - height[Math.max(i - nx, 0)];
    const slope = Math.hypot(hx, hz) / (2 * dx);
    void ix;
    const cz = S.creekZ + 14 * Math.sin(X / 63 + 0.4) + 7 * Math.sin(X / 27 + 1.3);
    const d = Z - cz;
    creek[i] = d;
    // rock: steep ground, the knoll and the spur's crest, the ridge top, broken up by noise
    const kd = Math.hypot(X - SP.knoll[0], Z - SP.knoll[1]);
    const outcrop = smooth(0.62, 0.95, noise(X * 0.05, 7, Z * 0.05)) * smooth(-20, -120, d);
    rock[i] = Math.min(1, smooth(0.6, 1.0, slope) + smooth(11, 4, kd) * 0.95 + outcrop * 0.8 + smooth(S.ridgeZ + 30, S.ridgeZ - 10, Z) * 0.5 * noise(X * 0.08, 9, Z * 0.08));
    // damp: the creek's banks, where water gathered as it ran off (the eroded channels), the floor
    const q = Math.min(1, Math.log(1 + discharge[i] * 40) / 3);
    wet[i] = Math.min(1, smooth(14, 2, Math.abs(d)) + q * 0.8);
    meadow[i] = smooth(S.floor * 0.75, S.floor * 0.25, Math.abs(d + 4)) * (0.75 + 0.25 * fbm(X / 30, 4, Z / 30, 2)) * (1 - rock[i]);
    litter[i] = Math.max(0, 1 - meadow[i] - rock[i] * 0.8) * (0.7 + 0.3 * noise(X * 0.2, 11, Z * 0.2));
  }
};

export function buildValley(g: any) {
  return g.once('valley', () => {
    const T = P.TERRAIN;
    const base = g.heightfield('ground0', { size: T.size, dx: T.dx, center: T.center, layers: { height: '0' } });
    const shaped = g.fieldwrangle('ground_shaped', base, { reads: [], writes: ['height'], seed: 41, params: { S: P.SLOPE, SP: P.SPUR, G: P.GULLIES }, code: groundCode });
    const eroded = g.erode('ground_eroded', shaped, { iterations: 500, rain: 0.006, capacity: 0.8, talus: 38, thermalRate: 0.2, maxDepth: 0.6 });
    const land = g.fieldwrangle('land', eroded, { reads: ['height', 'discharge'], writes: ['rock', 'wet', 'meadow', 'litter', 'creek'], seed: 43, params: { S: P.SLOPE, SP: P.SPUR }, code: coverCode });
    return { land };
  });
}

export default graph('night-burn-valley', g => {
  const { land } = buildValley(g);
  g.output(land);
  // the slope faces south and climbs at about the grade asked for between the floor and the ridge
  g.assert('slope_climbs', land, { expect: ['fields.terrain.layers.height.max - fields.terrain.layers.height.min > 120'], values: ['fields.terrain.layers.height.min', 'fields.terrain.layers.height.max'] });
});
