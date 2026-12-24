// Projection, exposure and tone curve are those of the full version (camera.wgsl,
// present.wgsl, Post.js), so that both look alike.
export const VERT = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); uv = p; gl_Position = vec4(p, 0.0, 1.0); }`;

const each = (f) => [0, 1, 2, 3, 4, 5].map((i) => `if (count > ${i}) { ${f(i)} }`).join('\n  ');
export const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 uv; out vec4 o;
uniform sampler2D L[6]; uniform sampler2D D[6]; uniform sampler2D slots;
uniform vec3 R, U, W, tint[6], delta[32], wb, veil; uniform vec4 cam, size, look; uniform vec2 scale[6], range[6]; uniform int count, metal;

vec3 dec(vec3 c, float top) { return (exp2(c * top) - 1.0) / 16.0; }
float max3(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec3 ray() {
  vec2 q = uv * vec2(cam.x, 1.0) * cam.y; float r = length(q), th = atan(cam.z * r) / cam.z;
  vec2 v = q * (r < 1e-5 ? 1.0 : sin(th) / r); return R * v.x + U * v.y + W * cos(th);
}
// direction → face number, position on that face −1 … 1 (order of tools/bake-pano.mjs)
vec3 face(vec3 d) {
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z) return d.x > 0.0 ? vec3(-d.z, d.y, 0.0) / vec3(a.x, a.x, 1.0) : vec3(d.z, d.y, a.x) / a.x;
  if (a.y >= a.z) return d.y > 0.0 ? vec3(d.x, -d.z, 2.0 * a.y) / a.y : vec3(d.x, d.z, 3.0 * a.y) / a.y;
  return d.z > 0.0 ? vec3(d.x, d.y, 4.0 * a.z) / a.z : vec3(-d.x, d.y, 5.0 * a.z) / a.z;
}
vec3 agx(vec3 c) {
  const mat3 toRec = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956), toRgb = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 I = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 O = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  c = clamp((log2(max(I * (toRec * c), vec3(1e-10))) + 12.47393) / 16.499999, 0.0, 1.0);
  vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  return clamp(toRgb * pow(max(O * c, vec3(0.0)), vec3(2.2)), 0.0, 1.0);
}
void main() {
  vec3 f = face(ray()); f.z = floor(f.z + 0.5); float n = size.x, m = size.z; vec2 cell = vec2(mod(f.z, 3.0), floor(f.z / 3.0 + 0.01)), p = vec2(f.x, -f.y) * (n - 2.0 * size.y) / n;
  vec2 px = (p * 0.5 + 0.5) * n, a = (cell * n + px) / vec2(3.0 * n, 2.0 * n);
  // the small maps were rendered with the same margin in pixels, not in angle
  vec2 pd = (vec2(f.x, -f.y) * (m - 2.0 * size.y) / m * 0.5 + 0.5) * m, b = (cell * m + pd) / vec2(3.0 * m, 2.0 * m);
  vec3 l = vec3(0.0), d = vec3(0.0);
  ${each((i) => `l += dec(textureLod(L[${i}], a, 0.0).rgb, range[${i}].x) * tint[${i}] * scale[${i}].x; d += dec(textureLod(D[${i}], b, 0.0).rgb, range[${i}].y) * tint[${i}] * scale[${i}].y;`)}
  // new colours: which setting do the four surrounding pixels belong to?
  vec2 g = px - 0.5, i = floor(g), t = g - i; vec3 add = vec3(0.0), mul = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec2 e = vec2(float(k & 1), float(k >> 1)); vec2 s = texelFetch(slots, ivec2(cell * n + clamp(i + e, vec2(0.0), vec2(n - 1.0))), 0).rg;
    float w = (e.x > 0.5 ? t.x : 1.0 - t.x) * (e.y > 0.5 ? t.y : 1.0 - t.y); int id = int(s.r * 255.0 / 8.0 + 0.5); float c = s.g * 255.0 / 248.0;
    if (id == 0) mul += w; else if (id == metal) mul += w * mix(vec3(1.0), delta[id], min(c * 1.15, 1.0)); else { mul += w; add += delta[id] * c * w; }
  }
  vec3 c = (max(l * mul + d * add, vec3(0.0)) + veil) * look.x * wb;
  float rods = 0.80 * (1.0 - smoothstep(-5.05, -4.10, log2(max(look.y, 1e-9)) * 0.30103));
  c = mix(c, dot(c, vec3(0.06, 0.56, 0.38)) * vec3(0.62, 0.80, 1.22), rods);
  vec2 q = uv * 0.5; c *= 1.0 - smoothstep(0.25, 0.95, dot(q, q) * 2.2) * 0.22;
  c = pow(agx(c), vec3(1.0 / 2.2)); c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.04);
  c += c * (1.0 - c) * (c * 2.0 - 0.94) * 0.62;
  c += (fract(sin(dot(gl_FragCoord.xy + look.z, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
