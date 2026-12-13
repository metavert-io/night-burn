// usage: node tools/fps.mjs — frame rate and GPU time per frame in the main views, sampled three times each (other work on
// the machine moves the frame rate; the GPU time moves less)
import { chromium } from 'playwright';
const views = [
  ['forest, golden hour', '?phase=forest&gpu&camg=-34,1.8,66,-60,7,28'],
  ['forest, night', '?phase=forest&gpu&tod=1&camg=-34,1.8,66,-60,7,28'],
  ['burn, crown fire', '?phase=burn&gpu', async p => { await p.evaluate(() => { window.__burn.pace = 14; window.__burn.ignite(22.5, -27.5); }); await p.waitForTimeout(40000); }],
  ['after, 12 years', '?phase=after&gpu&years=12'],
];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
for (const [name, q, prep] of views) {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.goto('http://127.0.0.1:5173/' + q);
  await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 240000 });
  await p.waitForTimeout(8000);
  if (prep) await prep(p);
  const s = [];
  for (let k = 0; k < 3; k++) { await p.waitForTimeout(5000); s.push(await p.evaluate(() => ({ fps: window.__demo.fps, render: window.__demo.gpuRender, compute: window.__demo.gpuCompute, burning: window.__demo.burning }))); }
  console.log(name.padEnd(22), s.map(x => `${x.fps} fps (GPU ${x.render ?? '-'} + ${x.compute ?? '-'} ms${x.burning ? `, ${x.burning} m² flaming` : ''})`).join(' | '));
  await p.close();
}
await b.close();
