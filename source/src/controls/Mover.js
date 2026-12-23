// Picking furniture up and putting it down again. Floor things glide over the
// floor, wall things along the walls, small things land on whatever surface is
// under the pointer. Obstacles push back, so nothing ends up inside anything.
import { INDEX, OBJECTS, OPENINGS, ROOM, SUPPORTS, WALLS, deg, rotY, tubLift, unrotY } from '../scene/objects.js';
import { extents, heights, outline, separation } from './footprint.js';

const clamp = (v, a, b) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const FREE = 0.42;                 // how far obstacles may push a piece before it counts as blocked

export class Mover {
  constructor(layout, walker, onChange) {
    this.layout = layout; this.walker = walker; this.onChange = onChange;
    this.selected = -1; this.drag = null; this.blocked = false; this.back = null;
    this.undoStack = []; this.redoStack = [];
  }
  can(i) { return i >= 0 && i < OBJECTS.length && OBJECTS[i].on !== 'fixed'; }
  small(i) { const o = OBJECTS[i]; return o.on === 'top' || !!o.anywhere; }
  turns(i) { return ['floor', 'top'].includes(OBJECTS[i].on); }
  select(i) { this.selected = this.can(i) ? i : -1; this.blocked = false; this.onChange('select'); }

  // ── history ───────────────────────────────────────────────────────────────
  snap() { return { items: this.layout.toJSON(), at: this.selected }; }
  push(before) {
    this.undoStack.push(before); if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  swap(from, to) {
    this.settle(); const s = from.pop(); if (!s || this.drag) { if (s) from.push(s); return false; }
    to.push(this.snap()); this.layout.fromJSON(s.items); this.blocked = false; this.onChange('move'); this.onChange('drop');
    return true;
  }
  undo() { return this.swap(this.undoStack, this.redoStack); }
  redo() { return this.swap(this.redoStack, this.undoStack); }
  home(i) {                        // back where it stood when the room was furnished
    this.settle(); const o = OBJECTS[i], before = this.snap(), old = this.placement(i);
    this.layout.setWorld(i, this.layout.world(i).pos, 0, o.parent ?? -1);
    Object.assign(this.layout.items[i], { pos: [...o.pos], rot: deg(o.rot) }); this.layout.version++;
    if (this.hits(i).length) { this.apply(i, old); return false; }
    this.push(before); this.onChange('move'); this.onChange('drop');
    return true;
  }
  homeAll() { this.settle(); const before = this.snap(), hid = this.layout.items.map((t) => t.hidden); this.layout.reset(); hid.forEach((h, i) => { this.layout.items[i].hidden = h; }); this.push(before); this.onChange('move'); this.onChange('drop'); }

  // ── a placement: { pos, rot, parent, wall } in world space ─────────────────
  placement(i) { const w = this.layout.world(i); return { pos: [...w.pos], rot: w.rot, parent: this.layout.items[i].parent, wall: this.wallOf(i) }; }
  apply(i, p) { this.layout.setWorld(i, p.pos, p.rot, p.parent); }
  wallOf(i) {
    if (OBJECTS[i].on !== 'wall') return null;
    const r = this.layout.world(i).rot;
    return Object.keys(WALLS).find((k) => Math.abs(wrap(WALLS[k].rot - r)) < 0.1) ?? OBJECTS[i].wall;
  }
  // everything i must not run into: not its own load, nor what carries it
  rivals(i) {
    const skip = new Set(this.layout.family(i));
    for (let p = this.layout.items[i].parent; p >= 0; p = this.layout.items[p].parent) skip.add(p);
    return OBJECTS.flatMap((o, k) => (o.on === 'fixed' || o.flat || o.on === 'air' || skip.has(k) || this.layout.items[k].hidden ? [] : [k]));
  }
  // rivals actually touched by i or by anything standing on it
  hits(i) {
    if (OBJECTS[i].flat || OBJECTS[i].on === 'air') return [];
    const fam = this.layout.family(i), R = this.rivals(i).map((k) => ({ k, P: outline(this.layout, k), h: heights(this.layout, k) })), out = [];
    if (OBJECTS[i].on === 'floor') { const b = this.walker.body(); if (b) R.push({ k: -1, P: b, h: [0, 1.5] }); }
    for (const m of fam) {
      const P = outline(this.layout, m), h = heights(this.layout, m);
      for (const r of R) { if (h[0] < r.h[1] - 0.012 && h[1] > r.h[0] + 0.012) { const s = separation(P, r.P); if (s) out.push({ ...r, m, P0: P, h0: h, s }); } }
    }
    return out;
  }

  // ── settle: from where the pointer wants it to where it can be ─────────────
  settleFloor(i, want) {
    const p = { ...want, pos: [...want.pos], parent: -1, wall: null }; p.pos[1] = 0;
    const fit = () => {
      this.apply(i, p);
      const e = extents(outline(this.layout, i), p.pos[0], p.pos[2]);
      p.pos[0] = clamp(p.pos[0], e[0] + 0.002, ROOM.w - e[0] - 0.002); p.pos[2] = clamp(p.pos[2], e[1] + 0.002, ROOM.d - e[1] - 0.002);
      this.apply(i, p);
    };
    fit(); const x0 = p.pos[0], z0 = p.pos[2]; let ok = false;
    for (let n = 0; n < 10; n++) {
      const h = this.hits(i); if (!h.length) { ok = true; break; }
      const s = h.reduce((a, b) => (Math.hypot(...a.s) > Math.hypot(...b.s) ? a : b)).s;
      p.pos[0] += s[0]; p.pos[2] += s[1]; fit();
    }
    ok &&= Math.hypot(p.pos[0] - x0, p.pos[2] - z0) < FREE;
    if (!ok) { p.pos[0] = x0; p.pos[2] = z0; this.apply(i, p); }
    return { p, ok };
  }
  settleWall(i, want, u, y) {      // u: position along the wall
    const o = OBJECTS[i], W = WALLS[want.wall], along = W.axis === 'x' ? 2 : 0, len = W.axis === 'x' ? ROOM.d : ROOM.w;
    const p = { ...want, rot: W.rot, parent: -1, pos: [0, 0, 0] };
    const lo = Math.max(o.yMin ?? -9, 0.02 - o.box.y[0]), hi = Math.min(o.yMax ?? 9, ROOM.h - 0.02 - o.box.y[1]);
    let v = y; const pinned = o.yMin !== undefined && o.yMin === o.yMax;
    const fit = () => {
      u = clamp(u, o.box.x + 0.004, len - o.box.x - 0.004); v = pinned ? o.yMin : clamp(v, lo, hi);
      p.pos[along] = u; p.pos[1] = v; p.pos[along === 2 ? 0 : 2] = W.at; this.apply(i, p);
    };
    fit(); const u0 = u, v0 = v; let ok = false;
    for (let n = 0; n < 12; n++) {
      let s = null;                                                    // [du, dv]
      const add = (du, up, down) => {
        const c = [[du, 0]]; if (!pinned) { if (v + up <= hi) c.push([0, up]); if (v - down >= lo) c.push([0, -down]); }
        const b = c.reduce((a, q) => (Math.hypot(...a) < Math.hypot(...q) ? a : q)); if (!s || Math.hypot(...b) > Math.hypot(...s)) s = b;
      };
      for (const h of this.hits(i)) {
        const t = separation(h.P0, h.P, along === 2 ? [0, 1] : [1, 0]); if (!t) continue;
        add(t[0] + t[1], h.h[1] - h.h0[0] + 0.0015, h.h0[1] - h.h[0] + 0.0015);
      }
      for (const [wall, a, b, c, d] of OPENINGS) {
        if (wall !== want.wall) continue;
        const l = u - o.box.x, r = u + o.box.x, bot = v + o.box.y[0], top = v + o.box.y[1];
        if (r <= a + 0.001 || l >= b - 0.001 || top <= c + 0.001 || bot >= d - 0.001) continue;
        add(r - a < b - l ? a - r - 0.002 : b - l + 0.002, d - bot + 0.002, top - c + 0.002);
      }
      if (!s) { ok = true; break; }
      u += s[0]; v += s[1]; fit();
    }
    ok &&= Math.hypot(u - u0, v - v0) < FREE + 0.2;
    if (!ok) { u = u0; v = v0; fit(); }
    return { p, ok };
  }
  // surfaces that could carry i, in world space
  shelves(i) {
    const own = new Set(this.layout.family(i)), o = OBJECTS[i];
    return SUPPORTS.flatMap((S) => {
      const k = S.on ? INDEX[S.on] : -1;
      if (own.has(k) || (o.rests ? !o.rests.includes(S.on) : S.rail) || (S.on === 'mat' && o.anywhere)) return [];
      const w = k < 0 ? { pos: [0, 0, 0], rot: 0 } : this.layout.world(k);
      return [{ S, k, w, y: w.pos[1] + S.y }];
    });
  }
  onShelf(i, f, x, z, rot) {       // clamp to the shelf; null when i does not fit on it
    const { S, k, w } = f, o = OBJECTS[i]; let [lx, , lz] = unrotY(w.rot, [x - w.pos[0], 0, z - w.pos[2]]);
    if (S.rail) {
      const flip = Math.abs(wrap(rot - w.rot)) > Math.PI / 2 ? Math.PI : 0, cx = clamp(lx, ...S.x), q = rotY(w.rot, [cx, 0, 0]);
      return { pos: [w.pos[0] + q[0], f.y + tubLift(cx), w.pos[2] + q[2]], rot: w.rot + flip, parent: k, off: Math.hypot(lx - cx, lz) };
    }
    const r = rot - w.rot, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r)), bz = Array.isArray(o.box.z) ? o.box.z[1] : o.box.z;
    const ex = o.round ? Math.max(o.box.x, bz) : c * o.box.x + s * bz, ez = o.round ? ex : s * o.box.x + c * bz;
    let cx, cz;
    if (S.r) {
      const room = S.r - Math.max(o.box.x, bz) * (o.round ? 1 : 0.98); if (room < 0) return null;
      const d = Math.hypot(lx, lz), m = d > room ? room / d : 1; cx = lx * m; cz = lz * m;
    } else {
      if (2 * ex > S.x[1] - S.x[0] + 0.001 || 2 * ez > S.z[1] - S.z[0] + 0.001) return null;
      cx = clamp(lx, S.x[0] + ex, S.x[1] - ex); cz = clamp(lz, S.z[0] + ez, S.z[1] - ez);
    }
    const q = rotY(w.rot, [cx, 0, cz]);
    return { pos: [w.pos[0] + q[0], f.y, w.pos[2] + q[2]], rot, parent: k, off: Math.hypot(lx - cx, lz - cz) };
  }
  settleTop(i, f, x, z, rot) {
    let p = this.onShelf(i, f, x, z, rot); if (!p) return null;
    const x0 = p.pos[0], z0 = p.pos[2], first = p; this.apply(i, p);
    for (let n = 0; n < 10; n++) {
      const h = this.hits(i); if (!h.length) return { p, ok: Math.hypot(p.pos[0] - x0, p.pos[2] - z0) < 0.30 };
      const s = h.reduce((a, b) => (Math.hypot(...a.s) > Math.hypot(...b.s) ? a : b)).s;
      p = this.onShelf(i, f, p.pos[0] + s[0], p.pos[2] + s[1], rot); this.apply(i, p);
    }
    this.apply(i, first);
    return { p: first, ok: false };
  }

  // ── dragging ──────────────────────────────────────────────────────────────
  // `hit` is the grabbed point, `ray` the pointer's direction from the eye
  begin(i, hit) {
    if (!this.can(i)) return false;
    this.settle(); this.select(i);
    const p = this.placement(i), o = OBJECTS[i], eye = this.walker.eye(), g = hit ?? [p.pos[0], p.pos[1] + 0.05, p.pos[2]];
    const v = g.map((q, k) => q - eye[k]), l = Math.hypot(...v), ray0 = v.map((q) => q / l), f = this.walker.basis().fwd;
    const d = (this.drag = { i, before: this.snap(), last: p, want: p, rot0: p.rot, grip: g.map((q, k) => q - p.pos[k]), moved: false, turned: 0 });
    if (p.wall) {
      const W = WALLS[p.wall], a = W.axis === 'x' ? 0 : 2;
      d.depth = Math.abs(g[a] - W.at); d.gu = d.grip[2 - a] * this.side(W);
    }
    // level plane the piece is dragged on, kept clear of the horizon where a
    // pixel would mean a metre
    if (o.on === 'floor') d.level = Math.min(g[1], eye[1] - 0.45);
    if (o.on === 'ceiling') d.level = Math.max(g[1], eye[1] + 0.35);
    if (d.level !== undefined) { const q = this.onLevel(ray0, d.level); d.g0 = [q[0] - p.pos[0], 0, q[1] - p.pos[2]]; }
    d.depthF = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
    this.walker.hold = true;
    this.onChange('grab');
    return true;
  }
  side(W) { return W.axis === 'x' ? -Math.sin(W.rot) : Math.cos(W.rot); }   // room axis per local x
  hitLevel(ray, y) {
    const e = this.walker.eye(), t = (y - e[1]) / (Math.abs(ray[1]) < 1e-4 ? 1e-4 : ray[1]);
    return t > 0 && t < 12 ? [e[0] + ray[0] * t, e[2] + ray[2] * t, t] : null;
  }
  onLevel(ray, y) { const e = this.walker.eye(), l = Math.hypot(ray[0], ray[2]) || 1; return this.hitLevel(ray, y) ?? [e[0] + (ray[0] / l) * 6, e[2] + (ray[2] / l) * 6]; }

  to(ray) {
    const d = this.drag; if (!d) return;
    d.ray = ray; const { i } = d, o = OBJECTS[i], eye = this.walker.eye(), before = this.placement(i);
    let r = null;
    if (o.on === 'floor' && !o.anywhere) {
      const q = this.onLevel(ray, d.level), g = rotY(d.want.rot - d.rot0, d.g0);
      r = this.settleFloor(i, { ...d.want, pos: [q[0] - g[0], 0, q[1] - g[2]] });
    } else if (o.on === 'ceiling') {
      const q = this.onLevel(ray, d.level);
      const p = { ...d.want, pos: [clamp(q[0] - d.g0[0], 0.16, ROOM.w - 0.16), ROOM.h, clamp(q[1] - d.g0[2], 0.16, ROOM.d - 0.16)] };
      this.apply(i, p); r = { p, ok: !this.hits(i).length };
    } else if (o.on === 'air') {
      const f = this.walker.basis().fwd, t = d.depthF / Math.max(0.2, ray[0] * f[0] + ray[1] * f[1] + ray[2] * f[2]), L = [ROOM.w, ROOM.h, ROOM.d];
      const p = { ...d.want, pos: [0, 1, 2].map((k) => clamp(eye[k] + ray[k] * t - d.grip[k], 0.07, L[k] - 0.07)) };
      this.apply(i, p); r = { p, ok: !this.inside(i) };
    } else if (o.on === 'wall') {
      // the wall under the pointer; near a corner the current one is preferred
      let best = null;
      for (const [k, W] of Object.entries(WALLS)) {
        const a = W.axis === 'x' ? 0 : 2, at = W.at + W.n[a] * d.depth, t = (at - eye[a]) / (Math.abs(ray[a]) < 1e-5 ? 1e-5 : ray[a]);
        if (t <= 0) continue;
        const u = eye[2 - a] + ray[2 - a] * t, L = a === 0 ? ROOM.d : ROOM.w, here = k === d.want.wall;
        if (u < (here ? -0.1 : 0) || u > L + (here ? 0.1 : 0)) continue;
        const score = t - (here ? 0.08 : 0);
        if (!best || score < best.score) best = { k, W, u, y: eye[1] + ray[1] * t, score };
      }
      if (best) r = this.settleWall(i, { ...d.want, wall: best.k }, best.u - this.side(best.W) * d.gu, best.y - d.grip[1]);
    } else {
      const gy = Math.max(0, d.grip[1]), g = rotY(d.want.rot - d.rot0, [d.grip[0], 0, d.grip[2]]), c = [];
      for (const f of this.shelves(i)) {
        const h = Math.abs(f.y + gy - eye[1]) < 0.12 ? 0 : gy, q = this.hitLevel(ray, f.y + h); if (!q) continue;
        const x = q[0] - g[0], z = q[1] - g[2], p = this.onShelf(i, f, x, z, d.want.rot);
        if (p) c.push({ f, x, z, t: q[2], off: p.off, reach: f.k < 0 && f.S.y === 0 ? 0.6 : 0.07 });
      }
      const near = c.filter((a) => a.off <= a.reach).sort((a, b) => a.t - b.t), order = near.length ? near : c.sort((a, b) => a.off - b.off).slice(0, 1);
      // the first surface with room for it; if all are full, show the first in red
      for (const a of order) {
        const q = this.settleTop(i, a.f, a.x, a.z, d.want.rot); if (!q) continue;
        r ??= q; if (q.ok) { r = q; break; }
      }
      if (r) this.apply(i, r.p);
    }
    if (!r) { this.apply(i, before); return; }
    if (r.ok) d.last = this.placement(i);
    if (r.p.wall) d.want = { ...d.want, wall: r.p.wall };
    const now = this.layout.world(i), step = Math.hypot(...now.pos.map((v, k) => v - before.pos[k])) + Math.abs(now.rot - before.rot);
    this.blocked = !r.ok;
    if (step > 1e-5) { d.moved = true; this.onChange('move'); } else this.onChange('select');
  }
  // a floating bulb must not sit inside furniture
  inside(i) {
    const P = outline(this.layout, i), h = heights(this.layout, i);
    return this.rivals(i).some((k) => { const q = heights(this.layout, k); return h[0] < q[1] && h[1] > q[0] && separation(P, outline(this.layout, k)); });
  }
  far(f) { const d = this.drag; if (!d || OBJECTS[d.i].on !== 'air') return false; d.depthF = clamp(d.depthF * f, 0.35, 4.5); if (d.ray) this.to(d.ray); return true; }
  drop() {
    const d = this.drag; if (!d) return;
    this.drag = null; this.walker.hold = false;
    if (this.blocked) this.back = { i: d.i, a: this.placement(d.i), b: d.last, t: 0 };   // glide to the last free spot
    this.blocked = false;
    if (d.moved || d.turned) this.push(d.before);
    this.onChange('drop');
  }
  cancel() { const d = this.drag; if (!d) return; this.layout.fromJSON(d.before.items); this.drag = null; this.walker.hold = false; this.blocked = false; this.onChange('move'); this.onChange('drop'); }

  // ── turning and nudging the selected piece ────────────────────────────────
  turn(a) {
    const i = this.selected; if (i < 0 || !this.turns(i)) return false;
    this.settle();
    if (OBJECTS[i].rests?.includes('tub')) a = Math.PI;
    if (this.drag) { this.drag.want = { ...this.drag.want, rot: this.drag.want.rot + a }; this.drag.turned += a; if (this.drag.ray) this.to(this.drag.ray); return true; }
    const before = this.snap(), p = this.placement(i), r = this.resettle(i, { ...p, rot: p.rot + a });
    if (!r.ok) { this.apply(i, p); this.nope(); return false; }
    this.push(before); this.onChange('move'); this.onChange('drop');
    return true;
  }
  nudge(dx, dz, dy = 0) {
    const i = this.selected; if (i < 0 || this.drag) return false;
    this.settle();
    const o = OBJECTS[i], before = this.snap(), p = this.placement(i); let r;
    if (o.on === 'wall') {
      const W = WALLS[p.wall], a = W.axis === 'x' ? 2 : 0;
      r = this.settleWall(i, p, p.pos[a] + (a === 2 ? dz : dx), p.pos[1] + dy);
    } else r = this.resettle(i, { ...p, pos: [p.pos[0] + dx, p.pos[1] + dy, p.pos[2] + dz] });
    const q = this.placement(i), moved = Math.hypot(...q.pos.map((v, k) => v - p.pos[k])) > 1e-5;
    if (!r.ok || !moved) { this.apply(i, p); this.nope(); return false; }
    this.push(before); this.onChange('move'); this.onChange('drop');
    return true;
  }
  resettle(i, p) {
    const o = OBJECTS[i];
    if (o.on === 'floor' && !(o.anywhere && p.parent >= 0) && p.pos[1] < 0.02) return this.settleFloor(i, p);
    if (o.on === 'top' || o.anywhere) {
      const f = this.shelves(i).find((s) => s.k === p.parent && Math.abs(s.y - this.layout.world(i).pos[1]) < 0.06);
      return (f && this.settleTop(i, f, p.pos[0], p.pos[2], p.rot)) || { ok: false };
    }
    p.pos = [clamp(p.pos[0], 0.1, ROOM.w - 0.1), o.on === 'ceiling' ? ROOM.h : clamp(p.pos[1], 0.07, ROOM.h - 0.07), clamp(p.pos[2], 0.1, ROOM.d - 0.1)];
    this.apply(i, p);
    return { p, ok: o.on === 'air' ? !this.inside(i) : !this.hits(i).length };
  }
  nope() { this.blocked = true; this.onChange('select'); clearTimeout(this.nt); this.nt = setTimeout(() => { this.blocked = false; this.onChange('select'); }, 260); }

  settle() { const b = this.back; if (!b) return; this.back = null; this.apply(b.i, b.b); this.onChange('move'); this.onChange('drop'); }
  update(dt) {
    const b = this.back; if (!b) return;
    b.t = Math.min(1, b.t + dt / 0.28); const e = 1 - (1 - b.t) ** 3;
    if (b.t >= 1) { this.settle(); return; }
    this.apply(b.i, { pos: b.a.pos.map((v, k) => v + (b.b.pos[k] - v) * e), rot: b.a.rot + wrap(b.b.rot - b.a.rot) * e, parent: b.b.parent });
    this.onChange('move');
  }
}
