// composite.wgsl — puts light and material back together, adds the selection outline
@group(0) @binding(0) var<uniform> F: Frame;
@group(1) @binding(0) var gA: texture_2d<f32>;
@group(1) @binding(1) var gB: texture_2d<u32>;
@group(1) @binding(2) var gC: texture_2d<u32>;
@group(1) @binding(3) var gE: texture_2d<f32>;
@group(1) @binding(4) var gW: texture_2d<f32>;
@group(1) @binding(5) var fD: texture_2d<f32>;
@group(1) @binding(6) var fS: texture_2d<f32>;
@group(1) @binding(7) var hD: texture_2d<f32>;
@group(1) @binding(8) var outC: texture_storage_2d<rgba16float, write>;
@group(1) @binding(9) var<storage, read> expo: array<vec4f>;

fn inMask(q: vec2i, m: u32) -> bool {
  let w = textureLoad(gB, clamp(q, vec2i(0), vec2i(F.res.xy) - 1), 0).w;
  let id = idOf(w);
  return id < 32u && ((w >> 30u) & 1u) == 0u && ((m >> (id & 31u)) & 1u) == 1u;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2i(F.res.xy); let px = vec2i(gid.xy);
  if (any(px >= res)) { return; }
  let g = decodeG(textureLoad(gA, px, 0), textureLoad(gB, px, 0), textureLoad(gC, px, 0).xy);
  var c = textureLoad(gE, px, 0).rgb + textureLoad(gW, px, 0).rgb;
  let D = textureLoad(fD, px, 0).rgb; let S = textureLoad(fS, px, 0).rgb;
  if (g.id != S_SKY && g.kind != 2u) {
    c += g.alb * D;
    if (hasSpec(g)) { c += S * specAlbedo(max(g.f0, vec3f(1e-3)), g.rough, max(dot(g.ns, g.v), 0.02)); }
  }
  let mode = i32(F.sel.z);
  if (mode > 0) {
    let k = 0.18 / max(expo[0].y, 1e-6);
    if (mode == 1) { c = g.alb * k * 3.0; } else if (mode == 2) { c = (g.ns * 0.5 + 0.5) * k * 3.0; }
    else if (mode == 3) { c = D * 0.5; } else if (mode == 4) { c = S * 0.5; }
    else if (mode == 5) { c = vec3f(textureLoad(hD, px, 0).w / 64.0) * k * 3.0; }
    else if (mode == 6) { c = hash33(vec3f(f32(g.id) + 1.0, f32((textureLoad(gC, px, 0).y >> 16u) & 255u), 2.0)) * k * 3.0; }
    else if (mode == 7) { c = max(g.f0, vec3f(g.rough)) * k * 3.0; }
    else if (mode == 8) { c = g.alb; } else if (mode == 9) { c = g.f0; }     // plain values, for tools/bake-pano.mjs
  }
  // outline: selected object, or the one under the pointer
  let sel = F.tick.y; let hov = F.tick.z;
  if ((sel | hov) != 0u) {
    let m = select(hov, sel, sel != 0u);
    let me = inMask(px, m); var edge = 0.0;
    let R = max(1, i32(round(F.res.y / 900.0 * 1.6)));
    for (var i = F.zero.x; i < 12; i++) {
      let an = f32(i) * TAU / 12.0; let o = vec2i(round(vec2f(cos(an), sin(an)) * f32(R)));
      if (inMask(px + o, m) != me) { edge += 1.0; }
    }
    if (edge > 0.0 && !me) {
      let k = 1.0 / max(expo[0].y * expo[1].rgb, vec3f(1e-6));
      let col = select(vec3f(1.0, 0.50, 0.10), vec3f(1.0, 0.07, 0.04), F.sel.w > 0.5) * select(0.32, 0.75, sel != 0u);
      c = mix(c, col * k, min(edge / 4.0, 1.0) * select(0.6, 1.0, sel != 0u));
    }
  }
  textureStore(outC, px, vec4f(clamp(c, vec3f(0.0), vec3f(6e4)), 1.0));
}
