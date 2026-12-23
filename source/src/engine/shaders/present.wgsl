// present.wgsl — applies exposure and white balance, and a restrained sharpening
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var hist: texture_2d<f32>;
@group(1) @binding(1) var<storage, read> expo: array<vec4f>;
@group(1) @binding(2) var outP: texture_storage_2d<rgba16float, write>;
fn at(p: vec2i) -> vec3f { let c = textureLoad(hist, clamp(p, vec2i(0), vec2i(F.res.zw) - 1), 0).rgb * expo[1].rgb * expo[0].y; return c / (1.0 + max3(c)); }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let px = vec2i(gid.xy);
  if (any(px >= vec2i(F.res.zw))) { return; }
  let c = at(px);
  let a = at(px + vec2i(1, 0)); let b = at(px - vec2i(1, 0)); let d = at(px + vec2i(0, 1)); let e = at(px - vec2i(0, 1));
  let lo = min(c, min(min(a, b), min(d, e))); let hi = max(c, max(max(a, b), max(d, e)));
  // back off where contrast is already high (RCAS idea)
  let amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3f(1e-4)), vec3f(0.0), vec3f(1.0)));
  let w = -amp * F.taa.z * 0.18;
  let r = clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), vec3f(0.0), vec3f(0.9995));
  // by moonlight the eye loses colour and sees a blue-grey world
  let v = r / (1.0 - max3(r));
  let rods = 0.80 * (1.0 - smoothstep(-5.05, -4.10, log2(max(expo[0].x, 1e-9)) * 0.30103));
  textureStore(outP, px, vec4f(mix(v, dot(v, vec3f(0.06, 0.56, 0.38)) * vec3f(0.62, 0.80, 1.22), rods), 1.0));
}
