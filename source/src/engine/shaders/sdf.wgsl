// ─────────────────────────────────────────────────────────────────────────────
// sdf.wgsl — every object in the room as a signed distance function.
// Each function takes a point in the object's own space and returns
// vec2(distance, part). Parts select materials (see materials.wgsl).
// Wall objects: +z points out of the wall, x runs to the right when facing it.
// ─────────────────────────────────────────────────────────────────────────────

// ── primitives ───────────────────────────────────────────────────────────────
fn sdBox(p: vec3f, b: vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}
fn sdBoxR(p: vec3f, b: vec3f, r: f32) -> f32 { return sdBox(p, b - r) - r; }
fn sdBox2(p: vec2f, b: vec2f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
}
fn sdExtrude(d2: f32, z: f32, h: f32) -> f32 {
  let w = vec2f(d2, abs(z) - h);
  return min(max(w.x, w.y), 0.0) + length(max(w, vec2f(0.0)));
}
fn sdCyl(p: vec3f, r: f32, h: f32) -> f32 { return sdExtrude(length(p.xz) - r, p.y, h); }
fn sdCylR(p: vec3f, r: f32, h: f32, k: f32) -> f32 { return sdCyl(p, r - k, h - k) - k; }
fn sdCylZ(p: vec3f, r: f32, h: f32, k: f32) -> f32 { return sdExtrude(length(p.xy) - (r - k), p.z, h - k) - k; }
fn sdCaps(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}
fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn smax(a: f32, b: f32, k: f32) -> f32 { return -smin(-a, -b, k); }
fn opU(a: vec2f, b: vec2f) -> vec2f { return select(b, a, a.x < b.x); }

// first-order distance to a superellipse |x/a|^n + |y/b|^n = 1
fn superD(p: vec2f, r: vec2f, n: f32) -> f32 {
  let a = abs(p) / r + vec2f(1e-5);
  let b = pow(a, vec2f(n - 1.0));
  let s = dot(a, b);
  let k = pow(s, 1.0 / n);
  var g = length(b / r * (k / s));
  // inside an elongated shape the local gradient promises too much: fall back
  // to the steepest one, so that rays can never tunnel through the far wall
  if (k < 1.0) { g = mix(g, 1.0 / min(r.x, r.y), smoothstep(0.02, 0.30, 1.0 - k)); }
  return (k - 1.0) / g;
}
// D-shaped plan (straight sides against the wall, elliptical front)
fn dPlan(x: f32, z: f32, w: f32, z0: f32, l: f32) -> f32 {
  if (z > z0) { return superD(vec2f(x, z - z0), vec2f(w, l), 2.15); }
  return abs(x) - w;
}

// ── 0 window: frame, sashes, glazing bars, sill, handle ──────────────────────
fn sdWindow(p: vec3f) -> vec2f {
  let c = p - vec3f(1.6, 1.525, 0.0);
  let bb = sdBox(c - vec3f(0.0, -0.01, -0.08), vec3f(1.09, 0.75, 0.16));
  if (bb > 0.1) { return vec2f(bb, 0.0); }
  let q = vec3f(abs(c.x), c.y, c.z - GLASS_Z);
  // fixed frame
  let fo = sdBox2(q.xy, vec2f(1.005, 0.73));
  let fi = sdBox2(q.xy, vec2f(0.952, 0.677));
  var d = max(max(fo, -fi), abs(q.z) - 0.045);
  // rebate the sashes close against, so that no light slips past their edges
  d = min(d, max(max(fo, -sdBox2(q.xy, vec2f(0.944, 0.669))), abs(q.z + 0.004) - 0.034));
  // sashes: a rounded picture-frame each, stepped forward 12 mm
  let s = vec3f(q.x - 0.480, q.y, q.z - 0.012);
  let so = sdBox2(s.xy, vec2f(0.470, 0.674));
  let si = sdBox2(s.xy, vec2f(0.413, 0.617));
  // ovolo moulding towards the glass
  let mould = max(so, -si - 0.012 + sq(clamp((s.z - 0.004) * 30.0, 0.0, 1.0)) * 0.012);
  d = min(d, (sdExtrude(mould + 0.003, s.z, 0.027) - 0.003) * 0.86);
  // glazing bar
  d = min(d, sdBoxR(s - vec3f(0.0, 0.0, 0.002), vec3f(0.416, 0.0115, 0.020), 0.004));
  // astragal covering the gap between the sashes
  d = min(d, sdBoxR(vec3f(c.x, c.y, q.z - 0.016), vec3f(0.0165, 0.673, 0.029), 0.005));
  var r = vec2f(d, 0.0);
  // marble sill with horns
  let sill = sdBoxR(c - vec3f(0.0, -0.7365, -0.055), vec3f(1.080, 0.0145, 0.122), 0.0035);
  r = opU(r, vec2f(sill, 1.0));
  // brass espagnolette on the meeting stile
  let h = c - vec3f(0.0, 0.0, GLASS_Z + 0.049);
  var hd = sdBoxR(h, vec3f(0.0095, 0.034, 0.004), 0.003);
  hd = min(hd, sdCaps(h, vec3f(0.0, 0.006, 0.0), vec3f(0.0, 0.006, 0.022), 0.0062));
  hd = min(hd, sdCaps(h, vec3f(0.0, 0.006, 0.022), vec3f(0.0, -0.085, 0.026), 0.0055));
  return opU(r, vec2f(hd, 2.0));
}

// ── 1 door ───────────────────────────────────────────────────────────────────
fn sdDoor(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 1.06, 0.02), vec3f(0.53, 1.08, 0.075));
  if (bb > 0.1) { return vec2f(bb, 0.0); }
  // architrave
  let ao = sdBox2(p.xy - vec2f(0.0, 1.00), vec2f(0.515, 1.125));
  let aq = abs(p.xy - vec2f(0.0, 0.97)) - vec2f(0.435, 1.085); let ai = max(aq.x, aq.y);   // mitred corners
  let step1 = 0.012 + 0.010 * smoothstep(0.0, 0.012, ai - 0.018) - 0.006 * smoothstep(0.0, 0.006, ai - 0.070);
  var d = max(max(ao, -ai), p.z - step1) * 0.85;
  // leaf with two recessed panels
  let up = sdBox2(p.xy - vec2f(0.0, 1.35), vec2f(0.300, 0.555));
  let lo = sdBox2(p.xy - vec2f(0.0, 0.42), vec2f(0.300, 0.265));
  let pn = min(up, lo);
  let relief = 0.008 * smoothstep(0.004, -0.010, pn) - 0.004 * smoothstep(-0.026, -0.044, pn);
  let leaf = max(sdBox2(p.xy - vec2f(0.0, 1.028), vec2f(0.431, 1.022)), p.z - (0.012 - relief)) * 0.8;
  var r = opU(vec2f(d, 0.0), vec2f(leaf, 1.0));
  // knob
  let k = p - vec3f(-0.365, 1.02, 0.0);
  var kd = sdCylZ(k - vec3f(0.0, 0.0, 0.015), 0.026, 0.006, 0.002);
  kd = min(kd, sdCaps(k, vec3f(0.0), vec3f(0.0, 0.0, 0.045), 0.008));
  kd = smin(kd, (length((k - vec3f(0.0, 0.0, 0.055)) * vec3f(1.0, 1.0, 1.35)) - 0.027) * 0.74, 0.006);
  return opU(r, vec2f(kd, 2.0));
}

// ── 2 brass trim on top of the half-height tiling ────────────────────────────
fn sdTrim(p: vec3f) -> vec2f {
  let y = p.y - TRIM_Y;
  let a = sdBoxR(vec3f(p.x - RW, y, p.z - RD * 0.5), vec3f(0.009, 0.0055, RD * 0.5), 0.0015);
  // door wall, split around the architrave (centre x = 1.55)
  let hx = 1.55; let e0 = 0.515;
  let qx = abs(p.x - hx) - (hx + e0) * 0.5;
  let b = sdBoxR(vec3f(qx, y, p.z - RD), vec3f((hx - e0) * 0.5, 0.0055, 0.009), 0.0015);
  return vec2f(min(a, b), 0.0);
}

// ── 3 floating vanity ────────────────────────────────────────────────────────
fn sdVanity(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.628, 0.255), vec3f(0.64, 0.236, 0.258));
  if (bb > 0.1) { return vec2f(bb, 0.0); }
  var d = sdBoxR(p - vec3f(0.0, 0.615, 0.238), vec3f(0.625, 0.220, 0.238), 0.0025);
  // shadow gaps between the four drawer fronts
  let gap = min(abs(p.x), abs(p.y - 0.615));
  d = max(d, -max(gap - 0.0017, 0.460 - p.z));
  // hairline between carcass and fronts, seen from the side
  d = max(d, -max(abs(p.z - 0.456) - 0.0010, 0.6215 - abs(p.x)));
  var r = vec2f(d, 0.0);
  let top = sdBoxR(p - vec3f(0.0, 0.8475, 0.247), vec3f(0.636, 0.0125, 0.247), 0.0022);
  r = opU(r, vec2f(top, 1.0));
  // slim D pulls
  let hy = select(p.y - 0.557, p.y - 0.777, p.y > 0.667);
  let h = vec3f(abs(abs(p.x) - 0.3125), hy, p.z - 0.474);
  var hd = sdCaps(h, vec3f(0.0, 0.0, 0.027), vec3f(0.050, 0.0, 0.027), 0.0032);
  hd = min(hd, sdCaps(h, vec3f(0.050, 0.0, 0.027), vec3f(0.058, 0.0, 0.019), 0.0032));
  hd = min(hd, sdCaps(h, vec3f(0.058, 0.0, 0.019), vec3f(0.058, 0.0, 0.0), 0.0032));
  return opU(r, vec2f(hd, 2.0));
}

// ── 4 vessel basin ───────────────────────────────────────────────────────────
fn sdBasin(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.068, 0.0), vec3f(0.262, 0.074, 0.192));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  let R = vec2f(0.255, 0.186);
  let h = 0.136;
  let v = clamp(p.y / h, 0.0, 1.02);
  let s = 0.58 + 0.42 * (1.0 - pow(max(1.0 - v, 0.0), 1.75));
  let ds = 0.42 * 1.75 * pow(max(1.0 - v, 0.001), 0.75) / h;
  let rad = clamp(length(p.xz) / max(s, 0.1), 0.12, 0.255);
  let f = 1.0 / sqrt(1.0 + sq(ds * rad));
  let side = superD(p.xz, R * s, 2.25) * f;
  let outer = smax(side, -p.y, 0.022);
  let cav = smax(side + 0.0105, 0.016 - p.y, 0.05);
  var d = smax(outer, -cav, 0.007);
  d = smax(d, p.y - h, 0.0085);
  var r = vec2f(d * 0.92, 0.0);
  // waste
  let w = sdCylR(p - vec3f(0.0, 0.0185, 0.0), 0.021, 0.0045, 0.002);
  return opU(r, vec2f(w, 1.0));
}

// ── 5 arched mirror ──────────────────────────────────────────────────────────
fn archD(p: vec2f) -> f32 {           // half width .36, springing line at y = +.15
  let q = vec2f(abs(p.x), p.y - 0.15);
  if (q.y > 0.0) { return length(q) - 0.36; }
  let e = vec2f(q.x - 0.36, -0.51 - p.y);
  return length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0);
}
fn sdMirror(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.0, 0.016), vec3f(0.372, 0.522, 0.02));
  if (bb > 0.1) { return vec2f(bb, 0.0); }
  let a = archD(p.xy);
  let glass = max(a, p.z - 0.0125);
  // brass tube frame
  let rim = vec2f(abs(a + 0.001) - 0.0045, abs(p.z - 0.015) - 0.0105);
  let fr = length(max(rim, vec2f(0.0))) + min(max(rim.x, rim.y), 0.0) - 0.0045;
  return opU(vec2f(glass, 0.0), vec2f(fr, 1.0));
}

// ── 6/7 mirror sconces ───────────────────────────────────────────────────────
const SCONCE_R = 0.055;
const SCONCE_C = vec3f(0.0, 0.098, 0.088);
fn sdSconce(p: vec3f) -> vec2f {
  let g = length(p - SCONCE_C) - SCONCE_R;
  let bb = sdBox(p - vec3f(0.0, 0.05, 0.07), vec3f(0.058, 0.105, 0.075));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  var d = sdCylZ(p - vec3f(0.0, 0.0, 0.006), 0.044, 0.0065, 0.0025);
  d = smin(d, sdCylZ(p - vec3f(0.0, 0.0, 0.016), 0.014, 0.006, 0.002), 0.004);
  // arm: straight out, quarter bend, up into the gallery
  let q = vec2f(p.y - 0.022, p.z - 0.066);
  var arm = length(vec2f(length(q) - 0.022, p.x));
  if (q.x > 0.0 || q.y < 0.0) {
    arm = min(sdCaps(p, vec3f(0.0, 0.0, 0.010), vec3f(0.0, 0.0, 0.066), 0.0),
              sdCaps(p, vec3f(0.0, 0.022, 0.088), vec3f(0.0, 0.034, 0.088), 0.0));
  }
  d = min(d, arm - 0.0052);
  d = min(d, sdCylR(p - vec3f(0.0, 0.0405, 0.088), 0.0265, 0.0055, 0.0018));
  d = min(d, sdCylR(p - vec3f(0.0, 0.0335, 0.088), 0.0115, 0.0045, 0.0015));
  return opU(vec2f(d, 0.0), vec2f(g, 1.0));
}

// ── 8 ceiling pendant ────────────────────────────────────────────────────────
const PENDANT_R = 0.10;
const PENDANT_C = vec3f(0.0, -0.345, 0.0);
fn sdPendant(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, -0.223, 0.0), vec3f(0.103, 0.225, 0.103));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  let g = length(p - PENDANT_C) - PENDANT_R;
  // scalloped canopy
  let a = atan2(p.z, p.x);
  let rc = 0.062 + 0.0028 * cos(a * 12.0);
  var d = sdExtrude(length(p.xz) - rc + 0.004, p.y + 0.008, 0.005) * 0.8 - 0.003;
  d = smin(d, sdCylR(p + vec3f(0.0, 0.018, 0.0), 0.026, 0.010, 0.004), 0.010);
  d = min(d, sdCaps(p, vec3f(0.0, -0.02, 0.0), vec3f(0.0, -0.235, 0.0), 0.0036));
  d = min(d, sdCylR(p + vec3f(0.0, 0.2465, 0.0), 0.031, 0.0065, 0.003));
  d = smin(d, sdCylR(p + vec3f(0.0, 0.232, 0.0), 0.012, 0.012, 0.004), 0.006);
  return opU(vec2f(d, 0.0), vec2f(g, 1.0));
}

// ── 9/11 wall taps: spout plus two handles (levers or crosses) ───────────────
fn sdTaps(p: vec3f, reach: f32, cross_: bool, hx: f32) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.004, reach * 0.5), vec3f(hx + 0.034, 0.068, reach * 0.5 + 0.03));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  // spout
  var d = sdCylZ(p - vec3f(0.0, 0.0, 0.004), 0.027, 0.0045, 0.0018);
  d = smin(d, sdCylZ(p - vec3f(0.0, 0.0, 0.012), 0.0165, 0.008, 0.003), 0.005);
  let br = 0.034;
  let q = vec2f(p.z - (reach - br), p.y + br);
  var tube = length(vec2f(length(q) - br, p.x));
  if (q.x < 0.0 || q.y < 0.0) {
    tube = min(sdCaps(p, vec3f(0.0), vec3f(0.0, 0.0, reach - br), 0.0),
               sdCaps(p, vec3f(0.0, -br, reach), vec3f(0.0, -br - 0.012, reach), 0.0));
  }
  d = min(d, tube - 0.0098);
  d = min(d, sdCylR(p - vec3f(0.0, -br - 0.012, reach), 0.0118, 0.009, 0.0015));
  // handles
  let h = vec3f(abs(p.x) - hx, p.y, p.z);
  d = min(d, smin(sdCylZ(h - vec3f(0.0, 0.0, 0.004), 0.0235, 0.0045, 0.0018),
                  sdCylZ(h - vec3f(0.0, 0.0, 0.018), 0.0115, 0.017, 0.002), 0.004));
  if (cross_) {
    let c = vec3f(h.xy * mat2x2f(0.7071, 0.7071, -0.7071, 0.7071), h.z - 0.041);
    let k = vec2f(max(abs(c.x), abs(c.y)), min(abs(c.x), abs(c.y)));
    d = min(d, sdCaps(vec3f(k, c.z), vec3f(0.0), vec3f(0.027, 0.0, 0.0), 0.0043));
    d = min(d, length(vec3f(k.x - 0.028, k.y, c.z)) - 0.0058);
    d = min(d, sdCylZ(c, 0.0095, 0.008, 0.002));
  } else {
    d = min(d, sdCylZ(h - vec3f(0.0, 0.0, 0.039), 0.0100, 0.006, 0.002));
    d = min(d, sdCaps(h, vec3f(0.0, -0.004, 0.039), vec3f(0.0, 0.052, 0.042), 0.0040));
  }
  return vec2f(d, 0.0);
}

// ── 10 freestanding bath ─────────────────────────────────────────────────────
const TUB_R = vec2f(0.835, 0.392);
const TUB_H = 0.565;
fn tubLift(x: f32) -> f32 { return 0.036 * sq(sq(x / 0.835)) + 0.010 * sq(x / 0.835); }
fn sdTub(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.305, 0.0), vec3f(0.845, 0.310, 0.402));
  if (bb > 0.09) { return vec2f(bb, 0.0); }
  let lift = tubLift(p.x) * smoothstep(0.25, 0.56, p.y);
  let y = p.y - lift;
  let v = clamp(y / TUB_H, 0.0, 1.03);
  let s = 0.745 + 0.255 * (1.0 - pow(max(1.0 - v, 0.0), 1.30)) + 0.014 * smoothstep(0.90, 1.0, v);
  let ds = 0.255 * 1.30 * pow(max(1.0 - v, 0.0005), 0.30) / TUB_H;
  let rad = clamp(length(p.xz) / s, 0.3, 0.84);
  let f = 1.0 / sqrt(1.0 + sq(ds * rad));
  let side = superD(p.xz, TUB_R * s, 2.18) * f;
  let outer = smax(side, 0.004 - p.y, 0.055);
  // interior: thinner walls near the rim, sloping backs, soft floor
  let vi = clamp((y - 0.115) / (TUB_H - 0.115), 0.0, 1.03);
  let si = 0.60 + 0.40 * (1.0 - pow(max(1.0 - vi, 0.0), 1.9));
  let di = 0.40 * 1.9 * pow(max(1.0 - vi, 0.0005), 0.9) / (TUB_H - 0.115);
  let fi = 1.0 / sqrt(1.0 + sq(di * clamp(length(p.xz) / si, 0.2, 0.8)));
  let ins = superD(p.xz, (TUB_R - vec2f(0.033)) * si, 2.25) * fi;
  let cav = smax(ins, 0.125 - p.y, 0.16);
  var d = smax(outer, -cav, 0.018);
  d = smax(d, y - TUB_H, 0.022);
  let part = select(0.0, 1.0, side < -0.012 && p.y > 0.1);
  var r = vec2f(d * 0.90, part);
  let w = sdCylR(p - vec3f(0.0, 0.127, 0.0), 0.030, 0.0045, 0.002);
  return opU(r, vec2f(w, 2.0));
}

// ── 12 bath board ────────────────────────────────────────────────────────────
fn sdTray(p: vec3f) -> vec2f {
  return vec2f(sdBoxR(p - vec3f(0.0, 0.0105, 0.0), vec3f(0.078, 0.0105, 0.425), 0.0035), 0.0);
}

// ── 13 candle ────────────────────────────────────────────────────────────────
fn sdCandle(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.055, 0.0), vec3f(0.04, 0.056, 0.04));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  let dish = 0.006 * smoothstep(0.034, 0.010, length(p.xz));
  let c = max(sdCylR(p - vec3f(0.0, 0.038, 0.0), 0.037, 0.038, 0.004), p.y - 0.076 + dish);
  let w = sdCaps(p, vec3f(0.0, 0.066, 0.0), vec3f(0.0015, 0.081, 0.0), 0.0011);
  var r = opU(vec2f(c * 0.95, 0.0), vec2f(w, 1.0));
  // flame, only when lit
  if (F.lampCol[4].w > 0.5) {
    let q = p - vec3f(0.0015, 0.092, 0.0);
    let fr = 0.0062 * (1.0 - 0.55 * smoothstep(-0.006, 0.016, q.y));
    let fl = (length(vec3f(q.x, q.y * 0.42, q.z)) - fr) * 0.8;
    r = opU(r, vec2f(fl, 2.0));
  }
  return r;
}

// ── 14 soap dish ─────────────────────────────────────────────────────────────
fn sdSoap(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.016, 0.0), vec3f(0.058, 0.018, 0.058));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  let r0 = length(p.xz);
  let bowl = 0.0055 * smoothstep(0.030, 0.052, r0);
  let dish = (sdExtrude(r0 - 0.0535, p.y - 0.0055 - bowl, 0.0025) - 0.0022) * 0.92;
  let q = (p - vec3f(0.0, 0.0195, 0.0));
  let bar = sdBoxR(vec3f(q.x * 0.94 + q.z * 0.34, q.y, -q.x * 0.34 + q.z * 0.94), vec3f(0.034, 0.0105, 0.021), 0.0098);
  return opU(vec2f(dish, 0.0), vec2f(bar, 1.0));
}

// ── 15 potted plant: analytic pot, foliage from a baked distance volume ──────
const PLANT_MIN = vec3f(-0.40, 0.14, -0.40);
const PLANT_SIZE = vec3f(0.80, 0.74, 0.80);
fn sdPlant(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.44, 0.0), vec3f(0.40, 0.44, 0.40));
  if (bb > 0.09) { return vec2f(bb, 0.0); }
  let r0 = length(p.xz);
  let rp = mix(0.082, 0.116, clamp(p.y / 0.19, 0.0, 1.0));
  var pot = sdExtrude((r0 - rp) * 0.985 + 0.002, p.y - 0.0885, 0.0865) - 0.002;
  pot = smin(pot, sdExtrude(r0 - 0.127, p.y - 0.183, 0.018) - 0.004, 0.006);
  pot = max(pot, -max(r0 - 0.111, 0.176 - p.y));
  var r = vec2f(pot, 0.0);
  let soil = max(r0 - min(rp - 0.006, 0.112), p.y - 0.180 - 0.0025 * sin(p.x * 210.0) * sin(p.z * 190.0));
  r = opU(r, vec2f(soil * 0.8, 1.0));
  let u = (p - PLANT_MIN) / PLANT_SIZE;
  let e = sdBox(p - PLANT_MIN - PLANT_SIZE * 0.5, PLANT_SIZE * 0.5 - vec3f(0.004));
  if (e > 0.02) { return opU(r, vec2f(e + 0.004, 2.0)); }
  let f = textureSampleLevel(plantTex, linSamp, clamp(u, vec3f(0.002), vec3f(0.998)), 0.0).r;
  return opU(r, vec2f(max(f, e) * 0.92, 2.0));
}

// ── 16 towel rail with two hanging towels ────────────────────────────────────
fn hungTowel(p: vec3f, hw: f32, front: f32, back: f32, th: f32, sd: f32) -> f32 {
  // p.y = 0 at the bar the towel hangs from
  let fold = 0.0035 * sin(p.x * 46.0 + sd) * smoothstep(0.02, -0.16, p.y) + 0.0022 * sin(p.x * 21.0 + p.y * 9.0 + sd * 2.0);
  let gap = 0.0125 + 0.004 * smoothstep(0.0, -0.25, p.y);
  let z = p.z - fold;
  var prof = abs(length(vec2f(z, max(p.y, 0.0))) - gap) - th;
  let len = select(back, front, z > 0.0);
  prof = smax(prof, -p.y - len, 0.006);
  let side = abs(p.x) - hw;
  return (smax(prof, side, 0.008) - 0.0015) * 0.80;
}
fn sdRail(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.0, 0.052), vec3f(0.275, 0.575, 0.055));
  if (bb > 0.09) { return vec2f(bb, 0.0); }
  let z = p.z - 0.075;
  let ax = abs(p.x);
  // stiles
  var d = sdCaps(vec3f(ax - 0.245, p.y, z), vec3f(0.0, -0.545, 0.0), vec3f(0.0, 0.545, 0.0), 0.0118);
  d = min(d, sdCylR(vec3f(ax - 0.245, p.y - 0.556, z), 0.0138, 0.0055, 0.002));
  // rungs in three groups: 4 + 5 + 2
  let t = 0.545 - p.y;
  var yb = 0.035 + 0.087 * clamp(round((t - 0.035) / 0.087), 0.0, 3.0);
  if (t > 0.385) { yb = 0.470 + 0.087 * clamp(round((t - 0.470) / 0.087), 0.0, 4.0); }
  if (t > 0.895) { yb = 0.960 + 0.087 * clamp(round((t - 0.960) / 0.087), 0.0, 1.0); }
  d = min(d, sdCaps(vec3f(ax, t - yb, z), vec3f(0.0), vec3f(0.245, 0.0, 0.0), 0.0076));
  // brackets
  let by = abs(p.y) - 0.455;
  d = min(d, sdCaps(vec3f(ax - 0.245, by, p.z), vec3f(0.0), vec3f(0.0, 0.0, 0.075), 0.0065));
  d = min(d, sdCylZ(vec3f(ax - 0.245, by, p.z - 0.004), 0.0175, 0.0045, 0.0018));
  var r = vec2f(d, 0.0);
  // hand towel on the first rung, bath towel on the first rung of the second group
  let a = hungTowel(vec3f(p.x + 0.070, p.y - 0.510, z), 0.082, 0.335, 0.365, 0.0062, 0.7);
  r = opU(r, vec2f(a, 2.0));
  let b = hungTowel(vec3f(p.x + 0.030, p.y - 0.075, z), 0.165, 0.440, 0.490, 0.0078, 2.1);
  return opU(r, vec2f(b, 1.0));
}

// ── 17 stool ─────────────────────────────────────────────────────────────────
fn sdStool(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.23, 0.0), vec3f(0.178, 0.234, 0.178));
  if (bb > 0.09) { return vec2f(bb, 0.0); }
  let dish = 0.004 * smoothstep(0.13, 0.03, length(p.xz));
  var d = max(sdCylR(p - vec3f(0.0, 0.440, 0.0), 0.170, 0.0165, 0.011), p.y - 0.4565 + dish);
  let q = vec3f(abs(p.x), p.y, abs(p.z));
  let h = clamp(p.y / 0.43, 0.0, 1.0);
  let foot = vec3f(0.122, 0.0, 0.122); let head = vec3f(0.084, 0.43, 0.084);
  d = min(d, (length(q - mix(foot, head, h) - vec3f(0.0, p.y - 0.43 * h, 0.0)) - mix(0.0115, 0.0145, h)) * 0.95);
  // stretchers, staggered
  let y1 = 0.155; let y2 = 0.245;
  let l1 = mix(0.122, 0.084, y1 / 0.43); let l2 = mix(0.122, 0.084, y2 / 0.43);
  d = min(d, sdCaps(q, vec3f(0.0, y1, l1), vec3f(l1, y1, l1), 0.0072));
  d = min(d, sdCaps(q, vec3f(l2, y2, 0.0), vec3f(l2, y2, l2), 0.0072));
  return vec2f(d, 0.0);
}

// ── 18 folded towels ─────────────────────────────────────────────────────────
fn foldedTowel(p: vec3f, b: vec3f) -> f32 {
  // three visible layers on the open side, a fat fold on +z
  let lay = 0.0028 * (0.5 - 0.5 * cos((p.y / (b.y * 2.0) + 0.5) * TAU * 3.0));
  let open = smoothstep(b.z - 0.02, b.z - 0.06, p.z);
  let sag = 0.004 * (sq(p.x / b.x) + sq(p.z / b.z));
  let puff = 0.0016 * sin(p.x * 31.0) * sin(p.z * 27.0 + 1.3);
  return (sdBoxR(vec3f(p.x, p.y + sag - puff, p.z), b, min(b.y * 0.86, 0.024)) + lay * open * 0.8) * 0.82;
}
fn sdTowels(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.088, 0.0), vec3f(0.172, 0.092, 0.150));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  let q1 = vec3f(rot2(0.05) * p.xz, p.y);
  let q2 = vec3f(rot2(-0.09) * p.xz, p.y);
  let q3 = vec3f(rot2(0.13) * p.xz, p.y);
  let a = foldedTowel(vec3f(q1.x, q1.z - 0.031, q1.y), vec3f(0.150, 0.029, 0.118));
  let b = foldedTowel(vec3f(q2.x + 0.004, q2.z - 0.084, q2.y), vec3f(0.143, 0.025, 0.112));
  let c = foldedTowel(vec3f(q3.x, q3.z - 0.139, q3.y - 0.003), vec3f(0.138, 0.031, 0.108));
  return opU(opU(vec2f(a, 0.0), vec2f(b, 1.0)), vec2f(c, 0.0));
}

// ── 19 paper holder ──────────────────────────────────────────────────────────
fn sdPaper(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(-0.045, -0.02, 0.05), vec3f(0.09, 0.075, 0.062));
  if (bb > 0.08) { return vec2f(bb, 0.0); }
  var d = sdCylZ(p - vec3f(0.028, 0.0, 0.005), 0.0205, 0.0055, 0.002);
  d = min(d, sdCaps(p, vec3f(0.028, 0.0, 0.0), vec3f(0.028, 0.0, 0.058), 0.0058));
  d = min(d, sdCaps(p, vec3f(0.028, 0.0, 0.058), vec3f(-0.108, 0.0, 0.058), 0.0058));
  d = min(d, length(p - vec3f(-0.112, 0.0, 0.058)) - 0.0082);
  let q = (p - vec3f(-0.045, -0.0135, 0.058)).yxz;
  let rr = length(q.xz);
  let roll = max(sdCylR(q, 0.0505, 0.0485, 0.003), 0.0195 - rr);
  let tail = sdBoxR(p - vec3f(-0.045, -0.050, 0.1075), vec3f(0.0478, 0.038, 0.0007), 0.0006);
  return opU(vec2f(d, 0.0), vec2f(min(roll, tail), 1.0));
}

// ── 20 flush plate ───────────────────────────────────────────────────────────
fn sdFlush(p: vec3f) -> vec2f {
  let plate = sdBoxR(p - vec3f(0.0, 0.0, 0.006), vec3f(0.124, 0.082, 0.0065), 0.003);
  var b = sdCylZ(p - vec3f(-0.038, 0.0, 0.0145), 0.0335, 0.0045, 0.002);
  b = min(b, sdCylZ(p - vec3f(0.052, 0.0, 0.0145), 0.0215, 0.0045, 0.002));
  return opU(vec2f(plate, 0.0), vec2f(b, 1.0));
}

// ── 21 wall-hung toilet ──────────────────────────────────────────────────────
fn sdToilet(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.265, 0.275), vec3f(0.190, 0.185, 0.280));
  if (bb > 0.09) { return vec2f(bb, 0.0); }
  // lid (slightly crowned) and seat
  let crown = 0.004 * (sq(p.x / 0.18) + sq((p.z - 0.28) / 0.27));
  let pl = max(dPlan(p.x, p.z, 0.181, 0.290, 0.246), 0.062 - p.z);
  let lid = (sdExtrude(pl + 0.009, p.y - 0.4335 + crown, 0.0035) - 0.009) * 0.93;
  let seat = sdExtrude(pl + 0.006, p.y - 0.4115, 0.0032) - 0.0045;
  // bowl
  let v = clamp((0.402 - p.y) / 0.30, 0.0, 1.0);
  let w = 0.1765 - 0.070 * v * v;
  let l = 0.240 - 0.125 * v * v - 0.020 * v;
  let z0 = 0.285 - 0.060 * v;
  let side = max(dPlan(p.x, p.z, w, z0, l), -p.z) * 0.80;
  let under = dot(p - vec3f(0.0, 0.088, 0.0), normalize(vec3f(0.0, -1.0, 0.24)));
  var bowl = smax(side, under * 0.95, 0.085);
  bowl = smax(bowl, p.y - 0.4035, 0.010);
  // hinge block
  let hinge = sdBoxR(p - vec3f(0.0, 0.4225, 0.044), vec3f(0.115, 0.0125, 0.0165), 0.006);
  return opU(vec2f(min(lid, min(seat, hinge)), 1.0), vec2f(bowl, 0.0));
}

// ── 22 waffle bath mat ───────────────────────────────────────────────────────
fn sdMat(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.007, 0.0), vec3f(0.405, 0.0085, 0.27));
  if (bb > 0.05) { return vec2f(bb, 0.0); }
  let w = 0.0016 * (abs(sin(p.x * PI / 0.018)) * abs(sin(p.z * PI / 0.018)));
  let edge = smoothstep(0.012, 0.022, min(0.40 - abs(p.x), 0.265 - abs(p.z)));
  let wav = 0.0012 * sin(p.x * 11.0 + 0.6) * sin(p.z * 9.0);
  return vec2f((sdBoxR(p - vec3f(0.0, 0.0055 + wav, 0.0), vec3f(0.40, 0.0060, 0.265), 0.0045) + w * edge) * 0.75, 0.0);
}

// ── 23 amber pump bottle ─────────────────────────────────────────────────────
fn sdBottle(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.008, 0.104, 0.0), vec3f(0.050, 0.106, 0.038));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  var d = sdCylR(p - vec3f(0.0, 0.064, 0.0), 0.0345, 0.064, 0.009);
  d = smin(d, sdCylR(p - vec3f(0.0, 0.132, 0.0), 0.0135, 0.012, 0.002), 0.022);
  var c = sdCylR(p - vec3f(0.0, 0.149, 0.0), 0.0165, 0.0095, 0.002);
  c = min(c, sdCaps(p, vec3f(0.0, 0.15, 0.0), vec3f(0.0, 0.186, 0.0), 0.0048));
  c = min(c, sdCylR(p - vec3f(0.0, 0.192, 0.0), 0.0125, 0.0085, 0.003));
  c = smin(c, sdCaps(p, vec3f(0.0, 0.196, 0.0), vec3f(0.042, 0.191, 0.0), 0.0050), 0.005);
  return opU(vec2f(d, 0.0), vec2f(c, 1.0));
}

// ── 24 cup with two toothbrushes ─────────────────────────────────────────────
fn brush(p: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ax = normalize(b - a);
  let h = dot(p - a, ax);
  let side = normalize(cross(ax, vec3f(0.0, 0.0, 1.0)));
  let q = vec3f(dot(p - a, side), h, dot(p - a, cross(ax, side)));
  let L = length(b - a);
  let hd = sdBoxR(q - vec3f(0.0, L * 0.5, 0.0), vec3f(0.0028, L * 0.5, 0.0046), 0.0026);
  let br = sdBoxR(q - vec3f(0.0070, L - 0.013, 0.0), vec3f(0.0055, 0.0115, 0.0046), 0.0012);
  return vec2f(min(hd, br), select(0.0, 1.0, br < hd));
}
fn sdCup(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.10, 0.0), vec3f(0.062, 0.105, 0.045));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  let r0 = length(p.xz);
  var d = max(sdCylR(p - vec3f(0.0, 0.049, 0.0), 0.0365, 0.049, 0.0035), -max(r0 - 0.0325, 0.006 - p.y));
  var r = vec2f(d, 0.0);
  let a = brush(p, vec3f(0.018, 0.010, 0.010), vec3f(-0.050, 0.188, -0.012));
  let b = brush(p, vec3f(-0.016, 0.010, -0.012), vec3f(0.026, 0.182, 0.024));
  r = opU(r, vec2f(a.x, 1.0 + a.y * 2.0));
  return opU(r, vec2f(b.x, 2.0 + b.y));
}

// ── 25 mug ───────────────────────────────────────────────────────────────────
fn sdMug(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(-0.014, 0.043, 0.0), vec3f(0.060, 0.046, 0.044));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  let r0 = length(p.xz);
  let rad = 0.0405 + 0.0015 * sin(p.y * 24.0);
  let body = (sdExtrude(r0 - rad + 0.004, p.y - 0.043, 0.039) - 0.004) * 0.97;
  let q = p - vec3f(-0.043, 0.044, 0.0);
  let hr = vec2f(length(vec2f(q.x * 1.05, q.y * 0.82)) - 0.0205, q.z);
  let hd = (length(max(abs(hr) - vec2f(0.0014, 0.0040), vec2f(0.0))) - 0.0022) * 0.85;
  var d = smin(body, max(hd, -(r0 - 0.036)), 0.006);
  d = smax(d, -max(r0 - 0.0365, 0.007 - p.y), 0.003);
  return vec2f(d, 0.0);
}

// ── 26 small bowl ────────────────────────────────────────────────────────────
fn sdBowl(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.024, 0.0), vec3f(0.064, 0.026, 0.064));
  if (bb > 0.05) { return vec2f(bb, 0.0); }
  let r0 = length(p.xz);
  let c = vec2f(r0, p.y - 0.062);
  let sph = abs(length(c) - 0.0600) - 0.0022;
  var d = smax(sph, p.y - 0.046, 0.004);
  d = smin(d, sdCylR(p - vec3f(0.0, 0.005, 0.0), 0.024, 0.005, 0.002), 0.006);
  return vec2f(d * 0.95, 0.0);
}

// ── 27 vase ──────────────────────────────────────────────────────────────────
fn sdVase(p: vec3f) -> vec2f {
  let bb = sdBox(p - vec3f(0.0, 0.092, 0.0), vec3f(0.070, 0.095, 0.070));
  if (bb > 0.06) { return vec2f(bb, 0.0); }
  let h = 0.182;
  let t = clamp(p.y / h, 0.0, 1.0);
  let rr = 0.0330 + 0.0345 * pow(sin(PI * pow(t, 0.92) * 0.985), 1.15);
  let throwing = 0.00016 * sin(p.y * 700.0);
  let r0 = length(p.xz);
  let side = (r0 - rr - throwing) * 0.80;
  var d = smax(side, abs(p.y - h * 0.5) - h * 0.5, 0.006);
  d = smax(d, -max(r0 - rr + 0.0045, 0.03 - p.y) * 0.8, 0.003);
  return vec2f(d, select(0.0, 1.0, r0 < rr - 0.003));
}

// ── 28 floating bulb ─────────────────────────────────────────────────────────
const BULB_R = 0.045;
fn sdBulb(p: vec3f) -> vec2f { return vec2f(length(p) - BULB_R, 1.0); }

// ── object space ─────────────────────────────────────────────────────────────
fn toLocal(i: u32, p: vec3f) -> vec3f {
  let d = p - F.obj[2u * i].xyz;
  let r = F.obj[2u * i + 1u];
  return vec3f(r.x * d.x - r.y * d.z, d.y, r.y * d.x + r.x * d.z);
}
fn dirToLocal(i: u32, d: vec3f) -> vec3f {
  let r = F.obj[2u * i + 1u];
  return vec3f(r.x * d.x - r.y * d.z, d.y, r.y * d.x + r.x * d.z);
}
fn dirToWorld(i: u32, d: vec3f) -> vec3f {
  let r = F.obj[2u * i + 1u];
  return vec3f(r.x * d.x + r.y * d.z, d.y, -r.y * d.x + r.x * d.z);
}

fn pick(r: vec3f, d: vec2f, id: f32) -> vec3f { return select(r, vec3f(d.x, id, d.y), d.x < r.x); }

// Union of the objects enabled in `m`. Returns (distance, object id, part)
fn mapMask(p: vec3f, m: u32) -> vec3f {
  var r = vec3f(1e3, -1.0, 0.0);
  if ((m & 0x000000FFu) != 0u) {
    if ((m & 0x00000001u) != 0u) { r = pick(r, sdWindow(p), 0.0); }
    if ((m & 0x00000002u) != 0u) { r = pick(r, sdDoor(toLocal(1u, p)), 1.0); }
    if ((m & 0x00000004u) != 0u) { r = pick(r, sdTrim(p), 2.0); }
    if ((m & 0x00000008u) != 0u) { r = pick(r, sdVanity(toLocal(3u, p)), 3.0); }
    if ((m & 0x00000010u) != 0u) { r = pick(r, sdBasin(toLocal(4u, p)), 4.0); }
    if ((m & 0x00000020u) != 0u) { r = pick(r, sdMirror(toLocal(5u, p)), 5.0); }
    if ((m & 0x000000C0u) != 0u) {
      // both sconces share one evaluation: use the closer one
      let a = toLocal(6u, p); let b = toLocal(7u, p);
      let first = (m & 0x80u) == 0u || ((m & 0x40u) != 0u && dot(a, a) < dot(b, b));
      r = pick(r, sdSconce(select(b, a, first)), select(7.0, 6.0, first));
    }
  }
  if ((m & 0x0000FF00u) != 0u) {
    if ((m & 0x00000100u) != 0u) { r = pick(r, sdPendant(toLocal(8u, p)), 8.0); }
    if ((m & 0x00000A00u) != 0u) {
      let a = toLocal(9u, p); let b = toLocal(11u, p);
      let first = (m & 0x800u) == 0u || ((m & 0x200u) != 0u && dot(a, a) < dot(b, b));
      r = pick(r, sdTaps(select(b, a, first), select(0.175, 0.165, first), !first, select(0.108, 0.100, first)), select(11.0, 9.0, first));
    }
    if ((m & 0x00000400u) != 0u) { r = pick(r, sdTub(toLocal(10u, p)), 10.0); }
    if ((m & 0x00001000u) != 0u) { r = pick(r, sdTray(toLocal(12u, p)), 12.0); }
    if ((m & 0x00002000u) != 0u) { r = pick(r, sdCandle(toLocal(13u, p)), 13.0); }
    if ((m & 0x00004000u) != 0u) { r = pick(r, sdSoap(toLocal(14u, p)), 14.0); }
    if ((m & 0x00008000u) != 0u) { r = pick(r, sdPlant(toLocal(15u, p)), 15.0); }
  }
  if ((m & 0x00FF0000u) != 0u) {
    if ((m & 0x00010000u) != 0u) { r = pick(r, sdRail(toLocal(16u, p)), 16.0); }
    if ((m & 0x00020000u) != 0u) { r = pick(r, sdStool(toLocal(17u, p)), 17.0); }
    if ((m & 0x00040000u) != 0u) { r = pick(r, sdTowels(toLocal(18u, p)), 18.0); }
    if ((m & 0x00080000u) != 0u) { r = pick(r, sdPaper(toLocal(19u, p)), 19.0); }
    if ((m & 0x00100000u) != 0u) { r = pick(r, sdFlush(toLocal(20u, p)), 20.0); }
    if ((m & 0x00200000u) != 0u) { r = pick(r, sdToilet(toLocal(21u, p)), 21.0); }
    if ((m & 0x00400000u) != 0u) { r = pick(r, sdMat(toLocal(22u, p)), 22.0); }
    if ((m & 0x00800000u) != 0u) { r = pick(r, sdBottle(toLocal(23u, p)), 23.0); }
  }
  if ((m & 0xFF000000u) != 0u) {
    if ((m & 0x01000000u) != 0u) { r = pick(r, sdCup(toLocal(24u, p)), 24.0); }
    if ((m & 0x02000000u) != 0u) { r = pick(r, sdMug(toLocal(25u, p)), 25.0); }
    if ((m & 0x04000000u) != 0u) { r = pick(r, sdBowl(toLocal(26u, p)), 26.0); }
    if ((m & 0x08000000u) != 0u) { r = pick(r, sdVase(toLocal(27u, p)), 27.0); }
    if ((m & 0x10000000u) != 0u) { r = pick(r, sdBulb(toLocal(28u, p)), 28.0); }
  }
  return r;
}
