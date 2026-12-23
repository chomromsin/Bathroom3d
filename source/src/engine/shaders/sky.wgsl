// ─────────────────────────────────────────────────────────────────────────────
// sky.wgsl — physically based atmosphere (Hillaire 2020 style LUTs), ray-marched
// cumulus, and a ray-marched countryside, baked into maps facing the window.
// ─────────────────────────────────────────────────────────────────────────────
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var linSamp: sampler;
@group(0) @binding(2) var repSamp: sampler;

const RG = 6360.0;
const RT = 6460.0;
const EYE_H = 4.4;               // window sits on the first floor

struct Med { rs: vec3f, ms: f32, ext: vec3f }
fn medium(h: f32) -> Med {
  let r = vec3f(5.802, 13.558, 33.1) * 1e-3 * exp(-h / 8.0);
  let e = exp(-h / 1.2);
  let oz = vec3f(0.650, 1.881, 0.085) * 1e-3 * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
  let ms = 3.996e-3 * e * 1.35;
  return Med(r, ms, r + vec3f(ms * 1.11) + oz);
}
fn toTop(r: f32, mu: f32) -> f32 { return max(0.0, -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + RT * RT))); }
fn hitsGround(r: f32, mu: f32) -> bool { return mu < 0.0 && r * r * (mu * mu - 1.0) + RG * RG >= 0.0; }
fn toGround(r: f32, mu: f32) -> f32 { return max(0.0, -r * mu - sqrt(max(0.0, r * r * (mu * mu - 1.0) + RG * RG))); }

fn lutUV(h: f32, mu: f32) -> vec2f {
  return vec2f(sign(mu) * sqrt(abs(mu)) * 0.5 + 0.5, sqrt(clamp(h / 100.0, 0.0, 1.0)));
}

// ── transmittance ────────────────────────────────────────────────────────────
@group(1) @binding(0) var outT: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn transLut(@builtin(global_invocation_id) gid: vec3u) {
  let dim = vec2f(textureDimensions(outT));
  let uv = (vec2f(gid.xy) + 0.5) / dim;
  let m = uv.x * 2.0 - 1.0; let mu = sign(m) * m * m;
  let r = RG + uv.y * uv.y * 100.0;
  var t = vec3f(0.0);
  if (!hitsGround(r, mu)) {
    let L = toTop(r, mu); var od = vec3f(0.0);
    for (var i = 0; i < 48; i++) {
      let s = (f32(i) + 0.5) / 48.0 * L;
      od += medium(sqrt(r * r + s * s + 2.0 * r * mu * s) - RG).ext;
    }
    t = exp(-od * L / 48.0);
  }
  textureStore(outT, gid.xy, vec4f(t, 1.0));
}

// ── multiple scattering ──────────────────────────────────────────────────────
@group(1) @binding(1) var lutT: texture_2d<f32>;
@group(1) @binding(2) var outM: texture_storage_2d<rgba16float, write>;
fn tr(h: f32, mu: f32) -> vec3f { return textureSampleLevel(lutT, linSamp, lutUV(h, mu), 0.0).rgb; }
@compute @workgroup_size(8, 8)
fn multiLut(@builtin(global_invocation_id) gid: vec3u) {
  let uv = (vec2f(gid.xy) + 0.5) / vec2f(textureDimensions(outM));
  let m = uv.x * 2.0 - 1.0; let mus = sign(m) * m * m;
  let h0 = uv.y * uv.y * 100.0; let r = RG + max(h0, 0.01);
  let sd = vec3f(sqrt(max(0.0, 1.0 - mus * mus)), mus, 0.0);
  var L2 = vec3f(0.0); var fm = vec3f(0.0);
  for (var i = 0; i < 64; i++) {
    let c = 1.0 - 2.0 * (f32(i) + 0.5) / 64.0; let a = f32(i) * 2.399963;
    let s = sqrt(1.0 - c * c); let d = vec3f(s * cos(a), c, s * sin(a));
    let g = hitsGround(r, d.y);
    let len = select(toTop(r, d.y), toGround(r, d.y), g);
    let dt = len / 20.0; var T = vec3f(1.0);
    for (var k = 0; k < 20; k++) {
      let p = vec3f(0.0, r, 0.0) + d * (f32(k) + 0.5) * dt;
      let pr = length(p); let h = pr - RG;
      let md = medium(h);
      let st = exp(-md.ext * dt);
      let sc = md.rs + md.ms;
      let k1 = (vec3f(1.0) - st) / max(md.ext, vec3f(1e-7));
      L2 += T * sc * tr(h, dot(p, sd) / pr) * k1 / (4.0 * PI);
      fm += T * sc * k1;
      T *= st;
    }
    if (g) { let p = vec3f(0.0, r, 0.0) + d * len; let n = normalize(p); L2 += T * tr(0.0, dot(n, sd)) * max(dot(n, sd), 0.0) * 0.28 * INV_PI; }
  }
  textureStore(outM, gid.xy, vec4f(L2 / 64.0 / (1.0 - fm / 64.0), 1.0));
}

// ── sky view for one luminary (sun or moon) ──────────────────────────────────
@group(1) @binding(3) var lutM: texture_2d<f32>;
@group(1) @binding(4) var outV: texture_storage_2d<rgba16float, write>;
fn skyRay(d: vec3f, sd: vec3f) -> vec3f {
  let r = RG + 0.25;
  let g = hitsGround(r, d.y);
  let len = select(toTop(r, d.y), toGround(r, d.y), g);
  var L = vec3f(0.0); var T = vec3f(1.0); var t0 = 0.0;
  let c = dot(d, sd);
  let pr = 3.0 / (16.0 * PI) * (1.0 + c * c); let pm = mix(hg(c, 0.80), hg(c, 0.50), 0.25);
  for (var k = 0; k < 40; k++) {
    let f = (f32(k) + 1.0) / 40.0; let t1 = len * f * f;
    let dt = t1 - t0; let p = vec3f(0.0, r, 0.0) + d * (t0 + dt * 0.5); t0 = t1;
    let R = length(p); let h = max(R - RG, 0.0); let mu = dot(p, sd) / R;
    let md = medium(h); let st = exp(-md.ext * dt);
    let ms = textureSampleLevel(lutM, linSamp, lutUV(h, mu), 0.0).rgb;
    let s = tr(h, mu) * (md.rs * pr + md.ms * pm) + ms * (md.rs + md.ms);
    L += T * s * (vec3f(1.0) - st) / max(md.ext, vec3f(1e-7));
    T *= st;
  }
  if (g) { L += T * tr(0.0, sd.y) * max(sd.y, 0.0) * 0.10 * INV_PI; }
  return L;
}
fn viewDir(uv: vec2f) -> vec3f {       // azimuth measured from the luminary
  let az = uv.x * PI; let v = uv.y * 2.0 - 1.0; let el = sign(v) * v * v * PI * 0.5;
  return vec3f(cos(el) * cos(az), sin(el), cos(el) * sin(az));
}
fn flatten(s: vec3f) -> vec3f { return vec3f(sqrt(max(0.0, 1.0 - s.y * s.y)), s.y, 0.0); }
@compute @workgroup_size(8, 8)
fn viewSun(@builtin(global_invocation_id) gid: vec3u) {
  let uv = (vec2f(gid.xy) + 0.5) / vec2f(textureDimensions(outV));
  textureStore(outV, gid.xy, vec4f(skyRay(viewDir(uv), flatten(F.sunTrue.xyz)) * F.sunTrue.w, 1.0));
}
@compute @workgroup_size(8, 8)
fn viewMoon(@builtin(global_invocation_id) gid: vec3u) {
  let uv = (vec2f(gid.xy) + 0.5) / vec2f(textureDimensions(outV));
  let c = skyRay(viewDir(uv), flatten(F.moonTrue.xyz)) * F.moonTrue.w;
  textureStore(outV, gid.xy, vec4f(c * vec3f(0.62, 0.84, 1.25), 1.0));
}

// ── tiling cloud noise ───────────────────────────────────────────────────────
@group(1) @binding(5) var outN: texture_storage_3d<rgba8unorm, write>;
fn wrapHash(c: vec3f, per: f32) -> vec3f { return hash33(c - per * floor(c / per) + per * 13.0); }
fn worley(p: vec3f, per: f32) -> f32 {
  let q = p * per; let i = floor(q); let f = q - i; var d = 1e3;
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec3f(f32(x), f32(y), f32(z)); let v = o + wrapHash(i + o, per) - f; d = min(d, dot(v, v));
  } } }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}
fn tileNoise(p: vec3f, per: f32) -> f32 {
  let q = p * per; let i = floor(q); let f = q - i; let u = f * f * (3.0 - 2.0 * f); var s = 0.0;
  for (var k = 0; k < 8; k++) {
    let o = vec3f(f32(k & 1), f32((k >> 1u) & 1), f32((k >> 2u) & 1));
    let w = mix(1.0 - u, u, o); s += w.x * w.y * w.z * dot(wrapHash(i + o, per) * 2.0 - 1.0, f - o);
  }
  return s;
}
@compute @workgroup_size(4, 4, 4)
fn noise(@builtin(global_invocation_id) gid: vec3u) {
  let p = (vec3f(gid) + 0.5) / vec3f(textureDimensions(outN));
  var a = 0.0; var amp = 1.0; var per = 4.0;
  for (var o = 0; o < 4; o++) { a += tileNoise(p + f32(o) * 0.37, per) * amp; per *= 2.0; amp *= 0.5; }
  let pn = clamp(a * 0.62 + 0.5, 0.0, 1.0);
  let w = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
  let shape = clamp((pn - (w - 1.0)) / (2.0 - w), 0.0, 1.0);    // Perlin–Worley
  let det = worley(p, 8.0) * 0.625 + worley(p, 16.0) * 0.25 + worley(p, 32.0) * 0.125;
  textureStore(outN, gid, vec4f(shape, det, pn, 1.0));
}

// ── countryside ──────────────────────────────────────────────────────────────
struct Terr { h: f32, k: f32 }        // height, canopy amount
// the patchwork of fields: cell xy, distance to the boundary
fn field(p: vec2f) -> vec3f {
  let f = p / 135.0; let i = floor(f); var d1 = 9.0; var d2 = 9.0; var id = i;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec2f(f32(x), f32(y)); let q = i + o + 0.15 + 0.7 * hash22(i + o) - f; let d = dot(q, q);
    if (d < d1) { d2 = d1; d1 = d; id = i + o; } else if (d < d2) { d2 = d; }
  } }
  return vec3f(id, (sqrt(d2) - sqrt(d1)) * 67.0);
}
// noise whose grain follows the size of a pixel, without sliding along the view ray
fn grain(p: vec2f, size: f32) -> f32 {
  let l = log2(size); let k = floor(l);
  return mix(vnoise2(p * exp2(-k)), vnoise2(p * exp2(-k - 1.0) + 7.3), smoothstep(0.0, 1.0, l - k));
}
fn ground(p: vec2f) -> f32 {
  let r = length(p);
  let a = fbm2(p / 760.0 + vec2f(3.7, 1.2), 3); let b = vnoise2(p / 190.0 + 5.0);
  let hills = 250.0 * sq(smoothstep(0.30, 0.95, a)) * smoothstep(240.0, 1700.0, r);
  let side = 95.0 * smoothstep(60.0, 420.0, p.x - 0.22 * p.y) * smoothstep(110.0, 520.0, r);
  let far = 420.0 * smoothstep(0.35, 0.85, vnoise2(p / 2600.0 + 9.1)) * smoothstep(2800.0, 6000.0, r);
  return hills + side + far + (b - 0.5) * 9.0 * smoothstep(40.0, 260.0, r) - 7.0 * smoothstep(20.0, 160.0, r);
}
fn terrain(p: vec2f) -> Terr {
  let g = ground(p); let r = length(p);
  var c = 0.0;
  let away = smoothstep(330.0, 400.0, r);      // nearer trees are modelled one by one
  if (away > 0.0) {
    // field boundaries carry hedgerows, slopes carry woodland
    c = 6.0 * smoothstep(5.0, 1.5, field(p).z) * step(0.30, vnoise2(p / 47.0));
    let wood = smoothstep(0.50, 0.58, vnoise2(p / 300.0 + 11.0) + smoothstep(30.0, 170.0, g) * 0.20);
    if (wood > 0.0 || c > 0.0) {
      let k = p / 8.5; let ki = floor(k); var best = 0.0;
      for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        let o = ki + vec2f(f32(x), f32(y)); let h = hash22(o + 71.0);
        let q = (o + 0.2 + 0.6 * h - k) / (0.55 + 0.32 * h.x);
        best = max(best, (7.0 + 7.0 * h.y) * sqrt(max(0.0, 1.0 - dot(q, q))));
      } }
      // ragged crowns instead of smooth domes
      if (best > 0.5 && r < 2600.0) { best = max(0.3, best + (vnoise2(p * 0.52) - 0.55) * 3.4 + (vnoise2(p * 1.3) - 0.5) * 1.7 * smoothstep(1500.0, 300.0, r)); }
      c = max(best * sq(min(c / 5.0, 1.0)), best * wood) * away;
    }
  }
  return Terr(g + c, c);
}

// garden trees and hedges: x, z, radius, height
const NT = 11;
const TREES = array<vec4f, 11>(
  vec4f(-16.0, -29.0, 4.3, 9.4), vec4f(-24.5, -38.0, 5.6, 12.4), vec4f(-9.5, -61.0, 4.6, 9.8), vec4f(12.5, -37.0, 4.0, 8.6),
  vec4f(21.0, -32.0, 5.0, 11.2), vec4f(31.0, -52.0, 6.4, 13.5), vec4f(3.6, -84.0, 5.6, 11.0), vec4f(-38.0, -66.0, 7.0, 14.0),
  vec4f(-4.6, -47.0, 0.95, 9.6), vec4f(-1.9, -51.5, 0.85, 8.2), vec4f(6.3, -56.0, 1.0, 10.4));
fn treeC(i: i32) -> vec3f { let T = TREES[i]; return vec3f(T.x, ground(T.xy) + T.w * select(0.60, 0.52, T.z < 1.5), T.y); }
fn treeR(i: i32) -> vec3f { let T = TREES[i]; return vec3f(T.z, T.w * select(0.40, 0.49, T.z < 1.5), T.z); }
fn clump(p: vec3f) -> f32 {            // rounded tufts: 1 at a tuft centre, 0 in the gaps
  let i = floor(p); let f = p - i; var d = 9.0;
  for (var k = F.zero.x; k < 27; k++) {
    let o = vec3f(f32(k % 3 - 1), f32((k / 3) % 3 - 1), f32(k / 9 - 1));
    let v = o + hash33(i + o) - f; d = min(d, dot(v, v));
  }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}
var<private> tc: array<vec3f, 11>;
struct Foliage { d: f32, ao: f32 }
fn garden(p: vec3f, fine: bool) -> Foliage {
  var d = 60.0; var ao = 1.0; var slim = false; var tip = 1.0;
  for (var i = F.zero.x; i < NT; i++) {
    let R = treeR(i); let q = p - tc[i];
    let lo = min(R.x, R.y);
    let e = (length(q / R) - 1.0) * lo;
    if (e > 2.2) { d = min(d, e - 0.9); continue; }
    var b = e + lo * 0.22;
    if (R.x > 1.5) {
      // a crown is a pile of smaller crowns
      for (var j = 0; j < 9; j++) {
        let h = hash33(vec3f(f32(i) * 7.0, f32(j), 3.0)); let a = f32(j) * 2.4 + h.x;
        let y = h.y * 1.25 - 0.42; let s = sqrt(max(0.05, 1.0 - y * y * 0.8));
        let c = vec3f(cos(a) * s, y, sin(a) * s) * R * 0.60;
        let r = lo * (0.36 + 0.16 * h.z);
        let g = length(q - c) - r; let k = 0.9; let m = max(k - abs(b - g), 0.0) / k;
        b = min(b, g) - m * m * k * 0.25;
      }
    } else { b = e * 0.8 + 0.10 * q.y / R.y; }
    // trunk
    let T = TREES[i];
    let tr = max(length(q.xz + vec2f(sin(q.y * 0.7), cos(q.y * 0.5)) * 0.10) - 0.05 * T.z - 0.04, q.y);
    if (tr < b && tr < d) { d = min(d, tr); ao = -1.0; }
    if (b < d) { d = b; ao = 1.0; slim = R.x < 1.5; tip = select(1.0, 1.0 - smoothstep(0.62, 0.98, q.y / R.y), slim); }
  }
  // clipped hedge with a gap for the path
  let hx = abs(p.x + 1.5) - 13.4; let hz = p.z + 23.5 + 0.9 * sin(p.x * 0.09);
  let hq = vec3f(abs(hx) - 11.0, abs(p.y - ground(vec2f(p.x, -23.5)) - 0.55) - 0.72, abs(hz) - 0.46);
  let he = length(max(hq, vec3f(0.0))) + min(max(hq.x, max(hq.y, hq.z)), 0.0) - 0.12;
  let hedge = he < d;
  if (hedge) { d = he; ao = 1.0; tip = 1.0; }
  if (fine && d < 1.3 && ao > 0.0) {
    let k = select(select(1.0, 0.32, slim), 0.25, hedge);
    let a = clump(p * select(select(0.95, 1.9, slim), 2.6, hedge)); let b = clump(p * 2.7 + 9.0); let c = clump(p * 7.5 + 3.0); let e = clump(p * 17.0);
    // tufts shrink towards the tip of a cypress, or they would float free of it
    d -= tip * (k * ((a - 0.45) * 1.05 + (b - 0.45) * 0.46) + (c - 0.45) * 0.20 * mix(k, 1.0, 0.4)) + (e - 0.45) * 0.085 * max(tip, 0.4);
    ao = clamp(0.10 + 0.85 * mix(1.0, a, k) * (0.45 + 0.9 * b) * (0.55 + 0.8 * c) + 0.12 * e, 0.03, 1.0);
  }
  return Foliage(d, ao);
}
// beyond the lawn: a broken hedgerow with trees, a second row, loners in the fields
const NM = 41;
const MID = array<vec4f, 41>(
  vec4f(-135.6, -117.5, 6.0, 14.0), vec4f(-119.5, -118.2, 5.2, 11.1), vec4f(-109.4, -118.9, 3.7, 8.1), vec4f(-99.9, -117.7, 6.4, 14.3), vec4f(-62.4, -121.2, 3.3, 7.7), vec4f(-28.0, -120.4, 4.7, 11.0), vec4f(-15.7, -118.0, 6.6, 14.5), vec4f(-2.9, -108.7, 4.5, 9.5), vec4f(10.9, -112.1, 4.9, 10.2), vec4f(19.9, -108.0, 6.9, 13.9), vec4f(50.2, -106.8, 3.8, 9.4), vec4f(70.8, -107.3, 3.1, 8.3), vec4f(80.5, -108.3, 3.7, 8.7), vec4f(91.8, -107.3, 3.2, 8.4), vec4f(105.8, -108.6, 4.4, 9.4), vec4f(118.5, -105.6, 4.3, 9.0), vec4f(156.1, -118.8, 3.8, 9.3), vec4f(178.7, -120.5, 3.8, 9.2), vec4f(-203.1, -213.6, 6.7, 15.7), vec4f(-166.3, -211.4, 4.8, 10.3), vec4f(-130.7, -204.6, 4.8, 10.7), vec4f(-32.6, -189.8, 6.2, 15.2), vec4f(-14.1, -185.9, 3.6, 9.3), vec4f(18.8, -190.2, 4.7, 10.8), vec4f(41.8, -194.5, 3.8, 10.2), vec4f(63.3, -196.4, 5.6, 12.9), vec4f(86.0, -208.2, 5.6, 15.4), vec4f(108.5, -214.0, 4.6, 12.1), vec4f(133.4, -217.2, 5.2, 13.0), vec4f(170.7, -215.5, 7.0, 15.9), vec4f(200.8, -224.5, 3.6, 10.0), vec4f(238.6, -212.4, 5.0, 13.9), vec4f(269.9, -212.0, 4.9, 12.4), vec4f(-75.1, -149.4, 6.8, 14.0), vec4f(26.8, -155.6, 6.7, 13.5), vec4f(60.2, -167.8, 6.9, 13.6), vec4f(-129.0, -161.5, 6.7, 13.4), vec4f(9.5, -263.4, 5.6, 11.9), vec4f(-57.0, -288.3, 6.3, 12.0), vec4f(98.7, -276.3, 6.5, 13.4), vec4f(-24.7, -173.9, 4.9, 11.9));
fn hedgeZ(x: f32) -> f32 { return -112.0 + 7.0 * sin(x * 0.021) + 3.0 * sin(x * 0.06 + 1.0); }
fn midTree(q: vec3f, p: vec3f, T: vec4f, small: bool) -> Foliage {
  let R = vec3f(T.z, T.w * 0.44, T.z); let lo = min(R.x, R.y);
  let e = (length(q / R) - 1.0) * lo; var b = e + lo * 0.24;
  if (e < 2.0) {
    for (var j = F.zero.x; j < 10; j++) {
      let h = hash33(vec3f(T.x * 3.0, f32(j), T.y)); let a = f32(j) * 2.4 + h.x * 1.6;
      let y = h.y * 1.35 - 0.50; let s = sqrt(max(0.05, 1.0 - y * y * 0.8));
      let g = length(q - vec3f(cos(a) * s, y, sin(a) * s) * R * 0.62) - lo * (0.32 + 0.20 * h.z);
      let m = max(1.0 - abs(b - g), 0.0); b = min(b, g) - m * m * 0.22;
    }
  }
  let trunk = max(length(q.xz) - 0.045 * T.z - 0.06, q.y);
  if (trunk < b) { return Foliage(trunk, -1.0); }
  var ao = 1.0;
  if (b < 1.6) {
    let a = clump(p * 0.85); let c = clump(p * 2.3 + 9.0); var f = 0.45; if (small) { f = clump(p * 6.0 + 3.0); }
    b -= (a - 0.45) * 1.25 + (c - 0.45) * 0.55 + (f - 0.45) * 0.22;
    ao = clamp(0.06 + 1.05 * a * (0.40 + 1.0 * c) * (0.62 + 0.75 * f), 0.03, 1.0);
  }
  return Foliage(b, ao);
}
fn midHedge(p: vec3f, g: f32) -> Foliage {
  let top = 1.5 + 1.3 * vnoise2(vec2f(p.x * 0.11, 3.0)); let a = clump(p * vec3f(0.8, 1.1, 0.8)); let c = clump(p * 2.6 + 4.0);
  let q = vec2f(abs(p.z - hedgeZ(p.x)) - 0.8, p.y - g - top);
  let b = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.4;
  return Foliage(b - (a - 0.45) * 1.1 - (c - 0.45) * 0.45, clamp(0.05 + 1.1 * a * (0.42 + 1.0 * c), 0.03, 1.0));
}
// how much sun reaches p past those trees
fn midShade(p: vec3f, sd: vec3f) -> f32 {
  var t = 0.0; let k = 1.0 / max(sd.y, 0.05);
  for (var i = F.zero.x; i < NM; i++) {
    let T = MID[i]; let o = p.xz - T.xy;
    if (dot(o, o) > sq(T.w * k + T.z)) { continue; }
    let R = vec3f(T.z, T.w * 0.44, T.z) * 0.95; let q = vec3f(o.x, p.y - T.w * 0.60, o.y) / R;
    let v0 = sd / R; let l = length(v0); let v = v0 / l; let b = -dot(q, v); let h2 = dot(q, q) - b * b;
    if (h2 > 1.0) { continue; }
    let s = sqrt(1.0 - h2); t += max(b + s - max(b - s, 0.0), 0.0) * 1.9;
  }
  return exp(-t);
}
// light left after crossing the crowns towards the sun
fn crownShade(p: vec3f, sd: vec3f) -> f32 {
  var t = 0.0;
  for (var i = F.zero.x; i < NT; i++) {
    let R = treeR(i) * 0.93; let q = (p - tc[i]) / R; let v0 = sd / R; let l = length(v0); let v = v0 / l;
    let b = -dot(q, v); let h2 = dot(q, q) - b * b;
    if (h2 > 1.0) { continue; }
    let s = sqrt(1.0 - h2); t += max(b + s - max(b - s, 0.0), 0.0) * min(R.x, 5.0) * 0.45;
  }
  return exp(-t);
}
fn envDir(uv: vec2f) -> vec3f {
  let q = uv * 2.0 - 1.0; let p = vec2f(q.x + q.y, q.x - q.y) * 0.5;
  let z = 1.0 - abs(p.x) - abs(p.y);
  return normalize(vec3f(p.x, p.y, -max(z, 1e-4)));
}
@group(1) @binding(6) var outL: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn land(@builtin(global_invocation_id) gid0: vec3u) {
  let dim = textureDimensions(outL);
  let gid = vec2u(gid0.x, gid0.y + u32(F.env.w));
  if (any(gid >= dim)) { return; }
  let d = envDir((vec2f(gid) + 0.5) / vec2f(dim));
  var o = vec4f(-1.0, 0.0, 0.0, 0.0);
  let eye = vec3f(0.0, EYE_H, 0.0);
  for (var i = F.zero.x; i < NT; i++) { tc[i] = treeC(i); }
  var tHit = 1e9;
  if (d.y < 0.26) {
    var t = 3.0; var tp = 3.0; var hit = false;
    for (var i = 0; i < 420; i++) {
      let p = eye + d * t;
      if (p.y < terrain(p.xz).h) { hit = true; break; }
      tp = t; t += max(0.30, t * 0.0195); if (t > 9500.0 || p.y > 700.0) { break; }
    }
    if (hit) {
      for (var i = 0; i < 9; i++) {
        let m = 0.5 * (t + tp); let p = eye + d * m;
        if (p.y < terrain(p.xz).h) { t = m; } else { tp = m; }
      }
      let p = d.xz * t; let e = max(0.12, t * 0.0016);
      let c = terrain(p); tHit = t;
      let gx = (terrain(p + vec2f(e, 0.0)).h - terrain(p - vec2f(e, 0.0)).h) / (2.0 * e);
      let gz = (terrain(p + vec2f(0.0, e)).h - terrain(p - vec2f(0.0, e)).h) / (2.0 * e);
      var n = normalize(vec3f(-gx, 1.0, -gz));
      o = vec4f(t, n.x, n.z, min(c.k, 1.0) * 0.99);
      if (c.k > 0.4 && t < 2400.0) {
        // foliage seen from the side: tufts in 3D, or the crowns would show as cliffs
        let P = eye + d * t; let s = 1.0 / max(1.5, t * 0.0032); let h = 0.12 / s;
        let a = clump(P * s); let b = clump(P * s * 2.6 + 5.0);
        let g = vec3f(clump((P + vec3f(h, 0.0, 0.0)) * s), clump((P + vec3f(0.0, h, 0.0)) * s), clump((P + vec3f(0.0, 0.0, h)) * s)) - a;
        n = normalize(n * 0.75 + vec3f(0.0, 0.25, 0.0) - g * 3.2);
        let ao = clamp((0.10 + 1.05 * a * (0.45 + 0.9 * b)) * mix(1.0, smoothstep(-2.0, 9.0, c.k), 0.55), 0.03, 0.99);
        o = vec4f(t, n.x, n.z, select(-5.0 - ao, 5.0 + ao, n.y >= 0.0));
      }
    }
  }
  // garden: sphere traced foliage
  var t = 12.0; var best = tHit;
  for (var i = F.zero.x; i < 260; i++) {
    let p = eye + d * t;
    if (t > min(tHit, 110.0) || p.y > 22.0) { break; }
    let f = garden(p, true);
    if (f.d < 0.0006 * t) {
      let e = max(0.035, t * 0.0011);
      var n = vec3f(0.0);
      for (var k = F.zero.x; k < 4; k++) {
        let s = 0.57735 * (2.0 * vec3f(f32(((k + 3) >> 1u) & 1), f32((k >> 1u) & 1), f32(k & 1)) - 1.0);
        n += s * garden(p + s * e, true).d;
      }
      n = normalize(n);
      let code = select(2.0 + f.ao, 4.0, f.ao < 0.0); best = t;
      o = vec4f(t, n.x, n.z, select(-code, code, n.y >= 0.0));
      break;
    }
    t += max(f.d * 0.62, 0.012);
  }
  // the middle distance, one tree at a time
  let hl = max(length(d.xz), 1e-4); let dir = d.xz / hl;
  if (abs(d.y) < 0.2 * hl) {
    for (var i = F.zero.x; i <= NM; i++) {
      var T = vec4f(0.0); var t0 = 0.0; var t1 = 0.0; var g0 = 0.0; let row = i == NM;
      if (row) {                                                       // the hedgerow itself
        if (dir.y > -0.25) { continue; }
        var z = -112.0; for (var k = 0; k < 5; k++) { z = hedgeZ(dir.x / dir.y * z); }
        let s = z / dir.y; if (abs(dir.x * s) > 260.0) { continue; }
        t0 = (s - 5.0) / hl; t1 = (s + 5.0) / hl; g0 = ground(dir * s);
      } else {
        T = MID[i]; let s = dot(T.xy, dir); let off = T.xy - dir * s;
        if (s < 60.0 || dot(off, off) > sq(T.z * 1.25 + 0.9)) { continue; }
        t0 = (s - T.z * 1.35 - 0.6) / hl; t1 = (s + T.z * 1.35) / hl; g0 = ground(T.xy);
        if (abs(eye.y + d.y * s / hl - g0 - T.w * 0.5) > T.w * 0.62 + 1.2) { continue; }
      }
      if (t0 > best) { continue; }
      let c = vec3f(T.x, g0 + T.w * 0.60, T.y); let small = t0 < 190.0; var u = t0;
      for (var k = F.zero.x; k < 70; k++) {
        if (u > min(t1, best)) { break; }
        let p = eye + d * u; var f: Foliage;
        if (row) { f = midHedge(p, g0); } else { f = midTree(p - c, p, T, small); }
        if (f.d < 0.0007 * u) {
          let e = max(0.05, u * 0.0010); var n = vec3f(0.0);
          for (var m = F.zero.x; m < 4; m++) {
            let s = 0.57735 * (2.0 * vec3f(f32(((m + 3) >> 1u) & 1), f32((m >> 1u) & 1), f32(m & 1)) - 1.0); let a = p + s * e;
            if (row) { n += s * midHedge(a, g0).d; } else { n += s * midTree(a - c, a, T, small).d; }
          }
          n = normalize(n); best = u; let code = select(2.0 + f.ao, 4.0, f.ao < 0.0);
          o = vec4f(u, n.x, n.z, select(-code, code, n.y >= 0.0));
          break;
        }
        u += max(f.d * 0.66, 0.05);
      }
    }
  }
  textureStore(outL, gid, o);
}

// ── final outdoor radiance ───────────────────────────────────────────────────
@group(1) @binding(7) var lutS: texture_2d<f32>;
@group(1) @binding(8) var lutN: texture_2d<f32>;
@group(1) @binding(9) var noiseT: texture_3d<f32>;
@group(1) @binding(10) var landT: texture_2d<f32>;
@group(1) @binding(11) var outE: texture_storage_2d<rgba16float, write>;

fn view(t: texture_2d<f32>, d: vec3f, s: vec3f) -> vec3f {
  let a = normalize(d.xz + vec2f(1e-6)); let b = normalize(s.xz + vec2f(1e-6));
  let az = acos(clamp(dot(a, b), -1.0, 1.0)) * INV_PI;
  let el = asin(clamp(d.y, -1.0, 1.0)) / (PI * 0.5);
  return textureSampleLevel(t, linSamp, vec2f(az, sign(el) * sqrt(abs(el)) * 0.5 + 0.5), 0.0).rgb;
}
fn airlight(d: vec3f) -> vec3f { return view(lutS, d, F.sunTrue.xyz) + view(lutN, d, F.moonTrue.xyz); }

const CB = 1.25; const CT = 2.75;   // cloud deck, km
fn cloudD(p: vec3f, lodDetail: bool) -> f32 {
  let h = (p.y - CB) / (CT - CB);
  if (h < 0.0 || h > 1.0) { return 0.0; }
  let cov = F.cloud.x;
  let q = p + vec3f(F.cloud.y, 0.0, F.cloud.z);
  let big = textureSampleLevel(noiseT, repSamp, vec3f(q.xz * 0.021, 0.37).xzy, 0.0).b;
  let c = clamp(cov * 1.18 + (big - 0.5) * 0.9 * (1.0 - cov), 0.0, 1.0);
  let s = textureSampleLevel(noiseT, repSamp, q * vec3f(0.105, 0.13, 0.105), 0.0).r;
  // flat bases, rounded tops
  let prof = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(0.35 + 0.35 * c, 1.0, h));
  let lo = 1.0 - c * (0.46 + 0.46 * cov);
  var d = clamp((s * mix(0.82, 1.0, cov) - lo) / max(1.0 - lo, 0.05), 0.0, 1.0) * prof;
  if (lodDetail && d > 0.0) {
    let e = textureSampleLevel(noiseT, repSamp, q * 0.62, 0.0).g;
    d = clamp((d - e * 0.30 * (1.0 - d)) / (1.0 - 0.30 * e * (1.0 - d) + 1e-3), 0.0, 1.0);
  }
  return d;
}
fn cloudsAt(d: vec3f, bg: vec3f, steps: i32) -> vec4f {   // rgb in-scatter, a transmittance
  if (d.y < 0.012 || F.cloud.x <= 0.001) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let t0 = CB / d.y; let t1 = min(CT / d.y, t0 + 14.0);
  if (t0 > 60.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let day = F.sunTrue.y > -0.03;
  let sd = select(F.moonTrue.xyz, F.sunTrue.xyz, day);
  let E = select(vec3f(0.55, 0.78, 1.2) * F.moonTrue.w, vec3f(F.sunTrue.w), day) * tr(1.6, max(sd.y, -0.02));
  let up = airlight(normalize(vec3f(0.1, 0.9, -0.3))); let hz = airlight(normalize(vec3f(d.x, 0.10, d.z)));
  let c = dot(d, sd); let dt = (t1 - t0) / f32(steps);
  var L = vec3f(0.0); var T = 1.0; let sg = 24.0;
  var t = t0 + dt * fract(hash21(d.xy * 4096.0 + d.z * 911.0) + f32(F.tick.x & 1023u) * 0.61803399);
  for (var i = 0; i < steps; i++) {
    let p = d * t; t += dt;
    let r = cloudD(p, true);
    if (r <= 0.0) { continue; }
    var od = 0.0; var st = 0.05; var q = p;
    for (var k = 0; k < 5; k++) { q += sd * st; od += cloudD(q, false) * st; st *= 1.9; }
    od *= sg;
    // three octaves approximate multiple scattering inside the cloud
    var li = 0.0; var a = 1.0; var b = 1.0; var g = 0.82;
    for (var o = 0; o < 3; o++) { li += a * mix(hg(c, g), hg(c, -0.25), 0.30) * exp(-od * b); a *= 0.55; b *= 0.28; g *= 0.55; }
    let h = clamp((p.y - CB) / (CT - CB), 0.0, 1.0);
    let amb = mix(hz * 0.55, up * 1.10, h) * (0.30 + 0.70 * h) + up * 0.18;
    let S = E * li * 2.3 + amb;
    let a1 = exp(-r * sg * dt);
    L += T * S * (1.0 - a1); T *= a1;
    if (T < 0.01) { T = 0.0; break; }
  }
  let far = exp(-t0 / 22.0);
  return vec4f(L * far + bg * (1.0 - far) * (1.0 - T), T);
}

fn starfield(d: vec3f) -> vec3f {
  let q = d * 230.0; let i = floor(q); let h = hash33(i);
  let s = length(q - i - 0.2 - 0.6 * h); let m = pow(h.y, 14.0);
  return mix(vec3f(0.75, 0.85, 1.2), vec3f(1.2, 0.95, 0.7), h.z) * m * smoothstep(0.16, 0.0, s) * 0.012;
}

fn outdoors(d: vec3f, uv: vec2f, steps: i32) -> vec3f {
  let ld = vec2f(textureDimensions(landT));
  let l = textureLoad(landT, vec2u(clamp(uv * ld, vec2f(0.0), ld - 1.0)), 0);
  let day = F.sunTrue.y > -0.03;
  let sd = select(F.moonTrue.xyz, F.sunTrue.xyz, day);
  let clear = 1.0 - smoothstep(0.30, 0.74, F.cloud.x) * 0.985;
  let night = smoothstep(-0.06, -0.20, F.sunTrue.y);
  if (l.x < 0.0) {
    var bg = airlight(d);
    // overcast mutes the blue
    bg = mix(bg, vec3f(lum(bg)) * vec3f(0.98, 1.0, 1.04), smoothstep(0.55, 1.0, F.cloud.x) * 0.7);
    var s = bg + starfield(d) * night;
    let mc = dot(d, F.moonTrue.xyz);
    if (mc > 0.99985 && F.moonTrue.w > 0.0) { s += vec3f(1.0, 0.95, 0.86) * 0.55 * night; }
    s += vec3f(0.62, 0.80, 1.0) * F.moonTrue.w * 0.9 * pow(max(mc, 0.0), 900.0);
    if (dot(d, F.sunTrue.xyz) > 0.99996) { s += tr(0.25, F.sunTrue.y) * 220.0; }   // clipped: the real disc is sampled as a light
    let c = cloudsAt(d, bg, steps);
    return s * c.a + c.rgb;
  }
  // land
  let p = d * l.x; let r = l.x;
  let w = abs(l.w); let near = w > 1.5 && w < 4.5; let bark = w > 3.5 && w < 4.5; let slope = w > 4.5;
  var n = vec3f(l.y, sqrt(max(0.0, 1.0 - l.y * l.y - l.z * l.z)) * select(1.0, -1.0, l.w < 0.0), l.z);
  for (var i = F.zero.x; i < NT; i++) { tc[i] = treeC(i); }
  let pw = p + vec3f(0.0, EYE_H, 0.0); let px = r * 0.0008;            // px: what one pixel covers, metres
  var alb = vec3f(0.0); var ao = 0.35 + 0.65 * clamp(n.y, 0.0, 1.0); var glow = 0.0;
  if (near) {
    // leaves: every tree its own green, every tuft a little different
    let far = r > 95.0; let th = hash33(floor(pw * select(6.0, 2.6, r > 170.0)));
    let kind = vnoise2(floor(pw.xz / 9.0) * 3.1 + 2.0);
    alb = mix(vec3f(0.040, 0.078, 0.016), vec3f(0.092, 0.128, 0.028), th.x) * (0.75 + 0.5 * vnoise3(pw * 1.1));
    if (far) { alb *= mix(vec3f(0.80, 0.92, 1.05), vec3f(1.35, 1.12, 0.85), kind); }
    if (r < 27.0 && pw.y < 1.5) { alb = mix(vec3f(0.030, 0.066, 0.016), vec3f(0.060, 0.104, 0.026), th.x); }
    if (bark) { alb = vec3f(0.10, 0.078, 0.058) * (0.6 + 0.8 * vnoise3(pw * vec3f(9.0, 1.6, 9.0))); }
    ao = select(w - 2.0, 0.6, bark) * (0.55 + 0.45 * n.y); glow = select(0.55 * ao, 0.0, bark);
  } else if (slope) {
    let th = hash22(floor(p.xz / 8.5) + 71.0);
    alb = mix(vec3f(0.034, 0.064, 0.016), vec3f(0.086, 0.106, 0.026), th.x) * (0.65 + 0.7 * grain(p.xz + p.y, max(1.0, px * 5.0)));
    ao = (w - 5.0) * (0.50 + 0.50 * n.y); glow = 0.35 * ao;
  } else if (r < 95.0) {
    // lawn: mown stripes, clumps and blades, drier patches, a few daisies
    let wob = (vnoise2(p.xz * 0.6) - 0.5) * 0.22 + (vnoise2(p.xz * 3.1) - 0.5) * 0.10; let s = fract((p.x + wob) * 0.42);
    let stripe = smoothstep(0.0, 0.05, s) - smoothstep(0.50, 0.55, s);
    let c1 = grain(p.xz + 17.0, max(0.55, px * 3.0)); let c2 = grain(p.xz, max(0.10, px * 1.8)); let c3 = grain(p.xz * vec2f(1.0, 0.8) + 31.0, max(0.028, px * 1.1));
    alb = mix(vec3f(0.060, 0.106, 0.022), vec3f(0.088, 0.140, 0.032), 0.18 + 0.64 * stripe);
    alb *= 0.50 + 0.30 * c1 + 0.34 * c2 + 0.36 * c3;
    alb = mix(alb, alb * vec3f(1.55, 1.12, 0.75), smoothstep(0.52, 0.86, vnoise2(p.xz * 0.21 + 4.0)) * 0.55);
    let dq = p.xz * 4.0; let dh = hash33(vec3f(floor(dq), 5.0)); let dd = length(fract(dq) - 0.25 - 0.5 * dh.xy) * 0.25;
    alb = mix(alb, vec3f(0.62, 0.62, 0.52), step(0.985, dh.z) * smoothstep(0.030, 0.012, dd - px * 0.3) * sat(0.02 / px) * smoothstep(0.4, 0.7, vnoise2(p.xz * 0.16 + 9.0)));
    let e = max(0.06, px * 2.0); let gs = e * 2.2; let g = vec2f(grain(p.xz + vec2f(e, 0.0), gs), grain(p.xz + vec2f(0.0, e), gs)) - grain(p.xz, gs);
    n = normalize(n + vec3f(-g.x, 0.0, -g.y) * (0.14 + 0.45 * max(sd.y, 0.0))); ao *= 0.72 + 0.28 * c2 + 0.12 * c3; glow = 0.34;
  } else {
    // pasture, ripe corn and ploughed land behind it
    let id = field(p.xz); let fh = hash22(id.xy + 3.0);
    alb = mix(vec3f(0.080, 0.130, 0.032), vec3f(0.128, 0.150, 0.046), fh.x); glow = 0.25;
    if (r > 330.0) { if (fh.y > 0.74) { alb = vec3f(0.29, 0.215, 0.080); } else if (fh.y < 0.12) { alb = vec3f(0.150, 0.106, 0.066); glow = 0.0; } }
    let a = fh.x * 3.1; let furrow = vnoise2(vec2f(dot(p.xz, vec2f(cos(a), sin(a))) / max(1.6, px * 3.0), 0.5));
    alb *= 0.52 + 0.42 * grain(p.xz, max(0.45, px * 2.2)) + 0.40 * vnoise2(p.xz / 21.0 + 3.0) + 0.20 * furrow;
    alb *= mix(0.55, 1.0, smoothstep(0.5, 5.0, id.z));
  }
  let E = select(vec3f(0.55, 0.78, 1.2) * F.moonTrue.w, vec3f(F.sunTrue.w), day) * tr(0.25, sd.y) * clear;
  var sh = 1.0;
  if (sd.y > 0.0) {
    var s = 0.4 + r * 0.004;
    for (var i = 0; i < 12; i++) {
      let q = p + vec3f(0.0, EYE_H, 0.0) + n * (0.15 + r * 0.002) + sd * s;
      let dh = q.y - terrain(q.xz).h;
      sh = min(sh, clamp(0.5 + dh / (s * 0.10), 0.0, 1.0)); if (sh <= 0.0) { break; }
      s *= 1.62;
    }
    if (r < 130.0) { sh *= crownShade(pw + n * 0.2, sd); }
    if (r > 70.0 && r < 420.0) { let g = pw.y - ground(p.xz); sh *= midShade(vec3f(p.x + n.x * 0.3, g + n.y * 0.3, p.z + n.z * 0.3), sd); }
  } else { sh = 0.0; }
  let up = mix(airlight(vec3f(0.0, 0.97, -0.24)), vec3f(lum(airlight(vec3f(0.0, 0.97, -0.24)))), F.cloud.x * 0.8);
  let hz = airlight(normalize(vec3f(d.x, 0.03, d.z)));
  // leaves and grass glow a little when lit from behind
  let thin = glow * (0.25 + 0.75 * pow(max(dot(d, sd), 0.0), 3.0));
  var c = alb * INV_PI * (E * (max(dot(n, sd), 0.0) * sh * select(1.0, 0.35 + 0.65 * ao, near || slope) + thin * sh) + (up * 0.75 + hz * 0.25) * PI * ao * (1.0 + 0.8 * F.cloud.x));
  // village lights
  if (night > 0.0 && r > 500.0) {
    let g = floor(p.xz / 26.0); let h = hash22(g + 9.0);
    if (h.x > 0.988 && w < 0.4) { c += vec3f(1.0, 0.58, 0.24) * 0.10 * night * h.y; }
  }
  let hzT = exp(-vec3f(1.0, 1.15, 1.45) * r / mix(9500.0, 4200.0, F.cloud.x));
  return c * hzT + mix(hz, vec3f(lum(hz)), F.cloud.x * 0.7) * (1.0 - hzT);
}

@compute @workgroup_size(8, 8)
fn envLow(@builtin(global_invocation_id) gid: vec3u) {
  let dim = textureDimensions(outE);
  if (any(gid.xy >= dim)) { return; }
  var c = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let uv = (vec2f(gid.xy) + vec2f(0.25 + 0.5 * f32(i & 1), 0.25 + 0.5 * f32(i >> 1u))) / vec2f(dim);
    c += min(outdoors(envDir(uv), uv, 14), vec3f(60.0)) * 0.25;
  }
  textureStore(outE, gid.xy, vec4f(c, 1.0));
}
// Per-pixel view through the glass, only for pixels that actually look outside
@group(1) @binding(14) var<storage, read_write> winIn: array<vec2u>;
@compute @workgroup_size(8, 8)
fn windowView(@builtin(global_invocation_id) gid: vec3u) {
  let dim = vec2u(F.res.xy);
  if (any(gid.xy >= dim)) { return; }
  let w = winIn[gid.y * dim.x + gid.x];
  if (w.x == 0u) { textureStore(outE, gid.xy, vec4f(0.0)); return; }
  let d = octDec(w.x & 0xFFFFFFFEu); let k = unpack4x8unorm(w.y).rgb;
  let q = d.xy / (abs(d.x) + abs(d.y) + max(-d.z, 1e-4));
  let uv = vec2f(q.x + q.y, q.x - q.y) * 0.5 + 0.5;
  textureStore(outE, gid.xy, vec4f(min(outdoors(d, uv, i32(F.env.y)) * k * k, vec3f(300.0)), 1.0));
}

// ── what the room needs to know about the light outside ──────────────────────
@group(1) @binding(12) var envL: texture_2d<f32>;
@group(1) @binding(13) var<storage, read_write> skyOut: SkyState;
@compute @workgroup_size(1)
fn reduce() {
  var a = vec3f(0.0); var w = 0.0;
  for (var i = 0; i < 256; i++) {
    let c = sqrt(1.0 - (f32(i) + 0.5) / 256.0); let s = sqrt(max(0.0, 1.0 - c * c)); let f = f32(i) * 2.399963;
    let d = vec3f(s * cos(f), s * sin(f), -c);
    let p = d.xy / (abs(d.x) + abs(d.y) - d.z);
    a += textureSampleLevel(envL, linSamp, vec2f(p.x + p.y, p.x - p.y) * 0.5 + 0.5, 0.0).rgb; w += 1.0;
  }
  a /= w;
  let day = F.sunTrue.y > -0.012;
  let sd = select(F.moonTrue.xyz, F.sunTrue.xyz, day);
  let clear = (1.0 - smoothstep(0.30, 0.74, F.cloud.x) * 0.985) * (1.0 - smoothstep(0.72, 0.86, F.cloud.x));
  let hzn = smoothstep(-0.008, 0.012, sd.y);
  let E = select(vec3f(0.55, 0.78, 1.2) * F.moonTrue.w, vec3f(F.sunTrue.w), day) * tr(0.25, max(sd.y, 0.001)) * clear * hzn;
  skyOut.sunE = vec4f(E, select(0.0, 1.0, lum(E) > 1e-6 && sd.z < -0.01));
  skyOut.avg = vec4f(a, 1.0);
}
