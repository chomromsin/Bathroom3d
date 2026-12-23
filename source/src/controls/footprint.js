// Plan-view geometry shared by walking and furniture moving.
import { OBJECTS, rotY } from '../scene/objects.js';

// convex outline of an object on the floor plan, in world coordinates
export function outline(layout, i, grow = 0) {
  const o = OBJECTS[i], w = layout.world(i), b = o.box;
  const [z0, z1] = Array.isArray(b.z) ? b.z : [-b.z, b.z];
  const cz = (z0 + z1) / 2, hx = b.x + grow, hz = (z1 - z0) / 2 + grow, pts = [];
  if (o.round) for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2; pts.push([Math.cos(a) * hx, cz + Math.sin(a) * hz]); }
  else pts.push([-hx, cz - hz], [hx, cz - hz], [hx, cz + hz], [-hx, cz + hz]);
  return pts.map(([x, z]) => { const p = rotY(w.rot, [x, 0, z]); return [w.pos[0] + p[0], w.pos[2] + p[2]]; });
}
export const heights = (layout, i) => { const y = layout.world(i).pos[1], b = OBJECTS[i].box; return [y + b.y[0], y + b.y[1]]; };

const project = (P, nx, nz) => { let a = Infinity, b = -Infinity; for (const [x, z] of P) { const d = x * nx + z * nz; if (d < a) a = d; if (d > b) b = d; } return [a, b]; };
// separating axis test; `slack` forgives tiny overlaps
export function overlaps(P, Q, slack = 0.003) {
  for (const S of [P, Q]) for (let i = 0; i < S.length; i++) {
    const [x0, z0] = S[i], [x1, z1] = S[(i + 1) % S.length], l = Math.hypot(x1 - x0, z1 - z0) || 1;
    const [a, b] = project(P, (z1 - z0) / l, (x0 - x1) / l), [c, d] = project(Q, (z1 - z0) / l, (x0 - x1) / l);
    if (b - slack <= c || d - slack <= a) return false;
  }
  return true;
}
// shortest shift of P that clears Q, or null when they do not touch. With
// `along` only that direction may be used (things sliding on a wall).
export function separation(P, Q, along = null) {
  const gap = 0.0015; let best = null, bd = Infinity;
  const test = (nx, nz) => {
    const [a, b] = project(P, nx, nz), [c, d] = project(Q, nx, nz);
    const fwd = d - a, back = b - c;                    // shift +n by fwd, or -n by back
    if (fwd <= 0.003 || back <= 0.003) return false;
    const m = fwd < back ? fwd + gap : -(back + gap);
    if (Math.abs(m) < bd) { bd = Math.abs(m); best = [nx * m, nz * m]; }
    return true;
  };
  for (const S of [P, Q]) for (let i = 0; i < S.length; i++) {
    const [x0, z0] = S[i], [x1, z1] = S[(i + 1) % S.length], l = Math.hypot(x1 - x0, z1 - z0) || 1;
    if (!test((z1 - z0) / l, (x0 - x1) / l)) return null;
  }
  if (along) { best = null; bd = Infinity; test(...along); }
  return best;
}
// half extents of an outline around a centre
export const extents = (P, cx, cz) => [Math.max(...P.map((p) => Math.abs(p[0] - cx))), Math.max(...P.map((p) => Math.abs(p[1] - cz)))];
// nearest point outside a convex outline for a person of radius r
export function pushOut(P, x, z, r) {
  let best = -Infinity, bx = 0, bz = 0, inside = true;
  let c = [0, 0]; P.forEach((p) => { c[0] += p[0] / P.length; c[1] += p[1] / P.length; });
  let near = Infinity, qx = 0, qz = 0;
  for (let i = 0; i < P.length; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % P.length], ex = x1 - x0, ez = z1 - z0, l = Math.hypot(ex, ez) || 1;
    let nx = ez / l, nz = -ex / l;
    if ((c[0] - x0) * nx + (c[1] - z0) * nz > 0) { nx = -nx; nz = -nz; }
    const d = (x - x0) * nx + (z - z0) * nz;
    if (d > 0) inside = false;
    if (d > best) { best = d; bx = nx; bz = nz; }
    const t = Math.min(1, Math.max(0, ((x - x0) * ex + (z - z0) * ez) / (l * l))), px = x0 + ex * t, pz = z0 + ez * t, e = Math.hypot(x - px, z - pz);
    if (e < near) { near = e; qx = px; qz = pz; }
  }
  if (inside) return [x + bx * (r - best), z + bz * (r - best)];
  if (near >= r) return null;
  return [qx + ((x - qx) / near) * r, qz + ((z - qz) / near) * r];
}
