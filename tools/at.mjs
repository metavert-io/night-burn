// usage: node tools/at.mjs <url> <out-prefix> <t,t,...> [evalJs]  — screenshots when the page's clock (window.__demo.clock,
// simulation seconds) reaches each time; prints fps and the eval's result at each
import { chromium } from 'playwright';
if (process.argv.length < 5) { console.error('usage: node tools/at.mjs <url> <out-prefix> <t,t,...> [evalJs]'); process.exit(1); }
const [url, out, times, js] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error' && !m.text().includes('Invalid CommandBuffer')) console.log('[error]', m.text().slice(0, 300)); });
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 120000 });
for (const [k, t] of times.split(',').map(Number).entries()) {
  await p.waitForFunction(tt => window.__demo.clock >= tt, t, { timeout: 600000, polling: 50 });
  await p.screenshot({ path: `${out}-${k}.png` });
  const r = js ? await p.evaluate(js) : null;
  console.log(`t=${t}: clock ${(await p.evaluate(() => window.__demo.clock)).toFixed(2)} fps ${await p.evaluate(() => window.__demo.fps)}${r ? ' ' + JSON.stringify(r) : ''}`);
}
await b.close();
