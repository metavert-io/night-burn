// usage: node tools/deerwalk.mjs <outPrefix> — a deer walking, seen from the side at a few metres: a strip of frames a
// fifth of a second apart, so the planted hooves can be seen staying put
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/deerwalk', at = (process.argv[3] ?? '-30,98').split(',').map(Number), dist = +(process.argv[4] ?? 4.2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 400)));
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
await p.goto('http://127.0.0.1:5173/?phase=forest&shot');
await p.waitForFunction(() => window.__demo?.ready && window.__state?.phase === 'forest', null, { timeout: 300000 });
await p.waitForTimeout(8000);
// make the doe walk steadily along a line
await p.evaluate(at => { window.__deerAt = at; }, at);
// (a heading with ten metres clear ahead of it, so it walks straight across the view)
await p.evaluate(() => { const D = window.__deer; D.reset(window.__deerAt); const d = D.herd[0]; let yaw = Math.PI / 2; for (let k = 0; k < 16; k++) { const a = Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.39; let ok = true; for (let s = 0.5; s < 10 && ok; s += 0.5) ok = D.clearAt(d.x + Math.sin(a) * s, d.z + Math.cos(a) * s, a, d.s); if (ok) { yaw = a; break; } } d.yaw = yaw; d.state = 'graze'; d.walking = true; d.t = 999; d.dir = yaw; d.lookUp = true; D.herd.slice(1).forEach(o => { o.x += 30; }); });
await p.waitForTimeout(3000);
const pose = await p.evaluate(() => { const d = window.__deer.herd[0], h = window.__heightAt; return [d.x, h(d.x, d.z), d.z, d.yaw]; });
// a fixed camera beside its path, a little ahead
await p.evaluate(([x, y, z, yaw]) => { const V = window.__cam.position.constructor, f = [Math.sin(yaw), Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)]; window.__explore.lookFrom(new V(x + r[0] * 4.5 + f[0] * 1.5, y + 1.0, z + r[1] * 4.5 + f[1] * 1.5), new V(x + f[0] * 1.5, y + 0.7, z + f[1] * 1.5)); window.__explore.orbit.enabled = false; }, pose);
const place = () => p.evaluate(() => { const d = window.__deer.herd[0], h = window.__heightAt, V = window.__cam.position.constructor, yaw = d.yaw, f = [Math.sin(yaw), Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)], x = d.x, z = d.z, y = h(x, z); window.__explore.lookFrom(new V(x - r[0] * 4 + f[0] * 1.2, y + 1.0, z - r[1] * 4 + f[1] * 1.2), new V(x + f[0] * 1.2, y + 0.55, z + f[1] * 1.2)); });
const fixedAt = await p.evaluate(() => { const d = window.__deer.herd[0]; return [d.x, d.z, d.yaw]; });
const hold = () => p.evaluate(([x, z, yaw, D]) => { const h = window.__heightAt, V = window.__cam.position.constructor, f = [Math.sin(yaw), Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)], y = h(x, z); window.__explore.lookFrom(new V(x + r[0] * D + f[0] * 1.2, y + 0.75, z + r[1] * D + f[1] * 1.2), new V(x + f[0] * 1.2, y + 0.6, z + f[1] * 1.2)); }, [...fixedAt, dist]);
for (let k = 0; k < 6; k++) { await hold(); await p.waitForTimeout(80); await p.screenshot({ path: `${out}-${k}.png` }); await p.waitForTimeout(150); }
console.log(JSON.stringify(await p.evaluate(() => { const d = window.__deer.herd[0]; return { speed: d.speed, legs: d.gait.legs.map(l => [l.name, l.stance, l.foot.map(v => +v.toFixed(2))]) }; })));
await b.close();
