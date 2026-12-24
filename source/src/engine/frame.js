// The per-frame uniform block. One table drives both the WGSL struct and the
// JavaScript writer, so the two can never drift apart.
const FIELDS = [
  ['camPos', 'f'], ['camRight', 'f'], ['camUp', 'f'], ['camFwd', 'f'],
  ['prevPos', 'f'], ['prevRight', 'f'], ['prevUp', 'f'], ['prevFwd', 'f'],
  ['res', 'f'],      // internal xy, output zw
  ['jit', 'f'],      // this frame xy, random zw
  ['tick', 'u'],     // frame, selected mask, hovered mask, visible mask
  ['misc', 'f'],     // camera moved, pixel cone, reset, firefly cap
  ['zero', 'i'],     // always zero: keeps loops from being unrolled
  ['sunDir', 'f'],   // light entering the room (sun or moon), w = cos(radius)
  ['sunTrue', 'f'],  // sun, w = illuminance above the atmosphere (klx)
  ['moonTrue', 'f'],
  ['env', 'f'],      // -, cloud steps, -, landscape row offset
  ['cloud', 'f'],    // cover, offset xz
  ['opt', 'f'],      // rays per surfel, surfel history, diffuse history, glossy history
  ['tile', 'f'],     // shape, handmade, grout width, roughness
  ['tile2', 'f'],    // grout coverage
  ['sel', 'f'],      // -, -, debug view, selection blocked
  ['expo', 'f'],     // dt, EV factor, key, adaptation exponent
  ['taa', 'f'],      // history cap, clamp width
  ['eye', 'f'],      // white balance: share of the warm/cool cast and of the green/magenta cast removed
  ['lampPos', 'f', 8], ['lampCol', 'f', 8],
  ['mat', 'f', 32],
  ['obj', 'f', 64], ['objPrev', 'f', 64],
  ['trees', 'f', 11], ['mid', 'f', 41],      // never change: x, z, radius, height
];

// the garden and the trees beyond it, for sky.wgsl
const TREES = [[-16.0, -29.0, 4.3, 9.4], [-24.5, -38.0, 5.6, 12.4], [-9.5, -61.0, 4.6, 9.8], [12.5, -37.0, 4.0, 8.6], [21.0, -32.0, 5.0, 11.2], [31.0, -52.0, 6.4, 13.5], [3.6, -84.0, 5.6, 11.0], [-38.0, -66.0, 7.0, 14.0], [-4.6, -47.0, 0.95, 9.6], [-1.9, -51.5, 0.85, 8.2], [6.3, -56.0, 1.0, 10.4]];
const MID = [[-135.6, -117.5, 6.0, 14.0], [-119.5, -118.2, 5.2, 11.1], [-109.4, -118.9, 3.7, 8.1], [-99.9, -117.7, 6.4, 14.3], [-62.4, -121.2, 3.3, 7.7], [-28.0, -120.4, 4.7, 11.0], [-15.7, -118.0, 6.6, 14.5], [-2.9, -108.7, 4.5, 9.5], [10.9, -112.1, 4.9, 10.2], [19.9, -108.0, 6.9, 13.9], [50.2, -106.8, 3.8, 9.4], [70.8, -107.3, 3.1, 8.3], [80.5, -108.3, 3.7, 8.7], [91.8, -107.3, 3.2, 8.4], [105.8, -108.6, 4.4, 9.4], [118.5, -105.6, 4.3, 9.0], [156.1, -118.8, 3.8, 9.3], [178.7, -120.5, 3.8, 9.2], [-203.1, -213.6, 6.7, 15.7], [-166.3, -211.4, 4.8, 10.3], [-130.7, -204.6, 4.8, 10.7], [-32.6, -189.8, 6.2, 15.2], [-14.1, -185.9, 3.6, 9.3], [18.8, -190.2, 4.7, 10.8], [41.8, -194.5, 3.8, 10.2], [63.3, -196.4, 5.6, 12.9], [86.0, -208.2, 5.6, 15.4], [108.5, -214.0, 4.6, 12.1], [133.4, -217.2, 5.2, 13.0], [170.7, -215.5, 7.0, 15.9], [200.8, -224.5, 3.6, 10.0], [238.6, -212.4, 5.0, 13.9], [269.9, -212.0, 4.9, 12.4], [-75.1, -149.4, 6.8, 14.0], [26.8, -155.6, 6.7, 13.5], [60.2, -167.8, 6.9, 13.6], [-129.0, -161.5, 6.7, 13.4], [9.5, -263.4, 5.6, 11.9], [-57.0, -288.3, 6.3, 12.0], [98.7, -276.3, 6.5, 13.4], [-24.7, -173.9, 4.9, 11.9]];

export const FRAME_WGSL =
  `struct Frame {\n${FIELDS.map(([n, t, c]) => `  ${n}: ${c ? `array<vec4${t}, ${c}>` : `vec4${t}`},`).join('\n')}\n}\n` +
  'struct SkyState { sunE: vec4f, avg: vec4f }\n';

export class Frame {
  constructor() {
    this.at = {};
    let o = 0;
    for (const [n, , c] of FIELDS) { this.at[n] = o; o += 4 * (c || 1); }
    this.floats = o;
    this.data = new ArrayBuffer(o * 4);
    this.f = new Float32Array(this.data);
    this.u = new Uint32Array(this.data);
    TREES.forEach((t, i) => this.set('trees', ...t, i)); MID.forEach((t, i) => this.set('mid', ...t, i));
  }
  set(name, x = 0, y = 0, z = 0, w = 0, i = 0) {
    const o = this.at[name] + i * 4;
    this.f[o] = x; this.f[o + 1] = y; this.f[o + 2] = z; this.f[o + 3] = w;
  }
  setU(name, x = 0, y = 0, z = 0, w = 0) {
    const o = this.at[name];
    this.u[o] = x >>> 0; this.u[o + 1] = y >>> 0; this.u[o + 2] = z >>> 0; this.u[o + 3] = w >>> 0;
  }
  copy(dst, src, n = 1) {
    const a = this.at[dst], b = this.at[src];
    this.f.copyWithin(a, b, b + n * 4);
  }
}
