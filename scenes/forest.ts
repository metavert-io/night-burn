// The forest, tree by tree: a Poisson-disc scatter whose spacing swells into gaps and tightens into clumps (as old stands
// are), opening on the meadow, the rock and the dry lower slope; species by elevation and moisture with a few strays; snags
// standing among them; saplings in the gaps; logs lying where trees fell, mostly across the slope; boulders on the rocky
// ground. The old snag on the spur's knoll is placed by hand.
import { graph } from 'daedala';
import * as P from './plan.ts';
import { buildValley } from './valley.ts';

// species index order (shared with the page): douglas 0, ponderosa 1, subalpine 2, lodgepole 3, snag 4, sapling 5
export const ORDER = ['douglas', 'ponderosa', 'subalpine', 'lodgepole', 'snag', 'sapling'];

const forestCode = ({ input, params: { T, SNAG, VAR, ORDER }, randf, noise, smooth, detail }: any) => {
  const land = input(1), H = (x: number, z: number) => land.sample('height', x, z), L = (k: string, x: number, z: number) => land.sample(k, x, z);
  const half = [T.size[0] / 2 - 6, T.size[1] / 2 - 6], cx = T.center[0], cz = T.center[1];
  const rMin = 2.6, cell = rMin / Math.SQRT2, gx = Math.ceil(T.size[0] / cell), gz = Math.ceil(T.size[1] / cell), grid = new Int32Array(gx * gz).fill(-1);
  const out = { P: [] as number[], species: [] as number[], variant: [] as number[], rot: [] as number[], scale: [] as number[], kind: [] as number[] };
  const xs: number[] = [], zs: number[] = [], rs: number[] = [];
  // how far apart trees stand here (m): clumps and gaps, open on the dry low slope, none on the meadow or bare rock
  const spacing = (x: number, z: number) => {
    const y = H(x, z), rock = L('rock', x, z), meadow = L('meadow', x, z);
    if (meadow > 0.55 || rock > 0.85) return Infinity;
    const gap = smooth(0.58, 0.78, noise(x * 0.018, 1.7, z * 0.018)), clump = noise(x * 0.06, 3.1, z * 0.06);
    const low = smooth(40, 5, y);                       // the ponderosa slope is open
    return (3.6 + 2.6 * clump + 3 * low) * (1 + 3.5 * gap) * (1 + 3 * rock + 2.5 * meadow);
  };
  const ok = (x: number, z: number, r: number) => {
    const i = Math.floor((x - cx + T.size[0] / 2) / cell), k = Math.floor((z - cz + T.size[1] / 2) / cell), R = Math.ceil(r / cell) + 1;
    for (let b = Math.max(0, k - R); b <= Math.min(gz - 1, k + R); b++) for (let a = Math.max(0, i - R); a <= Math.min(gx - 1, i + R); a++) {
      const q = grid[b * gx + a]; if (q < 0) continue;
      const d = Math.hypot(xs[q] - x, zs[q] - z); if (d < Math.min(r, rs[q]) * 0.95) return false;
    }
    return true;
  };
  let snagTop = Infinity;   // (the old snag's top, once it stands)
  const put = (x: number, z: number, r: number) => { const q = xs.length; xs.push(x); zs.push(z); rs.push(r); grid[Math.floor((z - cz + T.size[1] / 2) / cell) * gx + Math.floor((x - cx + T.size[0] / 2) / cell)] = q; return q; };
  const add = (x: number, z: number, sp: number, kind: number, seed: number, height?: number) => {
    const name = ORDER[sp], v = VAR[name], k = Math.floor(randf(seed * 1.31) * v.count);
    let want = height ?? v.range[0] + (v.range[1] - v.range[0]) * randf(seed * 2.17);
    // on the rocky spur round the knoll the trees are stunted (thin soil, wind): none reaches as high as the old snag's top,
    // so it stands as the tallest thing there (and the lightning finds it)
    if (!height && Math.hypot(x - SNAG.x, z - SNAG.z) < 75) {
      const cap = snagTop - 7 - H(x, z);
      if (cap < Math.max(5, v.heights[k] * 0.72)) return;
      want = Math.min(want, cap);
    }
    out.P.push(x, H(x, z) - 0.15, z); out.species.push(sp); out.variant.push(k); out.rot.push(randf(seed * 3.7) * Math.PI * 2);
    out.scale.push(Math.min(height ? 1.45 : 1.2, Math.max(0.72, want / v.heights[k]))); out.kind.push(kind);
    if (height) snagTop = H(x, z) - 0.15 + v.heights[k] * out.scale[out.scale.length - 1];
  };
  // the old snag on the knoll first, so nothing crowds it
  put(SNAG.x, SNAG.z, 7);
  add(SNAG.x, SNAG.z, 4, 1, 0, SNAG.height);
  // dart throwing, many tries
  const tries = Math.floor(T.size[0] * T.size[1] / 4);
  for (let t = 0; t < tries; t++) {
    const x = cx - half[0] + randf(t * 2 + 0.11) * half[0] * 2, z = cz - half[1] + randf(t * 2 + 0.71) * half[1] * 2;
    const r = spacing(x, z);
    if (!Number.isFinite(r) || !ok(x, z, r)) continue;
    put(x, z, r);
    const y = H(x, z), wet = L('wet', x, z), j = randf(t * 5.3);
    // species by elevation, the wet ground favouring fir, a few of each anywhere
    let sp: number;
    if (randf(t * 7.9) < 0.065) sp = 4;
    else if (y < 38) sp = j < 0.68 - wet * 0.4 ? 1 : j < 0.95 ? 0 : 3;
    else if (y < 120) sp = j < 0.62 + wet * 0.2 ? 0 : j < 0.78 ? 1 : j < 0.9 ? 3 : 2;
    else sp = j < 0.48 ? 2 : j < 0.84 ? 3 : 0;
    add(x, z, sp, sp === 4 ? 1 : 0, t + 1);
  }
  const trees = xs.length;
  detail.trees = trees;
  // saplings in the gaps and under the canopy's edges
  for (let t = 0; t < tries / 3; t++) {
    const x = cx - half[0] + randf(t * 2 + 0.37) * half[0] * 2, z = cz - half[1] + randf(t * 2 + 0.93) * half[1] * 2;
    if (L('meadow', x, z) > 0.4 || L('rock', x, z) > 0.6) continue;
    if (!ok(x, z, 2.2) || randf(t * 3.3) > 0.2) continue;
    put(x, z, 1.5);
    add(x, z, 5, 2, t + 90001);
  }
  detail.saplings = xs.length - trees;
  return { P: out.P, attribs: { species: { type: 'i32', data: out.species }, variant: { type: 'i32', data: out.variant }, rot: out.rot, scale: out.scale, kind: { type: 'i32', data: out.kind } } };
};

// logs: trees that fell long ago, mostly across the slope or down it, some bridging hollows; each a centre, a direction, a
// length and a radius, and how rotten it is (0 sound .. 1 crumbling with moss)
const logCode = ({ input, params: { T }, randf, noise }: any) => {
  const land = input(1), H = (x: number, z: number) => land.sample('height', x, z);
  const P: number[] = [], dir: number[] = [], len: number[] = [], rad: number[] = [], rot: number[] = [];
  const half = [T.size[0] / 2 - 20, T.size[1] / 2 - 20];
  for (let t = 0; P.length / 3 < 700 && t < 40000; t++) {
    const x = T.center[0] - half[0] + randf(t * 2 + 0.3) * half[0] * 2, z = T.center[1] - half[1] + randf(t * 2 + 0.8) * half[1] * 2;
    if (land.sample('meadow', x, z) > 0.3 || land.sample('rock', x, z) > 0.5 || noise(x * 0.03, 5, z * 0.03) < 0.45) continue;
    const a = (randf(t * 4.1) < 0.6 ? 0 : Math.PI / 2) + (randf(t * 5.7) - 0.5) * 1.2, L = 6 + randf(t * 6.1) * 14;
    const dx = Math.cos(a), dz = Math.sin(a), y0 = H(x - dx * L / 2, z - dz * L / 2), y1 = H(x + dx * L / 2, z + dz * L / 2);
    const r = 0.14 + randf(t * 7.3) ** 2 * 0.3;
    P.push(x, (y0 + y1) / 2 + r * 0.7, z); dir.push(dx * L, y1 - y0, dz * L); len.push(L); rad.push(r); rot.push(randf(t * 8.9));
  }
  return { P, attribs: { dir: { type: 'f32x3', data: dir }, len, radius: rad, rot } };
};

export function buildForest(g: any, variants: Record<string, { count: number, heights: number[], range: number[] }>) {
  return g.once('forest', () => {
    const { land } = buildValley(g);
    const trees = g.generate('forest_trees', [land], { seed: 61, params: { T: P.TERRAIN, SNAG: P.SNAG, VAR: variants, ORDER }, code: forestCode });
    const logs = g.generate('forest_logs', [land], { seed: 67, params: { T: P.TERRAIN }, code: logCode });
    return { land, trees, logs };
  });
}

export default graph('night-burn-forest', g => {
  // variant heights as baked (approximately); the bake passes the real ones
  const variants = Object.fromEntries(Object.entries(P.SPECIES).map(([k, v]) => [k, { count: v.variants, heights: Array.from({ length: v.variants }, (_, i) => v.height[0] + (v.height[1] - v.height[0]) * ((i * 0.618 + 0.31) % 1)), range: v.height as unknown as number[] }]));
  const { trees, logs } = buildForest(g, variants);
  g.output(trees, logs);
  const area = P.TERRAIN.size[0] * P.TERRAIN.size[1] / 1e4;
  g.assert('stand_density', trees, { expect: [`detail.trees / ${area} > 150`, `detail.trees / ${area} < 450`], values: ['detail.trees', 'detail.saplings'] });
  g.assert('logs_lie', logs, { expect: ['points > 300'], values: ['points'] });
});
