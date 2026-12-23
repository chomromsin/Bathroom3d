// camera.wgsl — wide "human eye" projection. k = 1 is rectilinear, 0.5 is
// stereographic; values between keep a wide view without stretched corners.
fn camRay(uv: vec2f) -> vec3f {
  let k = F.camRight.w; let s = F.camUp.w; let asp = F.camFwd.w;
  let q = vec2f((uv.x * 2.0 - 1.0) * asp, 1.0 - uv.y * 2.0) * s;
  let r = length(q);
  let th = atan(k * r) / k;
  let v = q * select(sin(th) / max(r, 1e-6), 1.0, r < 1e-5);
  return normalize(F.camRight.xyz * v.x + F.camUp.xyz * v.y + F.camFwd.xyz * cos(th));
}
// direction from a camera → uv, x < -5 when behind it
fn camProj(d: vec3f, R: vec4f, U: vec4f, W: vec4f) -> vec2f {
  let v = vec3f(dot(d, R.xyz), dot(d, U.xyz), dot(d, W.xyz));
  let l = length(v.xy);
  let th = atan2(l, v.z);
  if (th * R.w > 1.45) { return vec2f(-10.0); }
  let q = v.xy * (tan(R.w * th) / (R.w * max(l, 1e-7)));
  return vec2f(q.x / (U.w * W.w) * 0.5 + 0.5, 0.5 - 0.5 * q.y / U.w);
}
