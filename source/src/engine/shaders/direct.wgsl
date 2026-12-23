// ─────────────────────────────────────────────────────────────────────────────
// direct.wgsl — sun, sky through the window, and one lamp per pixel per frame.
// Output is demodulated: diffuse without albedo, specular without its albedo.
// ─────────────────────────────────────────────────────────────────────────────
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var gC: texture_2d<u32>;
@group(1) @binding(3) var outD: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var outS: texture_storage_2d<rgba16float, write>;

const PORTAL_A = (WX1 - WX0) * (WY1 - WY0);

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid.xy >= vec2u(F.res.xy))) { return; }
  let g = decodeG(textureLoad(gA, gid.xy, 0), textureLoad(gB, gid.xy, 0), textureLoad(gC, gid.xy, 0).xy);
  var D = vec3f(0.0); var S = vec3f(0.0);
  if (g.id == S_SKY || g.kind == 2u) {
    textureStore(outD, gid.xy, vec4f(0.0)); textureStore(outS, gid.xy, vec4f(0.0)); return;
  }
  rngInit(gid.xy, F.tick.x, 11u);
  let sp = hasSpec(g);
  let sa = specAlbedo(max(g.f0, vec3f(1e-3)), g.rough, max(dot(g.ns, g.v), 0.02));
  let f0 = max(g.f0, vec3f(1e-3));

  // ── sun ──
  let us = rnd2();
  if (sky.sunE.w > 0.5) {
    let L = coneDir(F.sunDir.xyz, F.sunDir.w, us);
    let c = dot(g.ns, L); let cg = dot(g.ng, L);
    if ((c > 0.0 && cg > 0.0) || (g.trans > 0.0 && cg < 0.0)) {
      if (seesSky(g.x + g.ng * (sign(cg) * select(0.0014, 0.0050, cg < 0.0)), L)) {
        let E = sky.sunE.rgb * glassT(L);
        D += E * (abs(c) * INV_PI * select(1.0 - g.trans, g.trans, cg < 0.0));
        if (sp && cg > 0.0) { S += E * ggx(g.ns, g.v, L, f0, max(g.rough, 0.075)).f / sa; }
      }
    }
  }
  // ── sky portal ──
  let up = rnd2();
  if (sky.avg.w > 0.5 && g.x.z > GLASS_Z + 0.004) {
    let d = vec3f(mix(WX0, WX1, up.x), mix(WY0, WY1, up.y), GLASS_Z) - g.x;
    let d2 = max(dot(d, d), 1e-6); let L = d / sqrt(d2);
    let c = dot(g.ns, L); let cg = dot(g.ng, L);
    if ((c > 0.0 && cg > 0.0) || (g.trans > 0.0 && cg < 0.0)) {
      let pl = d2 / (PORTAL_A * max(-L.z, 1e-4));
      if (seesSky(g.x + g.ng * (sign(cg) * select(0.0014, 0.0050, cg < 0.0)), L)) {
        let Le = envSoft(L) * glassT(L);
        let k = select(1.0 - g.trans, g.trans, cg < 0.0);
        let pb = abs(c) * INV_PI * k;
        D += Le * (abs(c) * INV_PI * k / (pl + pb));
        if (sp && cg > 0.0) { let s = ggx(g.ns, g.v, L, f0, g.rough); S += Le * s.f / (sa * (pl + s.pdf)); }
      }
    }
  }
  // ── lamps ──
  let ul = rnd2(); let u1 = rnd1();
  let pk = pickLamp(g.x, g.ns, g.trans, u1);
  if (pk.i >= 0) {
    let P = F.lampPos[pk.i];
    let to = P.xyz - g.x; let dist = length(to);
    if (dist > P.w * 1.002) {
      let cm = lampCosMax(pk.i, g.x);
      let L = coneDir(to / dist, cm, ul);
      let c = dot(g.ns, L); let cg = dot(g.ng, L);
      if ((c > 0.0 && cg > 0.0) || (g.trans > 0.0 && cg < 0.0)) {
        let pl = pk.p / (TAU * max(1.0 - cm, 1e-7));
        // distance to the globe along L
        let b = dot(to, L); let q = max(P.w * P.w - (dist * dist - b * b), 0.0);
        let tl = b - sqrt(q) - (0.004 + 0.0015 * dist);
        if (!occluded(g.x + g.ng * (sign(cg) * select(0.0014, 0.0050, cg < 0.0)), L, tl, ALL)) {
          let Le = F.lampCol[pk.i].rgb;
          let k = select(1.0 - g.trans, g.trans, cg < 0.0);
          let pb = abs(c) * INV_PI * k;
          D += Le * (abs(c) * INV_PI * k / (pl + pb));
          if (sp && cg > 0.0) { let s = ggx(g.ns, g.v, L, f0, g.rough); S += Le * s.f / (sa * (pl + s.pdf)); }
        }
      }
    }
  }
  let cap = F.misc.w;
  S *= min(1.0, cap / max(lum(S), 1e-6));
  textureStore(outD, gid.xy, vec4f(D, 1.0));
  textureStore(outS, gid.xy, vec4f(S, 1.0));
}
