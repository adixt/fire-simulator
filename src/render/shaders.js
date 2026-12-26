export const GLSL_UTILS = `
vec3 blackbody(float tNorm) {
  float t = clamp(tNorm, 0.0, 1.0);
  if (t < 0.14) return vec3(0.0);
  float x = (t - 0.14) / 0.86;
  vec3 c1 = vec3(0.65, 0.04, 0.0);
  vec3 c2 = vec3(1.0, 0.38, 0.02);
  vec3 c3 = vec3(1.0, 0.88, 0.42);
  vec3 c4 = vec3(1.45, 1.45, 1.25);
  if (x < 0.35) return mix(vec3(0.0), c1, x / 0.35);
  if (x < 0.68) return mix(c1, c2, (x - 0.35) / 0.33);
  if (x < 0.88) return mix(c2, c3, (x - 0.68) / 0.20);
  return mix(c3, c4, (x - 0.88) / 0.12);
}

vec3 flirIronbow(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.03, 0.02, 0.14);
  vec3 c1 = vec3(0.32, 0.04, 0.48);
  vec3 c2 = vec3(0.82, 0.16, 0.25);
  vec3 c3 = vec3(0.98, 0.66, 0.08);
  vec3 c4 = vec3(1.15, 1.15, 1.08);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.78) return mix(c2, c3, (t - 0.50) / 0.28);
  return mix(c3, c4, (t - 0.78) / 0.22);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;
