// A person in the room: eye height, a walking pace, a head that turns, and a
// body that does not pass through furniture.
import { OBJECTS, ROOM } from '../scene/objects.js';
import { outline, pushOut } from './footprint.js';

const BODY = 0.19, D = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export const VIEWS = {
  room: { at: [2.35, 2.95], yaw: 214, pitch: -9 },
  mirror: { at: [1.22, 1.72], yaw: 270, pitch: -5 },
  window: { at: [1.42, 1.42], yaw: 180, pitch: -7 },
  bath: { at: [1.02, 0.60], yaw: 84, pitch: -6, y: 0.80 },
  seat: { at: [2.66, 2.18], yaw: 262, pitch: -5, y: 1.16 },
  door: { at: [0.95, 1.28], yaw: 32, pitch: -9 },
};

export class Walker {
  constructor(layout) {
    this.layout = layout;
    this.height = 1.6;               // standing eye height
    this.fov = 66; this.fovNow = 66;
    this.curve = 0.75;
    this.keys = new Set();
    this.vel = [0, 0]; this.step = 0; this.stride = 0;
    this.path = null; this.fly = null; this.pose = null; this.hold = false;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.jump('room');
  }
  jump(name) {
    const v = VIEWS[name];
    this.pos = [v.at[0], v.y ?? this.height, v.at[1]];
    this.yaw = this.tYaw = v.yaw * D; this.pitch = this.tPitch = v.pitch * D;
    this.pose = v.y ? { y: v.y } : null; this.fly = this.path = null;
  }
  // glide to a named viewpoint; standing ones avoid whatever was moved there
  flyTo(name) {
    const v = VIEWS[name];
    const at = v.y ? v.at : this.free(...v.at);
    this.path = null; this.vel = [0, 0];
    this.fly = {
      t: 0, d: this.calm ? 0.01 : 1.5, a: [...this.pos], b: [at[0], v.y ?? this.height, at[1]],
      yaw: this.yaw, dy: wrap(v.yaw * D - this.yaw), pitch: this.pitch, dp: v.pitch * D - this.pitch, pose: v.y ? { y: v.y } : null,
    };
  }
  look(dx, dy, viewH) {
    const k = (this.fovNow * D) / viewH;
    this.tYaw += dx * k; this.tPitch = clamp(this.tPitch + dy * k, -82 * D, 82 * D);
    if (this.fly) this.fly = null;
  }
  zoom(f) { this.fov = clamp(this.fov * f, 24, 82); }

  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fwd = [sy * cp, sp, cy * cp], right = [-cy, 0, sy];
    const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    return { fwd, right, up };
  }
  camera() { return { pos: this.eye(), ...this.basis(), fov: this.fovNow * D, curve: this.curve }; }
  eye() {
    const s = this.calm ? 0 : this.stride;
    return [this.pos[0], this.pos[1] + Math.sin(this.step * 2) * 0.007 * s, this.pos[2]];
  }
  // the same projection as camera.wgsl
  ray(u, v, aspect) {
    const k = this.curve, s = Math.tan((k * this.fovNow * D) / 2) / k, { fwd, right, up } = this.basis();
    const x = (u * 2 - 1) * aspect * s, y = (1 - v * 2) * s, r = Math.hypot(x, y), th = Math.atan(k * r) / k, m = r < 1e-5 ? 1 : Math.sin(th) / r, c = Math.cos(th);
    const d = [0, 1, 2].map((i) => right[i] * x * m + up[i] * y * m + fwd[i] * c), l = Math.hypot(...d);
    return d.map((q) => q / l);
  }
  project(p, aspect) {
    const e = this.eye(), d = p.map((q, i) => q - e[i]), { fwd, right, up } = this.basis(), k = this.curve, s = Math.tan((k * this.fovNow * D) / 2) / k;
    const dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2], x = dot(right), y = dot(up), z = dot(fwd), l = Math.hypot(x, y), th = Math.atan2(l, z);
    if (th * k > 1.4) return null;
    const m = Math.tan(k * th) / (k * Math.max(l, 1e-7));
    return [(x * m) / (s * aspect) * 0.5 + 0.5, 0.5 - (0.5 * y * m) / s];
  }

  // ── walking ───────────────────────────────────────────────────────────────
  obstacles() {
    if (this.obsV !== this.layout.version) {
      this.obs = OBJECTS.flatMap((o, i) => (o.solid && !this.layout.items[i].hidden && this.layout.world(i).pos[1] + o.box.y[0] < 1.3 ? [outline(this.layout, i)] : []));
      this.obsV = this.layout.version;
    }
    return this.obs;
  }
  collide(x, z) {
    for (let n = 0; n < 4; n++) {
      let hit = false;
      for (const P of this.obstacles()) { const q = pushOut(P, x, z, BODY); if (q) { [x, z] = q; hit = true; } }
      x = clamp(x, BODY, ROOM.w - BODY); z = clamp(z, BODY, ROOM.d - BODY);
      if (!hit) break;
    }
    return [x, z];
  }
  // the space a standing person takes up, for furniture that is being moved
  body() {
    if (this.pose || this.fly) return null;
    return Array.from({ length: 12 }, (_, k) => [this.pos[0] + Math.cos(k * Math.PI / 6) * 0.17, this.pos[2] + Math.sin(k * Math.PI / 6) * 0.17]);
  }
  blockedAt(x, z) {
    if (x < BODY - 1e-3 || z < BODY - 1e-3 || x > ROOM.w - BODY + 1e-3 || z > ROOM.d - BODY + 1e-3) return true;
    return this.obstacles().some((P) => pushOut(P, x, z, BODY - 0.012));
  }
  // closest spot where a person can stand
  free(x, z) {
    const q = this.collide(x, z);
    if (!this.blockedAt(...q)) return q;
    let best = q, bd = Infinity;
    for (let i = BODY; i < ROOM.w; i += 0.08) for (let j = BODY; j < ROOM.d; j += 0.08) {
      const d = Math.hypot(i - x, j - z);
      if (d < bd && !this.blockedAt(i, j)) { bd = d; best = [i, j]; }
    }
    return best;
  }
  // A* on an 8 cm lattice, then pulled tight
  walkTo(x, z, lookAt = null) {
    const S = 0.08, W = Math.ceil(ROOM.w / S), H = Math.ceil(ROOM.d / S), goal = this.free(x, z);
    const from = this.pose ? this.free(this.pos[0], this.pos[2]) : [this.pos[0], this.pos[2]];
    const cell = ([a, b]) => clamp(Math.round(a / S), 0, W - 1) + clamp(Math.round(b / S), 0, H - 1) * W, at = (c) => [(c % W) * S, Math.floor(c / W) * S];
    const start = cell(from), end = cell(goal), g = new Map([[start, 0]]), came = new Map(), open = new Map([[start, 0]]), shut = new Set();
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    while (open.size) {
      let c = -1, f = Infinity; for (const [k, v] of open) if (v < f) { f = v; c = k; }
      if (c === end) break;
      open.delete(c); shut.add(c);
      const cx = c % W, cz = Math.floor(c / W);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, nz = cz + dz, n = nx + nz * W;
        if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= W || nz >= H || shut.has(n) || (n !== end && this.blockedAt(nx * S, nz * S))) continue;
        const q = g.get(c) + Math.hypot(dx, dz);
        if (q < (g.get(n) ?? Infinity)) { g.set(n, q); came.set(n, c); open.set(n, q + far(at(n), at(end)) / S); }
      }
    }
    if (start !== end && !came.has(end)) return false;
    let pts = [goal]; for (let c = came.get(end); c !== undefined && c !== start; c = came.get(c)) pts.unshift(at(c));
    const clear = (a, b) => { const n = Math.ceil(far(a, b) / 0.04); for (let i = 1; i < n; i++) if (this.blockedAt(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false; return true; };
    const tight = []; let p = from;
    while (pts.length) { let k = pts.length - 1; while (k > 0 && !clear(p, pts[k])) k--; tight.push((p = pts[k])); pts = pts.slice(k + 1); }
    this.stand(); this.fly = null;
    this.path = { pts: tight, lookAt };
    return true;
  }
  stand() {
    if (!this.pose) return;
    const q = this.free(this.pos[0], this.pos[2]);
    this.pos[0] = q[0]; this.pos[2] = q[1]; this.pose = null;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    const before = [...this.pos, this.yaw, this.pitch, this.fovNow];
    if (this.fly) {
      const f = this.fly; f.t = Math.min(1, f.t + dt / f.d); const e = ease(f.t);
      this.pos = f.a.map((a, i) => a + (f.b[i] - a) * e);
      this.yaw = this.tYaw = f.yaw + f.dy * e; this.pitch = this.tPitch = f.pitch + f.dp * e;
      if (f.t >= 1) { this.pose = f.pose; this.fly = null; }
    }
    const K = this.keys, has = (...k) => k.some((c) => K.has(c));
    let ax = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), az = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    let want = [0, 0];
    if (ax || az) {
      this.fly = this.path = null; this.stand();
      const l = Math.hypot(ax, az), sp = has('ShiftLeft', 'ShiftRight') ? 2.1 : 1.15, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      ax /= l; az /= l; want = [(s * az - c * ax) * sp, (c * az + s * ax) * sp];
    } else if (this.path) {
      const [x, z] = this.path.pts[0], dx = x - this.pos[0], dz = z - this.pos[2], d = Math.hypot(dx, dz), lastLeg = this.path.pts.length === 1;
      if (d < (lastLeg ? 0.015 : 0.10)) { this.path.pts.shift(); if (!this.path.pts.length) this.path = null; } else {
        const sp = Math.min(1.25, lastLeg ? d * 3.2 + 0.05 : 1.25); want = [(dx / d) * sp, (dz / d) * sp];
        const L = this.path.lookAt, face = L ? [L[0] - this.pos[0], L[2] - this.pos[2]] : null;
        if (face && Math.hypot(...face) > 0.2) {
          this.tYaw += wrap(Math.atan2(face[0], face[1]) - this.tYaw) * (1 - Math.exp(-dt * 2.4));
          const tp = Math.atan2(L[1] - this.pos[1], Math.hypot(...face)); this.tPitch += (clamp(tp, -0.9, 0.5) - this.tPitch) * (1 - Math.exp(-dt * 2.4));
        }
      }
    }
    const k = 1 - Math.exp(-dt * 9);
    this.vel[0] += (want[0] - this.vel[0]) * k; this.vel[1] += (want[1] - this.vel[1]) * k;
    const sp = Math.hypot(...this.vel);
    if (sp > 0.004) {
      const q = this.collide(this.pos[0] + this.vel[0] * dt, this.pos[2] + this.vel[1] * dt);
      this.pos[0] = q[0]; this.pos[2] = q[1]; this.step += sp * dt * 4.4;
    } else {
      this.vel = [0, 0];
      // furniture was put where we stand: step aside
      if (!this.fly && !this.pose && !this.path && !this.hold && this.obsV !== this.layout.version && this.blockedAt(this.pos[0], this.pos[2])) {
        const q = this.free(this.pos[0], this.pos[2]);
        this.fly = { t: 0, d: 0.6, a: [...this.pos], b: [q[0], this.pos[1], q[1]], yaw: this.yaw, dy: 0, pitch: this.pitch, dp: 0, pose: null };
      }
    }
    this.stride += (Math.min(1, sp) - this.stride) * (1 - Math.exp(-dt * 8)); if (this.stride < 0.004) this.stride = 0;
    if (!this.fly) {
      const y = this.pose ? this.pose.y : this.height, e = y - this.pos[1];
      this.pos[1] = Math.abs(e) < 2e-4 ? y : this.pos[1] + e * (1 - Math.exp(-dt * 6));
    }
    const r = 1 - Math.exp(-dt * 22), ey = this.tYaw - this.yaw, ep = this.tPitch - this.pitch, ef = this.fov - this.fovNow;
    this.yaw = Math.abs(ey) < 2e-5 ? this.tYaw : this.yaw + ey * r; this.pitch = Math.abs(ep) < 2e-5 ? this.tPitch : this.pitch + ep * r;
    this.fovNow = Math.abs(ef) < 0.004 ? this.fov : this.fovNow + ef * (1 - Math.exp(-dt * 12));
    return before.some((v, i) => v !== [...this.pos, this.yaw, this.pitch, this.fovNow][i]);
  }
}
