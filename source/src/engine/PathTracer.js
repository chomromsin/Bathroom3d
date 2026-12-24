import common from './shaders/common.wgsl?raw';
import sdf from './shaders/sdf.wgsl?raw';
import scene from './shaders/scene.wgsl?raw';
import materials from './shaders/materials.wgsl?raw';
import lights from './shaders/lights.wgsl?raw';
import bindScene from './shaders/bind_scene.wgsl?raw';
import camera from './shaders/camera.wgsl?raw';
import gbuffer from './shaders/gbuffer.wgsl?raw';
import sky from './shaders/sky.wgsl?raw';
import plant from './shaders/plant.wgsl?raw';
import grid from './shaders/grid.wgsl?raw';
import surfelArgs from './shaders/surfel_args.wgsl?raw';
import surfels from './shaders/surfels.wgsl?raw';
import surfelSweep from './shaders/surfel_sweep.wgsl?raw';
import primary from './shaders/primary.wgsl?raw';
import direct from './shaders/direct.wgsl?raw';
import indirect from './shaders/indirect.wgsl?raw';
import temporal from './shaders/temporal.wgsl?raw';
import variance from './shaders/variance.wgsl?raw';
import atrous from './shaders/atrous.wgsl?raw';
import composite from './shaders/composite.wgsl?raw';
import exposure from './shaders/exposure.wgsl?raw';
import taau from './shaders/taau.wgsl?raw';
import present from './shaders/present.wgsl?raw';
import { Frame, FRAME_WGSL } from './frame.js';
import { growPlant } from './plant.js';
import { LAMP_CENTRE, LAMP_OBJ, LAMP_RADIUS, OBJECTS, rotY } from '../scene/objects.js';

const U = () => GPUBufferUsage;
const GRID = [64, 52, 75];
// what is fixed at start-up: size of the light cache, share of it refreshed per
// frame, landscape map, sky map, plant volume
const FULL = { surfels: 98304, stride: 1, land: 3072, env: 384, plant: [256, 236, 256] };
const LIGHT = { surfels: 49152, stride: 3, land: 2048, env: 192, plant: [128, 118, 128] };
// how many old samples survive a change: [per pixel, per surfel, frames before counting on]
const KEEP = { lamp: [3, 2, 10], sky: [14, 8, 0], move: [24, 14, 0], material: [16, 5, 4] };

// Rough illuminance in the room, lux. Only used to judge how stale the cached
// light is after a change; the picture itself never depends on it.
const LUX = [[-18, -3], [-12, -2], [-6, 0.5], [-2, 2], [0, 2.85], [5, 3.9], [10, 4.2], [30, 4.9], [60, 5.1]];
function daylight(sinE, clouds) {
  const e = Math.asin(sinE) * 180 / Math.PI; let i = 1; while (i < LUX.length - 1 && LUX[i][0] < e) i++;
  const [a, b] = [LUX[i - 1], LUX[i]], t = Math.min(1, Math.max(0, (e - a[0]) / (b[0] - a[0])));
  return 10 ** (a[1] + (b[1] - a[1]) * t) * (1 - 0.75 * clouds) * 0.01;
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export const QUALITY = {
  ultra: { atrous: 5, surfelRays: 2, cloudSteps: 40 },
  high: { atrous: 5, surfelRays: 1, cloudSteps: 30 },
  medium: { atrous: 4, surfelRays: 1, cloudSteps: 20 },
  low: { atrous: 4, surfelRays: 1, cloudSteps: 14 },
  tiny: { atrous: 3, surfelRays: 1, cloudSteps: 9 },
};

export class PathTracer {
  // `light` halves or quarters every fixed cost, for phones and integrated graphics
  constructor(gpu, { light = false } = {}) {
    this.gpu = gpu; this.light = light; this.L = light ? LIGHT : FULL;
    this.frame = new Frame();
    this.quality = QUALITY.high;
    this.R = {};
    this.n = 0;                // frame counter
    this.sinceChange = 0;      // frames since light, geometry or material changed
    this.still = 0;            // frames since anything at all changed
    this.keep = [2, 2];
    this.age = 0;              // frames for which the cached light has been trustworthy
    this.day = 1; this.flux = [0, 0, 0, 0, 0]; this.cached = null;
    this.flip = 0;
    this.reset = true;
    this.gridDirty = this.skyDirty = true;
    this.moved = false;
    this.selected = 0; this.hovered = 0; this.blocked = false; this.overlay = 0;
    this.eyes = [0.35, 0.55];        // how much of a warm/cool and a green/magenta cast the eye adapts away
    this.ev = 0;
    this.debug = 0;
    this.camMoved = false;
  }

  // ── set-up ────────────────────────────────────────────────────────────────
  async init(progress = () => {}) {
    const { gpu, R, L } = this, d = gpu.device;
    const tier1 = gpu.has('texture-formats-tier1');
    const S = U().STORAGE;
    this.frameBuf = gpu.buffer('frame', this.frame.data.byteLength, U().UNIFORM);
    R.F = this.frameBuf;
    R.linSamp = d.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    R.repSamp = d.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
    R.grid = gpu.buffer('grid', GRID[0] * GRID[1] * GRID[2] * 8, S);
    R.table = gpu.buffer('surfel table', GRID[0] * GRID[1] * GRID[2] * 6 * 4, S);
    this.pools = [0, 1].map((i) => gpu.buffer(`surfels ${i}`, L.surfels * 64, S));
    this.counts = [0, 1].map((i) => gpu.buffer(`surfel count ${i}`, 16, S));
    R.pool = this.pools[0]; R.counts = this.counts[0];
    R.args = gpu.buffer('indirect', 16, S | U().INDIRECT);
    R.sky = gpu.buffer('sky state', 32, S);
    R.expo = gpu.buffer('exposure', 32, S | U().COPY_SRC);
    this.steps = [1, 2, 4, 8, 16].map((s, i) => gpu.buffer(`atrous ${s}`, 16, U().UNIFORM, new Int32Array([s, i, 0, 0])));
    this.pickBuf = gpu.buffer('pick', 768, U().MAP_READ);

    // small tables
    R.lutT = gpu.texture('transmittance', 256, 64, 'rgba16float');
    R.lutM = gpu.texture('multi scatter', 32, 32, 'rgba16float');
    R.lutS = gpu.texture('sky sun', 320, 160, 'rgba16float');
    R.lutN = gpu.texture('sky moon', 320, 160, 'rgba16float');
    R.noiseT = gpu.texture('cloud noise', 128, 128, 'rgba8unorm', { d: 128 });
    R.landT = gpu.texture('landscape', L.land, L.land, 'rgba16float');
    R.envLo = gpu.texture('env', L.env, L.env, 'rgba16float');
    const V = tier1 || this.light ? L.plant : [160, 148, 160];
    this.plantDim = V;
    R.plantTex = gpu.texture('plant distance', V[0], V[1], tier1 ? 'r16float' : 'rgba16float', { d: V[2] });
    R.leafTex = gpu.texture('plant leaves', V[0], V[1], tier1 ? 'r8unorm' : 'rgba8unorm', { d: V[2] });

    const tune = (src) => src.replace(/const SURFEL_MAX = \d+u;/, `const SURFEL_MAX = ${L.surfels}u;\nconst STRIDE = ${L.stride}u;`);
    const H = FRAME_WGSL + common, SC = H + sdf + scene + materials + tune(lights) + bindScene;
    const histFmt = (this.histFormat = gpu.has('float32-filterable') ? 'rgba32float' : 'rgba16float');
    const pl = tier1 ? plant.replace('<rgba16float, write>', '<r16float, write>').replace('<rgba8unorm, write>', '<r8unorm, write>') : plant;
    const G0 = { shared: [0] };
    const list = [
      ['plant', pl], ['grid', H + sdf + grid], ['surfelArgs', tune(surfelArgs)],
      ...['transLut', 'multiLut', 'viewSun', 'viewMoon', 'noise', 'land', 'envLow', 'reduce', 'windowView'].map((e) => [e, H + sky, e]),
      ['surfels', SC + surfels, 'main', G0], ['clear', SC + surfelSweep, 'clear', G0], ['sweep', SC + surfelSweep, 'sweep', G0],
      ['primary', SC + camera + gbuffer + primary, 'main', G0],
      ['direct', SC + gbuffer + direct, 'main', G0], ['indirect', SC + gbuffer + indirect, 'main', G0],
      ['temporal', H + camera + gbuffer + temporal], ['variance', H + gbuffer + variance], ['atrous', H + gbuffer + atrous],
      ['composite', H + gbuffer + lightsLite(lights) + composite], ['exposure', H + exposure],
      ['taau', H + camera + gbuffer + taau.replace('HIST_FORMAT', histFmt)], ['present', H + present],
    ];
    const t0 = performance.now(); let done = 0; this.compile = {};
    // all at once on a computer; two at a time on a phone, whose compiler has little memory
    this.K = {}; const todo = [...list];
    const worker = async () => {
      for (let job; (job = todo.shift());) {
        const [name, code, entry, opt] = job;
        this.K[name] = await gpu.kernel(name, code, entry, opt);
        this.compile[name] = Math.round(performance.now() - t0);
        progress(0.05 + 0.75 * (++done / list.length));
      }
    };
    await Promise.all(Array.from({ length: this.light ? 2 : list.length }, worker));
    this.compileMs = performance.now() - t0;
    await this.bake(progress);
  }

  // one-off work: plant volume, atmosphere tables, cloud noise, landscape
  async bake(progress) {
    const { gpu, R, K } = this, d = gpu.device, q = d.queue;
    const P = growPlant();
    const leaves = gpu.buffer('leaves', P.leaves.byteLength, U().STORAGE, P.leaves);
    const stems = gpu.buffer('stems', P.stems.byteLength, U().STORAGE, P.stems);
    const slice = gpu.buffer('slice', 16, U().UNIFORM);
    const [X, Y, Z] = this.plantDim;
    const thick = this.light ? 4 : 32;
    for (let z = 0; z < Z; z += thick) {
      q.writeBuffer(slice, 0, new Uint32Array([z, P.nLeaves, P.nStems, 0]));
      this.once((p) => K.plant.run(p, { S: slice, leaves, stems, outD: R.plantTex, outL: R.leafTex }, Math.ceil(X / 8), Math.ceil(Y / 8), thick / 4));
      if (this.light) await q.onSubmittedWorkDone();
    }
    await q.onSubmittedWorkDone();
    [leaves, stems, slice].forEach((b) => b.destroy());
    progress(0.86);
    this.upload();
    this.once((p) => {
      K.transLut.run(p, { ...R, outT: R.lutT }, 32, 8);
      K.multiLut.run(p, { ...R, outM: R.lutM }, 4, 4);
      K.noise.run(p, { ...R, outN: R.noiseT }, 32, 32, 32);
    });
    // The landscape in slices that fit the graphics card: a long job would freeze
    // the screen, or make the system reset the card. If the whole map would take
    // too long, start over with a smaller one.
    let N = R.landT.width, rows = N / 32, y = 0; const goal = this.light ? 90 : 160;
    if (this.light) rows = 8;
    while (y < N) {
      rows = Math.min(rows, N - y);
      this.frame.set('env', 0, 0, 0, y); this.upload();
      const t0 = performance.now();
      this.once((p) => K.land.run(p, { ...R, outL: R.landT }, N / 8, rows / 8));
      await q.onSubmittedWorkDone();
      const ms = performance.now() - t0; this.rowMs = ms / rows; y += rows;
      if (y >= N / 8 && N > 768 && this.rowMs * N > 9000) {
        N = Math.max(768, N / 2); y = 0; R.landT.destroy(); R.landT = gpu.texture('landscape', N, N, 'rgba16float');
      }
      if (ms > goal) rows = Math.max(8, Math.floor(rows / (ms / goal) / 8) * 8); else if (ms < goal / 3) rows = Math.min(rows * 2, 512);
      progress(0.86 + 0.12 * y / N);
    }
    this.pace = 1e6 * this.rowMs / N;          // ms per million landscape pixels: how fast is this card?
    this.frame.set('env');
  }
  once(fn) {
    const e = this.gpu.device.createCommandEncoder(), p = e.beginComputePass();
    fn(p); p.end(); this.gpu.device.queue.submit([e.finish()]);
  }
  upload() { this.gpu.device.queue.writeBuffer(this.frameBuf, 0, this.frame.data); }

  // ── sizes ─────────────────────────────────────────────────────────────────
  resize(w, h, W, H) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (this.w === w && this.h === h && this.W === W && this.H === H) return false;
    Object.assign(this, { w, h, W, H });
    const { gpu } = this;
    this.tex?.forEach((t) => t.destroy());
    const T = (this.tex = []);
    const mk = (l, f, W0 = w, H0 = h) => { const t = gpu.texture(l, W0, H0, f); T.push(t); return t; };
    const two = (l, f, a, b) => [mk(`${l}0`, f, a, b), mk(`${l}1`, f, a, b)];
    this.A = two('A', 'rgba32float'); this.B = two('B', 'rgba32uint');
    this.C = mk('C', 'rg32uint'); this.E = mk('E', 'rgba16float'); this.Wn = mk('window', 'rgba16float');
    this.dD = mk('direct D', 'rgba16float'); this.dS = mk('direct S', 'rgba16float');
    this.iD = mk('indirect D', 'rgba16float'); this.iS = mk('indirect S', 'rgba16float');
    this.hD = two('hist D', 'rgba32float'); this.hS = two('hist S', 'rgba32float'); this.hM = two('moments', 'rgba16float');
    this.fD = two('filter D', 'rgba16float'); this.fS = two('filter S', 'rgba16float');
    this.comp = mk('composite', 'rgba16float');
    this.hist = two('taa', this.histFormat, W, H);
    this.output = mk('output', 'rgba16float', W, H);
    this.win?.destroy(); this.win = gpu.buffer('window rays', w * h * 8, U().STORAGE);
    this.reset = true; this.still = 0; this.gpuMs = 0;
    return true;
  }

  // ── inputs ────────────────────────────────────────────────────────────────
  setCamera(c) {
    const f = this.frame, k = c.curve, s = Math.tan(k * c.fov / 2) / k;
    const v = [...c.pos, ...c.right, ...c.up, ...c.fwd, k, s, this.W / this.H];
    this.camMoved = !this.lastCam || v.some((x, i) => Math.abs(x - this.lastCam[i]) > 1e-6);
    this.lastCam = v;
    f.set('camPos', ...c.pos); f.set('camRight', ...c.right, k); f.set('camUp', ...c.up, s); f.set('camFwd', ...c.fwd, this.W / this.H);
    this.cone = 2 * Math.tan(c.fov / 2) / this.h;
  }
  setLayout(layout) {
    const f = this.frame; let mask = 0;
    OBJECTS.forEach((o, i) => {
      const w = layout.world(i);
      f.set('obj', ...w.pos, 0, 2 * i); f.set('obj', Math.cos(w.rot), Math.sin(w.rot), 0, 0, 2 * i + 1);
      if (!layout.items[i].hidden) mask |= 1 << i;
    });
    this.mask = mask >>> 0;
    LAMP_OBJ.forEach((o, k) => {
      const w = layout.world(o), c = rotY(w.rot, LAMP_CENTRE[k]);
      f.set('lampPos', w.pos[0] + c[0], w.pos[1] + c[1], w.pos[2] + c[2], LAMP_RADIUS[k], k);
    });
    if (this.n > 0) this.moved = true; else f.copy('objPrev', 'obj', 64);
    this.gridDirty = true; this.changed('move');
  }
  setLamp(i, rgb, on) {
    this.frame.set('lampCol', rgb[0], rgb[1], rgb[2], on ? 1 : 0, i);
    this.flux[i] = on ? (rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722) * 1000 * Math.PI * 4 * Math.PI * LAMP_RADIUS[i] ** 2 / 22 : 0;
    this.changed('lamp');
  }
  setMaterial(i, rgb, w) { this.frame.set('mat', rgb[0], rgb[1], rgb[2], w, i); this.changed('material'); }
  setTile(shape, hand, grout, rough, coverage) { this.frame.set('tile', shape, hand, grout, rough); this.frame.set('tile2', coverage); this.changed('material'); }
  setSky(s, clouds, drift) {
    const f = this.frame, day = s.sun[1] > -0.012, d = day ? s.sun : s.moon;
    f.set('sunTrue', ...s.sun, s.sunE); f.set('moonTrue', ...s.moon, s.moonE);
    f.set('sunDir', ...d, Math.cos((day ? 0.2665 : 0.26) * Math.PI / 180));
    f.set('cloud', clouds, drift[0], drift[1]);
    this.day = daylight(s.sun[1], clouds);
    this.skyDirty = true; this.changed('sky');
  }
  setOverlay(selected, hovered, blocked = false) {
    selected >>>= 0; hovered >>>= 0;
    if (selected === this.selected && hovered === this.hovered && blocked === this.blocked) return;
    Object.assign(this, { selected, hovered, blocked, overlay: 0 });
  }
  // true once more frames would not visibly improve the picture
  get settled() { return !this.camMoved && !this.reset && this.still > 1300 && this.sinceChange > 1300 && this.overlay > 200 && !this.wantPick; }
  // how much of the accumulated light survives a change: [per pixel, per surfel]
  changed(kind) {
    const [d, s, hold] = KEEP[kind], first = this.sinceChange > 0;
    this.age = Math.min(this.age, first ? -hold : this.age, 0);
    this.keep = first ? [d, s] : [Math.min(this.keep[0], d), Math.min(this.keep[1], s)];
    this.sinceChange = 0;
  }

  // ── one frame ─────────────────────────────────────────────────────────────
  render(dt) {
    const { gpu, K, R, frame: f, w, h, W, H, quality: Q } = this, d = gpu.device;
    const n = this.n, cur = n & 1, old = cur ^ 1;
    const active = this.camMoved || this.sinceChange === 0;
    this.still = active || this.reset ? 0 : this.still + 1;
    const since = this.sinceChange++;
    // After a big change of light the caches would fade for seconds. Model how
    // far they lag behind, and keep their memory short until they caught up.
    const level = this.day + this.flux.reduce((a, b) => a + b, 0) + 5e-4;
    this.cached ??= level;
    const lag = Math.abs(Math.log2(this.cached / level)), late = lag > 0.12;
    if (late) this.age = Math.min(this.age, 0);
    const grown = Math.max(0, this.age++);
    const surf = Math.min((late ? Math.min(this.keep[1], lag > 1 ? 3 : 5) : this.keep[1]) + grown, 400);
    this.cached += (level - this.cached) * 0.55 / (surf + 1);
    const cap = Math.min((late ? Math.min(this.keep[0], lag > 1 ? 4 : 8) : this.keep[0]) + grown, this.camMoved ? 64 : 2048);
    const capS = Math.min(cap, this.camMoved ? 40 : 2048, since < 3 ? 10 : 2048);
    const i = (n % 4096) + 1;
    f.set('res', w, h, W, H);
    f.set('jit', halton(i, 2) - 0.5, halton(i, 3) - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    f.setU('tick', n, this.selected, this.hovered, this.mask);
    f.set('misc', this.camMoved ? 1 : 0, this.cone, this.reset ? 1 : 0, 48);
    f.set('env', 0, Q.cloudSteps, 0, 0);
    f.set('opt', Q.surfelRays, surf, cap, capS);
    const calm = Math.min(this.still, since, grown), calmT = Math.min(calm, this.overlay++);
    f.set('sel', calm > 110 ? 1 : 0, since < 45 || grown < 30 ? 1 : 0, this.debug, this.blocked ? 1 : 0);
    f.set('expo', Math.min(dt, 0.1), 2 ** this.ev, 0.145, 0.13); f.set('eye', ...this.eyes);
    f.set('taa', calmT < 8 ? 10 : Math.min(10 + calmT * 0.6, 900), calmT < 24 ? 1.6 + calmT * 0.12 : 0, this.camMoved ? 1.0 : 0.55);
    this.upload();

    const enc = d.createCommandEncoder();
    const run = this.profiler ? this.profiler.wrap(enc) : null;
    const clock = run ? null : this.clock ?? (this.clock = gpu.has('timestamp-query') ? new Clock(gpu) : null);
    let pass = run ? null : enc.beginComputePass(clock?.free ? { timestampWrites: clock.writes } : undefined);
    const go = (name, res, x, y = 1, z = 1) => {
      if (run) { pass = run.begin(name); K[name].run(pass, res, x, y, z); pass.end(); } else K[name].run(pass, res, x, y, z);
    };
    const gx = Math.ceil(w / 8), gy = Math.ceil(h / 8), ox = Math.ceil(W / 8), oy = Math.ceil(H / 8);

    if (this.gridDirty) go('grid', { ...R, gridOut: R.grid }, GRID[0] / 4, GRID[1] / 4, Math.ceil(GRID[2] / 4));
    if (this.skyDirty) {
      go('viewSun', { ...R, outV: R.lutS }, 40, 20); go('viewMoon', { ...R, outV: R.lutN }, 40, 20);
      go('envLow', { ...R, outE: R.envLo }, this.L.env / 8, this.L.env / 8);
      go('reduce', { ...R, envL: R.envLo, skyOut: R.sky }, 1);
    }
    if (this.moved || n === 0) {
      const o = this.flip, m = o ^ 1;
      R.pool = this.pools[m]; R.counts = this.counts[m]; this.flip = m;
      go('clear', R, Math.ceil(65536 / 256), Math.ceil(GRID[0] * GRID[1] * GRID[2] * 6 / 65536));
      if (n > 0) go('sweep', { ...R, old: this.pools[o], oldCount: this.counts[o] }, this.L.surfels / 64);
    }
    go('surfelArgs', R, 1);
    if (run) { pass = run.begin('surfels'); K.surfels.runIndirect(pass, R, R.args); pass.end(); } else K.surfels.runIndirect(pass, R, R.args);

    const G = { ...R, gA: this.A[cur], gB: this.B[cur], gC: this.C };
    go('primary', { ...R, outA: this.A[cur], outB: this.B[cur], outC: this.C, outE: this.E, win: this.win }, gx, gy);
    go('windowView', { ...R, winIn: this.win, outE: this.Wn }, gx, gy);
    go('direct', { ...G, outD: this.dD, outS: this.dS }, gx, gy);
    go('indirect', { ...G, outD: this.iD, outS: this.iS }, gx, gy);
    go('temporal', { ...G, pA: this.A[old], pB: this.B[old], dD: this.dD, dS: this.dS, iD: this.iD, iS: this.iS,
      hD: this.hD[old], hS: this.hS[old], hM: this.hM[old], oD: this.hD[cur], oS: this.hS[cur], oM: this.hM[cur] }, gx, gy);
    go('variance', { ...G, hD: this.hD[cur], hS: this.hS[cur], hM: this.hM[cur], oD: this.fD[0], oS: this.fS[0] }, gx, gy);
    let a = 0;
    for (let k = 0; k < Q.atrous; k++, a ^= 1) go('atrous', { ...G, iD: this.fD[a], iS: this.fS[a], oD: this.fD[a ^ 1], oS: this.fS[a ^ 1], K: this.steps[k] }, gx, gy);
    go('composite', { ...G, gE: this.E, gW: this.Wn, fD: this.fD[a], fS: this.fS[a], hD: this.hD[cur], outC: this.comp }, gx, gy);
    go('exposure', { ...R, cIn: this.comp, fD: this.fD[a], expoRW: R.expo }, 1);
    go('taau', { ...G, cIn: this.comp, hist: this.hist[old], outH: this.hist[cur], pA: this.A[old] }, ox, oy);
    go('present', { ...R, hist: this.hist[cur], outP: this.output }, ox, oy);
    if (!run) { pass.end(); clock?.resolve(enc); }
    if (this.wantPick) this.recordPick(enc, cur);
    run?.resolve(enc);
    d.queue.submit([enc.finish()]);
    const took = (ms) => { this.gpuMs = this.gpuMs && !this.reset ? this.gpuMs * 0.85 + ms * 0.15 : ms; };
    run?.read(); clock?.read(took);
    // no time stamps (Safari, Firefox): time one frame at a time from the outside
    if (!run && !clock && !this.timing) {
      const t0 = performance.now(), size = this.w; this.timing = true;
      d.queue.onSubmittedWorkDone().then(() => { this.timing = false; if (size === this.w) took(performance.now() - t0); }).catch(() => {});
    }

    f.copy('prevPos', 'camPos', 4);
    f.copy('objPrev', 'obj', 64);
    this.gridDirty = this.skyDirty = this.moved = this.reset = false;
    this.n++;
  }

  // ── what is under the pointer? resolves with { id, part, pos } ─────────────
  pick(u, v) {
    if (this.pickBusy) return Promise.resolve(null);
    this.pickBusy = true;
    return new Promise((ok) => { this.wantPick = { x: Math.floor(u * this.w), y: Math.floor(v * this.h), ok }; });
  }
  recordPick(enc, cur) {
    const { x, y, ok } = this.wantPick; this.wantPick = null;
    const o = [Math.min(Math.max(x, 0), this.w - 1), Math.min(Math.max(y, 0), this.h - 1)];
    [this.A[cur], this.B[cur], this.C].forEach((t, i) => enc.copyTextureToBuffer({ texture: t, origin: o }, { buffer: this.pickBuf, offset: i * 256 }, [1, 1]));
    this.gpu.device.queue.onSubmittedWorkDone().then(() => this.pickBuf.mapAsync(GPUMapMode.READ)).then(() => {
      const m = this.pickBuf.getMappedRange(), p = new Float32Array(m, 0, 4), b = new Uint32Array(m, 256, 4), c = new Uint32Array(m, 512, 2);
      const r = { pos: [p[0], p[1], p[2]], dist: p[3], id: (b[3] >>> 24) & 63, part: (c[1] >>> 16) & 255, mirrored: ((b[3] >>> 30) & 1) === 1 };
      this.pickBuf.unmap(); this.pickBusy = false; ok(r);
    }).catch(() => { this.pickBusy = false; ok(null); });
  }
}

// composite only needs specAlbedo from the lights module
function lightsLite(src) {
  const a = src.indexOf('fn specAlbedo');
  return src.slice(a, src.indexOf('}', a) + 2);
}

// GPU time of the whole frame, one reading in flight at a time
class Clock {
  constructor(gpu) {
    const d = gpu.device; this.free = true;
    this.set = d.createQuerySet({ type: 'timestamp', count: 2 });
    this.res = d.createBuffer({ size: 256, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.map = d.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    this.writes = { querySet: this.set, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 };
  }
  resolve(e) { if (this.free) { e.resolveQuerySet(this.set, 0, 2, this.res, 0); e.copyBufferToBuffer(this.res, 0, this.map, 0, 16); this.due = true; } }
  read(ok) {
    if (!this.due) return; this.due = this.free = false;
    this.map.mapAsync(GPUMapMode.READ).then(() => { const t = new BigInt64Array(this.map.getMappedRange()), ms = Number(t[1] - t[0]) / 1e6; this.map.unmap(); this.free = true; if (ms > 0 && ms < 5000) ok(ms); }).catch(() => {});
  }
}

// Optional GPU timings (?perf): every kernel gets its own pass and time stamps
export class Profiler {
  // `light` halves or quarters every fixed cost, for phones and integrated graphics
  constructor(gpu, { light = false } = {}) {
    this.gpu = gpu; this.light = light; this.L = light ? LIGHT : FULL; this.ms = {};
    const d = gpu.device;
    this.set = d.createQuerySet({ type: 'timestamp', count: 128 });
    this.res = d.createBuffer({ size: 1024, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    this.map = d.createBuffer({ size: 1024, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  }
  wrap(enc) {
    const names = [];
    return {
      begin: (name) => { const i = names.length * 2; names.push(name); return enc.beginComputePass({ label: name, timestampWrites: { querySet: this.set, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 } }); },
      resolve: (e) => { e.resolveQuerySet(this.set, 0, names.length * 2, this.res, 0); if (!this.busy) e.copyBufferToBuffer(this.res, 0, this.map, 0, 1024); },
      read: () => {
        if (this.busy) return; this.busy = true;
        this.map.mapAsync(GPUMapMode.READ).then(() => {
          const t = new BigInt64Array(this.map.getMappedRange()), o = {};
          names.forEach((nm, i) => { o[nm] = (o[nm] || 0) + Number(t[i * 2 + 1] - t[i * 2]) / 1e6; });
          for (const k in o) this.ms[k] = this.ms[k] === undefined ? o[k] : this.ms[k] * 0.9 + o[k] * 0.1;
          this.map.unmap(); this.busy = false;
        });
      },
    };
  }
}
