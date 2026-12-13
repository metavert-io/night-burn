// Needle cards, drawn in the page: an atlas of four sprays for the firs (a twig with its side twiglets, short flat needles
// all along them, swept forward) and four tufts for the pines (long needles fanning out of a twig's end in a brush). Drawn
// in grey with lighter tips (the shader tints them by species) with the alpha the cards are cut by. A second atlas holds
// each texel's normal across the card (needles are round, so the shading rolls across each one).
import * as THREE from 'three/webgpu';

const S = 512;   // one variant's cell
const rng = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

function needle(g, n, x0, y0, ang, len, w, shade, rnd) {
  // a needle: a thin tapered stroke, darker at its base, a little curved
  const steps = 5, curve = (rnd() - 0.5) * 0.25;
  let x = x0, y = y0, a = ang;
  for (let k = 0; k < steps; k++) {
    const t = k / steps, l = len / steps, nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l, lw = w * (1 - t * 0.7);
    const c = Math.round(Math.min(255, (0.45 + 0.4 * t + 0.25 * shade) * 255));
    g.strokeStyle = `rgb(${c},${c},${c})`; g.lineWidth = lw; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
    // the normal across the needle: encoded as its sideways direction (perpendicular to the stroke)
    const px = -Math.sin(a), py = Math.cos(a);
    n.lineWidth = lw; for (const [s, off] of [[-1, -lw * 0.25], [1, lw * 0.25]]) {
      n.strokeStyle = `rgb(${Math.round(128 + s * px * 90)},${Math.round(128 - s * py * 90)},${Math.round(200)})`;
      n.beginPath(); n.moveTo(x + px * off, y + py * off); n.lineTo(nx + px * off, ny + py * off); n.stroke();
    }
    x = nx; y = ny; a += curve / steps;
  }
}
function twig(g, n, pts, w0, w1) {
  for (let k = 1; k < pts.length; k++) {
    const t = k / pts.length, c = Math.round(70 + 40 * t);
    g.strokeStyle = `rgb(${c},${Math.round(c * 0.8)},${Math.round(c * 0.6)})`; g.lineWidth = w0 + (w1 - w0) * t; g.lineCap = 'round';
    g.beginPath(); g.moveTo(...pts[k - 1]); g.lineTo(...pts[k]); g.stroke();
    n.strokeStyle = 'rgb(128,128,255)'; n.lineWidth = g.lineWidth; n.beginPath(); n.moveTo(...pts[k - 1]); n.lineTo(...pts[k]); n.stroke();
  }
}
// a fir spray: card y runs from base (bottom) to tip (top). A flat, feathery spray as firs grow them: a main shoot with many
// short side shoots (and theirs), every shoot combed with fine needles on both sides, swept toward the tip; the outline is
// ragged with single needles, never a smooth lobe (from above a smooth-lobed card reads as a broad leaf)
function spray(g, n, seed) {
  const r = rng(seed * 7919 + 13);
  const path = (x0, y0, ang, len, bend, steps = 12) => { const pts = []; let x = x0, y = y0, a = ang; for (let k = 0; k <= steps; k++) { pts.push([x, y]); x += Math.cos(a) * len / steps; y += Math.sin(a) * len / steps; a += bend / steps; } return pts; };
  const main = path(S * 0.5 + (r() - 0.5) * 16, S * 0.99, -Math.PI / 2 + (r() - 0.5) * 0.12, S * 0.94, (r() - 0.5) * 0.35, 24);
  const twigs = [[main, 1]];
  // side shoots: short and many, alternating, a little shorter toward the tip; their own side shoots on the longer ones
  for (let k = 2; k < 23; k++) {
    if (r() < 0.06) continue;
    const [x, y] = main[k], side = k % 2 ? 1 : -1, f = k / 24, len = S * (0.3 - 0.17 * f) * (0.75 + 0.45 * r());
    const tw = path(x, y, -Math.PI / 2 + side * (0.95 + r() * 0.25), len, -side * 0.25, 8);
    twigs.push([tw, 0.8]);
    if (len > S * 0.16) for (let j = 3; j < 8; j += 2) { const [x2, y2] = tw[j], s2 = j % 2 ? 1 : -1; twigs.push([path(x2, y2, -Math.PI / 2 + side * 0.9 + s2 * 0.75, S * 0.07 * (0.7 + 0.5 * r()), 0, 4), 0.6]); }
  }
  for (const [t, w] of twigs) {
    const L = t.length, nl = S * (0.034 + r() * 0.008) * (0.8 + 0.4 * w);
    for (let k = 0; k < L - 1; k++) {
      const [x, y] = t[k], [x2, y2] = t[k + 1], a = Math.atan2(y2 - y, x2 - x), seg = Math.hypot(x2 - x, y2 - y), per = Math.max(2, Math.round(seg / 3.2));
      for (let j = 0; j < per; j++) {
        const s = j / per, px = x + (x2 - x) * s, py = y + (y2 - y) * s;
        for (const side of [-1, 1]) {
          if (r() < 0.08) continue;   // (a needle missing here and there: the comb is never perfect)
          const ang = a + side * (1.05 + (r() - 0.5) * 0.55), len = nl * (0.7 + 0.6 * r()) * (k > L - 3 ? 0.7 : 1);
          needle(g, n, px, py, ang, len, 1.7, r(), r);
        }
      }
    }
    twig(g, n, t, t === main ? 4.5 : 2.4, 1.2);
  }
}
// a pine tuft: a twig up the bottom third, then long needles fanning out from its end toward the top of the card
function tuft(g, n, seed) {
  const r = rng(seed * 6007 + 29);
  const bx = S * 0.5 + (r() - 0.5) * 16, by = S * 0.62;
  const pts = []; for (let k = 0; k <= 8; k++) pts.push([S * 0.5 + (bx - S * 0.5) * k / 8 + Math.sin(k * 0.7) * 2, S * 1.0 - (S * 1.0 - by) * k / 8]);
  // older needles further back along the twig, then the brush at its end
  for (let k = 0; k < 140; k++) {
    const t = r(), along = t < 0.75 ? 1 : r(), ox = pts[0][0] + (bx - pts[0][0]) * along, oy = pts[0][1] + (by - pts[0][1]) * along;
    const spread = 1.25 * (0.4 + 0.6 * along), ang = -Math.PI / 2 + (r() - 0.5) * 2 * spread, len = S * (0.42 + 0.2 * r()) * (0.6 + 0.4 * along);
    needle(g, n, ox, oy, ang, len, 3.0, r(), r);
  }
  twig(g, n, pts, 9, 6);
}

// a clump: several sprays (or tufts) overlapping along a bough, for the middle distance, where one big card stands for a
// stretch of bough: drawn smaller, turned a little each, so the card is mostly needles and reads as a mass
function clump(g, n, seed, style) {
  const r = rng(seed * 104729 + 7), k = style === 'tuft' ? 6 : 7;
  for (let j = 0; j < k; j++) {
    const f = j / (k - 1), sc = 0.5 + 0.2 * r(), x = S * (0.5 + (r() - 0.5) * 0.45), y = S * (1.02 - f * 0.55 - r() * 0.08), a = (r() - 0.5) * 0.9 + (x - S * 0.5) / S * 1.2;
    g.save(); n.save();
    for (const c of [g, n]) { c.translate(x, y); c.rotate(a); c.scale(sc, sc); c.translate(-S * 0.5, -S); }
    (style === 'tuft' ? tuft : spray)(g, n, seed * 13 + j + 1);
    g.restore(); n.restore();
  }
}

// returns { map, normalMap, cells } for one style ('spray' | 'tuft'); four variants in a 2 x 2 atlas (clump: clumps of them)
export function needleAtlas(style, { clump: asClump = false } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = S * 2;
  const cn = document.createElement('canvas'); cn.width = cn.height = S * 2;
  const g = c.getContext('2d'), n = cn.getContext('2d');
  g.lineCap = n.lineCap = 'round';
  n.fillStyle = 'rgba(128,128,255,0)'; n.fillRect(0, 0, S * 2, S * 2);
  for (let v = 0; v < 4; v++) {
    g.save(); n.save();
    const ox = (v % 2) * S, oy = Math.floor(v / 2) * S;
    g.translate(ox, oy); n.translate(ox, oy);
    g.beginPath(); g.rect(0, 0, S, S); g.clip(); n.beginPath(); n.rect(0, 0, S, S); n.clip();
    if (asClump) clump(g, n, v + 1, style); else (style === 'tuft' ? tuft : spray)(g, n, v + 1);
    g.restore(); n.restore();
  }
  const tex = (canvas, srgb) => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; return t; };
  return { map: tex(c, true), normalMap: tex(cn, false) };
}
