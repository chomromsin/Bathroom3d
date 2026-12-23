// ─────────────────────────────────────────────────────────────────────────────
// primary.wgsl — what the eye sees. Follows mirrors and window reflections until
// it reaches a surface that scatters light, then stores it in the G-buffer.
// ─────────────────────────────────────────────────────────────────────────────
@group(1) @binding(0) var outA: texture_storage_2d<rgba32float, write>;
@group(1) @binding(1) var outB: texture_storage_2d<rgba32uint, write>;
@group(1) @binding(2) var outC: texture_storage_2d<rg32uint, write>;
@group(1) @binding(3) var outE: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var<storage, read> expo: array<vec4f>;
@group(1) @binding(5) var<storage, read_write> win: array<vec2u>;   // outdoor view: direction, tint

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2u(F.res.xy);
  if (any(gid.xy >= res)) { return; }
  let uv = (vec2f(gid.xy) + 0.5 + F.jit.xy) / F.res.xy;
  var rd = camRay(uv);
  var ro = F.camPos.xyz;
  let cone = F.misc.y;
  var thr = vec3f(1.0); var emis = vec3f(0.0);
  var tv = 0.0; var psr = 0u;
  var id = S_SKY; var part = 0u;
  var X = ro; var N = -rd;
  var m: Mat;
  var wd = 0u; var wt = vec3f(0.0);

  for (var b = 0; b < 5; b++) {
    let h = traceRay(ro, rd, ALL, 0.00022, cone * 0.30, 140);
    if (h.id == S_SKY) {
      // the first look outside is resolved at full detail by the window pass
      let soft = thr * glassT(rd);
      if (wd == 0u) { wd = octEnc(rd) | 1u; wt = soft; } else { emis += soft * envSoft(rd); }
      let tg = (GLASS_Z - ro.z) / min(rd.z, -1e-4);
      let gp = ro + rd * tg;
      let rf = thr * glassF(abs(rd.z));
      tv += max(tg, 0.0);
      // skip the interior reflection when daylight drowns it anyway
      if (b == 4 || tg <= 0.0 || lum(rf) * expo[0].x * 3.0 < lum(soft * envSoft(rd)) * 0.004) { id = S_SKY; tv += 40.0; break; }
      // drawn glass is never perfectly flat
      let w = vnoiseD(gp.xy * vec2f(5.2, 3.1) + 3.0).yz * 0.0055 + vnoiseD(gp.xy * vec2f(15.0, 6.0)).yz * 0.0016;
      let gn = normalize(vec3f(w, 1.0));
      rd = reflect(rd, gn);
      ro = gp + vec3f(0.0, 0.0, 0.0005);
      thr = rf; psr = 1u;
      continue;
    }
    X = ro + rd * h.t;
    tv += h.t;
    id = h.id; part = h.part;
    N = h.n;
    if (id < 32u) { N = objNormal(X, id, max(0.00035, cone * tv * 0.45)); if (dot(N, rd) > 0.0 && id != O_PLANT) { N = normalize(N - rd * (dot(N, rd) + 0.02)); } }
    let fw = cone * tv / max(dot(N, -rd), 0.12);
    m = surface(id, part, X, N, rd, fw);
    if (m.kind == 1u) {
      thr *= m.f0;
      ro = X + N * 0.0012; rd = reflect(rd, N); psr = 1u;
      if (b == 4) { m.kind = 0u; m.alb = vec3f(0.3); }
      continue;
    }
    emis += thr * m.emit;
    break;
  }

  win[gid.y * res.x + gid.x] = vec2u(wd, packA(wt, 1.0));
  if (id == S_SKY || m.kind == 1u) {
    textureStore(outA, gid.xy, vec4f(ro + rd * 20.0, tv));
    textureStore(outB, gid.xy, vec4u(octEnc(-rd), octEnc(-rd), 0u, packF(vec3f(0.0), S_SKY)));
    textureStore(outC, gid.xy, vec4u(octEnc(rd), 0u, 0u, 0u));
    textureStore(outE, gid.xy, vec4f(min(emis, vec3f(6e4)), 1.0));
    return;
  }
  // keep the shading normal on the visible side
  var ns = m.n;
  let nv = dot(ns, -rd);
  if (nv < 0.02) { ns = normalize(ns - rd * (0.02 - nv)); }
  if (m.kind == 0u) { surfelTouch(X, N, id, part); }
  textureStore(outA, gid.xy, vec4f(X, tv));
  textureStore(outB, gid.xy, vec4u(octEnc(N), octEnc(ns), packA(m.alb * thr, m.rough), packF(m.f0 * thr, id | (psr << 6u))));
  let extra = (pack4x8unorm(vec4f(m.trans, 0.0, 0.0, 0.0)) & 255u) | (m.kind << 8u) | (part << 16u);
  textureStore(outC, gid.xy, vec4u(octEnc(rd), extra, 0u, 0u));
  textureStore(outE, gid.xy, vec4f(min(emis, vec3f(6e4)), 1.0));
}
