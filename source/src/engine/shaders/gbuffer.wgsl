// gbuffer.wgsl — packing of the first diffuse/glossy surface seen by a pixel
struct G {
  x: vec3f, tv: f32,
  ng: vec3f, ns: vec3f, v: vec3f,
  alb: vec3f, rough: f32,
  f0: vec3f, id: u32,
  trans: f32, kind: u32,
}
fn packA(c: vec3f, w: f32) -> u32 { return pack4x8unorm(vec4f(sqrt(clamp(c, vec3f(0.0), vec3f(1.0))), w)); }
fn unpackA(u: u32) -> vec4f { let v = unpack4x8unorm(u); return vec4f(v.rgb * v.rgb, v.a); }
fn packF(c: vec3f, id: u32) -> u32 { return (pack4x8unorm(vec4f(sqrt(clamp(c, vec3f(0.0), vec3f(1.0))), 0.0)) & 0x00FFFFFFu) | (id << 24u); }
fn idOf(w: u32) -> u32 { return (w >> 24u) & 63u; }

fn decodeG(a: vec4f, b: vec4u, c: vec2u) -> G {
  var g: G;
  g.x = a.xyz; g.tv = a.w;
  g.ng = octDec(b.x); g.ns = octDec(b.y);
  let k = unpackA(b.z); g.alb = k.rgb; g.rough = k.a;
  let f = unpackA(b.w & 0x00FFFFFFu); g.f0 = f.rgb; g.id = idOf(b.w);
  g.v = -octDec(c.x);
  let m = unpack4x8unorm(c.y); g.trans = m.x; g.kind = (c.y >> 8u) & 255u;
  return g;
}
fn hasSpec(g: G) -> bool { return max3(g.f0) > 0.008 && g.rough < 0.78; }
