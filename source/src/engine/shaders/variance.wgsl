// variance.wgsl — how uncertain is each pixel? Young pixels borrow the estimate
// from their neighbourhood. The value stored is the variance of the mean, so the
// spatial filter fades out by itself as samples accumulate.
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var hD: texture_2d<f32>;
@group(1) @binding(3) var hS: texture_2d<f32>;
@group(1) @binding(4) var hM: texture_2d<f32>;
@group(1) @binding(5) var oD: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var oS: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2i(F.res.xy); let px = vec2i(gid.xy);
  if (any(px >= res)) { return; }
  let b = textureLoad(gB, px, 0);
  let d = textureLoad(hD, px, 0); let s = textureLoad(hS, px, 0);
  if (idOf(b.w) == S_SKY || d.w < 1.0) { textureStore(oD, px, vec4f(0.0)); textureStore(oS, px, vec4f(0.0)); return; }
  let m = textureLoad(hM, px, 0);
  let ld = lum(d.rgb); let ls = lum(s.rgb);
  var vd = max(m.x - ld * ld, 0.0); var vs = max(m.y - ls * ls, 0.0);
  if (F.sel.x > 0.5 && min(d.w, s.w) < 6.0) { textureStore(oD, px, vec4f(d.rgb, 0.0)); textureStore(oS, px, vec4f(s.rgb, 0.0)); return; }
  if (d.w < 5.0 || s.w < 5.0) {
    let X = textureLoad(gA, px, 0); let n = octDec(b.x); let ns = octDec(b.y);
    var sd = vec3f(0.0); var ss = vec3f(0.0); var m2 = vec2f(0.0); var w = 0.0;
    for (var j = F.zero.x - 3; j <= 3; j++) { for (var i = F.zero.x - 3; i <= 3; i++) {
      let q = px + vec2i(i, j);
      if (any(q < vec2i(0)) || any(q >= res)) { continue; }
      let bq = textureLoad(gB, q, 0);
      if (idOf(bq.w) == S_SKY) { continue; }
      let e = abs(dot(textureLoad(gA, q, 0).xyz - X.xyz, n));
      let k = exp(-e / (0.002 + X.w * F.misc.y * 2.0)) * pow(max(dot(ns, octDec(bq.y)), 0.0), 32.0);
      if (k < 0.01) { continue; }
      let a = textureLoad(hD, q, 0).rgb; let c = textureLoad(hS, q, 0).rgb;
      sd += a * k; ss += c * k; m2 += vec2f(sq(lum(a)), sq(lum(c))) * k; w += k;
    } }
    sd /= max(w, 1e-4); ss /= max(w, 1e-4); m2 /= max(w, 1e-4);
    let boost = 4.0 / max(min(d.w, s.w), 1.0);
    if (d.w < 5.0) { vd = max(vd, max(m2.x - sq(lum(sd)), 0.0)) * boost; }
    if (s.w < 5.0) { vs = max(vs, max(m2.y - sq(lum(ss)), 0.0)) * boost; }
  }
  textureStore(oD, px, vec4f(d.rgb, min(vd / d.w, 6e4)));
  textureStore(oS, px, vec4f(s.rgb, min(vs / s.w, 6e4)));
}
