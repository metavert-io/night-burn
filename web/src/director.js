// The tour, about two minutes: golden evening in the forest with the deer, the creek, moonrise, the lightning strike, the
// first tree torching, the crown run and the ember storm, the air tanker's drop at first light, the morning after over
// the burn scar with the red line beyond it, and the years passing as life comes back. A list of shots, each a camera move
// (positions given as height above the ground at x, z, so they sit on the terrain) or one that follows what happens, and
// the things that happen in it.
import { makePath, playPath, clearanceFromSamples } from 'daedala/solvers/path';

export function createDirector({ camera, heightAt, plan, act, tanker, fireAt, frontAt, trunks = [] }) {
  const S = plan.SNAG, K = plan.SPUR.knoll;
  // where the fire started (the bolt picks its own way: set when it lands); the shots after the strike are framed on it
  const F = { x: S.x, z: S.z }, T = { x: S.x, z: S.z - 10, d: [-0.85, 0.53], H: 24 }, R = { x: S.x, z: S.z - 60 };   // (T: the tree that torches; R: the crown run's head)
  let scar = null, stain = null;   // (the burned ground, once the fire is out; where the retardant landed)
  // [start (s), from cam, to cam, from look, to look, caption, on enter]
  // the air tanker's shots follow the plane and the line it drops on (set when it is called): a camera beside the line,
  // above the crowns, turning to keep the plane in view as it comes in and drops; then down among the crowns as the curtain
  // comes through them
  const line = () => tanker?.run ?? tanker?.last;
  // (the line's middle, and the way across it toward the burned side: down the slope, south)
  const side = r => { const M = [(r.A[0] + r.B[0]) / 2, (r.A[1] + r.B[1]) / 2], n0 = [-r.d[1], r.d[0]], n = n0[1] < 0 ? [-n0[0], -n0[1]] : n0; return { M, n }; };
  const shots = [
    // (down into the stand on a path that keeps two metres from every trunk: Daedala's camera path)
    { t: 0, path: true, cam: [[-75, 9, 95], [-58, 3.5, 44]], look: [[-10, 14, 10], [-46, 1.2, 24]], cap: ['The forest', 'A dry summer evening on the slope. Pine, fir and the low sun.'], enter: () => act('forest') },
    { t: 12, cam: [[34, 2.2, 112], [4, 3.2, 102]], look: [[-20, 1.2, 118], [-30, 1.5, 116]], cap: ['The creek', 'Water on the valley floor, simulated as it runs.'] },
    { t: 19, cam: [[-90, 40, 125], [-55, 75, 105]], look: [[S.x, 30, S.z], [S.x, 40, S.z]], cap: ['Moonrise', 'The wind gets up. The fuel has been drying for weeks.'], enter: () => act('night') },
    { t: 27, cam: [[S.x - 72, 44, S.z + 58], [S.x - 66, 42, S.z + 52]], look: [[S.x, 40, S.z], [S.x, 38, S.z]], cap: ['Lightning', 'The bolt finds its own way down: to the tallest thing near it.'], enter: () => act('strike') },
    // (one tree seen whole as the fire climbs it: from forty metres on the side with fewest crowns in the way, level with its
    // lower crown, through a long lens; its trunk and crown, the flames' tongues, the embers and the smoke going up)
    { t: 36, fov: 32, cam: [() => torchCam(42), () => torchCam(36)], look: [() => [T.x, T.H * 0.42, T.z], () => [T.x, T.H * 0.55, T.z]], cap: ['Torching', 'A tree goes up all at once: the fire climbs its ladder of dead limbs into the crown.'], enter: () => act('torch') },
    // (framed on the head of the run, which the fire is run on to as the shot opens: from below and to the side, the smoke
    // column above it lit from beneath)
    { t: 45, cam: [() => [R.x - 140, 70, R.z + 60], () => [R.x - 112, 46, R.z + 40]], look: [() => [R.x + 10, 30, R.z - 20], () => [R.x + 10, 35, R.z - 10]], cap: ['The crown run', 'Upslope and downwind, from crown to crown. Embers fly ahead and start spot fires.'], enter: () => act('run') },
    {
      t: 59, cap: ['First light: the air tanker', 'A line of retardant laid ahead of the fire. The load pours out, streams back and breaks into drops.'], enter: () => act('tanker'),
      fn: (t, cam) => {
        // well off to the side of the line, over the burned slope, looking across it: the plane crosses the view and the curtain
        // comes down into the crowns behind it
        const r = line(); if (!r) return null;
        const { M, n } = side(r), g = heightAt(M[0], M[1]), c = [M[0] + n[0] * 230 - r.d[0] * (25 - t * 1.6), 0, M[1] + n[1] * 230 - r.d[1] * (25 - t * 1.6)];
        c[1] = Math.max(heightAt(c[0], c[2]) + 40, g + 70);
        const P = tanker.plane.position, k = tanker.plane.visible ? 0.3 : 0;
        return { cam: c, look: [M[0] + (P.x - M[0]) * k, g + 12 + (P.y - g - 12) * k, M[1] + (P.z - M[1]) * k] };
      },
    },
    {
      t: 71, cap: ['The morning after', 'Black snags, grey ash, thin smoke in the low sun; beyond, the red line the fire did not cross.'], enter: () => act('dawn'),
      // over the burn scar from its lower edge, across the black snags toward the retardant line
      fn: t => { const sc = scar ?? { centre: [F.x, F.z - 40], min: [F.x - 60, F.z - 120], max: [F.x + 60, F.z + 10] }; const r = line(), M = r ? [(r.A[0] + r.B[0]) / 2, (r.A[1] + r.B[1]) / 2] : [(sc.severe ?? sc.centre)[0], sc.max[1] - 95]; const back = r ? side(r).n : [0, 1]; const T2 = stain ? stain.mid : M; const c = [T2[0] + back[0] * 70 - 14 + t * 0.9, 0, T2[1] + back[1] * 70 - t * 0.6]; c[1] = heightAt(c[0], c[2]) + 22; return { cam: c, look: [T2[0], heightAt(T2[0], T2[1]) + 4, T2[1]] }; },
    },
    {
      t: 83, cap: ['The years after', 'Fireweed on the ash, then shrubs and seedlings; the snags come down; the forest comes back.'], enter: () => act('years'),
      // standing in the burn, at a deer's height, the years going by
      years: t => (t < 5.5 ? 1 : t < 11 ? 3 : t < 17 ? 8 : 15),
      fn: t => { const sc = scar ?? { severe: [F.x, F.z - 40] }; const c = [sc.severe[0] - 8 + t * 0.25, 0, sc.severe[1] + 12 - t * 0.2]; c[1] = heightAt(c[0], c[2]) + 6.5; return { cam: c, look: [sc.severe[0] + 6, heightAt(sc.severe[0] + 6, sc.severe[1] - 24) + 2.5, sc.severe[1] - 24] }; },
    },
    { t: 107, end: true },
  ];
  const lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
  const at = p => { if (typeof p === 'function') p = p(); return [p[0], heightAt(p[0], p[2]) + p[1], p[2]]; };
  // the torching shot's camera: dist metres off the tree on its clearest side, level with its lower crown (a long lens)
  const torchCam = dist => { const cx = T.x + T.d[0] * dist, cz = T.z + T.d[1] * dist, g = heightAt(cx, cz); return [cx, Math.max(3, heightAt(T.x, T.z) + T.H * 0.4 - g), cz]; };
  // a fixed shot's move made into a path (Daedala's camera path) that keeps clear of the trunks near it
  function pathFor(s, next) {
    const ea = at(s.cam[0]), eb = at(s.cam[1]), la = at(s.look[0]), lb = at(s.look[1]), T = next.t - s.t, mid = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
    const keys = [[0, ea, la], [T * 0.5, mid(ea, eb, 0.5), mid(la, lb, 0.5)], [T, eb, lb]];
    const seg = (x, z) => { const dx = eb[0] - ea[0], dz = eb[2] - ea[2], l2 = dx * dx + dz * dz, u = Math.max(0, Math.min(1, ((x - ea[0]) * dx + (z - ea[2]) * dz) / l2)); return Math.hypot(x - ea[0] - dx * u, z - ea[2] - dz * u); };
    const balls = [];
    for (const tr of trunks) { if (seg(tr.x, tr.z) > 14) continue; const g = heightAt(tr.x, tr.z); for (let y = 0; y < 16; y += 1.2) balls.push(tr.x, g + y, tr.z, tr.r, 0); }
    const clearance = clearanceFromSamples({ balls: Float32Array.from(balls), want: () => 2.2, reach: 4 });
    return playPath(makePath({ keys, clearance, spacing: 0.8, iterations: 300, passes: 80 }));
  }
  let t = 0, running = false, current = -1, onCaption = () => {}, onEnd = () => {};
  const V = camera.position.clone(), look = camera.position.clone();
  return {
    get running() { return running; }, get time() { return t; },
    // the year a shot asks for (the years passing in the tour), or null
    get yearsWanted() { const s = shots[current]; return running && s?.years ? s.years(t - s.t) : null; },
    setFocus(x, z) { F.x = x; F.z = z; T.x = x; T.z = z - 10; R.x = x; R.z = z - 60; }, focus: F, run: R, setScar(sc) { scar = sc; }, setStain(st) { stain = st; }, setTorch(x, z, d = T.d, H = T.H) { T.x = x; T.z = z; T.d = d; T.H = H; }, setRun(x, z) { R.x = x; R.z = z; },
    start(capFn, endFn) { t = 0; current = -1; running = true; onCaption = capFn; onEnd = endFn; },
    stop() { running = false; onCaption(null); if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); } },
    update(dt) {
      if (!running) return;
      t += dt;
      let k = shots.length - 2; while (k > 0 && shots[k].t > t) k--;
      const s = shots[k], next = shots[k + 1];
      if (k !== current) { current = k; s.enter?.(); onCaption(s.cap); const fov = s.fov ?? 50; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } }
      if (next.end && t >= next.t) { running = false; onCaption(null); if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); } onEnd(); return; }
      const f = ease(Math.min(1, (t - s.t) / (next.t - s.t)));
      if (s.path) {
        // a shot on a path made at the start (clear of the trunks): eye and gaze from it
        s.play ??= pathFor(s, next);
        const w = s.play(t - s.t); camera.position.set(...w.eye); look.set(...w.look); camera.lookAt(look);
      } else if (s.fn) {
        // a shot that follows something (the plane): its own camera, eased toward where it asks to be
        const w = s.fn(t - s.t);
        if (w) { const k = t - s.t < 0.05 ? 1 : 0.12; camera.position.lerp(V.set(...w.cam), k); look.lerp(V.set(...w.look), t - s.t < 0.05 ? 1 : 0.2); camera.lookAt(look); }
      } else {
        // a cut at each shot's start; within it, a slow move
        const a = at(s.cam[0]), b = at(s.cam[1]), la = at(s.look[0]), lb = at(s.look[1]);
        camera.position.set(lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f));
        look.set(lerp(la[0], lb[0], f), lerp(la[1], lb[1], f), lerp(la[2], lb[2], f)); camera.lookAt(look);
      }
      if (t - s.t > (next.t - s.t) * 0.82) onCaption(null);
    },
    shots,
  };
}
