// usage: node tools/burnview.mjs <outPrefix> [waitMs] — a fire lit at the knoll with the wind up, run a while, then views of
// it from the middle distance and closer (camg-style: x, dy, z, tx, tdy, tz relative to the ground)
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/burn', wait = +(process.argv[3] ?? 40000);
// (views relative to the fire's head when it is time to look)
const views = (process.env.VIEWS ?? 'mid:-150,60,90,0,35,-20;side:-90,45,20,0,25,-10;close:-50,40,30,0,22,-5').split(';').map(s => { const [n, v] = s.split(':'); return [n, v.split(',').map(Number)]; });
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam' + (process.env.Q ?? ''));
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 300000 });
await p.evaluate(p => { window.__burn.setWind(+(new URLSearchParams(location.search).get('w') ?? 11), 268 * Math.PI / 180); window.__burn.pace = p; window.__burn.ignite(22.5, -27.5); }, +(process.env.PACE ?? 30));
await p.waitForTimeout(wait);
for (const [name, c] of views) {
  await p.evaluate(c => { const H = window.__burn.head() ?? [22.5, -27.5], h = window.__heightAt, V = window.__cam.position.constructor, a = [H[0] + c[0], H[1] + c[2]], t = [H[0] + c[3], H[1] + c[5]]; window.__explore.lookFrom(new V(a[0], h(a[0], a[1]) + c[1], a[1]), new V(t[0], h(t[0], t[1]) + c[4], t[1])); }, c);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}-${name}.png` });
  console.log(name, JSON.stringify(await p.evaluate(() => { const F = window.__forest, now = window.__FIRE.clock.value; let crowns = 0, torched = 0; F.list.forEach((t, i) => { const f = F.fireOf(i); if (f[0] < 1e8 && f[1] >= 0.5) { torched++; if (now - f[0] > 1 && now - f[0] < 40) crowns++; } }); return { fps: window.__demo.fps, burning: window.__burn.burningCount, crowns, torched, limbs: window.__collapse.count, whirls: window.__whirls.count, wind: window.__burn.P.wind.speed }; })));
}
await b.close();
