// ─────────────────────────────────────────────────────────────────────────────
// scene.wgsl — ray queries. The room shell is intersected analytically (exact
// corners, no grazing-angle artefacts); everything else is sphere traced
// through the cluster grid, evaluating only the objects listed in each cell.
// ─────────────────────────────────────────────────────────────────────────────

struct Shell { t: f32, id: u32, n: vec3f }
struct Hit { t: f32, id: u32, part: u32, n: vec3f }

fn inWindow(p: vec3f) -> bool { return p.x > WX0 && p.x < WX1 && p.y > WY0 && p.y < WY1; }

// First room surface along the ray. id = S_SKY when it leaves through the window
fn shell(ro: vec3f, rd: vec3f) -> Shell {
  let inv = safeInv(rd);
  let pos = rd > vec3f(0.0);
  var tr = 0.0;
  if (ro.z >= 0.0) {
    let e = (select(vec3f(0.0), vec3f(RW, RH, RD), pos) - ro) * inv;
    let t = min(e.x, min(e.y, e.z));
    if (t == e.x) { return Shell(t, select(S_MIRRORWALL, S_TOILETWALL, pos.x), vec3f(select(1.0, -1.0, pos.x), 0.0, 0.0)); }
    if (t == e.y) { return Shell(t, select(S_FLOOR, S_CEILING, pos.y), vec3f(0.0, select(1.0, -1.0, pos.y), 0.0)); }
    if (pos.z) { return Shell(t, S_DOORWALL, vec3f(0.0, 0.0, -1.0)); }
    if (!inWindow(ro + rd * t)) { return Shell(t, S_WINDOWWALL, vec3f(0.0, 0.0, 1.0)); }
  }
  // window reveal
  let e = (select(vec3f(WX0, WY0, WZ), vec3f(WX1, WY1, 0.0), pos) - ro) * inv;
  let t = min(e.x, min(e.y, e.z));
  if (t == e.x) { return Shell(t, S_REVEAL, vec3f(select(1.0, -1.0, pos.x), 0.0, 0.0)); }
  if (t == e.y) { return Shell(t, S_REVEAL, vec3f(0.0, select(1.0, -1.0, pos.y), 0.0)); }
  if (!pos.z) { return Shell(t, S_SKY, -rd); }
  // re-entering the room from the reveal
  let f = (select(vec3f(0.0), vec3f(RW, RH, RD), pos) - ro) * inv;
  let u = min(f.x, min(f.y, f.z));
  if (u == f.x) { return Shell(u, select(S_MIRRORWALL, S_TOILETWALL, pos.x), vec3f(select(1.0, -1.0, pos.x), 0.0, 0.0)); }
  if (u == f.y) { return Shell(u, select(S_FLOOR, S_CEILING, pos.y), vec3f(0.0, select(1.0, -1.0, pos.y), 0.0)); }
  return Shell(u, S_DOORWALL, vec3f(0.0, 0.0, -1.0));
}

// Sphere tracing. Returns (t, object, part), t < 0 when nothing is hit before tmax
fn march(ro: vec3f, rd: vec3f, tmax: f32, allow: u32, eps0: f32, cone: f32, steps: i32) -> vec3f {
  var t = 0.0;
  var last = vec3f(1.0, -1.0, 0.0);
  for (var i = 0; i < steps; i++) {
    let p = ro + rd * t;
    let c = vec3i(floor((p - GMIN) * GINV));
    if (any(c < vec3i(0)) || any(c >= GDIM)) { return vec3f(-1.0); }
    let cell = grid[u32(c.x + GDIM.x * (c.y + GDIM.y * c.z))];
    let ctr = GMIN + (vec3f(c) + 0.5) * GCELL;
    var st = bitcast<f32>(cell.y) - distance(p, ctr);   // bound for everything not listed here
    let m = cell.x & allow;
    if (m != 0u) {
      let r = mapMask(p, m);
      last = r;
      if (r.x < eps0 + cone * t) { return vec3f(t, r.y, r.z); }
      st = min(st, r.x);
    } else { last.x = 1.0; }
    t += max(st, 0.0005);
    if (t >= tmax) { return vec3f(-1.0); }
  }
  // out of steps while hugging a surface: count it as a hit
  if (last.x < 0.008) { return vec3f(t, last.y, last.z); }
  return vec3f(-1.0);
}

fn objNormal(p: vec3f, id: u32, h: f32) -> vec3f {
  var n = vec3f(0.0);
  let m = 1u << id;
  for (var i = F.zero.x; i < 4; i++) {
    let e = 0.57735 * (2.0 * vec3f(f32(((i + 3) >> 1u) & 1), f32((i >> 1u) & 1), f32(i & 1)) - 1.0);
    n += e * mapMask(p + e * h, m).x;
  }
  return normalize(n + vec3f(0.0, 1e-9, 0.0));
}

const ALL = 0xFFFFFFFFu;

fn traceRay(ro: vec3f, rd: vec3f, allow: u32, eps0: f32, cone: f32, steps: i32) -> Hit {
  let s = shell(ro, rd);
  let m = march(ro, rd, s.t, allow, eps0, cone, steps);
  if (m.x >= 0.0) { return Hit(m.x, u32(m.y), u32(m.z), vec3f(0.0)); }
  return Hit(s.t, s.id, 0u, s.n);
}

// Shadow ray inside the room
fn occluded(ro: vec3f, rd: vec3f, dist: f32, allow: u32) -> bool {
  return march(ro, rd, dist, allow, 0.0006, 0.0006, 120).x >= 0.0;
}
// Shadow ray towards the outside: has to clear the wall and the reveal first
fn seesSky(ro: vec3f, rd: vec3f) -> bool {
  if (rd.z >= -1e-4) { return false; }
  let s = shell(ro, rd);
  if (s.id != S_SKY) { return false; }
  return !occluded(ro, rd, s.t, ALL);
}
