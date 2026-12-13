// Things of the forest floor made in the page, each a small mesh with its colours in its vertices, drawn many times over:
// pinegrass and sedge tufts (blades arching out of a crown, curing to straw at the tips in late summer), bracken (a stalk
// and a frond held flat, its pinnae in pairs with lobed edges), twigs (a stick with side shoots lying on the ground) and
// cones (a ponderosa's, chunky with open scales in a spiral; a Douglas fir's, slender). Units are metres; each stands (or
// lies) on its own foot at the origin.
import * as THREE from 'three/webgpu';

export const rng = seed => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// (colours are given as they look, in sRGB, and kept in the vertices as linear light)
function geometry(P, N, C, I) {
  for (let i = 0; i < C.length; i++) C[i] = Math.pow(Math.max(0, C[i]), 2.2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}
// a flat ribbon along a polyline: widths per point, the across direction per point; normals between the face's and up (so
// a blade is lit like the tuft it belongs to, not as a mirror)
function ribbon(out, pts, across, widths, colours, upShare = 0.5) {
  const base = out.P.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = across[i], w = widths[i] / 2, t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    const n = V().crossVectors(a, t).normalize(); if (n.y < 0) n.negate(); n.lerp(V(0, 1, 0), upShare).normalize();
    for (const s of [-1, 1]) { out.P.push(p.x + a.x * w * s, p.y + a.y * w * s, p.z + a.z * w * s); out.N.push(n.x, n.y, n.z); out.C.push(...colours[i]); }
  }
  for (let i = 0; i + 1 < pts.length; i++) { const a = base + i * 2; out.I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
}
// a tube along a polyline (sides round it), radii per point
function tube(out, pts, radii, colours, sides = 5) {
  const base = out.P.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    const a = Math.abs(t.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), u = V().crossVectors(t, a).normalize(), v = V().crossVectors(u, t).normalize();
    for (let k = 0; k < sides; k++) {
      const ang = k / sides * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(ang)).addScaledVector(v, Math.sin(ang));
      out.P.push(pts[i].x + n.x * radii[i], pts[i].y + n.y * radii[i], pts[i].z + n.z * radii[i]); out.N.push(n.x, n.y, n.z); out.C.push(...colours[i]);
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < sides; k++) { const a = base + i * sides + k, b = base + i * sides + (k + 1) % sides; out.I.push(a, a + sides, b, b, a + sides, b + sides); }
}

// a tuft of grass: blades out of a small crown, arching out and down; kind 'pinegrass' (pale green, curing to straw at the
// tips) or 'sedge' (darker, stiffer, a little shorter)
export function grassTuft(seed, kind = 'pinegrass', lod = 0) {
  const r = rng(seed), out = { P: [], N: [], C: [], I: [] };
  const pine = kind === 'pinegrass';
  const blades = Math.round((pine ? 40 + Math.floor(r() * 16) : 32 + Math.floor(r() * 12)) * (lod ? 0.35 : 1));
  const cBase = pine ? [0.26, 0.3, 0.14] : [0.2, 0.25, 0.12], cMid = pine ? [0.5, 0.55, 0.28] : [0.33, 0.42, 0.2], cTip = pine ? [0.78, 0.7, 0.48] : [0.55, 0.52, 0.32];
  const cure = pine ? 0.35 + r() * 0.5 : 0.15 + r() * 0.25;   // (how far down the blades have cured)
  for (let b = 0; b < blades; b++) {
    const az = r() * Math.PI * 2, d = V(Math.cos(az), 0, Math.sin(az)), across = V(-d.z, 0, d.x);
    const root = d.clone().multiplyScalar(Math.sqrt(r()) * (pine ? 0.07 : 0.05));
    const len = (pine ? 0.28 : 0.22) + r() * (pine ? 0.3 : 0.18), tilt = 0.12 + r() * (pine ? 0.75 : 0.5), droop = (pine ? 0.35 : 0.18) * (0.4 + r());
    const S = lod ? 3 : 5, pts = [], acr = [], w = [], col = [], wd = (pine ? 0.006 : 0.005) * (0.8 + r() * 0.5) * (lod ? 2.4 : 1);
    for (let s = 0; s <= S; s++) {
      const t = s / S, out2 = Math.sin(tilt) * len * t + droop * len * t * t * 0.6, up = Math.cos(tilt) * len * t - droop * len * t * t * 0.55;
      pts.push(root.clone().addScaledVector(d, out2).add(V(0, Math.max(0.005, up), 0)));
      acr.push(across); w.push(wd * (1 - Math.pow(t, 1.6)) + 0.0004);
      let c = lerp3(cBase, cMid, Math.min(1, t * 2.2)); c = lerp3(c, cTip, Math.max(0, (t - (1 - cure)) / cure) * 0.9);
      const v = 0.85 + r() * 0.3; col.push(c.map(x => x * v));
    }
    ribbon(out, pts, acr, w, col, 0.55);
  }
  return geometry(out.P, out.N, out.C, out.I);
}

// bracken: one to three fronds from the rhizome, each a stalk rising to a broad triangular blade held nearly flat, pinnae
// in opposite pairs shortening to the tip, their edges lobed by the pinnules
export function bracken(seed) {
  const r = rng(seed), out = { P: [], N: [], C: [], I: [] };
  const fronds = 1 + Math.floor(r() * 2.6), yellow = Math.pow(r(), 2) * 0.55;
  const green = lerp3([0.38, 0.55, 0.2], [0.7, 0.64, 0.32], yellow), stalkC = [0.5, 0.42, 0.22];
  for (let f = 0; f < fronds; f++) {
    const az = r() * Math.PI * 2, d = V(Math.cos(az), 0, Math.sin(az)), side = V(-d.z, 0, d.x);
    const foot = V((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25), hs = 0.32 + r() * 0.4, lean = 0.15 + r() * 0.25;
    const top = foot.clone().addScaledVector(d, hs * lean).add(V(0, hs, 0));
    // the stalk
    tube(out, [foot, foot.clone().lerp(top, 0.5).add(V(0, 0.02, 0)), top], [0.0045, 0.0038, 0.003], [stalkC, stalkC, lerp3(stalkC, green, 0.5)], 4);
    // the blade's rachis: out and a little up, drooping at the end
    const Lb = 0.4 + r() * 0.45, M = 10, rach = [];
    for (let s = 0; s <= M; s++) { const u = s / M; rach.push(top.clone().addScaledVector(d, Lb * u).add(V(0, Lb * (0.12 * u - 0.32 * u * u), 0))); }
    ribbon(out, rach, rach.map(() => side), rach.map((_, s) => 0.004 * (1 - s / M) + 0.001), rach.map(() => lerp3(stalkC, green, 0.7)), 0.6);
    // pinnae
    const pairs = 8 + Math.floor(r() * 3);
    for (let j = 0; j < pairs; j++) {
      const u = 0.06 + 0.9 * j / pairs, k = Math.min(M - 1, Math.floor(u * M)), at = rach[k].clone().lerp(rach[k + 1], u * M - k);
      const lp = Lb * 0.46 * Math.pow(1 - u, 0.85) + 0.025;
      for (const s of [-1, 1]) {
        const a = Math.PI / 2 - 0.55 - r() * 0.2, dir = d.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a) * s).normalize();
        const acr = V().crossVectors(dir, V(0, 1, 0)).normalize(), S = 7, pts = [], w = [], col = [];
        for (let q = 0; q <= S; q++) {
          const t = q / S;
          pts.push(at.clone().addScaledVector(dir, lp * t).add(V(0, -lp * 0.22 * t * t + lp * 0.05 * t, 0)));
          // (lobed: every other point wider, the pinnules)
          w.push(lp * 0.3 * Math.pow(1 - t, 0.75) * (q % 2 ? 1.25 : 0.72) + 0.002);
          const v = 0.85 + r() * 0.25; col.push(lerp3(green, [0.7, 0.63, 0.35], t * yellow * 0.6).map(x => x * v));
        }
        ribbon(out, pts, pts.map(() => acr), w, col, 0.35);
      }
    }
  }
  return geometry(out.P, out.N, out.C, out.I);
}

// a fallen twig: a stick with a kink or two and a few side shoots, lying along x on the ground
export function twig(seed, scale = 1) {
  const r = rng(seed), out = { P: [], N: [], C: [], I: [] };
  const L = (0.25 + r() * 0.7) * scale, r0 = (0.004 + r() * 0.008) * Math.sqrt(scale), grey = [0.42, 0.38, 0.33], brown = [0.3, 0.22, 0.15];
  const tone = r(), c0 = lerp3(brown, grey, tone);
  const S = 5, pts = [], rad = [], col = [];
  let z = 0, dz = (r() - 0.5) * 0.3;
  for (let s = 0; s <= S; s++) { const t = s / S; if (s && r() < 0.4) dz += (r() - 0.5) * 0.5; z += dz * L / S * (s ? 1 : 0); pts.push(V(-L / 2 + L * t, r0 * (1 - 0.5 * t), z)); rad.push(r0 * (1 - 0.55 * t)); col.push(c0.map(x => x * (0.85 + r() * 0.3))); }
  tube(out, pts, rad, col, 5);
  const side = Math.floor(r() * 3.5);
  for (let k = 0; k < side; k++) {
    const t = 0.2 + r() * 0.6, i = Math.min(S - 1, Math.floor(t * S)), p = pts[i].clone().lerp(pts[i + 1], t * S - i), a = (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.6);
    const l = L * (0.12 + r() * 0.25), d = V(Math.cos(a), r() * 0.12, Math.sin(a)).normalize(), rr = rad[i] * 0.55;
    tube(out, [p, p.clone().addScaledVector(d, l * 0.5).add(V(0, 0, (r() - 0.5) * l * 0.1)), p.clone().addScaledVector(d, l)], [rr, rr * 0.7, rr * 0.35], [c0, c0, c0], 4);
  }
  return geometry(out.P, out.N, out.C, out.I);
}

// a cone lying on its side: 'pine' (a ponderosa's: ovoid, its scales open in spirals) or 'fir' (a Douglas fir's: slender,
// its scales tight with the bracts showing)
export function cone(seed, kind = 'pine') {
  const r = rng(seed), out = { P: [], N: [], C: [], I: [] };
  const pine = kind === 'pine', L = pine ? 0.075 + r() * 0.04 : 0.055 + r() * 0.025, R = pine ? L * 0.42 : L * 0.3;
  const rings = 9, sides = 10, base = pine ? [0.26, 0.19, 0.13] : [0.32, 0.25, 0.18], tip = pine ? [0.42, 0.34, 0.25] : [0.45, 0.38, 0.29];
  const pos = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, prof = Math.sin(Math.PI * Math.pow(t, pine ? 0.8 : 0.9)) * (pine ? 1 : 0.95) * (t < 0.08 ? 0.6 : 1);
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI * 2 + i * 0.62, bump = 0.5 + 0.5 * Math.sin(a * 5 + i * 2.4);   // (the scales in spirals)
      const rr = R * prof * (1 + (pine ? 0.28 : 0.12) * bump) + 0.002;
      pos.push([L * (t - 0.5), Math.cos(a) * rr, Math.sin(a) * rr, bump]);
    }
  }
  for (const [x, y, z, b] of pos) { const n = V(0, y, z).normalize(); out.P.push(x, y, z); out.N.push(n.x, n.y, n.z); out.C.push(...lerp3(base, tip, b * 0.8)); }
  for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + (k + 1) % sides; out.I.push(a, a + sides, b, b, a + sides, b + sides); }
  const g = geometry(out.P, out.N, out.C, out.I); g.computeVertexNormals();
  // lying on the ground: its lowest point at y 0
  g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y - 0.004, 0); g.computeBoundingSphere();
  return g;
}
