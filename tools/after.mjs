// usage: node tools/after.mjs <outPrefix> — a fire run up the slope with the tanker's line ahead of it, then the morning
// after (the scar from above) and the years after (1, 3, 8, 15) from inside it, as the tour frames them
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/after';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam&shot');
await p.waitForFunction(() => window.__demo?.ready, null, { timeout: 300000 });
await p.evaluate(() => { window.__burn.pace = 30; window.__burn.ignite(22.5, -27.5); window.__director.setFocus(22.5, -27.5); });
await p.waitForTimeout(+(process.env.GROW ?? 35000));
await p.evaluate(() => { window.__burn.pace = 3; window.__callTanker(380, 80); });
await p.waitForTimeout(30000);
await p.evaluate(() => window.__act('dawn'));
await p.waitForTimeout(4000);
const sc = await p.evaluate(() => window.__burn.scar());
console.log('scar', JSON.stringify(sc));
const shot = async (name, fn) => { await p.evaluate(fn); await p.waitForTimeout(1800); await p.screenshot({ path: `${out}-${name}.png` }); };
await shot('dawn', () => { const sc = window.__burn.scar(), h = window.__heightAt, V = window.__cam.position.constructor, span = Math.max(sc.max[0] - sc.min[0], sc.max[1] - sc.min[1]); const c = [sc.centre[0] - span * 0.35 + 4, 0, sc.max[1] + span * 0.25 - 3]; c[1] = h(c[0], c[2]) + span * 0.55 + 40; window.__explore.lookFrom(new V(...c), new V(sc.centre[0], h(sc.centre[0], sc.centre[1]), sc.centre[1] - span * 0.15)); });
for (const y of [1, 3, 8, 15]) {
  await p.evaluate(y => { window.__state.years = y; }, y); await shot(`y${y}`, () => { const y = window.__state.years; window.__state.years = y; window.__after.setYear(y, window.__cam); const sc = window.__burn.scar(), h = window.__heightAt, V = window.__cam.position.constructor; const c = [sc.severe[0] - 5, 0, sc.severe[1] + 7]; c[1] = h(c[0], c[2]) + 3.4; window.__explore.lookFrom(new V(...c), new V(sc.severe[0] + 6, h(sc.severe[0] + 6, sc.severe[1] - 24) + 2.5, sc.severe[1] - 24)); });
}
await b.close();
