// ─────────────────────────────────────────────────────────────────────────────
// common.wgsl — constants, math helpers, low-discrepancy sampling, camera
// ─────────────────────────────────────────────────────────────────────────────

const PI = 3.14159265359;
const TAU = 6.28318530718;
const INV_PI = 0.31830988618;

// Room (metres). +x = toilet wall, -x = mirror wall, -z = window wall, +z = door wall
const RW = 3.10;
const RH = 2.50;
const RD = 3.30;
// Window opening in the z = 0 wall
const WX0 = 0.60;
const WX1 = 2.60;
const WY0 = 0.80;
const WY1 = 2.25;
const WZ = -0.30;
const GLASS_Z = -0.172;
const TRIM_Y = 1.20;

// Cluster grid (5 cm cells): each cell stores the objects that may be close to it
const GCELL = 0.05;
const GINV = 20.0;
const GMIN = vec3f(-0.05, -0.02, -0.40);
const GDIM = vec3i(64, 52, 75);
const GCOUNT = 249600u;

// Surface ids. 0..31 are SDF objects, 32+ belong to the room shell
const S_MIRRORWALL = 32u;
const S_WINDOWWALL = 33u;
const S_TOILETWALL = 34u;
const S_DOORWALL = 35u;
const S_FLOOR = 36u;
const S_CEILING = 37u;
const S_REVEAL = 38u;
const S_SKY = 63u;

const O_WINDOW = 0u;
const O_DOOR = 1u;
const O_TRIM = 2u;
const O_VANITY = 3u;
const O_BASIN = 4u;
const O_MIRROR = 5u;
const O_SCONCE_L = 6u;
const O_SCONCE_R = 7u;
const O_PENDANT = 8u;
const O_TAPS_BASIN = 9u;
const O_TUB = 10u;
const O_TAPS_TUB = 11u;
const O_TRAY = 12u;
const O_CANDLE = 13u;
const O_SOAPDISH = 14u;
const O_PLANT = 15u;
const O_RAIL = 16u;
const O_STOOL = 17u;
const O_TOWELS = 18u;
const O_PAPER = 19u;
const O_FLUSH = 20u;
const O_TOILET = 21u;
const O_MAT = 22u;
const O_BOTTLE = 23u;
const O_CUP = 24u;
const O_MUG = 25u;
const O_BOWL = 26u;
const O_VASE = 27u;
const O_BULB = 28u;

// Palette slots (see palette.js)
const M_TILE = 0u;
const M_GROUT = 1u;
const M_PLASTER = 2u;
const M_CEILING = 3u;
const M_FLOOR = 4u;
const M_CABINET = 5u;
const M_COUNTER = 6u;
const M_BASIN = 7u;
const M_TUB_OUT = 8u;
const M_TUB_IN = 9u;
const M_METAL = 10u;
const M_TOWEL_A = 11u;
const M_TOWEL_B = 12u;
const M_STOOL = 13u;
const M_TOILET = 14u;
const M_FRAME = 15u;
const M_SILL = 16u;
const M_DOOR = 17u;
const M_POT = 18u;
const M_LEAF = 19u;
const M_MUG = 20u;
const M_BOWL = 21u;
const M_VASE = 22u;
const M_MAT = 23u;
const M_CANDLE = 24u;
const M_BOTTLE = 25u;
const M_CUP = 26u;
const M_TRAY = 27u;
const M_SOAP = 28u;

fn sq(x: f32) -> f32 { return x * x; }
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn max3(v: vec3f) -> f32 { return max(v.x, max(v.y, v.z)); }
fn rot2(a: f32) -> mat2x2f { let c = cos(a); let s = sin(a); return mat2x2f(c, s, -s, c); }

fn safeInv(d: vec3f) -> vec3f {
  return vec3f(
    1.0 / select(d.x, select(-1e-7, 1e-7, d.x >= 0.0), abs(d.x) < 1e-7),
    1.0 / select(d.y, select(-1e-7, 1e-7, d.y >= 0.0), abs(d.y) < 1e-7),
    1.0 / select(d.z, select(-1e-7, 1e-7, d.z >= 0.0), abs(d.z) < 1e-7));
}

// Orthonormal basis (Duff et al. 2017)
fn onb(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}

fn octEnc(n0: vec3f) -> u32 {
  let n = n0 / (abs(n0.x) + abs(n0.y) + abs(n0.z));
  var o = n.xy;
  if (n.z < 0.0) {
    o = (1.0 - abs(n.yx)) * select(vec2f(-1.0), vec2f(1.0), n.xy >= vec2f(0.0));
  }
  return pack2x16snorm(o);
}
fn octDec(e: u32) -> vec3f {
  let o = unpack2x16snorm(e);
  var n = vec3f(o, 1.0 - abs(o.x) - abs(o.y));
  let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0);
  n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}

// ── hashing ──────────────────────────────────────────────────────────────────
fn pcg(v0: u32) -> u32 {
  let s = v0 * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn hash2u(a: u32, b: u32) -> u32 { return pcg(a ^ (pcg(b) + 0x9E3779B9u + (a << 6u) + (a >> 2u))); }
fn u2f(x: u32) -> f32 { return min(f32(x) * 2.3283064365386963e-10, 0.99999994); }

fn hash21(p: vec2f) -> f32 {
  let q = vec2u(bitcast<vec2u>(vec2i(floor(p))));
  return u2f(hash2u(q.x, q.y));
}
fn hash22(p: vec2f) -> vec2f {
  let q = vec2u(bitcast<vec2u>(vec2i(floor(p))));
  let h = hash2u(q.x, q.y);
  return vec2f(u2f(h), u2f(pcg(h)));
}
fn hash31(p: vec3f) -> f32 {
  let q = bitcast<vec3u>(vec3i(floor(p)));
  return u2f(hash2u(hash2u(q.x, q.y), q.z));
}
fn hash33(p: vec3f) -> vec3f {
  let q = bitcast<vec3u>(vec3i(floor(p)));
  let h = hash2u(hash2u(q.x, q.y), q.z);
  let h2 = pcg(h);
  return vec3f(u2f(h), u2f(h2), u2f(pcg(h2)));
}

// value noise
fn vnoise2(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn vnoise3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3f(1.0, 0.0, 0.0)), u.x),
        mix(hash31(i + vec3f(0.0, 1.0, 0.0)), hash31(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash31(i + vec3f(0.0, 0.0, 1.0)), hash31(i + vec3f(1.0, 0.0, 1.0)), u.x),
        mix(hash31(i + vec3f(0.0, 1.0, 1.0)), hash31(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn fbm2(p0: vec2f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var n = 0.0;
  for (var i = 0; i < oct; i++) { s += a * vnoise2(p); n += a; a *= 0.5; p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 7.13; }
  return s / n;
}
fn fbm3(p0: vec3f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var n = 0.0;
  for (var i = 0; i < oct; i++) { s += a * vnoise3(p); n += a; a *= 0.5; p = p.yzx * 2.03 + vec3f(3.1, 1.7, 5.3); }
  return s / n;
}

// ── Owen-scrambled Sobol, indexed along a Morton curve so that neighbouring
//    pixels stratify each other (cheap screen-space blue-noise behaviour) ─────
var<private> rngIdx: u32;
var<private> rngDim: u32;
var<private> rngSalt: u32;

fn part1by1(x0: u32) -> u32 {
  var x = x0 & 0x3FFu;
  x = (x | (x << 8u)) & 0x00FF00FFu;
  x = (x | (x << 4u)) & 0x0F0F0F0Fu;
  x = (x | (x << 2u)) & 0x33333333u;
  x = (x | (x << 1u)) & 0x55555555u;
  return x;
}
fn lkScramble(x0: u32, seed: u32) -> u32 {
  var x = x0;
  x ^= x * 0x3d20adeau;
  x += seed;
  x *= (seed >> 16u) | 1u;
  x ^= x * 0x05526c56u;
  x ^= x * 0x53a22864u;
  return x;
}
fn owen(x: u32, seed: u32) -> u32 { return reverseBits(lkScramble(reverseBits(x), seed)); }

// px: pixel, n: sample number for this pixel (frame index), salt: decorrelates passes
fn rngInit(px: vec2u, n: u32, salt: u32) {
  rngIdx = ((part1by1(px.x) | (part1by1(px.y) << 1u)) << 12u) | (n & 4095u);
  rngSalt = hash2u(salt, n >> 12u);
  rngDim = 0u;
}
fn rnd2() -> vec2f {
  let s = hash2u(rngSalt, rngDim);
  rngDim += 1u;
  let i = owen(rngIdx, s);
  var y = i;
  y ^= y >> 16u;
  y ^= (y >> 8u) & 0x00FF00FFu;
  y ^= (y >> 4u) & 0x0F0F0F0Fu;
  y ^= (y >> 2u) & 0x33333333u;
  y ^= (y >> 1u) & 0x55555555u;
  let sx = lkScramble(i, pcg(s ^ 0xA511E9B3u));
  let sy = lkScramble(y, pcg(s ^ 0x63D83595u));
  return vec2f(u2f(reverseBits(sx)), u2f(reverseBits(sy)));
}
fn rnd1() -> f32 { return rnd2().x; }

// ── sampling ─────────────────────────────────────────────────────────────────
fn cosineDir(n: vec3f, u: vec2f) -> vec3f {
  let r = sqrt(u.x); let a = TAU * u.y;
  let t = onb(n);
  return normalize(t[0] * (r * cos(a)) + t[1] * (r * sin(a)) + n * sqrt(max(0.0, 1.0 - u.x)));
}
fn coneDir(d: vec3f, cosMax: f32, u: vec2f) -> vec3f {
  let c = mix(cosMax, 1.0, u.x);
  let s = sqrt(max(0.0, 1.0 - c * c));
  let a = TAU * u.y;
  let t = onb(d);
  return normalize(t[0] * (s * cos(a)) + t[1] * (s * sin(a)) + d * c);
}
fn hg(c: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1e-4, 1.0 + g2 - 2.0 * g * c), 1.5));
}
