// surfel_sweep.wgsl — after an object moved: keep only the surfels that still
// lie on a surface and pack them into a fresh pool.
@group(1) @binding(0) var<storage, read_write> old: array<Surfel>;
@group(1) @binding(1) var<storage, read_write> oldCount: array<u32>;

@compute @workgroup_size(256)
fn clear(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x + gid.y * 65536u;
  if (i < TABLE_SIZE) { atomicStore(&table[i], 0u); }
  if (i == 0u) { atomicStore(&counts[0], 0u); }
}

@compute @workgroup_size(64)
fn sweep(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= min(oldCount[0], SURFEL_MAX)) { return; }
  var s = old[i];
  let id = s.idpart & 255u;
  let c = clamp(vec3i(floor((s.pos + s.nrm * 0.004 - GMIN) * GINV)), vec3i(0), GDIM - 1);
  let m = grid[u32(c.x + GDIM.x * (c.y + GDIM.y * c.z))].x;
  var alive = true;
  if (id < 32u) {
    alive = (m & (1u << id)) != 0u;
    if (alive) { let r = mapMask(s.pos, m); alive = abs(r.x) < 0.006 && u32(max(r.y, 0.0)) == id; }
  } else if (m != 0u) {
    alive = mapMask(s.pos + s.nrm * 0.004, m).x > 0.0;
  }
  if (!alive) { return; }
  let r = atomicCompareExchangeWeak(&table[s.key], 0u, 0xFFFFFFFFu);
  if (!r.exchanged) { return; }
  let k = atomicAdd(&counts[0], 1u);
  s.count = min(s.count, F.opt.y);
  pool[k] = s;
  atomicStore(&table[s.key], k + 1u);
}
