// usage: node tools/confirm.mjs <outPrefix> — screenshots that show the deer, a fire whirl, a falling limb and a toppling tree
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/confirm';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
const look = (from, to) => p.evaluate(([f, t]) => { const V = window.__cam.position.constructor; window.__explore.lookFrom(new V(...f), new V(...t)); }, [from, to]);
// the deer in the forest
await p.goto('http://127.0.0.1:5173/?phase=forest&shot');
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 300000 });
await p.waitForTimeout(4000);
const d = await p.evaluate(() => window.__deer.herd.map(h => [h.x, window.__heightAt(h.x, h.z), h.z]));
await look([d[0][0] - 9, d[0][1] + 2.2, d[0][2] + 7], [d[0][0], d[0][1] + 0.8, d[0][2]]); await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}-deer.png` }); console.log('deer', JSON.stringify(d[0]));
// the burn: a whirl, a limb, a toppling tree
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam&shot');
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 300000 });
await p.evaluate(() => { window.__burn.pace = 30; window.__burn.ignite(22.5, -27.5); });
const got = {};
for (let k = 0; k < 120 && Object.keys(got).length < 3; k++) {
  await p.waitForTimeout(1000);
  const s = await p.evaluate(() => ({ w: window.__whirls.list[0] && [window.__whirls.list[0].x, window.__heightAt(window.__whirls.list[0].x, window.__whirls.list[0].z), window.__whirls.list[0].z], l: window.__collapse.lastLimb, t: window.__collapse.toppling.map(i => { const t = window.__forest.list[i]; return [t.x, t.y, t.z]; })[0] }));
  if (s.w && !got.whirl) { await look([s.w[0] - 45, s.w[1] + 18, s.w[2] + 35], [s.w[0], s.w[1] + 14, s.w[2]]); await p.waitForTimeout(700); await p.screenshot({ path: `${out}-whirl.png` }); got.whirl = s.w; console.log('whirl', JSON.stringify(s.w)); }
  else if (s.t && !got.topple) { await look([s.t[0] - 35, s.t[1] + 14, s.t[2] + 30], [s.t[0], s.t[1] + 10, s.t[2]]); await p.waitForTimeout(600); await p.screenshot({ path: `${out}-topple.png` }); got.topple = s.t; console.log('topple', JSON.stringify(s.t)); }
  else if (s.l && !got.limb && s.l[1] > -100) { await look([s.l[0] - 6, s.l[1] + 1.5, s.l[2] + 5], [s.l[0], s.l[1] - 1, s.l[2]]); await p.waitForTimeout(250); await p.screenshot({ path: `${out}-limb.png` }); got.limb = s.l; console.log('limb', JSON.stringify(s.l)); }
}
// a toppling tree, brought down near a camera if none fell on its own
if (!got.topple) {
  const t = await p.evaluate(() => { const H = window.__burn.head() ?? [22.5, -40], i = window.__collapse.toppleNear(H[0] - 25, H[1] + 25); if (i < 0) return null; const t = window.__forest.list[i]; return [t.x, t.y, t.z, t.fallDir]; });
  if (t) for (const k of [0, 1, 2]) { await look([t[0] - 32, t[1] + 12, t[2] + 26], [t[0], t[1] + 9, t[2]]); await p.waitForTimeout(k ? 700 : 900); await p.screenshot({ path: `${out}-topple${k}.png` }); }
  console.log('topple', JSON.stringify(t)); got.topple = t;
}
console.log('got', Object.keys(got).join(','));
await b.close();
