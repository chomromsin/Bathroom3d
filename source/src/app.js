// Ties the room, the renderer and the interface together.
import { INDEX, Layout, slotAt } from './scene/objects.js';
import { SLOT, hexToLinear } from './scene/palette.js';
import { skyAt } from './scene/time.js';
import { FINISHES, LAMP_INDEX, LAMP_KEYS, LIMITS, SCENES, forget, load, save } from './state.js';
import { QUALITY } from './engine/PathTracer.js';
import { Walker } from './controls/Walker.js';
import { Mover } from './controls/Mover.js';
import { Input } from './controls/Input.js';
import { UI } from './ui/UI.js';
import { setLang } from './ui/i18n.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// path-traced pixels per frame, and the largest picture they are rebuilt to
const INNER = { low: 0.6e6, medium: 1.1e6, high: 2.1e6, ultra: 3.7e6 };
const OUTER = { low: 1.6e6, medium: 2.6e6, high: 4.2e6, ultra: 8.3e6 };
const GOAL = 11.5;                                       // GPU milliseconds per frame aimed for
const FLOOR = 0.42e6, SLOW_GOAL = 25, LEAST = 0.05e6;    // below FLOOR, rather give up frame rate than more detail
// radiance of each lamp at full colour, kcd/m²: sconces, ceiling, bulb, candle
const GLOW = [4.2, 4.2, 2.3, 10, 6];
const TILE_SIZE = [[0.15, 0.075], [0.1, 0.1], [0.05, 0.2], [0.14, 0.14], [0.06, 0.18]];

export class App {
  constructor({ renderer, pt, post, canvas, root }) {
    Object.assign(this, { renderer, pt, post, canvas });
    const kept = load(); this.state = kept.state; this.mode = 'walk'; this.playing = false; this.hidden = false; this.heading = null;
    this.layout = new Layout(); if (kept.items) this.layout.fromJSON(kept.items);
    this.walker = new Walker(this.layout); this.walker.height = this.state.height; this.walker.fov = this.walker.fovNow = this.state.fov; this.walker.jump('room');
    this.mover = new Mover(this.layout, this.walker, (what) => this.onMove(what));
    this.over = -1; this.budget = pt.light ? 0.15e6 : INNER.high; this.gpuMs = 0; this.drawn = false;
    this.pushAll();
    this.input = new Input(this, canvas);
    this.ui = new UI(root, this);
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => this.fit(), 120); });
    addEventListener('pagehide', () => this.store());
  }

  // ── state → renderer ──────────────────────────────────────────────────────
  pushAll() {
    const s = this.state; for (const k in s.slots) this.pushSlot(k);
    this.pushTile(); s.lamps.forEach((_, i) => this.pushLamp(i)); this.pushSky(); this.pt.ev = s.ev; this.layoutDirty = true;
  }
  pushSlot(k) { const [hex, w] = this.state.slots[k]; this.pt.setMaterial(SLOT[k], hexToLinear(hex), w); }
  pushTile() {
    const t = this.state.tile, [a, b] = TILE_SIZE[t.shape], g = t.grout;
    this.pt.setMaterial(SLOT.tile, hexToLinear(t.hex), 0); this.pt.setMaterial(SLOT.grout, hexToLinear(t.groutHex), 0);
    this.pt.setTile(t.shape, t.hand, g, FINISHES[t.finish], 1 - (1 - g / a) * (1 - g / b));
  }
  pushLamp(i) {
    const l = this.state.lamps[i], k = LAMP_INDEX[i], c = hexToLinear(l.hex), y = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, f = (0.79 / (0.3 + 0.7 * y)) * l.power * GLOW[k];
    this.pt.setLamp(k, c.map((v) => v * f), l.on);
    if (LAMP_KEYS[i] === 'bulb') { const it = this.layout.items[INDEX.bulb]; if (it.hidden === l.on) { it.hidden = !l.on; this.layout.version++; this.layoutDirty = true; } }
  }
  pushSky() { const s = this.state; this.pt.setSky(skyAt(s.hour, s.facing), s.clouds, [s.hour * 0.55, s.hour * 0.2]); }

  // ── what the interface calls ──────────────────────────────────────────────
  touch() { this.ui.dirty = true; this.wake(); clearTimeout(this.st); this.st = setTimeout(() => this.store(), 400); }
  store() { if (!this.gone) save(this.state, this.layout.toJSON()); }
  setTile(p) { Object.assign(this.state.tile, p); this.pushTile(); this.touch(); }
  setSlot(k, hex, w = this.state.slots[k][1]) { this.state.slots[k] = [hex.toLowerCase(), w]; this.pushSlot(k); this.touch(); }
  setLamp(i, p) { Object.assign(this.state.lamps[i], p); this.pushLamp(i); if (LAMP_KEYS[i] === 'bulb' && !this.state.lamps[i].on && this.mover.selected === INDEX.bulb) this.mover.select(-1); this.touch(); }
  allLamps(on) { this.state.lamps.forEach((l, i) => { if (LAMP_KEYS[i] !== 'bulb' || !on) this.setLamp(i, { on }); }); }
  lampAt(id) { return LAMP_KEYS.findIndex((k) => INDEX[k] === id); }
  setSky(p) { this.glide = null; this.heading = null; Object.assign(this.state, p); this.state.hour = clamp(this.state.hour, 0, 24); this.pushSky(); this.touch(); }
  // let the sun travel to the chosen time of day
  goHour(k) {
    const to = SCENES[k], s = this.state; this.play(false);
    let d = (to.hour - s.hour) % 24; if (d > 12) d -= 24; if (d < -12) d += 24;
    this.heading = k; this.glide = { t: 0, d: 0.7 + Math.abs(d) * 0.13, h: s.hour, dh: d, c: s.clouds, dc: to.clouds - s.clouds };
    if (k === 'night' && !s.lamps.some((l) => l.on)) { this.setLamp(0, { on: true }); this.setLamp(1, { on: true }); }
    this.touch();
  }
  play(on) { if (this.playing === on) return; this.playing = on; if (on) { this.glide = null; this.heading = null; } this.touch(); }
  set(k, v) {
    const s = this.state; if (LIMITS[k]) v = clamp(v, ...LIMITS[k]); s[k] = v;
    if (k === 'height') { this.walker.height = v; this.walker.stand(); }
    if (k === 'fov') this.walker.fov = v;
    if (k === 'ev') { this.pt.ev = v; this.pt.still = 0; this.pt.overlay = 0; }
    if (k === 'quality') { this.tune = 0; if (v === 'auto') this.budget = this.guess(); this.fit(); }
    this.touch();
  }
  setLanguage(l) { this.state.lang = l; setLang(l); this.touch(); }
  setMode(m) { if (this.mode === m) return; this.mover.drop(); this.mode = m; this.mover.select(-1); this.hover(null); this.ui.setMode(m); this.touch(); }
  setHidden(v) { this.hidden = v; this.ui.root.classList.toggle('off', v); if (v) { this.mover.select(-1); this.hover(null); this.ui.pops.forEach((p) => p.hidePopover()); } }
  goTo(k) { this.walker.flyTo(k); this.used('walk'); this.wake(); }
  used() { if (!this.hinted) { this.hinted = true; this.ui.sayHint(2500); } }
  reset() { this.gone = true; forget(); location.reload(); }

  // ── pointing at things ────────────────────────────────────────────────────
  click(hit) {
    if (!hit) return; const { id, seen, pos, part } = hit;
    if (this.mode === 'move') { this.mover.select(-1); return; }
    const lamp = this.lampAt(hit.mirror || hit.pane ? seen : id);
    if (lamp >= 0) { this.setLamp(lamp, { on: !this.state.lamps[lamp].on }); this.used(); return; }
    if (hit.pane) return;
    if (id === 36 || id === INDEX.mat) { this.walker.walkTo(pos[0], pos[2]); this.used(); return; }
    this.ui.reveal(slotAt(id, part, pos[1]));
  }
  hover(hit, x, y) {
    const { ui, mode } = this, id = hit && !hit.pane ? hit.id : -1, move = mode === 'move';
    const floor = !move && hit && (id === 36 || id === INDEX.mat);
    this.over = move && this.mover.can(id) ? id : -1; this.outline();
    ui.floorRing(floor ? hit.pos : null);
    if (!hit) { ui.label(-1); return; }
    const lamp = !move && this.lampAt(hit.seen) >= 0 ? hit.seen : -1, named = move ? this.over : lamp >= 0 ? lamp : id < 29 && !floor ? id : -1;
    ui.label(named, x, y);
    this.input.look(move ? (this.over >= 0 ? 'grab' : '') : floor ? 'walk' : named >= 0 || (id >= 32 && id < 39) ? 'press' : '');
  }
  outline() { const b = (i) => (i >= 0 ? 1 << i : 0); this.pt.setOverlay(b(this.mover.selected), b(this.over), this.mover.blocked); this.wake(); }
  onMove(what) {
    if (what === 'move') this.layoutDirty = true;
    if (what === 'grab') { this.over = -1; this.ui.label(-1); this.used(); }
    if (what === 'drop') this.touch();
    this.outline(); this.ui.dirty = true;
  }

  // ── picture size ──────────────────────────────────────────────────────────
  fit() {
    const q = this.state.quality, k = devicePixelRatio || 1; let W = innerWidth * k, H = innerHeight * k; if (!(W > 1 && H > 1)) return;
    const auto = q === 'auto', small = this.pt.light;    // phones: the same steps, a quarter of the size
    const outer = !auto ? OUTER[q] * (small ? 0.35 : 1) : this.budget < FLOOR ? Math.max(this.budget * 4, 0.7e6) : small ? OUTER.medium : OUTER.ultra;
    const s = Math.min(1, Math.sqrt(outer / (W * H))); W = Math.round(W * s); H = Math.round(H * s);
    const budget = auto ? this.budget : INNER[q] * (small ? 0.25 : 1), r = Math.min(1, Math.sqrt(budget / (W * H)));
    this.pt.quality = QUALITY[auto || small ? (budget > 1.6e6 ? 'high' : budget > 0.8e6 ? 'medium' : budget > 0.35e6 ? 'low' : 'tiny') : q];
    if (this.pt.resize(W * r, H * r, W, H)) { this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); this.post.setSource(this.pt.output); this.wake(); }
  }
  // Automatic quality: pick the resolution this graphics card can hold.
  // Returns true when the size changed. `ms` is GPU time per frame.
  adapt(ms, may = true) {
    if (this.state.quality !== 'auto' || !ms) return false;
    let want = this.budget * (GOAL / ms); if (want < FLOOR) want = clamp(this.budget * (SLOW_GOAL / ms), LEAST, FLOOR);
    want = Math.min(want, INNER.ultra); const k = want / this.budget;
    if ((k > 0.88 && k < 1.18) || !may) return false;
    this.budget = this.budget * Math.min(k, 2.2); const w = this.pt.w; this.fit();
    return this.pt.w !== w;
  }

  // first guess, from how long the landscape took to draw
  guess() { const p = this.pt.pace; return p ? clamp(2.1e6 * (4.5 / p), this.pt.light ? 0.08e6 : 0.2e6, this.pt.light ? 0.6e6 : INNER.high) : INNER.high; }

  // ── the loop ──────────────────────────────────────────────────────────────
  wake() { this.awake = performance.now(); }
  tick(now) {
    const dt = clamp((now - (this.last ?? now)) / 1000, 0.001, 0.1); this.last = now;
    const s = this.state;
    if (this.playing) { s.hour = (s.hour + dt * 0.55) % 24; this.pushSky(); this.ui.dirty = true; }
    if (this.glide) {
      const g = this.glide; g.t = Math.min(1, g.t + dt / g.d); const e = g.t * g.t * (3 - 2 * g.t);
      s.hour = (((g.h + g.dh * e) % 24) + 24) % 24; s.clouds = clamp(g.c + g.dc * e, 0, 1);
      if (g.t >= 1) { this.glide = null; this.touch(); this.heading = null; }
      this.pushSky(); this.ui.dirty = true;
    }
    this.mover.update(dt);
    if (this.walker.update(dt) && this.mover.drag && this.input.at && this.input.press?.far > 3) this.mover.to(this.input.ray(...this.input.at));
    if (this.layoutDirty) { this.pt.setLayout(this.layout); this.layoutDirty = false; }
    this.pt.setCamera(this.walker.camera());
    this.drawn = !this.pt.settled;
    if (this.drawn) { this.pt.render(dt); this.post.render(now / 1000); }
    if (this.shot) { const ok = this.shot; this.shot = null; if (!this.drawn) this.post.render(now / 1000); this.canvas.toBlob(ok, 'image/png'); }
    this.ui.frame(now);
    this.watch(now, dt);
  }
  // keep an eye on slow frames after the start-up calibration
  watch(now, dt) {
    if (!this.ready || document.hidden) return;
    const ms = this.pt.gpuMs || dt * 1000 * 0.7; this.slow = this.drawn && ms > (this.budget < FLOOR ? 40 : 19) ? (this.slow || 0) + dt : 0;
    if (this.slow > 2.5 && !this.mover.drag) { this.slow = 0; this.adapt(ms); }
  }
  photo() {
    new Promise((ok) => { this.shot = ok; this.pt.overlay = Math.min(this.pt.overlay, 199); this.wake(); }).then((blob) => {
      if (!blob) return; const a = document.createElement('a'), d = new Date(), z = (n) => String(n).padStart(2, '0');
      a.href = URL.createObjectURL(blob); a.download = `bathroom-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
  }
}
