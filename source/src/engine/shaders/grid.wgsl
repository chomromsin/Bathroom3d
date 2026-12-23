// grid.wgsl — lists, per 5 cm cell, every object that could be touched from
// inside it, plus a safe distance to everything else. Rebuilt whenever an
// object moves, which is what makes dragging furniture around affordable.
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read_write> gridOut: array<vec2u>;
@group(0) @binding(2) var plantTex: texture_3d<f32>;
@group(0) @binding(3) var linSamp: sampler;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let c = vec3i(gid);
  if (any(c >= GDIM)) { return; }
  let p = GMIN + (vec3f(c) + 0.5) * GCELL;
  var mask = 0u; var other = 4.0;
  for (var i = 0u; i < 29u; i++) {
    if (((F.tick.w >> i) & 1u) == 0u) { continue; }   // hidden object
    // the paired evaluators need one bit at a time
    let d = mapMask(p, 1u << i).x;
    if (d < 0.0433 + 0.035) { mask |= 1u << i; } else { other = min(other, d); }
  }
  gridOut[gid.x + u32(GDIM.x) * (gid.y + u32(GDIM.y) * gid.z)] = vec2u(mask, bitcast<u32>(other));
}
