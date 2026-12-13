// usage: node tools/runview.mjs <outPrefix> [jumpFireSeconds] — the burn lit at the knoll's snag as the tour lights it, run on
// at once (burn.jump) and seen from beside its front as the tour's crown run frames it, a few seconds apart
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/run', J = +(process.argv[3] ?? 900);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam&shot');
await p.waitForFunction(() => window.__demo?.ready && window.__state?.phase === 'burn', null, { timeout: 300000 }); await p.waitForTimeout(1500);
await p.evaluate(() => { window.__burn.setDrought(0.95); window.__burn.setWind(12, 268 * Math.PI / 180); window.__burn.pace = 26; window.__burn.ignite(22.5, -27.5); window.__director.setFocus(22.5, -27.5); });
await p.waitForTimeout(9000);
await p.evaluate(J => window.__act('run', J), J);
// several views (VIEWS: x,dy,z,tx,tdy,tz;... relative to the run's head) one after another, or one view at four times
const views = (process.env.VIEWS ?? process.env.VIEW ?? '-120,50,90,0,22,5').split(';').map(v => v.split(',').map(Number));
for (const [k, ms] of (views.length > 1 ? views.map((_, i) => [i, 1200 + i * 1500]) : [[0, 600], [1, 3000], [2, 6000], [3, 10000]])) {
  const V = views[Math.min(k, views.length - 1)];
  await p.waitForTimeout(views.length > 1 ? (k ? 1500 : 1200) : ms - (k ? [0, 600, 3000, 6000][k] : 0));
  await p.evaluate(V => { const R = window.__director.run ?? window.__director.focus, h = window.__heightAt, Vc = window.__cam.position.constructor, c = [R.x + V[0], 0, R.z + V[2]], t = [R.x + V[3], 0, R.z + V[5]]; window.__explore.lookFrom(new Vc(c[0], h(c[0], c[2]) + V[1], c[2]), new Vc(t[0], h(t[0], t[2]) + V[4], t[2])); }, V);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}-${k}.png` });
  console.log(k, JSON.stringify(await p.evaluate(() => ({ burning: window.__burn.burningCount, run: window.__director.run, fps: window.__demo.fps, crowns: window.__forest.list.filter((t, i) => { const f = window.__forest.fireOf(i); return f[0] < 1e8 && f[1] >= 0.5 && window.__FIRE.clock.value - f[0] < 40 && window.__FIRE.clock.value - f[0] > 1; }).length }))));
}
await b.close();
