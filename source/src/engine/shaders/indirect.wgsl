// ─────────────────────────────────────────────────────────────────────────────
// indirect.wgsl — one diffuse and one glossy bounce per pixel per frame.
// Longer paths come from the surfel cache, which feeds itself every frame.
// ─────────────────────────────────────────────────────────────────────────────
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var gC: texture_2d<u32>;
@group(1) @binding(3) var outD: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var outS: texture_storage_2d<rgba16float, write>;

const PORTAL_A = (WX1 - WX0) * (WY1 - WY0);
struct Li { l: vec3f, t: f32 }

// Radiance arriving along a scattered ray. pb: pdf that produced the ray
fn incoming(x: vec3f, n: vec3f, ro0: vec3f, rd0: vec3f, pb: f32, wrap: f32) -> Li {
  var ro = ro0; var rd = rd0; var thr = vec3f(1.0); var t = 0.0;
  for (var b = 0; b < 3; b++) {
    let h = traceRay(ro, rd, ALL, 0.0007, 0.0012, 72);
    t += h.t;
    if (h.id == S_SKY) {
      var w = 1.0;
      if (b == 0 && sky.avg.w > 0.5) {
        let tg = (GLASS_Z - x.z) / min(rd.z, -1e-4);
        w = pb / (pb + tg * tg / (PORTAL_A * max(-rd.z, 1e-4)));
      }
      return Li(thr * envSoft(rd) * glassT(rd) * w, t + 30.0);
    }
    let p = ro + rd * h.t;
    if (h.id < 32u) {
      let k = lampOf(h.id);
      if (k >= 0 && F.lampCol[max(k, 0)].w > 0.5 && h.part == select(1u, 2u, h.id == O_CANDLE)) {
        var w = 1.0;
        if (b == 0) { w = pb / (pb + lampPick(x, n, wrap, k) / lampSolid(k, x)); }
        return Li(thr * F.lampCol[k].rgb * w, t);
      }
      let n2 = objNormal(p, h.id, 0.0012);
      if (h.id == O_MIRROR && h.part == 0u && b < 2) {
        thr *= vec3f(0.92, 0.93, 0.925); ro = p + n2 * 0.0015; rd = reflect(rd, n2); continue;
      }
      let nf = select(n2, -n2, dot(n2, rd) > 0.0);
      let e = surfelGather(p, nf, h.id, h.part, rnd2());
      return Li(thr * coarseAlbedo(h.id, h.part, p) * e.e * INV_PI, t);
    }
    let e = surfelGather(p, h.n, h.id, 0u, rnd2());
    return Li(thr * coarseAlbedo(h.id, 0u, p) * e.e * INV_PI, t);
  }
  return Li(vec3f(0.0), t);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid.xy >= vec2u(F.res.xy))) { return; }
  let g = decodeG(textureLoad(gA, gid.xy, 0), textureLoad(gB, gid.xy, 0), textureLoad(gC, gid.xy, 0).xy);
  if (g.id == S_SKY || g.kind == 2u) {
    textureStore(outD, gid.xy, vec4f(0.0)); textureStore(outS, gid.xy, vec4f(0.0, 0.0, 0.0, 1e3)); return;
  }
  rngInit(gid.xy, F.tick.x, 29u);
  let sp = hasSpec(g);
  let metal = lum(g.alb) < 0.004 && sp;
  var D = vec3f(0.0); var S = vec3f(0.0); var ht = 1e3;

  // two lobes, one tracing loop (keeps the shader small and rays coherent)
  for (var lobe = F.zero.x; lobe < 2; lobe++) {
    let u = rnd2(); let ub = rnd1();
    var L: vec3f; var pb: f32; var w = vec3f(1.0); var org = g.x + g.ng * 0.0014;
    if (lobe == 0) {
      if (metal) { continue; }
      if (g.trans > 0.0 && ub < g.trans) {
        L = cosineDir(-g.ng, u); pb = dot(L, -g.ng) * INV_PI * g.trans; org = g.x - g.ng * 0.0050;
      } else {
        L = cosineDir(g.ns, u); pb = dot(L, g.ns) * INV_PI * (1.0 - g.trans);
        if (dot(L, g.ng) <= 0.0) { L = reflect(L, g.ng); }
      }
    } else {
      if (!sp) { continue; }
      L = sampleGGX(g.ns, g.v, g.rough, u);
      if (dot(L, g.ng) <= 1e-3) { L = normalize(L - g.ng * (dot(L, g.ng) - 0.012)); }
      let f0 = max(g.f0, vec3f(1e-3));
      let s = ggx(g.ns, g.v, L, f0, g.rough);
      if (s.pdf <= 0.0) { continue; }
      pb = s.pdf;
      w = s.f / (s.pdf * specAlbedo(f0, g.rough, max(dot(g.ns, g.v), 0.02)));
    }
    let r = incoming(g.x, g.ns, org, L, pb, g.trans);
    if (lobe == 0) { D = r.l; } else { S = r.l * w; ht = r.t; }
  }
  let cap = F.misc.w;
  S *= min(1.0, cap / max(lum(S), 1e-6));
  D *= min(1.0, cap / max(lum(D), 1e-6));
  textureStore(outD, gid.xy, vec4f(D, 1.0));
  textureStore(outS, gid.xy, vec4f(S, ht));
}
