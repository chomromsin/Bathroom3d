// exposure.wgsl — the eye adapting: the pupil from the log-average luminance,
// colour from the light that falls on things (not from the things themselves)
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var cIn: texture_2d<f32>;
@group(1) @binding(1) var<storage, read_write> expoRW: array<vec4f>;
@group(1) @binding(2) var fD: texture_2d<f32>;
var<workgroup> acc: array<vec2f, 64>;
var<workgroup> hue: array<vec4f, 64>;
@compute @workgroup_size(64)
fn main(@builtin(local_invocation_index) li: u32) {
  var s = 0.0; var w = 0.0; var e = vec4f(0.0);
  for (var k = 0u; k < 40u; k++) {
    let i = li * 40u + k;
    let uv = (vec2f(f32(i % 64u), f32(i / 64u)) + 0.5 + F.jit.zw * 0.8) / vec2f(64.0, 40.0);
    let px = vec2i(clamp(uv, vec2f(0.0), vec2f(0.999)) * F.res.xy);
    let c = textureLoad(cIn, px, 0).rgb;
    let q = uv * 2.0 - 1.0; let g = exp(-dot(q, q) * 0.7);
    s += log2(clamp(lum(c), 1e-6, 12.0)) * g; w += g;
    let d = textureLoad(fD, px, 0).rgb; let y = lum(d);
    if (y > 1e-8) { e += vec4f(log2(max(d / y, vec3f(0.02))), 1.0); }
  }
  acc[li] = vec2f(s, w); hue[li] = e;
  workgroupBarrier();
  if (li == 0u) {
    var t = vec2f(0.0); var q = vec4f(0.0);
    for (var k = 0u; k < 64u; k++) { t += acc[k]; q += hue[k]; }
    let avg = exp2(t.x / t.y);
    let o = expoRW[0];
    let fresh = o.z < 0.5 || F.misc.z > 0.5;
    let k = select(1.0 - exp(-F.expo.x * select(2.2, 4.5, avg > o.x)), 1.0, fresh);
    let a = exp2(mix(log2(max(o.x, 1e-6)), log2(avg), k));
    // partial adaptation: a night still feels like a night
    let key = F.expo.z * pow(max(a, 1e-5) / 0.25, F.expo.w) * pow(clamp(a / 3e-4, 0.01, 1.0), 0.32);
    expoRW[0] = vec4f(a, key / max(a, 1e-5) * F.expo.y, 1.0, avg);
    // white balance, only part of the way: a green or magenta cast is mostly
    // taken out, warm evenings and cool mornings mostly stay
    let h = q.rgb / max(q.w, 1.0);
    let warm = (h.r - h.b) * 0.5; let tint = h.g - (h.r + h.b) * 0.5;
    var wb = exp2(clamp(vec3f(-warm * F.eye.x, -tint * F.eye.y, warm * F.eye.x), vec3f(-1.0), vec3f(1.0)));
    let light = exp2(h); wb *= lum(light) / max(lum(light * wb), 1e-4);
    let kw = select(1.0 - exp(-F.expo.x * 1.6), 1.0, fresh);
    expoRW[1] = vec4f(mix(expoRW[1].rgb, wb, kw), 1.0);
  }
}
