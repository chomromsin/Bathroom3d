// Renders the panoramas of the light version (public/pano) with the real renderer.
//   npm run dev                      (in one window, needs a fast graphics card)
//   npm i --no-save puppeteer-core   (once)
//   node tools/bake-pano.mjs [view …]
// For every viewpoint and every light on its own: the picture (NAME.webp) and the
// diffuse light falling on things (NAME-d.webp, for recolouring), as six cube
// faces side by side. slots.webp says which colour setting each pixel belongs to.
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
const OUT = new URL('../public/pano/', import.meta.url), views = process.argv.slice(2).length ? process.argv.slice(2) : ['room', 'mirror', 'bath'];
const N = 1024, ND = 384, PAD = 4, FRAMES = +(process.env.FRAMES || 400);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 600000,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--no-first-run', '--window-size=800,600'] });
const p = await b.newPage(); await p.setViewport({ width: 800, height: 600 });
p.on('pageerror', (e) => console.log('PAGE', e.message));
await p.goto((process.env.BASE || 'http://127.0.0.1:5188/') + '?test', { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.app && (app.ready || app.error)', { timeout: 90000 });
await p.evaluate((N, ND, PAD) => {
  const { pt } = room, dev = pt.gpu.device; room.tick = () => {};
  const lum = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;
  const FACES = [[[0, 0, -1], [0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]];
  const camera = (pos, f, n) => ({ pos, right: FACES[f][0], up: FACES[f][1], fwd: FACES[f][2], fov: 2 * Math.atan(n / (n - 2 * PAD)), curve: 1 });
  const frames = async (n) => { for (let i = 0; i < n; i++) { pt.render(1 / 60); if (i % 8 === 7) await dev.queue.onSubmittedWorkDone(); } await dev.queue.onSubmittedWorkDone(); };
  const read = async () => {
    const t = pt.hist[(pt.n - 1) & 1], w = pt.W, wide = pt.histFormat === 'rgba32float', row = w * 16;
    if (!wide) throw new Error('needs float32-filterable');
    const buf = dev.createBuffer({ size: row * w, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = dev.createCommandEncoder();
    e.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: row }, [w, w]); dev.queue.submit([e.finish()]);
    await buf.mapAsync(GPUMapMode.READ); const a = new Float32Array(buf.getMappedRange().slice(0)); buf.destroy(); return a;
  };
  const save = async (img, w, type, q) => {
    const c = new OffscreenCanvas(w * 3, w * 2); c.getContext('2d').putImageData(img, 0, 0);
    const u = new Uint8Array(await (await c.convertToBlob({ type, quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s);
  };
  // v → log2(1 + 16 v) / top, v = radiance × scale: even steps from a dark corner to the sky
  const encode = async (faces, w) => {
    let s = 0, n = 0; for (const a of faces) for (let i = 0; i < a.length; i += 4) { s += Math.log2(Math.max(lum(a[i], a[i + 1], a[i + 2]), 1e-7)); n++; }
    const scale = 0.45 / 2 ** (s / n), high = Float32Array.from({ length: Math.floor(faces.length * w * w / 7) }, (_, j) => { const i = j * 7, a = faces[Math.floor(i / (w * w))], o = (i % (w * w)) * 4; return Math.max(a[o], a[o + 1], a[o + 2]) * scale; }).sort();
    const top = Math.log2(1 + 16 * Math.min(4000, Math.max(4, high[Math.floor(high.length * 0.9995)]))), img = new ImageData(w * 3, w * 2);
    faces.forEach((a, f) => { const ox = (f % 3) * w, oy = Math.floor(f / 3) * w;
      for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((oy + y) * w * 3 + ox + x) * 4; for (let k = 0; k < 3; k++) { const v = Math.max(a[i + k], 0) * scale; img.data[o + k] = Math.round(255 * Math.min(1, Math.log2(1 + 16 * v) / top)); } img.data[o + 3] = 255; } });
    // 8 × 8 averages per face, for the automatic exposure
    const G = 8, grid = faces.flatMap((a) => { const g = new Float64Array(G * G * 3); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const c = (Math.floor(y * G / w) * G + Math.floor(x * G / w)) * 3, i = (y * w + x) * 4; for (let k = 0; k < 3; k++) g[c + k] += a[i + k]; } return Array.from(g, (v) => +(v / (w * w / G / G)).toPrecision(3)); });
    return { scale, top: +top.toFixed(4), grid, data: await save(img, w, 'image/webp', 0.88) };
  };
  const start = (lamp, scene) => {
    const s = room.state; s.lamps.forEach((l, i) => { l.on = i === lamp; l.hex = '#ffffff'; l.power = 1; room.pushLamp(i); });
    if (scene) { s.hour = scene.hour; s.clouds = scene.clouds; room.pushSky(); }
    else { room.pushSky(); const off = pt.frame; off.set('sunTrue', 0, -0.5, -0.8, 0); off.set('moonTrue', 0, -0.5, -0.8, 0); off.set('sunDir', 0, -0.5, -0.8, 1); off.set('cloud', 0, 0, 0); pt.day = 0; pt.skyDirty = true; pt.changed('sky'); }
    if (room.layoutDirty) { pt.setLayout(room.layout); room.layoutDirty = false; }
  };
  window.bake = {
    async layer(at, lamp, scene, n) {
      pt.quality = { atrous: 5, surfelRays: 2, cloudSteps: 40 }; start(lamp, scene); const L = [], D = [];
      pt.debug = 0; pt.resize(512, 512, 512, 512);              // fill the light cache from all sides first
      for (let k = 0; k < 2; k++) for (let f = 0; f < 6; f++) { pt.setCamera(camera(at, f, 512)); await frames(40); }
      pt.resize(N, N, N, N); for (let f = 0; f < 6; f++) { pt.setCamera(camera(at, f, N)); pt.reset = true; await frames(n); L.push(await read()); }
      pt.debug = 3; pt.resize(ND, ND, ND, ND); for (let f = 0; f < 6; f++) { pt.setCamera(camera(at, f, ND)); pt.reset = true; await frames(300); const a = await read(); for (let i = 0; i < a.length; i++) a[i] *= 2; D.push(a); }
      pt.debug = 0; return [await encode(L, N), await encode(D, ND)];
    },
    async slots(at) {
      const n = 29, best = Array.from({ length: 6 }, () => ({ v: new Float32Array(N * N), k: new Uint8Array(N * N) })); start(-1, { hour: 12.3, clouds: 0.4 }); pt.resize(N, N, N, N);
      for (let k = 0; k < n; k++) {
        for (let j = 0; j < n; j++) pt.setMaterial(j, j === k ? [1, 1, 1] : [0, 0, 0], room.state.slots[Object.keys(room.state.slots)[j - 2]]?.[1] ?? 0);
        pt.debug = k === 10 ? 9 : 8;
        for (let f = 0; f < 6; f++) { pt.setCamera(camera(at, f, N)); pt.reset = true; await frames(16); const a = await read(), B = best[f]; for (let i = 0; i < N * N; i++) { const v = (a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2]) / 3 - (k === 10 ? 0.06 : 0.03); if (v > B.v[i]) { B.v[i] = v; B.k[i] = k + 1; } } }
      }
      const img = new ImageData(N * 3, N * 2);
      best.forEach((B, f) => { for (let i = 0; i < N * N; i++) { const o = ((Math.floor(f / 3) * N + Math.floor(i / N)) * N * 3 + (f % 3) * N + i % N) * 4; img.data[o] = B.k[i] * 8; img.data[o + 1] = Math.min(248, Math.round(Math.min(B.v[i], 1) * 15.5) * 16); img.data[o + 3] = 255; } });
      pt.debug = 0; room.pushAll(); return save(img, N, 'image/webp', 1);         // 1 means lossless
    },
  };
}, N, ND, PAD);
const { VIEWS, SCENES } = await p.evaluate(async () => ({ VIEWS: (await import('/src/controls/Walker.js')).VIEWS, SCENES: (await import('/src/state.js')).SCENES }));
const file = new URL('info.json', OUT), info = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
Object.assign(info, { size: N, pad: PAD, sizeD: ND }); info.views ??= {};
for (const v of views) {
  mkdirSync(new URL(`${v}/`, OUT), { recursive: true }); const V = VIEWS[v], at = [V.at[0], V.y ?? 1.6, V.at[1]], out = (info.views[v] = { at, layers: {} });
  const put = async (name, lamp, scene) => {
    const t = Date.now(), [L, D] = await p.evaluate((...a) => bake.layer(...a), at, lamp, scene, FRAMES);
    writeFileSync(new URL(`${v}/${name}.webp`, OUT), Buffer.from(L.data, 'base64')); writeFileSync(new URL(`${v}/${name}-d.webp`, OUT), Buffer.from(D.data, 'base64'));
    out.layers[name] = { s: L.scale, sd: D.scale, t: L.top, td: D.top, g: L.grid, gd: D.grid }; console.log(v, name, `${Math.round(L.data.length * 0.75 / 1024)} + ${Math.round(D.data.length * 0.75 / 1024)} KB`, `${((Date.now() - t) / 1000).toFixed(0)} s`);
  };
  for (const [k, s] of Object.entries(SCENES)) await put(k, -1, s);
  for (const [i, k] of [[0, 'sconceL'], [1, 'sconceR'], [2, 'pendant'], [3, 'candle']]) await put(k, i, null);
  writeFileSync(new URL(`${v}/slots.webp`, OUT), Buffer.from(await p.evaluate((a) => bake.slots(a), at), 'base64')); console.log(v, 'slots');
  writeFileSync(file, JSON.stringify(info));
}
await b.close();
