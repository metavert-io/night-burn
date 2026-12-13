// Bake Night Burn for the page: cook the scenes with Daedala and write web/public/data/*.bin and manifest.json.
//   node bake.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { graph, cook, triangulate, closeGpu, recordOutput } from 'daedala';
import { SPECIES } from './scenes/plan.ts';
import { buildTrees } from './scenes/trees.ts';
import { buildForest, ORDER } from './scenes/forest.ts';
import * as PLAN from './scenes/plan.ts';

const OUT = new URL('./web/public/data/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const t0 = performance.now();
const cacheDir = new URL('./.daedala/cache/', import.meta.url).pathname;
// first the trees (the forest needs each variant's real height to scale them)
const GT = graph('night-burn-trees-bake', g => { const t = buildTrees(g); g.output(...Object.values(t).flatMap((v) => [v.wood, v.needles, v.nodes, v.midWood, v.midNeedles].filter(Boolean))); });
const { values } = await cook(GT, { cacheDir });
const variantHeight = name => { const P = values.get(`${name}_nodes`).P; let lo = Infinity, hi = -Infinity; for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); } return hi - lo; };
const VAR = Object.fromEntries(ORDER.map(sp => [sp, { count: SPECIES[sp].variants, heights: Array.from({ length: SPECIES[sp].variants }, (_, k) => variantHeight(`${sp}_${k}`)), range: SPECIES[sp].height }]));
const GF = graph('night-burn-forest-bake', g => { const f = buildForest(g, VAR); g.output(f.land, f.trees, f.logs); });
const forest = await cook(GF, { cacheDir });
const files = {};
// from: { graph, nodes } a pack is made from, for output provenance (.daedala/outputs.json, `daedala outputs`)
const write = (name, arrays, from = []) => {
  let off = 0; const parts = [], index = {};
  for (const [k, a] of Object.entries(arrays)) {
    const buf = Buffer.from(a.buffer, a.byteOffset, a.byteLength); index[k] = { offset: off, length: a.length, type: a.constructor.name }; parts.push(buf); off += buf.byteLength;
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
  }
  writeFileSync(OUT + name + '.bin', Buffer.concat(parts)); files[name] = { file: name + '.bin', bytes: off, arrays: index };
  recordOutput(OUT + name + '.bin', from);
};
// a mesh as shared points with chosen point attributes, triangulated
function mesh(geo, attrs = []) {
  const { tri } = triangulate(geo), idx = Uint32Array.from(tri, v => geo.vertPoint[v]), out = { position: Float32Array.from(geo.P), index: idx };
  if (geo.points.has('N')) out.normal = Float32Array.from(geo.points.data('N'));
  for (const a of attrs) out[a] = Float32Array.from(geo.points.data(a));
  return out;
}
const pts = (geo, attrs) => Object.fromEntries([['P', Float32Array.from(geo.P)], ...attrs.map(a => [a, Float32Array.from(geo.points.data(a))])]);
const trees = {};
for (const sp of Object.keys(SPECIES)) for (let k = 0; k < SPECIES[sp].variants; k++) {
  const name = `${sp}_${k}`, wood = values.get(`${name}_wood`), nd = values.get(`${name}_needles`), nodes = values.get(`${name}_nodes`);
  write(`tree_${name}_wood`, mesh(wood, ['curveu', 'curvev', 'pscale', 'height', 'arc', 'branch', 'dead', 'order', 'fuelclass']), { graph: GT, nodes: [`${name}_wood`] });
  if (nd) write(`tree_${name}_needles`, pts(nd, ['axis', 'N', 'size', 'variant', 'h', 'path', 'order', 'mass', 'depth', 'Nc']), { graph: GT, nodes: [`${name}_needles`] });
  write(`tree_${name}_wood_mid`, mesh(values.get(`${name}_tubes_mid`), ['curveu', 'curvev', 'pscale', 'height', 'arc', 'branch', 'dead']), { graph: GT, nodes: [`${name}_tubes_mid`] });
  if (nd) { const m = values.get(`${name}_cards_mid`); write(`tree_${name}_needles_mid`, pts(m, ['axis', 'N', 'size', 'variant', 'h', 'depth', 'Nc']), { graph: GT, nodes: [`${name}_cards_mid`] }); }
  const bb = [Infinity, -Infinity]; for (let i = 1; i < nodes.P.length; i += 3) { bb[0] = Math.min(bb[0], nodes.P[i]); bb[1] = Math.max(bb[1], nodes.P[i]); }
  trees[name] = { species: sp, height: bb[1] - bb[0], radius: nodes.points.data('pscale')[0], wood: wood.detail.fuel, needles: nd?.detail.fuel ?? null, style: SPECIES[sp].style };
}
// the valley: its layers at 1 m
const land = forest.values.get('land').fields.get('terrain');
write('land', { height: land.layer('height'), rock: land.layer('rock'), wet: land.layer('wet'), meadow: land.layer('meadow'), litter: land.layer('litter'), creek: land.layer('creek'), discharge: land.layer('discharge') }, { graph: GF, nodes: ['land'] });
// the forest: every tree's place, species, variant, turn, scale and kind; the logs
const ft = forest.values.get('forest_trees'), lg = forest.values.get('forest_logs');
write('forest', { P: Float32Array.from(ft.P), species: Int32Array.from(ft.points.data('species')), variant: Int32Array.from(ft.points.data('variant')), rot: Float32Array.from(ft.points.data('rot')), scale: Float32Array.from(ft.points.data('scale')), kind: Int32Array.from(ft.points.data('kind')) }, { graph: GF, nodes: ['forest_trees'] });
write('logs', { P: Float32Array.from(lg.P), dir: Float32Array.from(lg.points.data('dir')), len: Float32Array.from(lg.points.data('len')), radius: Float32Array.from(lg.points.data('radius')), rot: Float32Array.from(lg.points.data('rot')) }, { graph: GF, nodes: ['forest_logs'] });
const plan = Object.fromEntries(Object.entries(PLAN).filter(([, v]) => typeof v === 'object'));
const manifest = { baked: new Date().toISOString(), files, trees, order: ORDER, land: { dims: land.dims, dx: land.dx, origin: land.origin }, plan, forest: ft.detail };
writeFileSync(OUT + 'manifest.json', JSON.stringify(manifest, null, 1));
recordOutput(OUT + 'manifest.json', [GT, GF]);
const mb = Object.values(files).reduce((a, f) => a + f.bytes, 0) / 1e6;
console.log(`baked in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${Object.keys(files).length} packs, ${mb.toFixed(1)} MB`);
await closeGpu();
