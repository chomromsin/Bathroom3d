// ─────────────────────────────────────────────────────────────────────────────
// surfels.wgsl — keeps the irradiance cache alive: a few rays per surfel and
// frame, each one ending in the cache again, so light bounces indefinitely.
// ─────────────────────────────────────────────────────────────────────────────
const PORTAL_A = (WX1 - WX0) * (WY1 - WY0);

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  // a light build refreshes every STRIDE-th entry per frame
  let i = gid.x * STRIDE + F.tick.x % STRIDE;
  if (i >= min(atomicLoad(&counts[0]), SURFEL_MAX)) { return; }
  let s = pool[i];
  let id = s.info.y & 255u;
  let n = octDec(s.info.x); let home = s.pos.xyz;
  let rays = i32(F.opt.x);
  var D = vec3f(0.0); var B = vec3f(0.0);
  rngInit(vec2u(i & 1023u, i >> 10u), F.tick.x, 53u);
  let tb = onb(n);
  for (var r = F.zero.x; r < rays; r++) {
    var x = home;
    if (id >= 32u) {
      // spread the samples over the whole patch, staying inside the room
      let j = (rnd2() - 0.5) * 0.045;
      x += tb[0] * j.x + tb[1] * j.y;
      if (x.z >= 0.0 && home.z >= 0.0) { x = clamp(x, vec3f(0.002), vec3f(RW, RH, RD) - 0.002); } else { x = home; }
    }
    x += n * 0.0025;
    // sun
    let us = rnd2();
    if (sky.sunE.w > 0.5) {
      let L = coneDir(F.sunDir.xyz, F.sunDir.w, us);
      let c = dot(n, L);
      if (c > 0.0) { if (seesSky(x, L)) { D += sky.sunE.rgb * glassT(L) * c; } }
    }
    // sky
    let up = rnd2();
    if (sky.avg.w > 0.5 && x.z > GLASS_Z + 0.004) {
      let d = vec3f(mix(WX0, WX1, up.x), mix(WY0, WY1, up.y), GLASS_Z) - x;
      let d2 = max(dot(d, d), 1e-6); let L = d / sqrt(d2); let c = dot(n, L);
      if (c > 0.0) {
        let pl = d2 / (PORTAL_A * max(-L.z, 1e-4));
        if (seesSky(x, L)) { D += envSoft(L) * glassT(L) * c / (pl + c * INV_PI); }
      }
    }
    // one lamp
    let ul = rnd2();
    let pk = pickLamp(x, n, 0.0, rnd1());
    if (pk.i >= 0) {
      let P = F.lampPos[pk.i]; let to = P.xyz - x; let dist = length(to);
      if (dist > P.w * 1.01) {
        let cm = lampCosMax(pk.i, x); let L = coneDir(to / dist, cm, ul); let c = dot(n, L);
        if (c > 0.0) {
          let b = dot(to, L); let tl = b - sqrt(max(P.w * P.w - (dist * dist - b * b), 0.0)) - (0.004 + 0.0015 * dist);
          if (!occluded(x, L, tl, ALL)) { D += F.lampCol[pk.i].rgb * c * TAU * max(1.0 - cm, 1e-7) / pk.p; }
        }
      }
    }
    // bounce
    var rd = cosineDir(n, rnd2()); var ro = x; var thr = vec3f(1.0);
    for (var b = 0; b < 2; b++) {
      let h = traceRay(ro, rd, ALL, 0.001, 0.002, 60);
      if (h.id == S_SKY) {
        if (b == 0) {
          let c = dot(n, rd); let tg = (GLASS_Z - x.z) / min(rd.z, -1e-4);
          let pl = tg * tg / (PORTAL_A * max(-rd.z, 1e-4));
          let pb = c * INV_PI;
          D += envSoft(rd) * glassT(rd) * PI * select(1.0, pb / (pb + pl), sky.avg.w > 0.5);
        } else { B += thr * envSoft(rd) * glassT(rd) * PI; }
        break;
      }
      let p = ro + rd * h.t;
      var n2 = h.n;
      if (h.id < 32u) {
        let k = lampOf(h.id);
        if (k >= 0 && F.lampCol[max(k, 0)].w > 0.5 && h.part == select(1u, 2u, h.id == O_CANDLE)) {
          if (b == 1) { B += thr * F.lampCol[k].rgb * PI; }
          break;                                         // b == 0 is covered by lamp sampling
        }
        n2 = objNormal(p, h.id, 0.0015);
        if (h.id == O_MIRROR && h.part == 0u && b == 0) { thr *= 0.92; ro = p + n2 * 0.002; rd = reflect(rd, n2); continue; }
        n2 = select(n2, -n2, dot(n2, rd) > 0.0);
      }
      let e = surfelGather(p, n2, h.id, h.part, rnd2());
      B += thr * coarseAlbedo(h.id, h.part, p) * e.e;
      break;
    }
  }
  let inv = 1.0 / f32(rays);
  let cap = F.misc.w * 6.0;
  D *= inv; B *= inv;
  D *= min(1.0, cap / max(lum(D), 1e-6)); B *= min(1.0, cap / max(lum(B), 1e-6));
  let c = min(s.pos.w, F.opt.y);
  let k = 1.0 / (c + 1.0);
  pool[i].direct = vec4f(mix(s.direct.xyz, D, k), 0.0);
  pool[i].bounce = vec4f(mix(s.bounce.xyz, B, k), 0.0);
  pool[i].pos = vec4f(home, c + 1.0);
}
