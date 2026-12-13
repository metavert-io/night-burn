// The baked data: manifest.json and one .bin per pack, sliced into typed arrays by the manifest's index.
const TYPES = { Float32Array, Int32Array, Uint32Array, Uint8Array };

// onBytes(received, total) as the packs stream in
export async function loadData(base = './data/', onBytes = null) {
  const manifest = await (await fetch(base + 'manifest.json')).json();
  const packs = {}, total = Object.values(manifest.files).reduce((a, f) => a + f.bytes, 0);
  let got = 0;
  const read = async url => {
    const res = await fetch(url);
    if (!res.body || !onBytes) { const b = await res.arrayBuffer(); got += b.byteLength; onBytes?.(got, total); return b; }
    const reader = res.body.getReader(), chunks = []; let n = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; got += value.length; onBytes(got, total); }
    const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out.buffer;
  };
  await Promise.all(Object.entries(manifest.files).map(async ([name, f]) => {
    const buf = await read(base + f.file);
    packs[name] = Object.fromEntries(Object.entries(f.arrays).map(([k, a]) => [k, new TYPES[a.type](buf, a.offset, a.length)]));
  }));
  return { manifest, packs };
}
