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
];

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
