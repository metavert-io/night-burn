import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 500)));
const t0 = Date.now();
await p.goto(process.argv[2]);
for (let s = 0; s < 120; s++) { const st = await p.evaluate(() => window.__demo ? { f: window.__demo.frame, fps: window.__demo.fps } : null); if (st && st.f > 30) { console.log('frame 30 after', (Date.now() - t0) / 1000, 's', st); break; } await p.waitForTimeout(1000); }
if (process.argv[3]) await p.screenshot({ path: process.argv[3] });
await b.close();
