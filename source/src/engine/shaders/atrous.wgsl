// atrous.wgsl — edge-aware à-trous wavelet filter (SVGF), run with growing steps
struct Step { size: i32, last: i32, a: i32, b: i32 }
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var iD: texture_2d<f32>;
@group(1) @binding(3) var iS: texture_2d<f32>;
@group(1) @binding(4) var oD: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var oS: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var<uniform> K: Step;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2i(F.res.xy); let px = vec2i(gid.xy);
  if (any(px >= res)) { return; }
  let b = textureLoad(gB, px, 0);
  let d0 = textureLoad(iD, px, 0); let s0 = textureLoad(iS, px, 0);
  let id = idOf(b.w);
  if (id == S_SKY) { textureStore(oD, px, d0); textureStore(oS, px, s0); return; }
  let X = textureLoad(gA, px, 0); let n = octDec(b.x); let ns = octDec(b.y);
  let rough = unpack4x8unorm(b.z).w;

  // variance, softened over 3×3
  var vd = 0.0; var vs = 0.0;
  for (var i = F.zero.x; i < 9; i++) {
    let o = vec2i(i % 3 - 1, i / 3 - 1);
    let k = select(0.25, 0.125, o.x != 0) * select(1.0, 0.5, o.y != 0) * select(1.0, 1.0, o.x == 0);
    let q = clamp(px + o, vec2i(0), res - 1);
    vd += textureLoad(iD, q, 0).a * k; vs += textureLoad(iS, q, 0).a * k;
  }
  let l0d = lum(d0.rgb); let l0s = lum(s0.rgb);
  let kd = 1.0 / (4.0 * sqrt(max(vd, 0.0)) + 1e-4 + 0.004 * l0d);
  let ks = 1.0 / (3.0 * sqrt(max(vs, 0.0)) + 1e-4 + 0.004 * l0s);
  let foot = X.w * F.misc.y;
  let kz = 1.0 / (0.0015 + foot * f32(K.size) * 0.9);
  let np = mix(260.0, 24.0, smoothstep(0.05, 0.6, rough));
  // sharp reflections only tolerate a small footprint
  let rad = mix(2.5, 40.0, smoothstep(0.04, 0.55, rough));

  var sd = d0.rgb; var ss = s0.rgb; var wd = 1.0; var ws = 1.0; var ad = d0.a; var as_ = s0.a;
  var h = array<f32, 3>(1.0, 0.6667, 0.1667);
  for (var j = F.zero.x - 2; j <= 2; j++) { for (var i = F.zero.x - 2; i <= 2; i++) {
    if (i == 0 && j == 0) { continue; }
    let q = px + vec2i(i, j) * K.size;
    if (any(q < vec2i(0)) || any(q >= res)) { continue; }
    let bq = textureLoad(gB, q, 0); let iq = idOf(bq.w);
    if (iq == S_SKY) { continue; }
    let e = abs(dot(textureLoad(gA, q, 0).xyz - X.xyz, n)) * kz;
    if (e > 4.0) { continue; }
    let c = max(dot(ns, octDec(bq.y)), 0.0);
    let w = h[abs(i)] * h[abs(j)] * exp(-e);
    let dq = textureLoad(iD, q, 0); let sq_ = textureLoad(iS, q, 0);
    let a = w * pow(c, 48.0) * exp(-abs(lum(dq.rgb) - l0d) * kd);
    sd += dq.rgb * a; ad += dq.a * a * a; wd += a;
    if (iq == id) {
      let r = f32((i * i + j * j) * K.size * K.size);
      let k = w * pow(c, np) * exp(-abs(lum(sq_.rgb) - l0s) * ks - r / (rad * rad));
      ss += sq_.rgb * k; as_ += sq_.a * k * k; ws += k;
    }
  } }
  textureStore(oD, px, vec4f(sd / wd, ad / (wd * wd)));
  textureStore(oS, px, vec4f(ss / ws, as_ / (ws * ws)));
}
