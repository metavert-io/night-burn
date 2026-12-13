// usage: node tools/drop.mjs <outPrefix> — the burn at first light, a fire lit and run, the air tanker called; screenshots
// of the plane coming in, the load leaving it, the curtain coming down through the crowns, and the stain after
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/drop';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 400)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?phase=burn&tod=' + (process.env.TOD ?? '1.9') + '&keepcam');
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 240000 });
await p.evaluate(() => { const S = { x: 22.5, z: -27.5 }; window.__state.todTarget = +(new URLSearchParams(location.search).get('tod')); window.__state.tod = window.__state.todTarget - 0.01; window.__burn.pace = 30; window.__burn.ignite(S.x, S.z); });
await p.waitForTimeout(+(process.env.GROW ?? 25000));
console.log('fire:', JSON.stringify(await p.evaluate(() => ({ burning: window.__burn.burningCount, head: window.__burn.head() }))));
const ok = await p.evaluate(() => { window.__burn.pace = 3; return window.__callTanker(420); });
console.log('called:', ok, JSON.stringify(await p.evaluate(() => { const r = window.__tanker.run; return r && { A: r.A, B: r.B, F: r.F, alt: r.alt, landT: r.landT, L: r.L }; })));
// a camera beside the line, above the crowns, kept on the plane / the line
const aim = mode => p.evaluate(m => {
  const r = window.__tanker.last, cam = window.__cam, h = window.__heightAt, P = window.__tanker.plane.position;
  const M = [(r.A[0] + r.B[0]) / 2, (r.A[1] + r.B[1]) / 2], n = [-r.d[1], r.d[0]];
  if (m === 'side') { const c = [M[0] + n[0] * 120 - r.d[0] * 40, 0, M[1] + n[1] * 120 - r.d[1] * 40]; cam.position.set(c[0], h(c[0], c[2]) + 62, c[2]); window.__explore.lookFrom(new cam.position.constructor(c[0], h(c[0], c[2]) + 62, c[2]), new cam.position.constructor(P.x, P.y - 6, P.z)); }
  if (m === 'close') { const V = cam.position.constructor; window.__explore.lookFrom(new V(P.x + n[0] * 45 - r.d[0] * 30, P.y - 4, P.z + n[1] * 45 - r.d[1] * 30), new V(P.x - r.d[0] * 8, P.y - 9, P.z - r.d[1] * 8)); }
  if (m === 'low') { const c = [M[0] + n[0] * 34 - r.d[0] * 20, 0, M[1] + n[1] * 34 - r.d[1] * 20]; const V = cam.position.constructor; window.__explore.lookFrom(new V(c[0], h(c[0], c[2]) + 7, c[2]), new V(M[0], h(M[0], M[1]) + 16, M[1])); }
  if (m === 'top') { const V = cam.position.constructor; window.__explore.lookFrom(new V(M[0] + n[0] * 90, h(M[0], M[1]) + 140, M[1] + n[1] * 90), new V(M[0], h(M[0], M[1]), M[1])); }
  return { s: Math.round(r.s ?? 0), t: +(r.t ?? 0).toFixed(1), fps: window.__demo.fps, rel: r.s / 62 };
}, mode);
const shots = (process.env.SHOTS ?? 'side@8,close@8.6,side@10,low@15,low@18,top@26').split(',');
for (const s of shots) {
  const [mode, at] = s.split('@');
  // follow until the plane's own clock comes to it (keep the camera on it meanwhile)
  while ((await aim(mode)).t < +at) await p.waitForTimeout(120);
  const info = await aim(mode); await p.waitForTimeout(60);
  await p.screenshot({ path: `${out}-${mode}-${at}.png` });
  console.log(s, JSON.stringify(info), JSON.stringify(await p.evaluate(() => window.__tanker.stats)), JSON.stringify(await p.evaluate(() => window.__tanker.debugStain())));
}
// the morning after: the fire finished, the stain dried, seen from above and from the ground at the line
if (process.env.AFTER !== '0') {
  await p.evaluate(() => { window.__tanker.flush(); window.__burn.finishNow(6); window.__tanker.dry(); window.__state.todTarget = 2; window.__state.tod = 1.99; });
  for (const m of ['top', 'low']) { await aim(m); await p.waitForTimeout(2500); await aim(m); await p.screenshot({ path: `${out}-after-${m}.png` }); }
  console.log('after', JSON.stringify(await p.evaluate(() => window.__tanker.debugStain())));
}
await b.close();
