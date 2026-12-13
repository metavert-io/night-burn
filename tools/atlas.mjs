// usage: node tools/atlas.mjs <style> <out.png> — draw a needle atlas in the page and save it (on a mid-grey background)
import { chromium } from 'playwright';
const [style, out] = process.argv.slice(2);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.goto('http://127.0.0.1:5173/index.html?noop');
await p.evaluate(async st => { const m = await import('/src/needles.js'); const a = m.needleAtlas(st); document.body.innerHTML = ''; document.body.style.background = '#556'; const c = a.map.image; c.style.width = '1024px'; document.body.appendChild(c); }, style);
await p.screenshot({ path: out }); await b.close();
