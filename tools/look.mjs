// usage: node tools/look.mjs <query> <out.png> <x,y,z> <tx,ty,tz> [waitMs] [evalJs] — a page opened at ?<query>, then the
// camera put at x, y (height above the ground), z looking at tx, ty (above the ground), tz; a screenshot after waitMs
// (a comma list of waits gives a strip: out-0.png, out-1.png ...). evalJs runs first (after the page is ready).
import { chromium } from 'playwright';
const [q, out, from, to, waits = '2500', js] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +(process.env.W ?? 1600), height: +(process.env.H ?? 900) } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 400)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?' + q);
await p.waitForFunction(() => window.__demo?.ready && window.__state?.phase !== 'start', null, { timeout: 300000 });
await p.waitForTimeout(+(process.env.SETTLE ?? 3000));
if (js) console.log('eval:', JSON.stringify(await p.evaluate(js)));
const f = from.split(',').map(Number), t = to.split(',').map(Number);
const place = () => p.evaluate(([f, t]) => { const h = window.__heightAt, V = window.__cam.position.constructor; window.__explore.lookFrom(new V(f[0], h(f[0], f[2]) + f[1], f[2]), new V(t[0], h(t[0], t[2]) + t[1], t[2])); }, [f, t]);
await place();
const W = waits.split(',').map(Number);
for (const [k, w] of W.entries()) {
  await p.waitForTimeout(w); if (process.env.HOLD) await place();
  await p.screenshot({ path: W.length > 1 ? out.replace(/\.png$/, `-${k}.png`) : out });
}
console.log('fps', await p.evaluate(() => window.__demo.fps));
await b.close();
