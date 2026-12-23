// ─────────────────────────────────────────────────────────────────────────────
// taau.wgsl — temporal anti-aliasing and upscaling to the canvas resolution.
// A resting camera keeps accumulating jittered frames into a clean still.
// ─────────────────────────────────────────────────────────────────────────────
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var cIn: texture_2d<f32>;
@group(1) @binding(1) var gA: texture_2d<f32>;
@group(1) @binding(2) var gB: texture_2d<u32>;
@group(1) @binding(3) var hist: texture_2d<f32>;
@group(1) @binding(4) var outH: texture_storage_2d<HIST_FORMAT, write>;
@group(1) @binding(5) var<storage, read> expo: array<vec4f>;
@group(1) @binding(6) var pA: texture_2d<f32>;

fn ycc(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(0.25, 0.5, 0.25)), dot(c, vec3f(0.5, 0.0, -0.5)), dot(c, vec3f(-0.25, 0.5, -0.25))); }
fn rgb(c: vec3f) -> vec3f { let t = c.x - c.z; return vec3f(t + c.y, c.x + c.z, t - c.y); }
fn prevPoint(i: u32, p: vec3f) -> vec3f {
  if (i >= 32u) { return p; }
  let a = F.obj[2u * i]; let b = F.objPrev[2u * i];
  let r = F.obj[2u * i + 1u]; let q = F.objPrev[2u * i + 1u];
  if (all(a.xyz == b.xyz) && all(r.xy == q.xy)) { return p; }
  let d = p - a.xyz;
  let l = vec3f(r.x * d.x - r.y * d.z, d.y, r.y * d.x + r.x * d.z);
  return b.xyz + vec3f(q.x * l.x + q.y * l.z, l.y, -q.y * l.x + q.x * l.z);
}
fn histLoad(p: vec2i) -> vec4f { return textureLoad(hist, clamp(p, vec2i(0), vec2i(F.res.zw) - 1), 0); }
fn histCubic(x: vec2f) -> vec4f {           // x in pixel index units
  let i = floor(x); let f = x - i;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f);
  var wx = array<f32, 4>(w0.x, w1.x, w2.x, w3.x); var wy = array<f32, 4>(w0.y, w1.y, w2.y, w3.y);
  var s = vec4f(0.0);
  for (var b = F.zero.x; b < 4; b++) { for (var a = 0; a < 4; a++) { s += histLoad(vec2i(i) + vec2i(a - 1, b - 1)) * wx[a] * wy[b]; } }
  return max(s, vec4f(0.0));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let out = vec2i(F.res.zw); let px = vec2i(gid.xy);
  if (any(px >= out)) { return; }
  let res = F.res.xy;
  let uv = (vec2f(px) + 0.5) / F.res.zw;
  let pin = uv * res - 0.5 - F.jit.xy;
  let b0 = vec2i(round(pin));
  let ex = max(expo[0].y, 1e-6);
  let ratio = res.x / F.res.z;
  let K = 2.3 / max(ratio * ratio, 0.16);
  var sum = vec3f(0.0); var ws = 0.0; var wk = 0.0;
  var m1 = vec3f(0.0); var m2 = vec3f(0.0); var near = 1e9; var nq = b0; var nw = 0.0;
  for (var j = F.zero.x - 1; j <= 1; j++) { for (var i = F.zero.x - 1; i <= 1; i++) {
    let q = clamp(b0 + vec2i(i, j), vec2i(0), vec2i(res) - 1);
    let c = textureLoad(cIn, q, 0).rgb * ex;
    let t = c / (1.0 + max3(c));                       // compress highlights while averaging
    let d = vec2f(b0 + vec2i(i, j)) - pin; let r2 = dot(d, d);
    let w = exp(-r2 * K);
    sum += t * w; ws += w; wk = max(wk, w);
    let y = ycc(t); let u = exp(-r2 * 0.8); m1 += y * u; m2 += y * y * u; nw += u;
    let z = textureLoad(gA, q, 0).w;
    if (z < near) { near = z; nq = q; }
  } }
  let cur = sum / max(ws, 1e-5);
  let conf = clamp(ws, 0.02, 1.0);
  m1 /= nw; let sd = sqrt(max(m2 / nw - m1 * m1, vec3f(0.0)));

  // where was this pixel?
  let rd = camRay(uv);
  let Xv = F.camPos.xyz + rd * near;
  let bw = textureLoad(gB, nq, 0).w;
  let psr = ((bw >> 30u) & 1u) == 1u;
  let Xp = select(prevPoint(idOf(bw), Xv), Xv, psr);
  var h = vec4f(0.0); var ok = false; var fresh = false;
  if (F.misc.x < 0.5 && all(Xp == Xv)) { h = histLoad(px); ok = true; }
  else {
    let pv = camProj(Xp - F.prevPos.xyz, F.prevRight, F.prevUp, F.prevFwd);
    if (all(pv > vec2f(0.0)) && all(pv < vec2f(1.0))) { h = histCubic(pv * F.res.zw - 0.5); ok = true;
      // was something else in front of it a moment ago?
      let b = vec2i(floor(pv * res - 0.5)); let e = length(Xp - F.prevPos.xyz); fresh = true;
      for (var i = F.zero.x; i < 4; i++) {
        let z = textureLoad(pA, clamp(b + vec2i(i & 1, i >> 1u), vec2i(0), vec2i(res) - 1), 0).w;
        if (abs(z - e) < 0.02 + e * 0.035) { fresh = false; }
      }
    }
  }
  if (!ok || fresh || h.a < 0.01 || F.misc.z > 0.5) { textureStore(outH, px, vec4f(cur / (1.0 - min(max3(cur), 0.9995)) / ex, conf)); return; }
  let hc = h.rgb * ex; var ht = hc / (1.0 + max3(hc));
  var n = min(h.a, F.taa.x);
  if (F.taa.y > 0.0) {
    // reject history that no longer fits the neighbourhood
    let y = ycc(ht); let e = sd * F.taa.y + 0.002;
    let k = clamp(y, m1 - e, m1 + e);
    let off = length(k - y) / (length(e) + 0.01);
    ht = max(rgb(k), vec3f(0.0)); n = mix(n, min(n, 3.0), clamp(off * 0.5, 0.0, 1.0));
  }
  let r = (ht * n + cur * conf) / (n + conf);
  textureStore(outH, px, vec4f(r / (1.0 - min(max3(r), 0.9995)) / ex, n + conf));
}
