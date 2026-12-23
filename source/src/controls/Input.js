// Mouse, touch and keyboard. A press on empty space turns the head; in move
// mode a press on a piece of furniture picks it up instead.
import { INDEX, OBJECTS } from '../scene/objects.js';

const CLICK = 6;
const typing = (e) => e.target instanceof HTMLInputElement && e.target.type !== 'checkbox';

export class Input {
  constructor(app, canvas) {
    this.app = app; this.el = canvas; this.on = new Map(); this.press = null; this.at = null; this.pinch = 0;
    const L = (el, k, f, o) => el.addEventListener(k, f.bind(this), o);
    L(canvas, 'pointerdown', this.down); L(canvas, 'pointermove', this.moved); L(canvas, 'pointerup', this.up); L(canvas, 'pointercancel', this.cancel);
    L(canvas, 'pointerleave', () => { if (!this.press) { this.at = null; app.hover(null); } });
    L(canvas, 'wheel', this.wheel, { passive: false }); L(canvas, 'contextmenu', (e) => e.preventDefault());
    L(window, 'keydown', this.key); L(window, 'keyup', (e) => app.walker.keys.delete(e.code)); L(window, 'blur', () => { app.walker.keys.clear(); this.cancel(); });
    L(document, 'visibilitychange', () => app.walker.keys.clear());
  }
  uv(x, y) { return [x / innerWidth, y / innerHeight]; }
  ray(x, y) { return this.app.walker.ray(...this.uv(x, y), innerWidth / innerHeight); }

  // What is at this pixel? The renderer reports what a mirror shows, so sort
  // out whether the mirror, the window pane or the thing itself is in front.
  async probe(x, y, wait = false) {
    const { pt, walker, layout } = this.app;
    while (pt.pickBusy) { if (!wait) return null; await new Promise(requestAnimationFrame); }
    const ray = this.ray(x, y), eye = walker.eye(), r = await pt.pick(...this.uv(x, y));
    if (!r) return null;
    const hit = { id: r.id, part: r.part, pos: r.pos, seen: r.id, x, y };
    if (r.mirrored) {
      const m = INDEX.mirror, w = layout.world(m), n = [Math.sin(w.rot), 0, Math.cos(w.rot)], k = n[0] * ray[0] + n[2] * ray[2];
      const d = k < 0 ? ((w.pos[0] - eye[0]) * n[0] + (w.pos[2] - eye[2]) * n[2] + 0.02) / k : -1, p = eye.map((e, i) => e + ray[i] * d), b = OBJECTS[m].box;
      const u = (p[0] - w.pos[0]) * n[2] - (p[2] - w.pos[2]) * n[0];
      if (d > 0 && Math.abs(u) < b.x + 0.01 && Math.abs(p[1] - w.pos[1]) < b.y[1] + 0.01) Object.assign(hit, { id: m, part: 0, pos: p, mirror: true }); else Object.assign(hit, { id: 63, pane: true });
    }
    return hit;
  }

  down(e) {
    if (e.button > 0 && e.pointerType === 'mouse') return;
    this.el.setPointerCapture(e.pointerId); this.el.focus({ preventScroll: true });
    this.on.set(e.pointerId, [e.clientX, e.clientY]);
    const { app } = this; app.wake(); app.hover(null);
    if (this.on.size === 2) { this.cancel(); this.pinch = this.span(); return; }
    if (this.on.size > 2) return;
    const p = (this.press = { x: e.clientX, y: e.clientY, t: performance.now(), far: 0, kind: null, dx: 0, dy: 0, touch: e.pointerType === 'touch' });
    this.at = [e.clientX, e.clientY];
    p.hit = this.probe(p.x, p.y, true).then((hit) => {
      if (this.press !== p) return hit;                       // already released
      if (this.movable(hit)) {
        p.kind = 'hold'; app.mover.begin(hit.id, hit.pos); this.look('held');
        if (p.far > CLICK) app.mover.to(this.ray(...this.at));
      } else { p.kind = 'look'; app.walker.look(p.dx, p.dy, innerHeight); this.look('looking'); }
      return hit;
    });
    if (app.mode === 'walk') p.kind = 'look';
  }
  moved(e) {
    const { app } = this, was = this.on.get(e.pointerId), x = e.clientX, y = e.clientY; this.at = [x, y];
    if (!was) { this.peek(e); return; }
    this.on.set(e.pointerId, [x, y]);
    if (this.on.size === 2) { const s = this.span(); if (this.pinch > 0 && s > 0) app.set('fov', app.walker.fov * (this.pinch / s)); this.pinch = s; return; }
    const p = this.press; if (!p) return;
    p.far = Math.max(p.far, Math.hypot(x - p.x, y - p.y));
    if (p.kind === 'look') { app.walker.look(x - was[0], y - was[1], innerHeight); if (p.far > CLICK) this.look('looking'); }
    else if (p.kind === 'hold') { if (p.far > 3) app.mover.to(this.ray(x, y)); }
    else { p.dx += x - was[0]; p.dy += y - was[1]; }
  }
  up(e) {
    this.on.delete(e.pointerId); const p = this.press; this.pinch = 0;
    if (!p || this.on.size) return;
    this.press = null; const { app } = this, quick = p.far <= CLICK && performance.now() - p.t < 500;
    if (p.kind === 'hold') this.drop();
    else if (quick) p.hit.then((hit) => app.click(hit));
    else if (p.kind === null) {
      // a flick that ended before the renderer could say what was grabbed
      const [x, y] = this.at;
      p.hit.then((hit) => { if (this.movable(hit) && !app.mover.drag && !this.press) { app.mover.begin(hit.id, hit.pos); app.mover.to(this.ray(x, y)); this.drop(); } else app.walker.look(p.dx, p.dy, innerHeight); });
    }
    this.look('');
    if (p.touch) this.at = null;
  }
  movable(hit) { return this.app.mode === 'move' && !!hit && !hit.pane && this.app.mover.can(hit.id); }
  drop() { const { mover, ui } = this.app, bad = mover.blocked; mover.drop(); if (bad) ui.toast('no_room'); }
  cancel() { if (this.press?.kind === 'hold') this.app.mover.drop(); this.press = null; this.look(''); }
  span() { const [a, b] = [...this.on.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  look(c) { this.el.className = c; this.app.ui.busy(c === 'held'); }

  // the pointer rests on something: name it, show where a click would lead
  async peek(e) {
    if (e.pointerType === 'touch' || this.press || this.peeking) return;
    this.peeking = true; const [x, y] = this.at, hit = await this.probe(x, y);
    if (!this.press && this.at) this.app.hover(hit, ...this.at);
    // look again if the pointer has moved on meanwhile
    setTimeout(() => { this.peeking = false; if (this.at && !this.press && (this.at[0] !== x || this.at[1] !== y)) this.peek(e); }, 40);
  }
  wheel(e) {
    e.preventDefault(); const { app } = this, d = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaMode ? e.deltaY * 30 : e.deltaY), 120);
    app.wake();
    if (app.mover.drag) { if (!app.mover.far(Math.exp(-d * 0.0012))) app.mover.turn((d > 0 ? -1 : 1) * Math.PI / 36); return; }
    app.set('fov', app.walker.fov * Math.exp(d * 0.0011));
  }
  key(e) {
    const { app } = this, M = app.mover, c = e.code; app.wake();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (c === 'KeyZ' && app.mode === 'move') { e.preventDefault(); e.shiftKey ? M.redo() : M.undo(); }
      if (c === 'KeyY' && app.mode === 'move') { e.preventDefault(); M.redo(); }
      return;
    }
    if (e.altKey) return;
    const arrow = c.startsWith('Arrow');
    if (arrow && (typing(e) || e.target.closest?.('[role=tablist]'))) return;
    if (c === 'Escape') { if (M.drag) { M.cancel(); this.press = null; } else if (app.mode === 'move' && M.selected >= 0) M.select(-1); return; }
    if (app.mode === 'move' && M.selected >= 0) {
      if (c === 'KeyQ' || c === 'KeyE') { M.turn((c === 'KeyQ' ? 1 : -1) * (e.shiftKey ? Math.PI / 180 : Math.PI / 12)); return; }
      if (arrow && !M.drag) {
        // nudge along whichever room axis the arrow points to on screen
        e.preventDefault(); const s = e.shiftKey ? 0.05 : 0.01, { fwd, right } = app.walker.basis(), up = c === 'ArrowUp' ? 1 : c === 'ArrowDown' ? -1 : 0, rt = c === 'ArrowRight' ? 1 : c === 'ArrowLeft' ? -1 : 0;
        if (OBJECTS[M.selected].on === 'wall' && up) { M.nudge(0, 0, up * s); return; }
        const v = [fwd[0] * up + right[0] * rt, fwd[2] * up + right[2] * rt];
        M.nudge(...(Math.abs(v[0]) > Math.abs(v[1]) ? [Math.sign(v[0]) * s, 0] : [0, Math.sign(v[1]) * s])); return;
      }
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(c) || arrow) { if (arrow) e.preventDefault(); app.walker.keys.add(c); if (!c.startsWith('Shift')) app.used('walk'); return; }
    if (e.repeat) return;
    if (c === 'KeyM') app.setMode(app.mode === 'move' ? 'walk' : 'move');
    if (c === 'KeyH') app.setHidden(!app.hidden);
    if (c === 'KeyL') app.allLamps(!app.state.lamps.some((l) => l.on));
    const n = /^Digit([1-6])$/.exec(c); if (n) app.goTo(['room', 'mirror', 'window', 'bath', 'seat', 'door'][n[1] - 1]);
  }
}
