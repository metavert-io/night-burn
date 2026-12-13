// usage: node tools/textures.mjs  — fetch the CC0 photo-scanned materials (ambientCG and Poly Haven) and pack them for the page:
//   web/public/textures/<name>_color.jpg   base colour (sRGB)
//   web/public/textures/<name>_normal.jpg  OpenGL normal map
//   web/public/textures/<name>_orm.jpg     R ambient occlusion, G roughness, B height (displacement)
// Downloads go to assets-src/<source>/<ID>/ (each in its own folder). Both folders are git-ignored: this script makes them.
// Needs ImageMagick (magick) and unzip. Every asset is CC0 (public domain): see CREDITS.md.
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = ROOT + 'web/public/textures/';
// name: [source, id, size, what it is in the page]
export const MATERIALS = {
  ponderosa: ['polyhaven', 'pine_bark', 1024, 'ponderosa pine bark (plates)'],
  douglas: ['ambientcg', 'Bark014', 1024, 'Douglas fir bark (furrowed)'],
  greybark: ['ambientcg', 'Bark006', 1024, 'subalpine fir and lodgepole bark'],
  snagwood: ['ambientcg', 'Bark015', 1024, 'weathered wood of snags and logs'],
  duff: ['ambientcg', 'ScatteredLeaves009', 1024, 'old leaf litter and duff'],
  needles: ['polyhaven', 'forrest_ground_03', 2048, 'pine needle litter (the forest floor under the trees)'],
  mossy: ['polyhaven', 'forest_leaves_02', 1024, 'damp floor: moss, twigs and leaves'],
  mossground: ['polyhaven', 'forrest_ground_01', 1024, 'mossy ground under the trees'],
  soil: ['ambientcg', 'Ground085', 1024, 'bare stony soil'],
  burned: ['polyhaven', 'burned_ground_01', 1024, 'burned ground and ash'],
  rock: ['polyhaven', 'lichen_rock', 1024, 'rock with lichen'],
  moss: ['ambientcg', 'Moss002', 512, 'moss on logs and rocks'],
};
mkdirSync(OUT, { recursive: true });
const magick = (...args) => execFileSync('magick', args, { stdio: ['ignore', 'ignore', 'inherit'] });
const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); };

async function ambientcg(id) {
  const dir = ROOT + `assets-src/ambientcg/${id}/`, zip = dir + id + '_2K-JPG.zip';
  mkdirSync(dir, { recursive: true });
  if (!readdirSync(dir).some(f => f.endsWith('_Color.jpg'))) {
    if (!existsSync(zip)) writeFileSync(zip, await get(`https://ambientcg.com/get?file=${id}_2K-JPG.zip`));
    execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  }
  const f = kind => { const hit = readdirSync(dir).find(x => x.endsWith(`_${kind}.jpg`)); return hit ? dir + hit : null; };
  return { color: f('Color'), normal: f('NormalGL'), rough: f('Roughness'), ao: f('AmbientOcclusion'), height: f('Displacement') };
}
async function polyhaven(id) {
  const dir = ROOT + `assets-src/polyhaven/${id}/`;
  mkdirSync(dir, { recursive: true });
  const want = { color: 'Diffuse', normal: 'nor_gl', rough: 'Rough', ao: 'AO', height: 'Displacement' }, out = {};
  let files = null;
  for (const [k, key] of Object.entries(want)) {
    const file = dir + `${id}_${k}.jpg`;
    if (!existsSync(file)) {
      files ??= JSON.parse((await get(`https://api.polyhaven.com/files/${id}`)).toString());
      const e = files[key]?.['2k']?.jpg;
      if (!e) { out[k] = null; continue; }
      writeFileSync(file, await get(e.url));
    }
    out[k] = file;
  }
  return out;
}

for (const [name, [source, id, size]] of Object.entries(MATERIALS)) {
  const m = source === 'ambientcg' ? await ambientcg(id) : await polyhaven(id);
  const R = `${size}x${size}!`;
  magick(m.color, '-resize', R, '-quality', '88', OUT + `${name}_color.jpg`);
  magick(m.normal, '-resize', R, '-quality', '92', OUT + `${name}_normal.jpg`);
  // ORM: missing maps become flat (AO white, height mid grey)
  const ch = (file, fill) => file ? [file, '-resize', R, '-colorspace', 'gray'] : ['-size', `${size}x${size}`, `xc:${fill}`];
  magick(...ch(m.ao, 'white'), ...ch(m.rough, 'gray50'), ...ch(m.height, 'gray50'), '-combine', '-quality', '92', OUT + `${name}_orm.jpg`);
  console.log(`${name}: ${source} ${id} ${size}px${m.ao ? '' : ' (no AO)'}`);
}

const credits = ROOT + 'CREDITS.md', old = existsSync(credits) ? readFileSync(credits, 'utf8') : '';
const rest = old.includes('\n## Models') ? old.slice(old.indexOf('\n## Models')) : '';
writeFileSync(credits, `# Credits

Photo-scanned materials, all CC0 1.0 (public domain), from [ambientCG](https://ambientcg.com) and
[Poly Haven](https://polyhaven.com). Fetched and packed by \`node tools/textures.mjs\`.

| In the page | What it is | Asset |
|---|---|---|
${Object.entries(MATERIALS).map(([n, [src, id, , what]]) => `| ${n} | ${what} | [${id}](${src === 'ambientcg' ? `https://ambientcg.com/view?id=${id}` : `https://polyhaven.com/a/${id}`}) (${src === 'ambientcg' ? 'ambientCG' : 'Poly Haven'}) |`).join('\n')}

Everything else in the forest (the trees, needles, grasses, flowers, the fire, smoke and sky) is generated.
${rest}`);
