// usage: node tools/seq.mjs <url> <out-prefix> <ms,ms,...>  — screenshots at times after the page is drawing (for events)
import { chromium } from 'playwright';
if (process.argv.length < 5) { console.error('usage: node tools/seq.mjs <url> <out-prefix> <ms,ms,...>'); process.exit(1); }
const [url, out, times] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 90000 });
const t0 = Date.now();
for (const [k, ms] of times.split(',').map(Number).entries()) { const wait = ms - (Date.now() - t0); if (wait > 0) await p.waitForTimeout(wait); await p.screenshot({ path: `${out}-${k}.png` }); }
console.log('fps', await p.evaluate(() => window.__demo.fps));
await b.close();
