// ─────────────────────────────────────────────────────────────────────────────
// materials.wgsl — procedural materials. No image textures anywhere.
// surface()     full detail, for what the eye sees directly or in a mirror
// coarseAlbedo() average colour, for light bouncing between surfaces
// ─────────────────────────────────────────────────────────────────────────────

struct Mat {
  alb: vec3f, rough: f32,
  f0: vec3f, trans: f32,      // trans: diffuse transmission of thin things
  n: vec3f, kind: u32,        // kind: 0 surface, 1 mirror, 2 emitter
  emit: vec3f, pad: f32,
}

// Palette slot per (object, part)
const SLOT = array<u32, 116>(
  M_FRAME, M_SILL, M_METAL, 0u,          // window
  M_DOOR, M_DOOR, M_METAL, 0u,           // door
  M_METAL, 0u, 0u, 0u,                   // trim
  M_CABINET, M_COUNTER, M_METAL, 0u,     // vanity
  M_BASIN, M_METAL, 0u, 0u,              // basin
  M_METAL, M_METAL, 0u, 0u,              // mirror
  M_METAL, M_BASIN, 0u, 0u,              // sconces
  M_METAL, M_BASIN, 0u, 0u,
  M_METAL, M_BASIN, 0u, 0u,              // pendant
  M_METAL, 0u, 0u, 0u,                   // basin taps
  M_TUB_OUT, M_TUB_IN, M_METAL, 0u,      // bath
  M_METAL, 0u, 0u, 0u,                   // bath taps
  M_TRAY, 0u, 0u, 0u,                    // board
  M_CANDLE, M_BOTTLE, 0u, 0u,            // candle
  M_CUP, M_SOAP, 0u, 0u,                 // soap
  M_POT, M_POT, M_LEAF, 0u,              // plant
  M_METAL, M_TOWEL_A, M_TOWEL_B, 0u,     // rail
  M_STOOL, 0u, 0u, 0u,                   // stool
  M_TOWEL_A, M_TOWEL_B, 0u, 0u,          // towels
  M_METAL, M_TOWEL_A, 0u, 0u,            // paper
  M_TOILET, M_METAL, 0u, 0u,             // flush plate
  M_TOILET, M_TOILET, 0u, 0u,            // toilet
  M_MAT, 0u, 0u, 0u,                     // mat
  M_BOTTLE, M_BOTTLE, 0u, 0u,            // bottle
  M_CUP, M_TRAY, M_TOWEL_B, M_CUP,       // cup
  M_MUG, 0u, 0u, 0u, M_BOWL, 0u, 0u, 0u, M_VASE, M_VASE, 0u, 0u, M_BASIN, M_BASIN, 0u, 0u);

fn lampOf(id: u32) -> i32 {
  if (id == O_SCONCE_L) { return 0; }
  if (id == O_SCONCE_R) { return 1; }
  if (id == O_PENDANT) { return 2; }
  if (id == O_BULB) { return 3; }
  if (id == O_CANDLE) { return 4; }
  return -1;
}
fn isTiled(id: u32, y: f32) -> bool {
  return id == S_MIRRORWALL || id == S_WINDOWWALL || ((id == S_TOILETWALL || id == S_DOORWALL) && y < TRIM_Y);
}

fn coarseAlbedo(id: u32, part: u32, p: vec3f) -> vec3f {
  if (id >= 32u) {
    if (isTiled(id, p.y)) { return mix(F.mat[M_TILE].rgb, F.mat[M_GROUT].rgb, F.tile2.x) * 0.96 + 0.02; }
    if (id == S_FLOOR) { return F.mat[M_FLOOR].rgb * 0.95; }
    if (id == S_CEILING) { return F.mat[M_CEILING].rgb; }
    return F.mat[M_PLASTER].rgb;
  }
  if (id == O_PLANT && part == 1u) { return vec3f(0.035, 0.025, 0.018); }
  if (id == O_BOTTLE) { return F.mat[M_BOTTLE].rgb * 0.45 + 0.004; }
  let k = SLOT[id * 4u + part];
  return F.mat[k].rgb * select(0.96, 0.75, k == M_METAL);
}

// ── noise with derivatives ───────────────────────────────────────────────────
fn vnoiseD(p: vec2f) -> vec3f {
  let i = floor(p); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = hash21(i); let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0)); let d = hash21(i + vec2f(1.0, 1.0));
  let k = a - b - c + d;
  return vec3f(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2f(b - a, c - a) + k * u.yx));
}
fn bump3(p: vec3f, s: f32) -> vec3f {
  let q = p * s; let e = 0.35;
  let a = vnoise3(q);
  return vec3f(vnoise3(q + vec3f(e, 0.0, 0.0)) - a, vnoise3(q + vec3f(0.0, e, 0.0)) - a, vnoise3(q + vec3f(0.0, 0.0, e)) - a) / e;
}
fn perturb(n: vec3f, g: vec3f) -> vec3f { return normalize(n - (g - n * dot(g, n))); }

// ── tiles ────────────────────────────────────────────────────────────────────
struct Tile { e: f32, id: vec2f, dir: vec2f, q: vec2f }   // e: distance inside the tile edge

fn boxTile(q: vec2f, hs: vec2f, g: f32, id: vec2f) -> Tile {
  let r = 0.0022;
  let k = abs(q) - (hs - g - r);
  let d = length(max(k, vec2f(0.0))) + min(max(k.x, k.y), 0.0) - r;
  var dir = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), k.x > k.y) * sign(q);
  if (k.x > 0.0 && k.y > 0.0) { dir = normalize(k) * sign(q); }
  return Tile(-d, id, dir, q);
}

fn tileAt(uv0: vec2f, shape: u32, g: f32, hand: f32) -> Tile {
  // hand-cut edges wander by a fraction of a millimetre
  let wob = (vec2f(vnoise2(uv0 * 38.0), vnoise2(uv0 * 38.0 + 57.3)) - 0.5) * 0.0021 * hand;
  let uv = uv0 + wob;
  switch shape {
    case 1u: {                                          // square 10 × 10
      let s = 0.10; let c = floor(uv / s);
      return boxTile(uv - (c + 0.5) * s, vec2f(s * 0.5), g, c);
    }
    case 2u: {                                          // vertical 5 × 20, stacked
      let s = vec2f(0.05, 0.20); let c = floor(uv / s);
      return boxTile(uv - (c + 0.5) * s, s * 0.5, g, c + vec2f(3.0, 91.0));
    }
    case 3u: {                                          // hexagon, 14 cm across flats
      let w = 0.14; let r = vec2f(w, w * 1.7320508); let h = r * 0.5;
      let a = uv - r * floor(uv / r) - h;
      let ub = uv - h; let b = ub - r * floor(ub / r) - h;
      let q = select(b, a, dot(a, a) < dot(b, b));
      let c = round((uv - q) / h);
      let aq = abs(q);
      let d1 = aq.x; let d2 = dot(aq, vec2f(0.5, 0.8660254));
      let dir = select(vec2f(0.5, 0.8660254), vec2f(1.0, 0.0), d1 > d2) * sign(q);
      return Tile(w * 0.5 - max(d1, d2) - g, c, dir, q);
    }
    case 4u: {                                          // herringbone, 6 × 18 at 45°
      let w = 0.060; let k = 0.70710678;
      let p = vec2f(uv.x + uv.y, uv.y - uv.x) * k / w;
      let c = floor(p);
      let m = (c.x - c.y) - 6.0 * floor((c.x - c.y) / 6.0);
      var o: vec2f; var hs: vec2f;
      if (m < 2.5) { o = vec2f(c.x - m, c.y); hs = vec2f(1.5, 0.5); }
      else { o = vec2f(c.x, c.y - (5.0 - m)); hs = vec2f(0.5, 1.5); }
      let q = (p - o - hs) * w;
      var t = boxTile(q, hs * w, g, o + hs.x * 401.0);
      t.dir = vec2f(t.dir.x - t.dir.y, t.dir.x + t.dir.y) * k;
      return t;
    }
    default: {                                          // metro 15 × 7.5, half bond
      let s = vec2f(0.15, 0.075);
      let row = floor(uv.y / s.y);
      let off = 0.5 * (row - 2.0 * floor(row * 0.5));
      let col = floor(uv.x / s.x + off);
      return boxTile(uv - vec2f((col + 0.5 - off) * s.x, (row + 0.5) * s.y), s * 0.5, g, vec2f(col, row));
    }
  }
}

fn tileMat(uv: vec2f, wall: f32, T: vec3f, N: vec3f, fw: f32) -> Mat {
  let hand = F.tile.y;
  let g = F.tile.z * 0.5;
  var t = tileAt(uv, u32(F.tile.x), g, hand);
  t.id += wall * 137.0;
  let h = hash22(t.id); let h2 = hash22(t.id + 531.0);
  let base = F.mat[M_TILE].rgb;
  // every tile comes out of the kiln a little different
  let kiln = (h.x - 0.5) * 0.95 - 0.55 * smoothstep(0.80, 1.0, h.y) + 0.12;
  var c = base * exp2(kiln * hand * 1.55);
  c *= 1.0 + (vec3f(h2.x, h2.y, h.y) - 0.5) * vec3f(0.22, 0.10, 0.24) * hand;
  // glaze pools towards the middle, thins out at the rim
  let cloud = fbm2(uv * 21.0 + t.id * 3.7, 3) - 0.5;
  c *= 1.0 + cloud * 0.62 * hand;
  let rim = 1.0 - smoothstep(0.0, 0.0065, t.e);
  c = mix(c, c * 0.80 + base * 0.10 + 0.012, rim * (0.35 + 0.5 * hand));

  // surface: per-tile tilt, slow undulation, pillowed edge
  let w1 = vnoiseD(uv * 19.0 + t.id * 1.3); let w2 = vnoiseD(uv * 47.0 - t.id * 2.1);
  var s = (h - 0.5) * 0.034 * hand + (w1.yz * 0.030 + w2.yz * 0.0095) * hand;
  let pillow = 1.0 - smoothstep(0.0, 0.0042, t.e);
  s += t.dir * pillow * pillow * 0.34;

  var m: Mat;
  let aa = max(fw * 0.7, 0.00035);
  let cover = smoothstep(-aa, aa, t.e);
  let gr = F.mat[M_GROUT].rgb * (0.86 + 0.28 * vnoise2(uv * 420.0)) * (0.92 + 0.16 * vnoise2(uv * 9.0));
  m.alb = mix(gr * 0.92, clamp(c, vec3f(0.004), vec3f(0.92)), cover);
  let gloss = clamp(F.tile.w + (cloud * 0.05 + 0.04 * rim) * hand, 0.03, 0.9);
  m.rough = mix(0.88, gloss, cover);
  m.f0 = vec3f(mix(0.018, 0.046, cover));
  m.n = normalize(N + (T * s.x + vec3f(0.0, 1.0, 0.0) * s.y) * cover);
  return m;
}

// ── floor: large terrazzo slabs ──────────────────────────────────────────────
fn floorMat(p: vec3f, fw: f32) -> Mat {
  let s = 0.62;
  let uv = p.xz + vec2f(0.21, 0.08);
  let c = floor(uv / s);
  let h = hash22(c + 17.0);
  let q = abs(uv - (c + 0.5) * s);
  let e = s * 0.5 - max(q.x, q.y) - 0.0011;
  let sh = uv + h * 11.0;
  let base = F.mat[M_FLOOR].rgb;
  let cl = fbm2(sh * 2.6, 4); let gr = vnoise2(sh * 240.0);
  var col = base * (0.93 + 0.14 * h.x) * (0.80 + 0.40 * cl) * (0.93 + 0.14 * gr);
  // marble chips, two sizes
  for (var k = 0; k < 2; k++) {
    let sc = select(72.0, 150.0, k == 1);
    let g0 = floor(sh * sc); let f0 = fract(sh * sc);
    var best = 9.0; var bid = vec2f(0.0);
    for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
      let o = vec2f(f32(i), f32(j)); let r = hash22(g0 + o + f32(k) * 71.0);
      let d = o + r * 0.9 - f0;
      let dd = max(abs(d.x) * (0.7 + r.y * 0.6), abs(d.y) * (1.2 - r.x * 0.5)) + 0.25 * length(d);
      if (dd < best) { best = dd; bid = g0 + o; }
    } }
    let r = hash22(bid + 911.0);
    let size = 0.16 + 0.30 * r.x;
    let on = (1.0 - smoothstep(size - fw * sc * 0.5 - 0.03, size + fw * sc * 0.5, best)) * step(r.y, select(0.42, 0.55, k == 1));
    let tone = fract(r.y * 23.7);
    var chip = base * 1.42 + 0.05;
    if (tone < 0.34) { chip = base * 0.42; } else if (tone < 0.50) { chip = base * vec3f(1.05, 0.86, 0.68); }
    col = mix(col, chip * (0.88 + 0.2 * r.x), on * 0.70);
  }
  let joint = 1.0 - smoothstep(-max(fw * 0.6, 0.0004), max(fw * 0.6, 0.0004), e);
  col = mix(col, base * 0.46, joint);
  var m: Mat;
  m.alb = clamp(col, vec3f(0.01), vec3f(0.9));
  m.rough = mix(0.36 + 0.16 * cl + 0.05 * gr, 0.85, joint);
  m.f0 = vec3f(mix(0.040, 0.02, joint));
  let wv = vnoiseD(sh * 5.0).yz * 0.0035 + vnoiseD(sh * 90.0).yz * 0.004;
  m.n = normalize(vec3f(wv.x, 1.0, wv.y));
  return m;
}

fn plasterMat(uv: vec2f, base: vec3f, T: vec3f, B: vec3f, N: vec3f) -> Mat {
  var m: Mat;
  let c = fbm2(uv * 2.3 + 4.0, 4) - 0.5; let g = vnoise2(uv * 160.0) - 0.5;
  m.alb = base * (1.0 + c * 0.085 + g * 0.025);
  let d = vnoiseD(uv * 7.0).yz * 0.010 + vnoiseD(uv * 34.0 + 9.0).yz * 0.016 + vnoiseD(uv * 120.0).yz * 0.012;
  m.n = normalize(N + T * d.x + B * d.y);
  m.rough = 0.92; m.f0 = vec3f(0.0);
  return m;
}

// ── oak veneer: long fibres, faint cathedral figure, tiny knots; grain along x ──
fn wood(uv: vec2f, seed: f32, base: vec3f, scale: f32) -> vec4f {
  let h = hash22(vec2f(seed * 7.0 + 3.0, seed * 13.0 + 1.0));
  let p = uv + h * 9.0;
  // knots push the fibres aside
  let kc = floor(p.x / 0.31); let kh = hash22(vec2f(kc, seed + 77.0));
  let ko = vec2f((kc + 0.2 + 0.6 * kh.x) * 0.31 - h.x * 9.0, (kh.y - 0.5) * 0.16);
  let kd = (uv - ko) * vec2f(1.0, 1.7); let kr = length(kd);
  let knot = step(0.45, fract(kh.x * 17.0 + kh.y * 5.0));
  var y = p.y + knot * kd.y * exp(-kr * kr * 900.0) * 0.55;
  let wave = (fbm2(vec2f(p.x * 1.6, y * 5.0), 3) - 0.5) * 0.030;
  y += wave;
  // figure: broad, soft growth bands
  let R = length(vec2f((uv.x - (h.x - 0.5) * 0.8) * 0.060, y - h.y * 9.0 + 0.045 * (h.x - 0.5)));
  let band = R * 58.0 * scale + (fbm2(vec2f(p.x * 2.2, y * 24.0), 2) - 0.5) * 1.3;
  let ring = fract(band); let id = floor(band);
  let late = smoothstep(0.25, 0.92, ring) * (1.0 - smoothstep(0.94, 1.0, ring)) * (0.45 + 0.55 * hash21(vec2f(id, seed)));
  let f1 = vnoise2(vec2f(p.x * 5.0, y * 210.0)); let f2 = vnoise2(vec2f(p.x * 13.0, y * 640.0)); let f3 = vnoise2(vec2f(p.x * 26.0, y * 1500.0));
  let fibre = f1 * 0.42 + f2 * 0.34 + f3 * 0.24;
  let tone = fbm2(vec2f(p.x * 1.3, y * 7.0) + 40.0, 3);
  let pores = smoothstep(0.72, 0.90, vnoise2(vec2f(p.x * 58.0, y * 1150.0))) * (0.30 + 0.70 * late);
  var c = base * (0.78 + 0.44 * tone);
  c *= 1.0 - 0.17 * late;
  c *= 0.80 + 0.40 * fibre;
  c *= mix(vec3f(1.0), vec3f(1.03, 0.98, 0.90), late);
  c *= 1.0 - 0.30 * pores;
  let core = knot * (1.0 - smoothstep(0.0015, 0.0055 + 0.003 * kh.y, kr));
  c = mix(c, base * vec3f(0.26, 0.19, 0.13), core * 0.85);
  c *= 1.0 - 0.25 * knot * exp(-kr * kr * 9000.0);
  return vec4f(clamp(c, vec3f(0.005), vec3f(0.9)), 0.44 + 0.12 * fibre + 0.08 * pores);
}

fn stone(p: vec3f, base: vec3f, amount: f32) -> vec3f {
  let w = vec3f(fbm3(p * 3.1, 3), fbm3(p * 3.1 + 17.0, 3), fbm3(p * 3.1 + 41.0, 3)) - 0.5;
  let a = 1.0 - abs(2.0 * fbm3(p * vec3f(2.0, 2.0, 3.4) + w * 2.1, 4) - 1.0);
  let b = 1.0 - abs(2.0 * fbm3(p * 6.3 + w * 1.4 + 9.0, 3) - 1.0);
  let v = pow(a, 16.0) * 0.75 + pow(b, 22.0) * 0.30;
  let L = lum(base);
  let vein = select(base * 0.42 + vec3f(0.36, 0.35, 0.34), base * vec3f(0.66, 0.66, 0.67), L > 0.30);
  return mix(base * (0.97 + 0.06 * fbm3(p * 14.0, 2)), vein, clamp(v * amount, 0.0, 0.85));
}

fn uvOf(p: vec3f, n: vec3f) -> vec2f {        // box mapping, grain horizontal
  let a = abs(n);
  if (a.y > a.x && a.y > a.z) { return p.xz; }
  if (a.x > a.z) { return p.zy; }
  return p.xy;
}

// ─────────────────────────────────────────────────────────────────────────────
fn surface(id: u32, part: u32, p: vec3f, n: vec3f, rd: vec3f, fw: f32) -> Mat {
  var m: Mat;
  m.n = n; m.f0 = vec3f(0.042); m.rough = 0.5;
  // ── shell ──
  if (id >= 32u) {
    if (isTiled(id, p.y)) {
      switch id {
        case S_MIRRORWALL: { return tileMat(vec2f(p.z, p.y), 1.0, vec3f(0.0, 0.0, 1.0), n, fw); }
        case S_WINDOWWALL: { return tileMat(vec2f(p.x, p.y), 2.0, vec3f(1.0, 0.0, 0.0), n, fw); }
        case S_TOILETWALL: { return tileMat(vec2f(p.z, p.y), 3.0, vec3f(0.0, 0.0, 1.0), n, fw); }
        default: { return tileMat(vec2f(p.x, p.y), 4.0, vec3f(1.0, 0.0, 0.0), n, fw); }
      }
    }
    if (id == S_FLOOR) { return floorMat(p, fw); }
    if (id == S_CEILING) { return plasterMat(p.xz, F.mat[M_CEILING].rgb, vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), n); }
    if (id == S_TOILETWALL) { return plasterMat(p.zy, F.mat[M_PLASTER].rgb, vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), n); }
    if (id == S_DOORWALL) { return plasterMat(p.xy + 5.0, F.mat[M_PLASTER].rgb, vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), n); }
    let t = onb(n);
    return plasterMat(vec2f(dot(p, t[0]), dot(p, t[1])) + 11.0, F.mat[M_CEILING].rgb, t[0], t[1], n);
  }

  // ── objects ──
  let q = select(toLocal(id, p), p, id == O_WINDOW || id == O_TRIM);
  let nl = select(dirToLocal(id, n), n, id == O_WINDOW || id == O_TRIM);
  let slot = SLOT[id * 4u + part];
  let base = F.mat[slot];
  m.alb = base.rgb;

  let lamp = lampOf(id);
  if (lamp >= 0) {
    let globe = select(part == 1u, part == 2u, id == O_CANDLE);
    if (globe && F.lampCol[lamp].w > 0.5) {
      m.kind = 2u;
      let mu = max(dot(n, -rd), 0.0);
      m.emit = F.lampCol[lamp].rgb * (0.80 + 0.20 * mu);
      if (id == O_CANDLE) { m.emit = F.lampCol[lamp].rgb * mix(vec3f(0.25, 0.32, 0.9), vec3f(1.0), smoothstep(0.082, 0.092, q.y)); }
      m.alb = vec3f(0.0); m.f0 = vec3f(0.0);
      return m;
    }
    if (globe) { m.alb = vec3f(0.88, 0.87, 0.84); m.rough = 0.13; m.f0 = vec3f(0.045); return m; }
  }

  if (slot == M_METAL) {
    if (id == O_MIRROR && part == 0u) {
      // silvered glass on the face, dark backing on the edge
      if (nl.z > 0.9) { m.kind = 1u; m.f0 = vec3f(0.925, 0.935, 0.930); m.alb = vec3f(0.0); return m; }
      m.alb = vec3f(0.05); m.rough = 0.4; return m;
    }
    // hand-polished metal: soft smudges, fine directional scratches
    let sm = fbm3(q * 34.0, 3);
    m.f0 = base.rgb * (0.94 + 0.10 * sm);
    m.alb = vec3f(0.0);
    m.rough = clamp(base.w * (0.70 + 0.60 * sm), 0.045, 0.8);
    m.n = perturb(n, dirToWorld(id, bump3(q, 260.0)) * 0.010 * select(1.0, 0.0, id == O_TRIM));
    return m;
  }

  switch id {
    case O_WINDOW: {
      if (part == 1u) { m.alb = stone(p * 1.3 + 3.0, base.rgb, base.w); m.rough = 0.16; }
      else { m.rough = 0.33; m.n = perturb(n, bump3(p, 90.0) * 0.010); }
    }
    case O_DOOR: { m.rough = 0.36; m.n = perturb(n, dirToWorld(id, bump3(q * vec3f(3.0, 0.5, 3.0), 60.0)) * 0.012); }
    case O_VANITY: {
      if (part == 1u) {
        m.alb = stone(q + 7.0, base.rgb, base.w); m.rough = 0.20; m.f0 = vec3f(0.045);
      } else if (base.w > 0.5) {
        m.rough = 0.38; m.n = perturb(n, dirToWorld(id, bump3(q, 210.0)) * 0.014);
      } else {
        // four fronts cut from different boards, one veneer sheet per side
        var seed = 9.0;
        var uv = uvOf(q, nl);
        if (nl.z > 0.7) {
          seed = select(1.0, 2.0, q.x > 0.0) + select(0.0, 2.0, q.y > 0.615);
          uv = vec2f(q.x - sign(q.x) * 0.3125, q.y - select(0.505, 0.725, q.y > 0.615));
        } else if (abs(nl.x) > 0.7) { seed = select(5.0, 6.0, q.x > 0.0); uv = vec2f(q.y - 0.6, q.z - 0.24).yx; }
        let w = wood(uv, seed, base.rgb, 1.0);
        m.alb = w.rgb; m.rough = w.a; m.f0 = vec3f(0.036);
      }
    }
    case O_BASIN, O_TUB: { m.rough = 0.055; m.f0 = vec3f(0.046); m.n = perturb(n, dirToWorld(id, bump3(q, 9.0)) * 0.0035); }
    case O_TOILET: { m.rough = select(0.055, 0.12, part == 1u); m.f0 = vec3f(0.046); }
    case O_FLUSH: { m.rough = 0.16; }
    case O_TRAY: {
      let w = wood(vec2f(q.z, q.x + q.y), 21.0, base.rgb, 1.5);
      m.alb = w.rgb; m.rough = w.a + 0.04; m.f0 = vec3f(0.032);
    }
    case O_STOOL: {
      var uv = vec2f(q.x, q.z);
      if (q.y < 0.42) { uv = vec2f(q.y, q.x + q.z); }
      let w = wood(uv, 33.0, base.rgb, 1.35);
      m.alb = w.rgb; m.rough = w.a - 0.08; m.f0 = vec3f(0.038);
    }
    case O_CANDLE: {
      if (part == 1u) { m.alb = vec3f(0.03); m.rough = 0.9; m.f0 = vec3f(0.0); }
      else {
        m.rough = 0.42; m.trans = 0.35;
        let glow = F.lampCol[4].w * exp(-max(0.076 - q.y, 0.0) * 42.0);
        m.emit = base.rgb * vec3f(1.0, 0.52, 0.20) * F.lampCol[4].r * 0.0075 * glow;
      }
    }
    case O_SOAPDISH: {
      if (part == 1u) { m.rough = 0.38; m.trans = 0.15; } else { m.rough = 0.12; }
    }
    case O_PLANT: {
      if (part == 0u) {
        let a = fbm3(q * 13.0, 4); let b = fbm3(q * 34.0 + 5.0, 3);
        let salt = smoothstep(0.44, 0.66, a + 0.10 * smoothstep(0.05, 0.15, q.y)) * 0.72;
        m.alb = mix(base.rgb * (0.72 + 0.56 * b), vec3f(0.74, 0.65, 0.55), salt);
        m.rough = 0.90; m.f0 = vec3f(0.0);
        m.n = perturb(n, dirToWorld(id, bump3(q, 120.0)) * 0.06);
      } else if (part == 1u) {
        m.alb = vec3f(0.050, 0.034, 0.022) * (0.5 + 1.0 * vnoise3(q * 160.0)); m.rough = 1.0; m.f0 = vec3f(0.0);
        m.n = perturb(n, dirToWorld(id, bump3(q, 150.0)) * 0.35);
      } else {
        let k = vec3i(clamp((q - PLANT_MIN) / PLANT_SIZE, vec3f(0.0), vec3f(0.999)) * vec3f(textureDimensions(leafTex)));
        let lid = textureLoad(leafTex, k, 0).r;
        if (lid > 0.96) {
          m.alb = vec3f(0.115, 0.105, 0.040); m.rough = 0.7; m.f0 = vec3f(0.02);
        } else {
          let v = fract(lid * 9.71); let w = fract(lid * 23.3);
          var c = base.rgb * (0.62 + 0.85 * v) * mix(vec3f(1.0), vec3f(1.35, 1.10, 0.55), w * w * 0.75);
          c *= 0.86 + 0.28 * vnoise3(q * 130.0);
          // paler underside
          c = mix(c, c * 1.15 + vec3f(0.018, 0.028, 0.012), smoothstep(0.1, -0.5, n.y));
          m.alb = c; m.rough = 0.40; m.f0 = vec3f(0.040); m.trans = 0.42;
          m.n = perturb(n, dirToWorld(id, bump3(q, 75.0)) * 0.07);
        }
      }
    }
    case O_RAIL, O_TOWELS: {
      // terry loops; a flat woven band near the hem of the hanging towels
      var fuzz = 0.30 * exp(-fw * 420.0) + 0.05;
      m.rough = 1.0; m.f0 = vec3f(0.0);
      if (id == O_RAIL) {
        let hem = select(0.075 - 0.440, 0.510 - 0.335, part == 2u);
        let by = q.y - hem;
        if (by > 0.040 && by < 0.074) { fuzz = 0.04; m.alb *= 0.90 + 0.09 * step(0.5, fract(by * 175.0)); }
      }
      let grain = vnoise3(q * 520.0);
      m.alb *= 0.84 + 0.24 * mix(0.5, grain, exp(-fw * 500.0));
      m.n = perturb(n, dirToWorld(id, bump3(q, 430.0)) * fuzz + dirToWorld(id, bump3(q, 48.0)) * 0.05);
      let gz = 1.0 - max(dot(m.n, -rd), 0.0);
      m.alb = mix(m.alb, min(m.alb * 1.25 + 0.05, vec3f(0.92)), gz * gz * gz * 0.6);
    }
    case O_MAT: {
      m.rough = 1.0; m.f0 = vec3f(0.0);
      m.alb *= 0.82 + 0.30 * vnoise3(q * 420.0);
      m.n = perturb(n, dirToWorld(id, bump3(q, 380.0)) * 0.18 * exp(-fw * 300.0));
    }
    case O_PAPER: {
      m.alb = vec3f(0.84, 0.83, 0.80); m.rough = 1.0; m.f0 = vec3f(0.0); m.trans = 0.10;
      let r0 = length(q.yz - vec2f(-0.0135, 0.058));
      if (abs(nl.x) > 0.7) { m.alb *= 0.90 + 0.08 * sin(r0 * 4200.0); }
      if (r0 < 0.0205) { m.alb = vec3f(0.42, 0.31, 0.20); }
    }
    case O_BOTTLE: {
      if (part == 1u) { m.alb = vec3f(0.022); m.rough = 0.30; }
      else {
        // brown glass, soap line, paper label
        m.alb = mix(base.rgb, base.rgb * vec3f(0.39, 0.34, 0.44), smoothstep(0.112, 0.104, q.y));
        m.rough = 0.045; m.f0 = vec3f(0.050);
        let ang = atan2(q.x, q.z) * 0.0345;
        let ly = q.y - 0.060;
        if (abs(ang) < 0.030 && abs(ly) < 0.029) {
          m.alb = vec3f(0.83, 0.80, 0.73); m.rough = 0.75; m.f0 = vec3f(0.03);
          let a = vec2f(ang, ly);
          var ink = 0.0;
          ink = max(ink, step(abs(a.y - 0.013), 0.0030) * step(abs(a.x), 0.0135) * step(0.38, hash21(vec2f(a.x * 620.0, 3.0))));
          for (var i = 0; i < 4; i++) {
            let yy = 0.0040 - f32(i) * 0.0052;
            let wd = 0.011 + 0.006 * hash21(vec2f(f32(i), 8.0));
            ink = max(ink, step(abs(a.y - yy), 0.00085) * step(abs(a.x), wd) * step(0.30, hash21(vec2f(a.x * 1500.0, f32(i)))));
          }
          m.alb = mix(m.alb, vec3f(0.06, 0.05, 0.045), ink * 0.85);
        }
      }
    }
    case O_CUP: {
      if (part == 0u) { m.rough = 0.16; }
      else if (part == 3u) { m.alb = vec3f(0.80, 0.79, 0.74); m.rough = 0.8; }
      else if (part == 1u) { m.alb = wood(vec2f(q.y, q.x + q.z), 3.0, vec3f(0.62, 0.42, 0.22), 2.0).rgb; m.rough = 0.5; }
      else { m.rough = 0.25; }
    }
    case O_MUG: { m.rough = 0.17; m.alb *= 0.88 + 0.24 * fbm3(q * 60.0, 3); }
    case O_BOWL: {
      m.rough = 0.55; m.alb *= 0.90 + 0.2 * vnoise3(q * 80.0);
      m.alb = mix(m.alb, m.alb * 0.35, smoothstep(0.80, 0.88, vnoise3(q * 330.0)));
    }
    case O_VASE: {
      m.rough = 0.30; m.alb *= 0.86 + 0.28 * fbm3(q * vec3f(30.0, 140.0, 30.0), 3);
      if (part == 1u) { m.alb *= vec3f(0.55, 0.32, 0.22); m.rough = 0.7; }
    }
    default: {}
  }
  return m;
}
