// Grows the pot plant: arching stems with alternating, slightly folded leaves.
// Positions are in the plant's own space (metres, pot at the origin).
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function growPlant(seed = 11) {
  const R = rng(seed), leaves = [], stems = [];
  const N = 26;
  for (let i = 0; i < N; i++) {
    const az = i * 2.39996 + R() * 0.5, spread = 0.18 + 0.82 * Math.sqrt((i + 0.5) / N);
    const base = [Math.cos(az) * 0.055 * R(), 0.172, Math.sin(az) * 0.055 * R()];
    const len = (0.30 + 0.27 * R()) * (1.12 - 0.42 * spread);
    let dir = norm([Math.cos(az) * spread * 0.95, 1.05 - 0.25 * spread, Math.sin(az) * spread * 0.95]);
    const bend = 0.10 + 0.34 * spread * R(), seg = 7, step = len / seg;
    let p = base, side = R() * 6.28;
    const r0 = 0.0021 + 0.0007 * R();
    for (let k = 0; k < seg; k++) {
      dir = norm(add(dir, [Math.cos(az) * bend * 0.32, -bend * 0.42 * (k / seg), Math.sin(az) * bend * 0.32]));
      const q = add(p, dir, step);
      stems.push([...p, r0 * (1 - 0.6 * k / seg), ...q, r0 * (1 - 0.6 * (k + 1) / seg)]);
      const count = k === 0 ? 0 : k === seg - 1 ? 3 : 1 + (R() < 0.62 ? 1 : 0);
      for (let j = 0; j < count; j++) {
        side += 2.4 + R() * 0.5;
        const u = norm(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(dir, u);
        const tip = k === seg - 1 && j === 0;
        const out = norm(add([u[0] * Math.cos(side) + v[0] * Math.sin(side), u[1] * Math.cos(side) + v[1] * Math.sin(side), u[2] * Math.cos(side) + v[2] * Math.sin(side)], dir, tip ? 2.4 : 0.55 + 0.4 * R()));
        const grow = 0.70 + 0.55 * R(), size = (0.046 + 0.026 * (1 - k / seg)) * grow;
        const at = add(p, dir, step * R()), stalk = 0.010 + 0.010 * R(), o = add(at, out, stalk);
        // blades turn their face towards the light, with some disorder
        const up = norm([0.45 * (R() - 0.5), 1, -0.35 + 0.45 * (R() - 0.5)]);
        let x = norm(add(out, [0, 1, 0], -0.10 - 0.35 * R()));
        const n = norm(add(up, x, -dot(up, x)));
        x = norm(add(x, n, -dot(x, n)));
        const end = add(o, x, size);
        if (Math.hypot(end[0], end[2]) > 0.345 || end[1] > 0.855 || end[1] < 0.17) continue;
        stems.push([...at, 0.0011, ...o, 0.0009]);
        leaves.push([...o, size, ...x, size * (0.33 + 0.07 * R()), ...n, 0.10 + 0.32 * R()]);
      }
      p = q;
    }
  }
  return { leaves: new Float32Array(leaves.flat()), stems: new Float32Array(stems.flat()), nLeaves: leaves.length, nStems: stems.length };
}
