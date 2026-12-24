import './ui/styles.css';
import { load } from './state.js';
import { setLang, t } from './ui/i18n.js';

const Q = new URLSearchParams(location.search), test = Q.has('test'), want = Q.get('view');
const cover = document.getElementById('cover'), $ = (s) => cover.querySelector(s);
let canvas = document.getElementById('view');
setLang(load().state.lang);
$('h1').textContent = t('loading');
const progress = (v, k) => { $('.fill').style.transform = `scaleX(${v})`; if (k && $('p').dataset.k !== k) { $('p').dataset.k = k; $('p').textContent = t(k); } };
progress(0.02, 'l_shaders');

const base = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
const openAs = (v) => { const q = new URLSearchParams(location.search); if (v) q.set('view', v); else q.delete('view'); location.search = q; };
const button = (key, onclick, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = t(key); b.onclick = onclick; return b; };
const acts = (...b) => { const d = document.createElement('div'); d.className = 'acts'; d.append(...b); return d; };
function fail(title, body, detail, ...more) {
  cover.classList.remove('out'); cover.hidden = false; $('.track').hidden = true; cover.setAttribute('role', 'alert');
  $('h1').textContent = t(title); $('p').textContent = body ? t(body) : '';
  cover.querySelectorAll('details, .acts').forEach((e) => e.remove());
  cover.append(acts(button('reload', () => location.reload()), ...more));
  if (detail) { const d = document.createElement('details'), s = document.createElement('summary'), p = document.createElement('pre'); s.textContent = t('detail'); p.textContent = detail; d.append(s, p); d.open = true; cover.append(d); }
}
const reveal = () => { cover.classList.add('out'); setTimeout(() => { cover.hidden = true; }, 1000); };
const frame = () => new Promise(requestAnimationFrame);

// A page that runs out of memory on a phone dies without a word and is loaded
// again. Leave a note before starting, so that the next try takes the light way.
const NOTE = 'bathroom-sdf/start';
const note = { get: () => { try { return +localStorage.getItem(NOTE) || 0; } catch { return 0; } }, set: (v) => { try { if (v) localStorage.setItem(NOTE, v); else localStorage.removeItem(NOTE); } catch { /* private window */ } } };

// If the full version cannot run here, do not make every visit wait to find out
// again; a new build gets a new chance.
const CANNOT = 'bathroom-sdf/cannot';
const cannot = { get: () => { try { const v = JSON.parse(localStorage.getItem(CANNOT)); return v?.build === __BUILD__ ? v.why : null; } catch { return null; } }, set: (why) => { try { localStorage.setItem(CANNOT, JSON.stringify({ build: __BUILD__, why: why.slice(0, 1500) })); } catch { /* private window */ } } };

const hooks = (window.app = { ready: false, error: null, frames: 0 });
let over = false;                                          // the light version has taken over

// ── the light version: pictures rendered beforehand ──────────────────────────
async function light(reason = null) {
  if (over) return; over = true; note.set(0); hooks.reason = reason;
  if (reason) console.warn('[light version]', reason);
  $('.acts')?.remove(); progress(0.05, 'l_light_v');
  try {
    // the canvas may already belong to WebGPU
    const c = canvas.cloneNode(false); canvas.replaceWith(c); canvas = c; document.getElementById('ui').replaceChildren();
    const { PanoApp } = await import('./pano/PanoApp.js');
    const r = await fetch(`${base}pano/info.json`); if (!r.ok) throw new Error(`pano/info.json ${r.status}`);
    const app = await PanoApp.open({ canvas, root: document.getElementById('ui'), info: await r.json(), reason, base: `${base}pano/`, progress: (v) => progress(0.1 + 0.9 * v) });
    Object.assign(hooks, { app, pt: app.pt, light: true }); if (test) window.room = app;
    const loop = (now) => { requestAnimationFrame(loop); app.tick(now); hooks.frames++; };
    app.tick(performance.now()); requestAnimationFrame(loop);
    hooks.ready = true; reveal(); app.ui.sayHint(); if (reason && want !== 'light') app.ui.toast('p_auto');
  } catch (e) {
    console.error(e); hooks.error = String(e.stack || e);
    const m = String(e.message || e);
    if (reason === 'no webgpu') fail('no_title', isSecureContext ? 'no_body' : 'no_https', m); else fail('err_title', null, reason ? `${reason}\n\n${m}` : m);
  }
}

// ── the full version: path traced live with WebGPU ───────────────────────────
async function full() {
  const { Gpu, NoWebGPU } = await import('./engine/gpu.js');
  let gpu;
  try { gpu = await Gpu.create({ plain: Q.has('plain') }); } catch (e) { return light(e instanceof NoWebGPU ? 'no webgpu' : String(e.message || e)); }
  if (gpu.software && want !== 'full') return light('software rendering only');
  try {
    if (Q.has('break')) throw new Error('test of the light version');
    const [THREE, { PathTracer, Profiler }, { Post }, { App }] = await Promise.all([import('three/webgpu'), import('./engine/PathTracer.js'), import('./engine/Post.js'), import('./app.js')]);
    let ended = false; const stopped = () => ended || over;
    gpu.device.lost.then((i) => {
      if (i.reason === 'destroyed') return; hooks.lost = i.message; ended = true;
      if (!hooks.ready) light(`device lost: ${i.message}`); else fail('err_title', 'err_lost', null, button('slow_open', () => openAs('light'), 'quiet'));
    });
    note.set(note.get() + 1); addEventListener('pagehide', () => note.set(0));
    // a slow start should never feel like a dead end
    const patience = setTimeout(() => { if (!hooks.ready && !over) cover.append(acts(button('slow_open', () => openAs('light'), 'quiet'))); }, 15000);
    const renderer = new THREE.WebGPURenderer({ canvas, device: gpu.device, antialias: false });
    await renderer.init();
    const pt = new PathTracer(gpu, { light: Q.has('small') || (gpu.modest && !Q.has('big')) }), post = new Post(renderer);
    const compile = pt.init((v) => { if (!over) progress(v * 0.9, v < 0.8 ? 'l_shaders' : 'l_bake'); });
    compile.catch(() => {});
    const app = new App({ renderer, pt, post, canvas, root: document.getElementById('ui') });
    Object.assign(hooks, { app, pt }); if (test) window.room = app;
    await compile; if (stopped()) return;
    if (Q.has('perf') && gpu.has('timestamp-query')) pt.profiler = new Profiler(gpu);
    app.budget = app.guess(); app.fit();

    // let the picture settle behind the cover, and size it to the graphics card
    progress(0.92, 'l_light');
    const settle = async (n, most = 2500) => { const t0 = performance.now(); for (let i = 0; i < n && !stopped() && (i < 6 || performance.now() - t0 < most); i++) app.tick(await frame()); };
    await settle(24);
    for (let k = 0; k < 4; k++) { if (!pt.gpuMs || !app.adapt(pt.gpuMs)) break; await settle(20, 1500); }
    progress(0.97); await settle(26); if (stopped()) return; progress(1);
    app.ready = true; hooks.ready = true; note.set(0); try { localStorage.removeItem(CANNOT); } catch { /* private window */ } clearTimeout(patience); $('.acts')?.remove();
    reveal(); app.ui.sayHint();
    const loop = (now) => { if (stopped()) return; requestAnimationFrame(loop); app.tick(now); hooks.frames = pt.n; };
    requestAnimationFrame(loop);
  } catch (e) {
    if (over) return; console.error(e); gpu.device.destroy(); if (!test) cannot.set(String(e.message || e)); light(String(e.message || e));
  }
}
if (want === 'light') light(); else if (want !== 'full' && cannot.get()) light(cannot.get()); else if (want !== 'full' && note.get() > 0) { cannot.set('the last start did not finish (out of memory?)'); light(cannot.get()); } else full();
