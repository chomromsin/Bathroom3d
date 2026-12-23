import './ui/styles.css';
import { load } from './state.js';
import { setLang, t } from './ui/i18n.js';

const Q = new URLSearchParams(location.search), test = Q.has('test');
const cover = document.getElementById('cover'), $ = (s) => cover.querySelector(s);
const canvas = document.getElementById('view');
setLang(load().state.lang);
$('h1').textContent = t('loading');
const progress = (v, k) => { $('.fill').style.transform = `scaleX(${v})`; if (k && $('p').dataset.k !== k) { $('p').dataset.k = k; $('p').textContent = t(k); } };
progress(0.02, 'l_shaders');

function fail(title, body, detail) {
  cover.classList.remove('out'); cover.hidden = false; $('.track').hidden = true; cover.setAttribute('role', 'alert');
  $('h1').textContent = t(title); $('p').textContent = body ? t(body) : '';
  cover.querySelectorAll('pre, button').forEach((e) => e.remove());
  if (detail) { const p = document.createElement('pre'); p.textContent = detail; cover.append(p); }
  const b = document.createElement('button'); b.textContent = t('reload'); b.onclick = () => location.reload(); cover.append(b);
}
const frame = () => new Promise(requestAnimationFrame);

const hooks = (window.app = { ready: false, error: null, frames: 0 });
async function boot() { try {
  const { Gpu, NoWebGPU } = await import('./engine/gpu.js');
  let gpu;
  try { gpu = await Gpu.create({ plain: Q.has('plain') }); } catch (e) {
    if (!(e instanceof NoWebGPU)) throw e;
    fail('no_title', isSecureContext ? 'no_body' : 'no_https'); throw null;
  }
  const [THREE, { PathTracer, Profiler }, { Post }, { App }] = await Promise.all([import('three/webgpu'), import('./engine/PathTracer.js'), import('./engine/Post.js'), import('./app.js')]);
  const renderer = new THREE.WebGPURenderer({ canvas, device: gpu.device, antialias: false });
  await renderer.init();
  const pt = new PathTracer(gpu), post = new Post(renderer);
  const compile = pt.init((v) => progress(v * 0.9, v < 0.8 ? 'l_shaders' : 'l_bake'));
  const app = new App({ renderer, pt, post, canvas, root: document.getElementById('ui') });
  Object.assign(hooks, { app, pt }); if (test) window.room = app;
  await compile;
  if (Q.has('perf') && gpu.has('timestamp-query')) pt.profiler = new Profiler(gpu);
  gpu.device.lost.then((i) => { if (i.reason !== 'destroyed') { hooks.lost = i.message; fail('err_title', 'err_lost'); } });
  app.fit();

  // let the picture settle behind the cover, and size it to the graphics card
  progress(0.92, 'l_light');
  const settle = async (n) => { for (let i = 0; i < n; i++) app.tick(await frame()); };
  await settle(24);
  for (let k = 0; k < 3; k++) { if (!pt.gpuMs || !app.adapt(pt.gpuMs)) break; await settle(20); }
  progress(0.97); await settle(26); progress(1);
  app.ready = true; hooks.ready = true;
  cover.classList.add('out'); setTimeout(() => { cover.hidden = true; }, 1000);
  app.ui.sayHint();
  const loop = (now) => { requestAnimationFrame(loop); app.tick(now); hooks.frames = pt.n; };
  requestAnimationFrame(loop);
} catch (e) {
  if (e) { hooks.error = String(e.stack || e); console.error(e); fail('err_title', null, String(e.message || e).slice(0, 1200)); } else hooks.error = 'no webgpu';
} }
boot();
