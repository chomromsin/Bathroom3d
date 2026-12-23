// ─────────────────────────────────────────────────────────────────────────────
// temporal.wgsl — reuses light from previous frames. Mirrors are followed through
// their virtual image, glossy surfaces through the virtual position of what they
// reflect, and dragged objects through their own movement.
// ─────────────────────────────────────────────────────────────────────────────
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var gC: texture_2d<u32>;
@group(1) @binding(3) var pA: texture_2d<f32>;
@group(1) @binding(4) var pB: texture_2d<u32>;
@group(1) @binding(5) var dD: texture_2d<f32>;
@group(1) @binding(6) var dS: texture_2d<f32>;
@group(1) @binding(7) var iD: texture_2d<f32>;
@group(1) @binding(8) var iS: texture_2d<f32>;
@group(1) @binding(9) var hD: texture_2d<f32>;
@group(1) @binding(10) var hS: texture_2d<f32>;
@group(1) @binding(11) var hM: texture_2d<f32>;
@group(1) @binding(12) var oD: texture_storage_2d<rgba32float, write>;   // rgb, samples
@group(1) @binding(13) var oS: texture_storage_2d<rgba32float, write>;
@group(1) @binding(14) var oM: texture_storage_2d<rgba16float, write>;   // 2nd moments, hit distance

fn prevPoint(i: u32, p: vec3f) -> vec3f {
  if (i >= 32u) { return p; }
  let a = F.obj[2u * i]; let b = F.objPrev[2u * i];
  let r = F.obj[2u * i + 1u]; let q = F.objPrev[2u * i + 1u];
  if (all(a.xyz == b.xyz) && all(r.xy == q.xy)) { return p; }
  let d = p - a.xyz;
  let l = vec3f(r.x * d.x - r.y * d.z, d.y, r.y * d.x + r.x * d.z);
  return b.xyz + vec3f(q.x * l.x + q.y * l.z, l.y, -q.y * l.x + q.x * l.z);
}

struct Tap { d: vec4f, s: vec4f, m: vec4f, w: f32 }
fn valid(q: vec2i, key: u32, X: vec3f, n: vec3f, tol: f32) -> bool {
  if (any(q < vec2i(0)) || any(q >= vec2i(F.res.xy))) { return false; }
  let b = textureLoad(pB, q, 0);
  if (((b.w >> 24u) & 127u) != key) { return false; }
  return abs(dot(textureLoad(pA, q, 0).xyz - X, n)) < tol && dot(octDec(b.x), n) > 0.86;
}
fn fetch(pc: vec2f, key: u32, X: vec3f, n: vec3f, tol: f32) -> Tap {
  var t: Tap;
  let r = round(pc);
  if (all(abs(pc - r) < vec2f(0.004))) {
    let q = vec2i(r);
    if (valid(q, key, X, n, tol)) { t.d = textureLoad(hD, q, 0); t.s = textureLoad(hS, q, 0); t.m = textureLoad(hM, q, 0); t.w = 1.0; return t; }
  } else {
    let b = vec2i(floor(pc)); let f = pc - floor(pc);
    for (var i = F.zero.x; i < 4; i++) {
      let o = vec2i(i & 1, i >> 1u); let q = b + o;
      let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
      if (w < 0.002 || !valid(q, key, X, n, tol)) { continue; }
      t.d += textureLoad(hD, q, 0) * w; t.s += textureLoad(hS, q, 0) * w; t.m += textureLoad(hM, q, 0) * w; t.w += w;
    }
    if (t.w > 0.02) { t.d /= t.w; t.s /= t.w; t.m /= t.w; return t; }
  }
  // edges: look for the same surface next door (a resting picture is better
  // off with honest noise, which the anti-aliasing pass averages away)
  if (F.sel.x > 0.5) { t.w = 0.0; t.d = vec4f(0.0); t.s = vec4f(0.0); t.m = vec4f(0.0); return t; }
  t.w = 0.0; t.d = vec4f(0.0); t.s = vec4f(0.0); t.m = vec4f(0.0);
  for (var i = F.zero.x; i < 9; i++) {
    let q = vec2i(r) + vec2i(i % 3 - 1, i / 3 - 1);
    if (!valid(q, key, X, n, tol)) { continue; }
    t.d += textureLoad(hD, q, 0); t.s += textureLoad(hS, q, 0); t.m += textureLoad(hM, q, 0); t.w += 1.0;
  }
  if (t.w > 0.0) { t.d /= t.w; t.s /= t.w; t.m /= t.w; t.w = 0.5; }
  return t;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2i(F.res.xy); let px = vec2i(gid.xy);
  if (any(px >= res)) { return; }
  let a = textureLoad(gA, px, 0); let b = textureLoad(gB, px, 0);
  let g = decodeG(a, b, textureLoad(gC, px, 0).xy);
  if (g.id == S_SKY || g.kind == 2u) {
    textureStore(oD, px, vec4f(0.0)); textureStore(oS, px, vec4f(0.0)); textureStore(oM, px, vec4f(0.0)); return;
  }
  let is = textureLoad(iS, px, 0);
  let D = textureLoad(dD, px, 0).rgb + textureLoad(iD, px, 0).rgb;
  let S = textureLoad(dS, px, 0).rgb + is.rgb;

  let psr = ((b.w >> 30u) & 1u) == 1u;
  let key = (b.w >> 24u) & 127u;
  let uv = (vec2f(px) + 0.5 + F.jit.xy) / F.res.xy;
  let rd = camRay(uv);
  let Xv = F.camPos.xyz + rd * g.tv;
  let Xw = prevPoint(g.id, g.x);
  let moved = any(Xw != g.x);
  let Xp = select(Xw, Xv, psr);
  let tol = 0.003 + g.tv * F.misc.y * 2.5 / max(dot(g.ng, g.v), 0.15);

  var hd = vec4f(0.0); var hs = vec4f(0.0); var hm = vec4f(0.0);
  let still = F.misc.x < 0.5 && !moved;
  var src = vec2f(px);
  if (still) {
    let t = fetch(vec2f(px), key, Xw, g.ng, tol);
    hd = t.d; hs = t.s; hm = t.m;
  } else {
    let pv = camProj(Xp - F.prevPos.xyz, F.prevRight, F.prevUp, F.prevFwd);
    if (pv.x > -5.0) {
      src = vec2f(px) + (pv - uv) * F.res.xy;
      let t = fetch(src, key, Xw, g.ng, tol);
      hd = t.d; hm = t.m; hs = t.s;
      if (t.w <= 0.0) { hd.w = 0.0; hs.w = 0.0; }
      // sharp reflections move with what they show, not with the surface
      if (g.rough < 0.35 && hasSpec(g) && !moved) {
        let ht = min(select(is.a, hm.z, hm.z > 0.0 && hd.w > 4.0), 40.0);
        let dom = (1.0 - g.rough) * (sqrt(1.0 - g.rough) + g.rough);
        let ps = camProj(F.camPos.xyz + rd * (g.tv + ht * dom) - F.prevPos.xyz, F.prevRight, F.prevUp, F.prevFwd);
        if (ps.x > -5.0) {
          let q = vec2f(px) + (ps - uv) * F.res.xy;
          // the reflection may have slid across a joint: only the id has to match
          let ts = fetch(q, key, Xw, g.ng, tol + 0.004);
          if (ts.w > 0.0) { hs = ts.s; hm.y = ts.m.y; }
        }
      }
      hs.w = min(hs.w, mix(12.0, 48.0, smoothstep(0.05, 0.6, g.rough)));
    }
  }

  // While the scene is changing, compare the long history with a short one. Only
  // pixels whose light really changed forget; the rest of the room stays clean.
  if (F.sel.y > 0.5 && hd.w > 5.0) {
    var m1 = 0.0; var m2 = 0.0; var w = 0.0; let c = vec2i(round(src));
    for (var i = F.zero.x; i < 9; i++) {
      let q = clamp(c + vec2i(i % 3 - 1, i / 3 - 1) * 2, vec2i(0), res - 1);
      if (((textureLoad(pB, q, 0).w >> 24u) & 127u) != key) { continue; }
      let f = textureLoad(hM, q, 0).w; m1 += f; m2 += f * f; w += 1.0;
    }
    if (w > 2.0) {
      m1 /= w; let sd = sqrt(max(m2 / w - m1 * m1, 0.0));
      let l = max(lum(hd.rgb), 1e-6); let e = 1.7 * sd + 0.05 * m1 + 1e-5;
      let k = clamp(l, m1 - e, m1 + e) / l;
      hd = vec4f(hd.rgb * k, mix(hd.w, 5.0, clamp(abs(k - 1.0) * 6.0, 0.0, 1.0))); hm.x *= k * k;
    }
  }
  let nd = min(hd.w, F.opt.z); let ns = min(hs.w, F.opt.w);
  let ld = lum(D); let ls = lum(S);
  let fast = mix(hm.w, ld, 1.0 / (min(nd, 5.0) + 1.0));
  let kd = 1.0 / (nd + 1.0); let ks = 1.0 / (ns + 1.0);
  textureStore(oD, px, vec4f(mix(hd.rgb, D, kd), nd + 1.0));
  textureStore(oS, px, vec4f(mix(hs.rgb, S, ks), ns + 1.0));
  let ht = mix(select(is.a, hm.z, nd > 0.0), min(is.a, 60.0), max(ks, 0.06));
  textureStore(oM, px, vec4f(min(mix(hm.x, ld * ld, kd), 6e4), min(mix(hm.y, ls * ls, ks), 6e4), min(ht, 60.0), min(fast, 6e4)));
}
