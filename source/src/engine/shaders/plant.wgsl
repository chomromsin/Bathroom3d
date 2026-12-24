// plant.wgsl — bakes stems and leaves into a distance volume once at start-up.
struct Leaf { o: vec4f, x: vec4f, n: vec4f }     // origin + length, axis + width, normal + bend
struct Stem { a: vec4f, b: vec4f }                // both ends with their radius
struct Slice { z0: u32, leaves: u32, stems: u32, pad: u32 }
@group(0) @binding(0) var<uniform> S: Slice;
@group(0) @binding(1) var<storage, read> leaves: array<Leaf>;
@group(0) @binding(2) var<storage, read> stems: array<Stem>;
@group(0) @binding(3) var outD: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var outL: texture_storage_3d<rgba8unorm, write>;

const PMIN = vec3f(-0.40, 0.14, -0.40);
const PSIZE = vec3f(0.80, 0.74, 0.80);

fn leafD(p: vec3f, l: Leaf) -> f32 {
  let q0 = p - l.o.xyz; let len = l.o.w; let wid = l.x.w;
  if (dot(q0, q0) > sq2(len + 0.10)) { return length(q0) - len; }
  let y = cross(l.n.xyz, l.x.xyz);
  var q = vec3f(dot(q0, l.x.xyz), dot(q0, y), dot(q0, l.n.xyz));
  let t = clamp(q.x / len, 0.0, 1.0);
  // heart-shaped blade: broad near the stalk, drawn-out tip
  let w = wid * pow(t + 0.0015, 0.42) * pow(max(1.0 - t, 0.0), 0.80) * 1.62;
  q.z -= -l.n.w * t * t * len + abs(q.y) * 0.30 - 0.12 * q.y * q.y / wid;
  let ex = max(max(-q.x, q.x - len), 0.0);
  let ey = (abs(q.y) - w) * 0.80;
  let ez = abs(q.z) * 0.88 - 0.0014;
  let o = vec3f(ex, max(ey, 0.0), max(ez, 0.0));
  return length(o) + min(max(ey, ez), 0.0);
}
fn sq2(x: f32) -> f32 { return x * x; }

@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let dim = textureDimensions(outD);
  let g = vec3u(gid.xy, gid.z + S.z0);
  if (any(g >= dim)) { return; }
  let p = PMIN + (vec3f(g) + 0.5) / vec3f(dim) * PSIZE;
  var d = 0.10; var id = 0.0;
  for (var i = 0u; i < S.leaves; i++) {
    let e = leafD(p, leaves[i]);
    if (e < d) { d = e; id = (f32(i) + 0.5) / f32(S.leaves) * 0.94; }
  }
  for (var i = 0u; i < S.stems; i++) {
    let s = stems[i];
    let pa = p - s.a.xyz; let ba = s.b.xyz - s.a.xyz;
    let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    let e = length(pa - ba * h) - mix(s.a.w, s.b.w, h);
    if (e < d) { d = e; id = 1.0; }
  }
  textureStore(outD, g, vec4f(d, 0.0, 0.0, 0.0));
  textureStore(outL, g, vec4f(id, 0.0, 0.0, 0.0));
}
