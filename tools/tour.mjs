// usage: node tools/tour.mjs <outPrefix> [t1,t2,...] — the tour from the start screen, a screenshot at each tour time (s), the
// frame rate and the caption there
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/tour', times = (process.argv[3] ?? '20,60,95,116,131,136,143,147,157,180').split(',').map(Number);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 400)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/');
if (process.env.DBG) await p.evaluate(() => { window.__dbgTour = true; });
await p.waitForFunction(() => !document.getElementById('go-tour').disabled, null, { timeout: 240000 });
await p.click('#go-tour');
for (const t of times) {
  await p.waitForFunction(t => (window.__director?.time ?? 0) >= t, t, { timeout: 400000, polling: 100 });
  await p.screenshot({ path: `${out}-${t}.png` });
  console.log(t, JSON.stringify(await p.evaluate(() => ({ fps: window.__demo.fps, cap: document.querySelector('#caption .k')?.textContent, burning: window.__burn.burningCount, tanker: window.__tanker.stats, tod: +window.__state.tod.toFixed(2), ...(new URL(location.href).searchParams.has('dbg') || window.__dbgTour ? { stain: window.__tanker.debugStain(), cam: window.__cam.position.toArray().map(v => Math.round(v)) } : {}) }))));
}
await b.close();
