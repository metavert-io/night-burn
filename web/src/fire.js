// The fire near the camera: Daedala's combustion solver on a grid that follows the action, fed by what is burning there
// (each burning tree's crown as a stack of capsules, rising as the crown fire climbs; the surface fire as the ground layer),
// and drawn by the volume ray march.
import * as THREE from 'three/webgpu';
import { createCombustion } from 'daedala/solvers/combustion';
import { createFireVolume } from './firevolume.js';

export function createFire(renderer, { dims = [64, 192, 64], dx = 0.3, origin = [-9.6, 0, -9.6], wind = [1.5, 0, 0.5] } = {}) {
  const [nx, ny, nz] = dims;
  const sim = createCombustion(renderer, { nx, ny, nz, dx, origin, wind, iterations: 30, vorticity: 0.45 });
  const vol = createFireVolume({ tex: sim.texture, origin: sim.origin, size: [nx * dx, ny * dx, nz * dx], dx });
  // the fire's light on everything round it: two flickering point lights at the middle of what burns
  const lights = [new THREE.PointLight(0xff7a2a, 0, 120, 2), new THREE.PointLight(0xff9a40, 0, 80, 2)];
  // a burning tree: crown slices from its crown base to its top, several capsules round the trunk per slice
  const trees = [];
  function addTree({ x, y, z, H, crownBase, radius, ignite, seed = 1 }) { trees.push({ x, y, z, H, crownBase, radius, ignite, seed }); }
  function update(clock) {
    let k = 0;
    for (const t of trees) {
      const slices = 10;
      for (let s = 0; s < slices && k < 60; s++) {
        const f0 = s / slices, f1 = (s + 1) / slices, y0 = t.y + t.crownBase + (t.H - t.crownBase) * f0, y1 = t.y + t.crownBase + (t.H - t.crownBase) * f1;
        const rel = (y0 - t.y) / t.H, tIgn = t.ignite + 1.5 + rel * 11, since = clock - tIgn;
        // needles flash over ~5 s, then the twigs and small limbs burn less fiercely for ~40 s
        const flash = since < 0 ? 0 : since < 0.8 ? since / 0.8 : Math.exp(-(since - 0.8) / 4.5);
        const tail = since < 0 ? 0 : 0.12 * Math.exp(-since / 40);
        const rate = flash + tail;
        const crownR = t.radius * Math.max(0.15, 1 - f0 * 0.95);
        for (let a = 0; a < 4 && k < 60; a++) {
          const ang = t.seed * 2.1 + s * 2.39 + a * Math.PI / 2, rr = crownR * 0.6;
          if (rate <= 0.001) { sim.setEmitter(k++, null); continue; }
          // each clump of burning foliage pulses on its own
          const ph = k * 1.618, fl = 0.55 + 0.45 * Math.sin(clock * 5.3 + ph * 7) * Math.sin(clock * 2.1 + ph * 3) + 0.25 * Math.sin(clock * 11.7 + ph * 13);
          sim.setEmitter(k++, { a: [t.x + Math.cos(ang) * rr, y0, t.z + Math.sin(ang) * rr], b: [t.x + Math.cos(ang) * rr * 0.6, y1, t.z + Math.sin(ang) * rr * 0.6], radius: crownR * 0.85,
            fuel: 5 * rate * fl, heat: 600 * rate * fl, soot: 0.15 * rate, speed: 5 * Math.min(1, rate * 2) });
        }
      }
    }
    for (; k < 64; k++) sim.setEmitter(k, null);
    // the fire's light: at the middle of what burns, as strong as it burns
    let w = 0, cx = 0, cy = 0, cz = 0;
    for (const t of trees) { const since = clock - t.ignite - 1.5; if (since < 0) continue; const top = Math.min(t.H, t.crownBase + since * t.H / 11); const p = Math.exp(-Math.max(0, since - 12) / 8); w += p; cx += t.x * p; cy += (t.y + (t.crownBase + top) / 2) * p; cz += t.z * p; }
    if (w > 0) vol.U.lightPos.value.set(cx / w, cy / w, cz / w);
    vol.U.lightPower.value = 22 * Math.min(1, w);
    // flicker from the flames' own pulsing; candela scaled so the ground 15 m away reads clearly in the dark
    const fl = 0.8 + 0.12 * Math.sin(clock * 9.1) * Math.sin(clock * 4.3 + 1) + 0.08 * Math.sin(clock * 17.3);
    const P = vol.U.lightPos.value;
    lights[0].position.set(P.x, P.y - 2, P.z); lights[0].intensity = 2600 * Math.min(1, w) * fl;
    lights[1].position.set(P.x + Math.sin(clock * 3) * 0.8, P.y - 6, P.z + Math.cos(clock * 2.3) * 0.8); lights[1].intensity = 900 * Math.min(1, w) * (1.9 - fl);
  }
  return { sim, mesh: vol.mesh, volume: vol, lights, addTree, update, step: dt => sim.step(dt, 1) };
}
