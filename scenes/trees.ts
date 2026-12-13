// The trees: every variant grown by Daedala's conifer op (a leader, whorls of limbs, flattened sprays of side shoots), sized by
// the pipe model (treeskeleton), its bark swept round the branch curves with more sides on thick wood, needles put on the
// thin shoots (flat sprays on the firs, tufts at the tips of the pines), and every piece tagged with what it would burn as.
import { graph } from 'daedala';
import { SPECIES, type Species } from './plan.ts';

export function buildVariant(g: any, species: Species, k: number) {
  const S = SPECIES[species], name = `${species}_${k}`, seed = 11 + k * 37 + species.length * 101;
  const height = S.height[0] + (S.height[1] - S.height[0]) * ((k * 0.618 + 0.31) % 1);
  // (the lodgepoles here grew in the open on the upper slope: fuller crowns than the preset's dense-stand pole)
  const overrides = species === 'lodgepole' ? { side: 0.16, tertiary: 0.4, perWhorl: [4, 6], crownBase: 0.5 } : {};
  const grown = g.conifer(`${name}_grown`, [], { species, height, seed, overrides });
  const shape = { baseRadius: S.radiusPerM * height, tipRadius: 0.003, segmentGain: 0.03, rootFlare: 0.35, flareHeight: 0.5, smoothIterations: 2, minBranchRadius: 0.0045, segmentPerRadius: 6, minSegment: 0.12, maxSegment: 0.6, collar: 1.3, maxExponent: 2.6 };
  const curves = g.treeskeleton(`${name}_curves`, grown, { ...shape, output: 'curves' });
  const nodes = g.treeskeleton(`${name}_nodes`, grown, { ...shape, output: 'graph' });
  // bark tubes round the branch curves: thick wood gets more sides
  const tubes = g.sweep(`${name}_tubes`, curves, { divisions: 3, sides: [0.009, 4, 0.016, 5, 0.03, 7, 0.1, 16], caps: false, seam: true });
  const wood = g.fuel(`${name}_wood`, tubes, { kind: 'wood', density: S.density, segment: 0.25 });
  const out: any = { grown, nodes, curves, wood };
  if (S.style !== 'none') {
    // (sprays two deep round the shoot; pine tufts as stars of three or four cards: dense brushes at the branch ends)
    const cards = g.needles(`${name}_cards`, nodes, { style: S.style, size: S.needle, every: species === 'sapling' ? 0.07 : S.style === 'spray' ? 0.13 : species === 'lodgepole' ? 0.12 : 0.22, shoot: S.style === 'spray' ? 0.012 : species === 'lodgepole' ? 0.013 : 0.009, layers: S.style === 'spray' ? 2 : 1, tuftCards: species === 'ponderosa' ? 4 : 3, seed });
    // (the same foliage over more cards: each carries its share)
    out.needles = g.fuel(`${name}_needles`, cards, { kind: 'foliage', cardMass: S.style === 'spray' ? 0.035 / 2 : species === 'lodgepole' ? 0.065 * 2 / 3 : 0.02 * 2 / 4 });
    // the middle distance: the same skeleton, fewer and larger sprays (about a sixth as many cards)
    // the middle distance: fewer, larger cards drawn with clumps of sprays (a texture of many)
    out.midNeedles = g.needles(`${name}_cards_mid`, nodes, { style: S.style, size: [S.needle[0] * 1.6, S.needle[1] * 1.8], every: S.style === 'spray' ? 0.45 : 0.6, shoot: S.style === 'spray' ? 0.02 : 0.016, layers: 1, tuftCards: 3, seed });
  }
  // ... and its wood without the twigs, fewer sides
  const big = g.blast(`${name}_big`, curves, { select: 'radius < 0.014', class: 'prim' });
  out.midWood = g.sweep(`${name}_tubes_mid`, big, { divisions: 3, sides: [0.03, 5, 0.1, 8], caps: false, seam: true });
  return out;
}

export function buildTrees(g: any, only?: Partial<Record<Species, number>>) {
  return g.once('trees', () => {
    const all: Record<string, any> = {};
    for (const [sp, S] of Object.entries(SPECIES)) {
      const n = only ? (only as any)[sp] ?? 0 : S.variants;
      for (let k = 0; k < n; k++) all[`${sp}_${k}`] = buildVariant(g, sp as Species, k);
    }
    return all;
  });
}

export default graph('night-burn-trees', g => {
  const t = buildTrees(g);
  for (const [name, v] of Object.entries(t) as [string, any][]) {
    const sp = name.split('_')[0] as Species, H = SPECIES[sp].height;
    g.assert(`${name}_tall`, v.nodes, { expect: [`bbox.size.y > ${H[0] * (sp === 'snag' ? 0.6 : 0.95)}`, `bbox.size.y < ${H[1] * 1.05}`], values: ['bbox.size.y'] });
    // a crown's foliage: at least a kilogram of needles per metre of tree (dry), in hundreds of cards
    if (v.needles) g.assert(`${name}_has_needles`, v.needles, { expect: ['points > 250', `detail.fuel.mass > ${H[0]}`], values: ['points', 'detail.fuel.mass'] });
    g.assert(`${name}_heavy_bole`, v.wood, { expect: ['detail.fuel.byClass[3] > detail.fuel.byClass[1]'], values: ['detail.fuel.byClass'] });
  }
});
