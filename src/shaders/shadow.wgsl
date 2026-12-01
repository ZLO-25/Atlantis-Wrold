@vertex fn vsSh(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @location(3) r0: vec4f,
  @location(4) r1: vec4f,
  @location(5) r2: vec4f,
  @location(6) ip: vec4f,
) -> @builtin(position) vec4f {
  return g.sv * vec4f(wpi(p, r0, r1, r2), 1.0);
}
