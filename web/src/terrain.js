// The ground: the baked valley (1 m) as one mesh, and the mountains beyond it out to the horizon. The forest floor is needle
// litter and duff under the trees, moss where it is damp, bare stony soil on the steep and the trodden, lichen-grey rock on
// the outcrops and the knoll, dry grass on the meadow; each photo-scanned (CC0), blended by the baked layers and broken up
// by noise so nothing tiles. A fire layer (a texture the fire writes) blackens it, glows where it is still burning and greys
// to ash; years later green comes back. The far mountains are dark with forest and hazed toward the sky.
import * as THREE from 'three/webgpu';
import { Fn, uv, texture, attribute, positionWorld, normalWorld, cameraPosition, vec2, vec3, vec4, float, mix, smoothstep, clamp, max, min, abs, pow, exp, length, normalize, dot, cross, uniform, mx_noise_float, mx_fractal_noise_float, normalMap, triplanarTexture, step, time, sin, fract, hash, floor, transformNormalToView } from 'three/tsl';
import { loadedSet } from './textures.js';
import { channelCut } from './valleyfn.js';

export function createGround(manifest, landPack, U) {
  const [NX, NZ] = manifest.land.dims, dx = manifest.land.dx, [ox, , oz] = manifest.land.origin, S = manifest.plan.SLOPE;
  // the bake's erosion leaves rills and ridges a metre or two across all over the slope (a quarter of a metre deep on
  // average): too sharp for a forest floor, and at 1 m cells their crests are lines of triangle edges, which a low sun drew
  // as zigzag bands of light and dark. Smoothed here (a Gaussian of 1.4 m) in the pack itself, so the fire, the cover and
  // everything else that reads the ground sees the same surface; the floor's own small relief is the litter, the stones and
  // the wood lying on it.
  smoothHeights(landPack.height, NX, NZ, 1.4 / dx);
  // the creek's channel cut into the baked ground (the bake's 1 m cells are too coarse for it)
  const H = Float32Array.from(landPack.height);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { const x = ox + (i + 0.5) * dx, z = oz + (k + 0.5) * dx; H[k * NX + i] -= channelCut(S, x, z); }
  const heightAt = (x, z) => {
    const fx = Math.min(Math.max((x - ox) / dx - 0.5, 0), NX - 1.001), fz = Math.min(Math.max((z - oz) / dx - 0.5, 0), NZ - 1.001);
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k, a = k * NX + i;
    return (H[a] * (1 - tx) + H[a + 1] * tx) * (1 - tz) + (H[a + NX] * (1 - tx) + H[a + NX + 1] * tx) * tz;
  };
  // ---- the layers as a texture: r rock, g wet, b meadow, a litter
  const lay = new Float32Array(NX * NZ * 4);
  for (let c = 0; c < NX * NZ; c++) { lay[c * 4] = landPack.rock[c]; lay[c * 4 + 1] = landPack.wet[c]; lay[c * 4 + 2] = landPack.meadow[c]; lay[c * 4 + 3] = landPack.litter[c]; }
  const layTex = new THREE.DataTexture(lay, NX, NZ, THREE.RGBAFormat, THREE.FloatType); layTex.magFilter = layTex.minFilter = THREE.LinearFilter; layTex.needsUpdate = true;
  // the fire's layer (written by the page's fire): r time it arrived (fire clock s, 1e9 never), g intensity (kW/m / 10000),
  // b severity 0..1, a still burning 0..1
  const fireData = new Float32Array(NX * NZ * 4); for (let c = 0; c < NX * NZ; c++) fireData[c * 4] = 1e9;
  const fireTex = new THREE.DataTexture(fireData, NX, NZ, THREE.RGBAFormat, THREE.FloatType); fireTex.magFilter = fireTex.minFilter = THREE.LinearFilter; fireTex.needsUpdate = true;
  const landUV = p => vec2(p.x.sub(ox).div(NX * dx), p.z.sub(oz).div(NZ * dx));
  // the canopy over the ground (cover 0..1 at 1 m, set once the forest is placed): the floor under the crowns gets less of
  // the sky's light
  const canopyData = new Float32Array(NX * NZ), canopyTex = new THREE.DataTexture(canopyData, NX, NZ, THREE.RedFormat, THREE.FloatType);
  canopyTex.magFilter = canopyTex.minFilter = THREE.LinearFilter; canopyTex.needsUpdate = true;
  // retardant on the ground (written by the air tanker's drop), on a 2 m grid: r coverage (L/m^2), g when it landed (page clock)
  const SX = Math.ceil(NX / 2), SZ = Math.ceil(NZ / 2), stainData = new Float32Array(SX * SZ * 4);
  for (let c = 0; c < SX * SZ; c++) stainData[c * 4 + 1] = 1e9;
  const stainTex = new THREE.DataTexture(stainData, SX, SZ, THREE.RGBAFormat, THREE.FloatType); stainTex.magFilter = stainTex.minFilter = THREE.LinearFilter; stainTex.needsUpdate = true;

  // ---- the near ground: a vertex per cell
  const pos = new Float32Array(NX * NZ * 3);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { const c = k * NX + i; pos.set([ox + (i + 0.5) * dx, H[c], oz + (k + 0.5) * dx], c * 3); }
  const idx = new Uint32Array((NX - 1) * (NZ - 1) * 6); let q = 0;
  for (let k = 0; k + 1 < NZ; k++) for (let i = 0; i + 1 < NX; i++) { const a = k * NX + i; idx.set([a, a + NX, a + 1, a + 1, a + NX, a + NX + 1], q); q += 6; }
  const uvs = new Float32Array(NX * NZ * 2); for (let c = 0; c < NX * NZ; c++) { uvs[c * 2] = pos[c * 3] / 2.6; uvs[c * 2 + 1] = pos[c * 3 + 2] / 2.6; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeVertexNormals();
  // smooth normals per pixel: the ground's normal from its heights (central differences), in a texture read with linear
  // filtering, so the light's edge over a rise is a curve, not the stairs of the triangles' interpolated normals
  const nrm = new Float32Array(NX * NZ * 4);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    const c = k * NX + i, hx = H[k * NX + Math.min(NX - 1, i + 1)] - H[k * NX + Math.max(0, i - 1)], hz = H[Math.min(NZ - 1, k + 1) * NX + i] - H[Math.max(0, k - 1) * NX + i];
    const sx = (i > 0 && i < NX - 1 ? 2 : 1) * dx, sz = (k > 0 && k < NZ - 1 ? 2 : 1) * dx, nx = -hx / sx, nz = -hz / sz, l = Math.hypot(nx, 1, nz);
    nrm.set([nx / l, 1 / l, nz / l, 0], c * 4);
  }
  const nrmTex = new THREE.DataTexture(nrm, NX, NZ, THREE.RGBAFormat, THREE.FloatType); nrmTex.magFilter = nrmTex.minFilter = THREE.LinearFilter; nrmTex.needsUpdate = true;
  const mat = groundMaterial({ layTex, fireTex, stainTex, canopyTex, nrmTex, landUV, U });
  const dbg = new URLSearchParams(location.search).get('debug');
  const ground = new THREE.Mesh(geo, dbg === 'plain' ? new THREE.MeshStandardNodeMaterial({ color: 0x808080 }) : dbg === 'plainnofog' ? new THREE.MeshStandardMaterial({ color: 0x808080, fog: false }) : mat); ground.receiveShadow = true; ground.name = 'ground';

  // ---- beyond: the valley runs on east and west, mountains rise north and south
  const FN = 220, FS = 9000, fpos = new Float32Array((FN + 1) * (FN + 1) * 3), fidx = [];
  const mountain = (x, z) => {
    const r = Math.hypot(x, z), n = (a, b, s) => Math.sin(a / s + Math.sin(b / (s * 1.7)) * 2) * 0.5 + 0.5;
    const ridge = 1 - Math.abs(Math.sin(x / 900 + Math.sin(z / 1300) * 1.5)) * 0.6 - Math.abs(Math.sin(z / 650 + x / 2100)) * 0.4;
    const across = Math.abs(z - 120) / 1600;   // the valley's floor runs east-west past the creek
    return Math.min(1, across) * (380 + 520 * ridge * n(x, z, 700)) * Math.min(1, r / 1400) + 40 * n(z, x, 230);
  };
  const halfX = NX * dx / 2, halfZ = NZ * dx / 2, cx = ox + halfX, cz = oz + halfZ;
  for (let k = 0; k <= FN; k++) for (let i = 0; i <= FN; i++) {
    const x = cx - FS / 2 + FS * i / FN, z = cz - FS / 2 + FS * k / FN;
    const out = Math.max(Math.abs(x - cx) - halfX, Math.abs(z - cz) - halfZ, 0), t = Math.min(1, out / 900), s = t * t * (3 - 2 * t);
    const edge = heightAt(x, z), y = edge * (1 - s) + mountain(x, z) * s - (out <= 0 ? 3 : 0) - 0.4;
    fpos.set([x, y, z], (k * (FN + 1) + i) * 3);
  }
  for (let k = 0; k < FN; k++) for (let i = 0; i < FN; i++) { const a = k * (FN + 1) + i; fidx.push(a, a + FN + 1, a + 1, a + 1, a + FN + 1, a + FN + 2); }
  const fgeo = new THREE.BufferGeometry(); fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3)); fgeo.setIndex(fidx); fgeo.computeVertexNormals();
  const far = new THREE.Mesh(fgeo, farMaterial(U)); far.name = 'far'; far.receiveShadow = false;
  return { meshes: [far, ground], ground, heightAt, heights: H, layTex, fireTex, fireData, stainTex, stainData, stainDims: [SX, SZ], landUV, canopyData, nrmTex,
    // the canopy's cover, blurred a few metres (the shade of a crown is wider than its outline)
    setCanopy(cover) { const t = new Float32Array(NX * NZ); for (let pass = 0; pass < 2; pass++) { const src = pass ? t.slice() : cover; for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) { let a = 0, n = 0; for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) { const ii = i + c, kk = k + b; if (ii < 0 || kk < 0 || ii >= NX || kk >= NZ) continue; a += pass ? src[kk * NX + ii] : Math.min(1, cover[kk * NX + ii]); n++; } (pass ? canopyData : t)[k * NX + i] = a / n; } } canopyTex.needsUpdate = true; }, dims: [NX, NZ], origin: [ox, oz], dx };
}

// a height field smoothed in place by a Gaussian (sigma in cells), separably
function smoothHeights(h, nx, nz, sigma) {
  const r = Math.ceil(sigma * 2.5), w = []; let sum = 0;
  for (let j = -r; j <= r; j++) { const v = Math.exp(-(j * j) / (2 * sigma * sigma)); w.push(v); sum += v; }
  for (let j = 0; j < w.length; j++) w[j] /= sum;
  const tmp = new Float32Array(h.length);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { let a = 0; for (let j = -r; j <= r; j++) a += h[k * nx + Math.min(nx - 1, Math.max(0, i + j))] * w[j + r]; tmp[k * nx + i] = a; }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { let a = 0; for (let j = -r; j <= r; j++) a += tmp[Math.min(nz - 1, Math.max(0, k + j)) * nx + i] * w[j + r]; h[k * nx + i] = a; }
}

function groundMaterial({ layTex, fireTex, stainTex, canopyTex, nrmTex, landUV, U }) {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const duff = loadedSet('duff'), needles = loadedSet('needles'), mossy = loadedSet('mossy'), moss = loadedSet('mossground'), soil = loadedSet('soil'), rock = loadedSet('rock'), burned = loadedSet('burned');
  const p = positionWorld, L = texture(layTex, landUV(p)), F = texture(fireTex, landUV(p)), cano = texture(canopyTex, landUV(p)).r;
  // break up the layers' edges with noise at two scales
  const n1 = mx_fractal_noise_float(vec3(p.x.mul(0.045), 0, p.z.mul(0.045)), 3, 2.0, 0.5), n2 = mx_noise_float(vec3(p.x.mul(0.35), 1.3, p.z.mul(0.35)));
  const n3 = mx_noise_float(vec3(p.x.mul(0.13), 4.7, p.z.mul(0.13))).mul(0.5).add(0.5);
  const rockW = smoothstep(0.35, 0.65, L.r.add(n1.mul(0.25)).add(n2.mul(0.08)));
  const meadowW = smoothstep(0.3, 0.6, L.b.add(n1.mul(0.2))).mul(float(1).sub(rockW));
  // the floor under the trees is needle litter; where the ground holds water, moss and rotting leaves and twigs, and by the
  // creek thick moss; dark old duff in hollows and under the closest crowns; bare soil where it is steep or trodden
  const mossW = smoothstep(0.72, 0.95, L.g.mul(0.8).add(n1.mul(0.35))).mul(float(1).sub(rockW));
  const mossyW = smoothstep(0.5, 0.78, L.g.mul(0.75).add(n1.mul(0.3)).add(cano.mul(0.18)).add(n2.mul(0.08))).mul(float(1).sub(rockW)).mul(float(1).sub(meadowW));
  const duffW = smoothstep(0.55, 0.85, n3.mul(0.7).add(cano.mul(0.35)).add(n2.mul(0.1))).mul(0.75).mul(float(1).sub(rockW)).mul(float(1).sub(meadowW));
  const soilW = smoothstep(0.25, 0.75, n2.mul(0.5).add(0.5).mul(float(1).sub(L.a)).add(smoothstep(0.55, 0.9, n1.mul(0.5).add(0.5)).mul(0.5))).mul(float(1).sub(rockW)).mul(float(1).sub(meadowW)).mul(0.85);
  // texture coordinates in metres: the litter at its own size (2 m) and turned at another, blended by noise so the repeats
  // never line up
  const q1 = uv(), qn1 = p.xz.div(2.0), qn2 = vec2(p.x.mul(0.8).sub(p.z.mul(0.6)), p.x.mul(0.6).add(p.z.mul(0.8))).div(3.1).add(vec2(0.37, 0.71)), q2 = p.xz.div(7.3).add(vec2(0.37, 0.71));
  const tex2 = (set, q) => texture(set.color, q).rgb;
  const pick = smoothstep(0.35, 0.65, mx_noise_float(vec3(p.x.mul(0.21), 8.3, p.z.mul(0.21))).mul(0.5).add(0.5));
  const needleRaw = mix(tex2(needles, qn1), tex2(needles, qn2), pick);
  // (ponderosa and fir litter: tan to rust, redder where fresh, greyer where weathered in the sun, darker in the shade)
  const lv = mx_fractal_noise_float(vec3(p.x.mul(0.22), 5.1, p.z.mul(0.22)), 3, 2.0, 0.5).mul(0.5).add(0.5);
  const needleC = needleRaw.mul(mix(vec3(0.8, 0.72, 0.62), vec3(0.92, 0.7, 0.5), smoothstep(0.35, 0.7, lv)));
  const duffRaw = mix(tex2(duff, q1), tex2(duff, q2), 0.35), duffC = mix(duffRaw, vec3(duffRaw.r.add(duffRaw.g).add(duffRaw.b).div(3)), 0.45).mul(vec3(0.42, 0.36, 0.3));
  const mossyC = tex2(mossy, p.xz.div(3.0)).mul(vec3(0.55, 0.58, 0.45));
  const mossC = tex2(moss, p.xz.div(3.2)).mul(0.85);
  const soilC = tex2(soil, p.xz.div(3.0)).mul(0.8);
  const grassC = mix(vec3(0.26, 0.22, 0.09), vec3(0.16, 0.19, 0.06), n2.mul(0.5).add(0.5)).mul(mix(tex2(needles, qn1).r.mul(1.5).add(0.4), float(1), 0.5));
  const rockC = triplanarTexture(texture(rock.color), null, null, float(0.22)).rgb.mul(0.75);
  let col = needleC;
  col = mix(col, duffC, duffW); col = mix(col, soilC, soilW); col = mix(col, mossyC, mossyW); col = mix(col, mossC, mossW); col = mix(col, grassC, meadowW); col = mix(col, rockC, rockW);
  // macro variation: the floor darker and redder in places
  col = col.mul(n1.mul(0.22).add(1.0));
  // ---- fire: black where it burned, grey-white ash where it burned hottest, glowing embers while it smoulders
  const arrived = F.r, burnt = smoothstep(0.0, 6.0, U.fireClock.sub(arrived)), sev = F.b;
  // ash: in soft drifts that follow the burned ground, mostly grey over black char, white where it burned hottest (the
  // fuel burned right through); building up in the minutes after the front passed
  const drift = mx_fractal_noise_float(vec3(p.x.mul(0.6), 2.3, p.z.mul(0.6)), 3, 2.0, 0.5).mul(0.5).add(0.5);
  const greyAsh = mix(vec3(0.025, 0.022, 0.02), vec3(0.11, 0.105, 0.1), smoothstep(0.35, 0.75, drift.add(sev.mul(0.3))));
  const ash = mix(vec3(0.02, 0.018, 0.016), mix(greyAsh, vec3(0.2, 0.195, 0.185), smoothstep(0.86, 0.99, sev.add(drift.mul(0.12)).add(n2.mul(0.05))).mul(0.8)), smoothstep(30.0, 240.0, U.fireClock.sub(arrived)));
  const burnedC = mix(texture(burned.color, q1).rgb.mul(0.35), ash, 0.75);
  const char = burnt.mul(smoothstep(0.0, 0.08, sev)).mul(float(1).sub(rockW.mul(0.6)));
  // years after: green comes back over the black (the ecology draws the plants; this is the ground greening under them)
  const regrow = smoothstep(0.5, 4.0, U.years).mul(smoothstep(0.2, 0.8, n1.mul(0.5).add(0.5).add(U.years.mul(0.05))));
  col = mix(col, mix(burnedC, mix(vec3(0.11, 0.1, 0.06), duffC, smoothstep(10.0, 40.0, U.years)), regrow), char);
  // retardant: red where it landed thick, in blotches (drops land in clusters), dark and glossy while wet, brick red dry,
  // washed out by the rains of the next year or two
  const S = texture(stainTex, landUV(p)), splat = mx_noise_float(vec3(p.x.mul(1.4), 7.1, p.z.mul(1.4))).mul(0.5).add(0.5).mul(0.8).add(n2.mul(0.25));
  const stain = smoothstep(0.12, 1.6, S.r.mul(splat.add(0.45))).mul(exp(U.years.mul(-1.4)));
  const wet = exp(max(U.fireClock.sub(S.g), 0.0).negate().div(600.0)).mul(step(U.years, 0.005));
  col = mix(col, mix(vec3(0.5, 0.095, 0.08), vec3(0.24, 0.03, 0.03), wet), stain);
  m.colorNode = col;
  if (new URLSearchParams(location.search).get('debug') === 'ground') m.outputNode = vec4(col, 1);
  m.roughnessNode = mix(mix(mix(float(0.92), float(0.75), rockW), float(0.98), char), float(0.28), stain.mul(wet));
  // the sky's light shut out under the crowns (gone where they burned)
  m.aoNode = mix(float(1), float(0.5), smoothstep(0.15, 0.85, cano).mul(float(1).sub(char))).mul(mix(float(1), texture(needles.orm, qn1).r, 0.4));
  // the normal: the ground's own (smooth, per pixel) bent by the litter's scanned relief (its tangents along x and z, as its
  // texture coordinates run)
  if (new URLSearchParams(location.search).get('debug') !== 'nonormal') {
    const Ng = normalize(texture(nrmTex, landUV(p)).xyz), d = texture(needles.normal, qn1).xyz.mul(2).sub(1).mul(vec3(mix(float(1.0), float(0.3), rockW), mix(float(1.0), float(0.3), rockW), 1));
    const T = normalize(vec3(1, 0, 0).sub(Ng.mul(Ng.x))), B = normalize(vec3(0, 0, 1).sub(Ng.mul(Ng.z)));
    m.normalNode = transformNormalToView(normalize(T.mul(d.x).add(B.mul(d.y)).add(Ng.mul(d.z))));
  }
  // the burning front and the embers behind it, cooling
  const since = U.fireClock.sub(arrived);
  const sp = max(since, 0.0);   // (never exp of a huge positive number: 0 x Inf is NaN)
  // (the burning litter's glow under the flames: brief and in patches, so the ground never reads as a lit slab)
  const front = smoothstep(-0.5, 0.5, since).mul(exp(sp.negate().div(5.0))).mul(smoothstep(0.35, 0.75, mx_noise_float(vec3(p.x.mul(0.9), time.mul(0.3), p.z.mul(0.9))).mul(0.5).add(0.5)));
  const embers = smoothstep(0.62, 0.9, mx_noise_float(vec3(p.x.mul(1.7), time.mul(0.25), p.z.mul(1.7)))).mul(exp(sp.negate().div(240.0))).mul(step(0.0, since)).mul(sev.mul(0.8).add(0.2));
  m.emissiveNode = vec3(1.0, 0.28, 0.05).mul(front.mul(1.2).add(embers.mul(0.9))).mul(F.a.mul(0.5).add(0.5)).mul(step(0.05, sev)).mul(float(1).sub(stain));
  return m;
}

function farMaterial(U) {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 1 });
  const p = positionWorld;
  // forest from afar: dark green, broken by lighter meadows and grey scree high up
  const n = mx_fractal_noise_float(vec3(p.x.mul(0.006), 0, p.z.mul(0.006)), 4, 2.0, 0.5).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(p.x.mul(0.08), 3.0, p.z.mul(0.08))).mul(0.5).add(0.5);
  const slope = float(1).sub(normalWorld.y);
  let col = mix(vec3(0.02, 0.035, 0.018), vec3(0.04, 0.05, 0.025), fine);
  col = mix(col, vec3(0.13, 0.12, 0.08), smoothstep(0.62, 0.8, n).mul(0.6));
  col = mix(col, vec3(0.2, 0.19, 0.18), smoothstep(0.35, 0.6, slope).add(smoothstep(650.0, 900.0, p.y)).min(1));
  m.colorNode = col;
  m.normalNode = null;
  return m;
}
