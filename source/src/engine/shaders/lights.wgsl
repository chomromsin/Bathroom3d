// ─────────────────────────────────────────────────────────────────────────────
// lights.wgsl — sun, sky portal, lamps, GGX, and the surfel irradiance cache
// Radiance unit: kcd/m². Irradiance unit: klx.
// ─────────────────────────────────────────────────────────────────────────────

// ── outside world: hemi-octahedral maps looking out of the window ────────────
fn envUV(d: vec3f) -> vec2f {
  let n = vec3f(d.x, d.y, max(-d.z, 1e-4));
  let p = n.xy / (abs(n.x) + abs(n.y) + n.z);
  return vec2f(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}
fn envSoft(d: vec3f) -> vec3f { return textureSampleLevel(envLo, linSamp, envUV(d), 0.0).rgb; }

// Double glazing: Fresnel for four interfaces, a trace of iron green
fn glassF(c: f32) -> f32 {
  let r0 = 0.0426;
  let f = r0 + (1.0 - r0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
  return clamp(4.0 * f / (1.0 + 3.0 * f), 0.0, 1.0);
}
fn glassT(d: vec3f) -> vec3f { return vec3f(0.955, 0.975, 0.962) * (1.0 - glassF(abs(d.z))); }

// ── lamps: 0,1 mirror sconces · 2 pendant · 3 floating bulb · 4 candle ───────
const LAMPS = 5;

fn lampWeight(i: i32, x: vec3f, n: vec3f, wrap: f32) -> f32 {
  let c = F.lampCol[i];
  if (c.w < 0.5) { return 0.0; }
  let d = F.lampPos[i].xyz - x; let r = F.lampPos[i].w;
  let d2 = max(dot(d, d), r * r); let l = sqrt(d2);
  let cb = clamp((dot(n, d) + r) / l, 0.0, 1.0);
  let w = max(cb, wrap * abs(dot(n, d)) / l);
  return lum(c.rgb) * r * r / d2 * (w + 0.015);
}
struct LampPick { i: i32, p: f32 }
fn pickLamp(x: vec3f, n: vec3f, wrap: f32, u: f32) -> LampPick {
  var w: array<f32, 5>; var s = 0.0;
  for (var i = 0; i < LAMPS; i++) { w[i] = lampWeight(i, x, n, wrap); s += w[i]; }
  if (s <= 0.0) { return LampPick(-1, 0.0); }
  var a = u * s; var k = -1;
  for (var i = 0; i < LAMPS; i++) {
    if (w[i] <= 0.0) { continue; }
    k = i;
    if (a < w[i]) { break; }
    a -= w[i];
  }
  return LampPick(k, w[k] / s);
}
fn lampPick(x: vec3f, n: vec3f, wrap: f32, k: i32) -> f32 {
  var s = 0.0; var wk = 0.0;
  for (var i = 0; i < LAMPS; i++) { let w = lampWeight(i, x, n, wrap); s += w; if (i == k) { wk = w; } }
  return select(0.0, wk / s, s > 0.0);
}
fn lampCosMax(k: i32, x: vec3f) -> f32 {
  let d = F.lampPos[k].xyz - x; let r = F.lampPos[k].w;
  return sqrt(max(0.0, 1.0 - r * r / max(dot(d, d), r * r * 1.0001)));
}
fn lampSolid(k: i32, x: vec3f) -> f32 { return TAU * max(1.0 - lampCosMax(k, x), 1e-7); }

// ── GGX ──────────────────────────────────────────────────────────────────────
fn specAlbedo(f0: vec3f, rough: f32, nv: f32) -> vec3f {
  let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let ab = vec2f(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + vec3f(max(ab.y, 0.0));
}
fn schlick(f0: vec3f, c: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }
fn lambdaG(c: f32, a2: f32) -> f32 { return (-1.0 + sqrt(1.0 + a2 * (1.0 / max(c * c, 1e-8) - 1.0))) * 0.5; }

struct Spec { f: vec3f, pdf: f32 }   // f = brdf · cosine, pdf of VNDF sampling
fn ggx(n: vec3f, v: vec3f, l: vec3f, f0: vec3f, rough: f32) -> Spec {
  let nl = dot(n, l); let nv = max(dot(n, v), 1e-4);
  if (nl <= 0.0) { return Spec(vec3f(0.0), 0.0); }
  let h = normalize(l + v);
  let nh = clamp(dot(n, h), 0.0, 1.0);
  let a = max(rough * rough, 0.0012); let a2 = a * a;
  let d = a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0));
  let lv = lambdaG(nv, a2); let ll = lambdaG(nl, a2);
  let pdf = d / ((1.0 + lv) * 4.0 * nv);
  return Spec(schlick(f0, dot(v, h)) * (d / ((1.0 + lv + ll) * 4.0 * nv)), pdf);
}
// Visible-normal sampling with spherical caps (Dupuy & Benyoub 2023)
fn sampleGGX(n: vec3f, v: vec3f, rough: f32, u: vec2f) -> vec3f {
  let a = max(rough * rough, 0.0012);
  let t = onb(n);
  let ve = vec3f(dot(v, t[0]), dot(v, t[1]), max(dot(v, n), 1e-4));
  let vh = normalize(vec3f(a * ve.xy, ve.z));
  let phi = TAU * u.x;
  let z = (1.0 - u.y) * (1.0 + vh.z) - vh.z;
  let s = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  let c = vec3f(s * cos(phi), s * sin(phi), z) + vh;
  let m = normalize(vec3f(a * c.xy, max(c.z, 1e-6)));
  let h = t[0] * m.x + t[1] * m.y + n * m.z;
  return reflect(-v, h);
}

// ── surfel cache ─────────────────────────────────────────────────────────────
// One surfel per 5 cm cell and dominant normal axis. The table maps a cell to a
// pool entry; entries are created by whichever ray touches the surface first.
// Four plain vec4s: three-component members in storage have to be packed and
// unpacked by Safari's shader translator, which is best left out of the way.
struct Surfel {
  pos: vec4f,      // position, sample count
  direct: vec4f,   // light straight from sun, sky and lamps
  bounce: vec4f,   // light that has bounced
  info: vec4u,     // normal (octahedral), object | part << 8, table key, frame of birth
}
const SURFEL_MAX = 98304u;
const TABLE_SIZE = 1497600u;    // GCOUNT · 6

fn surfelKey(p: vec3f, n: vec3f) -> u32 {
  let a = abs(n);
  var ax = 0u;
  if (a.x >= a.y && a.x >= a.z) { ax = select(0u, 1u, n.x > 0.0); }
  else if (a.y >= a.z) { ax = select(2u, 3u, n.y > 0.0); }
  else { ax = select(4u, 5u, n.z > 0.0); }
  let c = clamp(vec3i(floor((p - GMIN) * GINV)), vec3i(0), GDIM - 1);
  return u32(c.x + GDIM.x * (c.y + GDIM.y * c.z)) * 6u + ax;
}
// A cell is claimed by setting the top bit: whoever finds it empty owns it. Until
// the owner stores the entry the cell reads as empty.
const CLAIMED = 0x80000000u;
fn surfelAt(key: u32) -> u32 { return atomicLoad(&table[key]) & 0x7FFFFFFFu; }
fn surfelTouch(p: vec3f, n: vec3f, id: u32, part: u32) {
  let k = surfelKey(p + n * 0.012, n);
  if (atomicLoad(&table[k]) != 0u) { return; }
  if (atomicOr(&table[k], CLAIMED) != 0u) { return; }
  let i = atomicAdd(&counts[0], 1u);
  if (i >= SURFEL_MAX) { return; }
  pool[i].pos = vec4f(p, 0.0);
  pool[i].direct = vec4f(0.0); pool[i].bounce = vec4f(0.0);
  pool[i].info = vec4u(octEnc(n), id | (part << 8u), k, F.tick.x);
  atomicStore(&table[k], i + 1u);
}
struct Cached { e: vec3f, ok: bool }
// Irradiance arriving at a point, looked up with a random offset so that the
// 5 cm cells dissolve into a smooth box filter once averaged
fn surfelGather(p: vec3f, n: vec3f, id: u32, part: u32, u: vec2f) -> Cached {
  let t = onb(n);
  let q = p + n * 0.012;
  var i = surfelAt(surfelKey(q + t[0] * ((u.x - 0.5) * 0.06) + t[1] * ((u.y - 0.5) * 0.06), n));
  if (i == 0u || i > SURFEL_MAX || pool[i - 1u].pos.w < 1.0) { i = surfelAt(surfelKey(q, n)); }
  if (i == 0u) { surfelTouch(p, n, id, part); return Cached(vec3f(0.0), false); }
  if (i > SURFEL_MAX) { return Cached(vec3f(0.0), false); }
  if (pool[i - 1u].pos.w < 1.0) { return Cached(vec3f(0.0), false); }
  let e = pool[i - 1u].direct + pool[i - 1u].bounce;
  return Cached(e.xyz, true);
}
