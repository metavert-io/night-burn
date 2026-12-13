// usage: node tools/lods.mjs  — make lighter copies of the heavy scanned models for the middle distance (meshoptimizer's
// simplifier through glTF Transform): web/public/models/<id>/<id>_lod1.glb at about a tenth of the triangles. Git-ignored
// with the models; run after tools/models.mjs.
import { NodeIO } from '@gltf-transform/core';
import { weld, simplify, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { existsSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname + 'web/public/models/';
const HEAVY = { dead_tree_trunk: 0.06, dead_tree_trunk_02: 0.06, boulder_01: 0.06, rock_moss_set_01: 0.12, rock_moss_set_02: 0.12, tree_stump_01: 0.08, tree_stump_02: 0.08, pine_roots: 0.05, bark_debris_01: 0.05, stone_01: 0.03, rock_07: 0.06, dry_branches_medium_01: 0.2 };
// a third level for the many stones of the floor seen from tens of metres: a couple of hundred triangles a stone
const FAR = { rock_moss_set_01: 0.02, rock_moss_set_02: 0.025, boulder_01: 0.012, stone_01: 0.004, rock_07: 0.008, tree_stump_01: 0.012, tree_stump_02: 0.012 };
await MeshoptSimplifier.ready;
const io = new NodeIO();
for (const [id, ratio, out] of [...Object.entries(HEAVY).map(([k, r]) => [k, r, 'lod1']), ...Object.entries(FAR).map(([k, r]) => [k, r, 'lod2'])]) {
  const src = ROOT + `${id}/${id}.gltf`;
  if (!existsSync(src)) { console.log(id, 'missing (run tools/models.mjs)'); continue; }
  const doc = await io.read(src);
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: out === 'lod2' ? 0.08 : id === 'boulder_01' ? 0.03 : 0.01 }), dedup(), prune());
  let tris = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
  await io.write(ROOT + `${id}/${id}_${out}.glb`, doc);
  console.log(id, out, Math.round(tris), 'triangles');
}
