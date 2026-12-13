// usage: node tools/sparks.mjs <outPrefix> [waitMs] — a fire lit at the knoll, then walk mode at eye height beside its
// front: screenshots from 1.5, 4, 10 and 25 m (the embers and sparks seen close, never as cards)
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/sparks', wait = +(process.argv[3] ?? 25000);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam&shot' + (process.env.Q ?? ''));
await p.waitForFunction(() => window.__demo?.ready && window.__state?.phase === 'burn', null, { timeout: 300000 }); await p.waitForTimeout(1500);
await p.evaluate(() => { window.__burn.setWind(8, 268 * Math.PI / 180); window.__burn.pace = +(new URLSearchParams(location.search).get("pace") ?? 20); window.__burn.ignite(22.5, -27.5); });
await p.waitForTimeout(wait);
// a burning cell on the front's flank, the camera on the burned side of it looking across the flames
const at = await p.evaluate(() => { const g = window.__burn.burningCells(), NX = 768, ox = -384, oz = -424; let best = null, bt = -1; for (const [c, b] of g) if (b.t0 > bt) { bt = b.t0; best = c; } const i = best % NX, k = (best - i) / NX; return [ox + i + 0.5, oz + k + 0.5]; });
await p.evaluate(() => window.__explore.setMode('walk'));
for (const d of (process.env.D ?? '1.5,4,10,25').split(',').map(Number)) {
  await p.evaluate(([x, z, d]) => { const h = window.__heightAt, V = window.__cam.position.constructor; const cx = x - d, cz = z + d * 0.25; window.__explore.lookFrom(new V(cx, h(cx, cz) + 1.7, cz), new V(x, h(x, z) + 1.4, z)); }, [at[0], at[1], d]);
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${out}-${d}.png` });
}
console.log(JSON.stringify(await p.evaluate(() => ({ fps: window.__demo.fps, burning: window.__burn.burningCount, mode: window.__explore.mode }))));
await b.close();
