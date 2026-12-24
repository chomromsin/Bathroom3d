// The light version: the same room as pictures rendered beforehand, seen all
// around from a few viewpoints. Every light was rendered on its own, so lamps can
// still be switched, tinted and dimmed, and colours changed, without WebGPU.
import { SLOTS, hexToLinear } from '../scene/palette.js';
import { INDEX, Layout } from '../scene/objects.js';
import { LAMP_KEYS, LIMITS, SCENES, forget, load, save } from '../state.js';
import { VIEWS, Walker } from '../controls/Walker.js';
import { UI } from '../ui/UI.js';
import { setLang } from '../ui/i18n.js';
import { FRAG, VERT } from './shader.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lum = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;
const LAMPS = ['sconceL', 'sconceR', 'pendant', 'candle'], CLICK = 6;
// right, up and forward of the six faces, as in tools/bake-pano.mjs
const FACES = [[[0, 0, -1], [0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]];

export class PanoApp {
  static async open({ canvas, root, info, base, reason, progress }) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'default' });
    if (!gl) throw new Error('WebGL2 is not available');
    const a = new PanoApp(gl, canvas, info, base); a.reason = reason; a.ui = new UI(root, a); a.listen();
    await a.enter(Object.hasOwn(info.views, 'room') ? 'room' : Object.keys(info.views)[0], progress); a.ready = true;
    return a;
  }
  constructor(gl, canvas, info, base) {
    Object.assign(this, { gl, canvas, info, base });
    this.simple = true; this.views = Object.keys(info.views); this.mode = 'walk'; this.playing = false; this.heading = null; this.drawn = false;
    this.state = load().state; const s = this.state;
    // the pictures exist for six times of day: take the closest one
    const far = (k) => { const d = Math.abs(((s.hour - SCENES[k].hour + 36) % 24) - 12); return d + Math.abs(s.clouds - SCENES[k].clouds) * 3; };
    this.scene = Object.keys(SCENES).sort((a, b) => far(a) - far(b))[0]; Object.assign(s, SCENES[this.scene]);
    this.layout = new Layout(); this.walker = new Walker(this.layout); this.walker.fov = this.walker.fovNow = s.fov;
    this.mover = { undoStack: [], redoStack: [], selected: -1 }; this.pops = [];
    this.base0 = SLOTS.map((x) => hexToLinear(x.hex)); this.layers = new Map(); this.fade = []; this.metering = 0.55; this.glare = 0.035;     // fitted to the full version, whose bloom adds a faint veil
     this.ex = 0; this.wb = [1, 1, 1];
    this.pt = { get w() { return info.size; }, get h() { return info.size; }, W: 1, H: 1 };
    this.program(); this.fit();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.program(); this.layers.clear(); this.enter(this.view, null, true).catch(() => {}); });
  }

  // ── WebGL ─────────────────────────────────────────────────────────────────
  program() {
    const { gl } = this, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`GLSL ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray());
    const at = new Map(); this.u = (n) => { if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n)); return at.get(n); };
    gl.uniform1iv(this.u('L'), [0, 1, 2, 3, 4, 5]); gl.uniform1iv(this.u('D'), [6, 7, 8, 9, 10, 11]); gl.uniform1i(this.u('slots'), 12);
    this.black = this.texture(null, gl.NEAREST);
  }
  texture(img, filter) {
    const { gl } = this, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  async image(path) {
    const i = new Image(); i.decoding = 'async'; i.src = `${this.base}${path}`;
    try { await i.decode(); } catch { throw new Error(`could not load ${path}`); }
    return i;
  }
  // one light of one viewpoint: picture and diffuse light
  layer(view, name) {
    const k = `${view}/${name}`; let l = this.layers.get(k);
    if (!l) {
      l = { view, name, meta: this.info.views[view].layers[name] }; this.layers.set(k, l);
      l.load = Promise.all([this.image(`${k}.webp`), this.image(`${k}-d.webp`)]).then(([a, b]) => { const { gl } = this; l.L = this.texture(a, gl.LINEAR); l.D = this.texture(b, gl.LINEAR); this.dirty = true; return l; });
      l.load.catch(() => this.layers.delete(k));
    }
    return l;
  }
  free(l) { this.layers.delete(`${l.view}/${l.name}`); this.gl.deleteTexture(l.L); this.gl.deleteTexture(l.D); }

  // ── what is shown ─────────────────────────────────────────────────────────
  async enter(view, progress, again = false) {
    const token = (this.going = {}), names = [this.scene, ...LAMPS.filter((k) => this.lamp(k).on)];
    if (view === this.view && !again) { this.aim(view); return; }
    this.busy(true);
    try {
      let n = 0; const step = (x) => { progress?.(++n / (names.length + 1)); return x; };
      const [slots, ...ls] = await Promise.all([this.image(`${view}/slots.webp`).then(step), ...names.map((k) => this.layer(view, k).load.then(step))]);
      if (this.going !== token) return;
      const { gl } = this; gl.deleteTexture(this.slots); this.slots = this.texture(slots, gl.NEAREST);
      const was = this.view; this.view = view; this.walker.jump(view); if (again && was) this.aim(view);
      this.fade = [{ l: ls[0], w: 1 }]; this.fresh = true;
      for (const l of [...this.layers.values()]) if (l.view !== view && l.L) this.free(l);
      this.ui.dirty = true; this.dirty = true;
    } finally { if (this.going === token) this.busy(false); }
  }
  aim(view) { const v = VIEWS[view], w = this.walker, D = Math.PI / 180; w.tYaw = w.yaw + ((v.yaw * D - w.yaw + 9 * Math.PI) % (2 * Math.PI)) - Math.PI; w.tPitch = v.pitch * D; this.dirty = true; }
  busy(v) { this.canvas.classList.toggle('waiting', v); }
  lamp(k) { return this.state.lamps[LAMP_KEYS.indexOf(k)]; }
  async time(k) {
    this.scene = k; Object.assign(this.state, { hour: SCENES[k].hour, clouds: SCENES[k].clouds }); this.touch();
    try { const l = await this.layer(this.view, k).load; if (this.scene === k && l.view === this.view && this.fade.at(-1).l !== l) this.fade = [...this.fade.slice(-1).map((f) => ({ ...f })), { l, w: 0 }]; this.dirty = true; } catch { this.ui.toast('p_net'); }
  }

  // ── what the interface calls ──────────────────────────────────────────────
  touch() { this.ui.dirty = true; this.dirty = true; clearTimeout(this.st); this.st = setTimeout(() => this.store(), 400); }
  store() { if (!this.gone) save(this.state, load().items); }
  setTile(p) { Object.assign(this.state.tile, p); this.touch(); }
  setSlot(k, hex, w = this.state.slots[k][1]) { this.state.slots[k] = [hex.toLowerCase(), w]; this.touch(); }
  setLamp(i, p) {
    if (LAMP_KEYS[i] === 'bulb') return; Object.assign(this.state.lamps[i], p); this.touch();
    if (this.state.lamps[i].on) this.layer(this.view, LAMP_KEYS[i]).load.catch(() => this.ui.toast('p_net'));
  }
  allLamps(on) { this.state.lamps.forEach((l, i) => this.setLamp(i, { on })); }
  lampAt(id) { return LAMP_KEYS.findIndex((k) => INDEX[k] === id); }
  goHour(k) { this.time(k); if (k === 'night' && !LAMPS.some((n) => this.lamp(n).on)) { this.setLamp(0, { on: true }); this.setLamp(1, { on: true }); } }
  setSky() {} play() {} setMode() {} hover() {}
  set(k, v) { const s = this.state; if (LIMITS[k]) v = clamp(v, ...LIMITS[k]); s[k] = v; if (k === 'fov') this.walker.fov = v; this.touch(); }
  setLanguage(l) { this.state.lang = l; setLang(l); this.touch(); }
  setHidden(v) { this.hidden = v; this.ui.root.classList.toggle('off', v); if (v) this.ui.pops.forEach((p) => p.hidePopover?.()); }
  goTo(k) { this.enter(k).catch(() => this.ui.toast('p_net')); this.used(); }
  used() { if (!this.hinted) { this.hinted = true; this.ui.sayHint(2500); } }
  reset() { this.gone = true; forget(); location.reload(); }
  photo() {
    this.draw(); this.canvas.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'bathroom.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
  }

  // ── looking around ────────────────────────────────────────────────────────
  listen() {
    const { canvas: c, walker: w } = this, on = new Map(); let pinch = 0;
    const span = () => { const [a, b] = [...on.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); on.set(e.pointerId, [e.clientX, e.clientY]); if (on.size === 2) pinch = span(); c.className = 'looking'; });
    c.addEventListener('pointermove', (e) => {
      const was = on.get(e.pointerId); if (!was) return; on.set(e.pointerId, [e.clientX, e.clientY]);
      if (on.size === 2) { const s = span(); if (pinch > 0 && s > 0) this.set('fov', w.fov * (pinch / s)); pinch = s; return; }
      w.look(e.clientX - was[0], e.clientY - was[1], innerHeight); if (Math.hypot(e.movementX, e.movementY) > CLICK) this.used();
    });
    for (const k of ['pointerup', 'pointercancel']) c.addEventListener(k, (e) => { on.delete(e.pointerId); pinch = 0; if (!on.size) c.className = ''; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.set('fov', w.fov * Math.exp(clamp(e.deltaMode ? e.deltaY * 30 : e.deltaY, -120, 120) * 0.0011)); }, { passive: false });
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement || e.target.closest?.('[role=tablist]')) return;
      const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60], KeyA: [60, 0], KeyD: [-60, 0], KeyW: [0, 60], KeyS: [0, -60] }[e.code];
      if (d) { e.preventDefault(); w.look(...d, innerHeight); return; }
      if (e.code === 'KeyH') this.setHidden(!this.hidden); if (e.code === 'KeyL') this.allLamps(!this.state.lamps.some((l) => l.on));
      const n = /^Digit([1-9])$/.exec(e.code); if (n && this.views[n[1] - 1]) this.goTo(this.views[n[1] - 1]);
    });
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => this.fit(), 120); }); addEventListener('pagehide', () => this.store());
  }
  fit() {
    const k = Math.min(devicePixelRatio || 1, 2), s = Math.min(1, Math.sqrt(2.6e6 / (innerWidth * innerHeight * k * k)));
    this.canvas.width = this.pt.W = Math.max(1, Math.round(innerWidth * k * s)); this.canvas.height = this.pt.H = Math.max(1, Math.round(innerHeight * k * s)); this.dirty = true;
  }

  // The eye adapting, as in exposure.wgsl, worked out from 8 × 8 averages per face
  expose(active, fwd, dt) {
    let s = 0, w = 0; const hue = [0, 0, 0], mean = [0, 0, 0]; let hw = 0;
    for (let f = 0; f < 6; f++) for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const F = FACES[f], x = (i + 0.5) / 4 - 1, y = 1 - (j + 0.5) / 4, d = [0, 1, 2].map((a) => F[2][a] + F[0][a] * x + F[1][a] * y), c = (d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]) / Math.hypot(...d);
      if (c < 0.6) continue; const g = ((c - 0.6) / 0.4) ** 1.2 / Math.hypot(...d) ** 3, o = ((f * 8 + j) * 8 + i) * 3, L = [0, 0, 0], D = [0, 0, 0];
      for (const a of active) for (let k = 0; k < 3; k++) { L[k] += a.l.meta.g[o + k] * a.tint[k]; D[k] += a.l.meta.gd[o + k] * a.tint[k]; }
      s += Math.log2(clamp(lum(...L), 1e-6, 12)) * g; w += g; for (let k = 0; k < 3; k++) mean[k] += Math.min(L[k], 20) * g; const y0 = lum(...D);
      if (y0 > 1e-8) { for (let k = 0; k < 3; k++) hue[k] += Math.log2(Math.max(D[k] / y0, 0.02)) * g; hw += g; }
    }
    const avg = 2 ** (s / Math.max(w, 1e-6)) * this.metering, k = this.fresh ? 1 : 1 - Math.exp(-dt * (avg > this.ex ? 4.5 : 2.2)), a = 2 ** (Math.log2(Math.max(this.ex, 1e-6)) * (1 - k) + Math.log2(avg) * k);
    const h = hue.map((v) => v / Math.max(hw, 1e-6)), warm = (h[0] - h[2]) / 2, tint = h[1] - (h[0] + h[2]) / 2;
    let wb = [-warm * 0.35, -tint * 0.55, warm * 0.35].map((v) => 2 ** clamp(v, -1, 1)); const li = h.map((v) => 2 ** v), n = lum(...li) / Math.max(lum(...li.map((v, i) => v * wb[i])), 1e-4), kw = this.fresh ? 1 : 1 - Math.exp(-dt * 1.6);
    this.wb = this.wb.map((v, i) => v + (wb[i] * n - v) * kw); const moving = Math.abs(a / Math.max(this.ex, 1e-9) - 1) > 0.002; this.ex = a; this.fresh = false;
    this.gain = (0.145 * (Math.max(a, 1e-5) / 0.25) ** 0.13 * clamp(a / 3e-4, 0.01, 1) ** 0.32) / Math.max(a, 1e-5) * 2 ** this.state.ev;
    this.veil = mean.map((v) => v / Math.max(w, 1e-6) * this.glare);
    return moving;
  }

  // ── the loop ──────────────────────────────────────────────────────────────
  tick(now) {
    const dt = clamp((now - (this.last ?? now)) / 1000, 0.001, 0.1); this.last = now;
    if (this.view) {
      const w = this.walker, was = `${w.yaw} ${w.pitch} ${w.fovNow}`, pos = [...w.pos]; w.keys.clear(); w.update(dt); w.pos = pos;
      if (was !== `${w.yaw} ${w.pitch} ${w.fovNow}`) this.dirty = true;
      const top = this.fade.at(-1); if (top.w < 1) { top.w = Math.min(1, top.w + dt / 0.9); this.dirty = true; if (top.w === 1) this.fade = [top]; }
      this.drawn = this.dirty && !this.lost; if (this.drawn) { this.dirty = false; this.draw(dt); }
      this.tidy();
    }
    this.ui.frame(now);
  }
  active() {
    const e = (x) => x * x * (3 - 2 * x), out = [], [a, b] = this.fade;
    out.push({ l: a.l, tint: Array(3).fill(b ? 1 - e(b.w) : 1) }); if (b) out.push({ l: b.l, tint: Array(3).fill(e(b.w)) });
    for (const k of LAMPS) {
      const s = this.lamp(k), l = s.on && this.layer(this.view, k); if (!l?.L) continue;
      const c = hexToLinear(s.hex), y = lum(...c), f = (0.79 / (0.3 + 0.7 * y)) * s.power / 0.79; out.push({ l, tint: c.map((v) => v * f) });
    }
    return out.filter((x) => x.l.L);
  }
  // a phone has little memory: let go of pictures that are not in use
  tidy() { for (const l of [...this.layers.values()]) if (l.L && !this.fade.some((f) => f.l === l) && !(LAMPS.includes(l.name) && this.lamp(l.name).on) && l.name !== this.scene) this.free(l); }
  draw(dt = 0.016) {
    const { gl, u, state: s, info } = this, on = this.active(), { fwd, right, up } = this.walker.basis(), c = this.walker.curve, fov = this.walker.fovNow * Math.PI / 180;
    if (this.expose(on, fwd, dt)) this.dirty = true;
    gl.viewport(0, 0, this.pt.W, this.pt.H);
    gl.uniform3fv(u('R'), right); gl.uniform3fv(u('U'), up); gl.uniform3fv(u('W'), fwd); gl.uniform4f(u('cam'), this.pt.W / this.pt.H, Math.tan(c * fov / 2) / c, c, 0);
    gl.uniform4f(u('size'), info.size, info.pad, info.sizeD, 0);
    const tint = new Float32Array(18), scale = new Float32Array(12), range = new Float32Array(12);
    for (let i = 0; i < 6; i++) {
      const a = on[i]; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, a ? a.l.L : this.black); gl.activeTexture(gl.TEXTURE6 + i); gl.bindTexture(gl.TEXTURE_2D, a ? a.l.D : this.black);
      if (a) { tint.set(a.tint, i * 3); scale[i * 2] = 1 / a.l.meta.s; scale[i * 2 + 1] = 1 / a.l.meta.sd; range[i * 2] = a.l.meta.t; range[i * 2 + 1] = a.l.meta.td; }
    }
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, this.slots);
    gl.uniform3fv(u('tint'), tint); gl.uniform2fv(u('scale'), scale); gl.uniform2fv(u('range'), range); gl.uniform1i(u('count'), on.length);
    // change of colour per setting; for metal a factor, since all its light is reflected
    const delta = new Float32Array(32 * 3); SLOTS.forEach((x, i) => {
      const now = hexToLinear(x.key === 'tile' ? s.tile.hex : x.key === 'grout' ? s.tile.groutHex : s.slots[x.key][0]), was = this.base0[i];
      for (let k = 0; k < 3; k++) delta[(i + 1) * 3 + k] = x.key === 'metal' ? now[k] / was[k] : now[k] - was[k];
    });
    gl.uniform3fv(u('delta'), delta); gl.uniform1i(u('metal'), SLOTS.findIndex((x) => x.key === 'metal') + 1);
    gl.uniform4f(u('look'), this.gain, this.ex, (performance.now() * 0.06) % 977, 0); gl.uniform3fv(u('wb'), this.wb); gl.uniform3fv(u('veil'), this.veil);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
