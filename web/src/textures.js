// The photo-scanned materials (CC0: ambientCG and Poly Haven, see CREDITS.md): each a colour, an OpenGL normal map and an
// ORM map (R ambient occlusion, G roughness, B height), packed by tools/textures.mjs.
import * as THREE from 'three/webgpu';

const loader = new THREE.TextureLoader(), cache = new Map();
let wanted = 0, had = 0, onProgress = null;
export const textureProgress = fn => { onProgress = fn; };
export const loadedSet = name => cache.get(name);
export async function loadSet(name) {
  if (cache.has(name)) return cache.get(name);
  wanted += 3;
  const ld = async (file, srgb) => {
    const t = await loader.loadAsync(`./textures/${file}`); had++; onProgress?.(had / wanted);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
  };
  const p = Promise.all([ld(`${name}_color.jpg`, true), ld(`${name}_normal.jpg`, false), ld(`${name}_orm.jpg`, false)]).then(([color, normal, orm]) => ({ color, normal, orm }));
  cache.set(name, p);
  const set = await p; cache.set(name, set); return set;
}
export const loadSets = names => Promise.all(names.map(loadSet));
