// usage: node tools/models.mjs  — fetch the CC0 scanned models from Poly Haven (glTF, 1k textures) into web/public/models/<id>/
// (git-ignored; this script makes it) and add them to CREDITS.md. Every asset is CC0 (public domain).
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname, OUT = ROOT + 'web/public/models/';
export const MODELS = [
  // the forest floor: ferns, grass, moss, rocks and boulders, logs, stumps (for after the fire), roots, fallen branches
  'fern_02', 'grass_medium_01', 'grass_medium_02', 'moss_01', 'boulder_01', 'rock_moss_set_01', 'rock_moss_set_02', 'dead_tree_trunk', 'dead_tree_trunk_02', 'tree_stump_01', 'tree_stump_02', 'pine_roots', 'dry_branches_medium_01', 'bark_debris_01', 'shrub_02', 'shrub_04',
  // more stones for the floor: small rocks and cobbles
  'stone_01', 'rock_07',
];

const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const credits = [];
async function fetchModel(id) {
  const dir = OUT + id + '/', info = await (await fetch(`https://api.polyhaven.com/info/${id}`)).json();
  credits.push([id, info.name, Object.keys(info.authors ?? {}).join(', '), info.dimensions]);
  if (existsSync(dir + id + '.gltf')) return 'cached';
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json(), g = files.gltf['1k'].gltf;
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + id + '.gltf', await get(g.url));
  for (const [path, f] of Object.entries(g.include)) { mkdirSync(dirname(dir + path), { recursive: true }); writeFileSync(dir + path, await get(f.url)); }
  return 'fetched';
}
// a few at a time
const queue = MODELS.slice();
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const id = queue.shift(); try { console.log(id, await fetchModel(id)); } catch (e) { console.log(id, 'FAILED', e.message); } } }));
// sizes (metres) for placing them: Poly Haven gives millimetres
writeFileSync(OUT + 'index.json', JSON.stringify(Object.fromEntries(credits.map(([id, , , d]) => [id, d ? d.map(x => x / 1000) : null])), null, 1));
const creditsFile = ROOT + 'CREDITS.md', old = readFileSync(creditsFile, 'utf8').split('\n## Models')[0];
writeFileSync(creditsFile, old.trimEnd() + `\n\n## Models\n\nScanned and modelled assets from [Poly Haven](https://polyhaven.com), all CC0 1.0 (public domain). Fetched by\n\`node tools/models.mjs\`.\n\n| Asset | Name | Authors |\n|---|---|---|\n${credits.sort().map(([id, n, a]) => `| [${id}](https://polyhaven.com/a/${id}) | ${n} | ${a} |`).join('\n')}\n`);
