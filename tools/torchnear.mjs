// usage: node tools/torchnear.mjs <outPrefix> [dist] [times ms] — in the burn, a tree near the knoll torched with the
// ground fire at its foot, seen in walk mode from dist metres at eye height: a strip of screenshots (the embers and sparks
// close up)
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/torch', dist = +(process.argv[3] ?? 7), times = (process.argv[4] ?? '1500,3500,6000,9000,13000').split(',').map(Number);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 600)));
await p.goto('http://127.0.0.1:5173/?phase=burn&keepcam&shot' + (process.env.Q ?? ''));
await p.waitForFunction(() => window.__demo?.ready && window.__state?.phase === 'burn', null, { timeout: 300000 }); await p.waitForTimeout(1500);
const T = await p.evaluate(() => { const F = window.__forest, L = F.list; let best = -1, bd = 1e9; L.forEach((t, i) => { if (t.kind !== 0) return; const d = Math.hypot(t.x - (22.5 - 30), t.z - (-27.5 + 25)); if (d < bd) { bd = d; best = i; } }); const t = L[best]; window.__burn.setWind(6, 268 * Math.PI / 180); window.__burn.pace = 6; window.__burn.ignite(t.x + 1.5, t.z + 2); window.__forest.setFire(best, window.__FIRE.clock.value + 1.0, 1, 30); window.__director.setTorch(t.x, t.z); return [t.x, t.z, best]; });
await p.evaluate(() => window.__explore.setMode(new URLSearchParams(location.search).has('orbit') ? 'orbit' : 'walk'));
const place = () => p.evaluate(([x, z, d]) => { const h = window.__heightAt, V = window.__cam.position.constructor; const cx = x - d, cz = z + d * 0.35; window.__explore.lookFrom(new V(cx, h(cx, cz) + 1.7, cz), new V(x, h(x, z) + +(new URLSearchParams(location.search).get('lookup') ?? 6), z)); }, [T[0], T[1], dist]);
const t0 = Date.now();
for (const [k, ms] of times.entries()) { await place(); const w = ms - (Date.now() - t0); if (w > 0) await p.waitForTimeout(w); await p.screenshot({ path: `${out}-${k}.png` }); }
console.log(JSON.stringify({ tree: T, fps: await p.evaluate(() => window.__demo.fps) }));
await b.close();
