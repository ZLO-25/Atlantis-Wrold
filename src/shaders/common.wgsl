struct G {
  vp: mat4x4f,             // floats 0..15
  sv: mat4x4f,             // floats 16..31
  cam: vec4f,              // floats 32..35 (xyz: camPos, w: time t)
  fwd: vec4f,              // floats 36..39 (xyz: camFwd, w: spotlight intensity 0..1)
  rgt: vec4f,              // floats 40..43
  upv: vec4f,              // floats 44..47
  sun: vec4f,              // floats 48..51 (xyz: sun dir, w: raySteps)
  k: vec4f,                // floats 52..55 (xy: DRS scale uw/W, uh/H; z: near; w: far)
  q: vec4f,                // floats 56..59 (x: rayK, y: bloomK, z: astrolabeAwake 0..1, w: conduitBitmask f32)
  sonar: vec4f,            // floats 60..63 (xyz: sonar origin, w: sonar radius, < 0 when inactive)
  sch: array<vec4f, 44>,   // floats 64..239:
                           //   0..5: 6 fish schools A [x,y,z,radius]
                           //   6..11: 6 fish schools B [speed,phase,scale,spread]
                           //   12..19: 8 mantas A [x,y,z,orbitR]
                           //   20..27: 8 mantas B [speed,phase,scale,0]
                           //   28..43: 16 hydrothermal/coral vents [x,y,z,isBlackSmoker]
};

struct Boid {
  pos: vec4f,
  vel: vec4f,
};

@group(0) @binding(0) var<uniform> g: G;

const SIG = vec3f(0.036, 0.0145, 0.0098);

fn wpi(p: vec3f, r0: vec4f, r1: vec4f, r2: vec4f) -> vec3f {
  let h = vec4f(p, 1.0);
  return vec3f(dot(r0, h), dot(r1, h), dot(r2, h));
}

fn nmi(n: vec4f, r0: vec4f, r1: vec4f, r2: vec4f) -> vec3f {
  return normalize(vec3f(dot(r0.xyz, n.xyz), dot(r1.xyz, n.xyz), dot(r2.xyz, n.xyz)));
}
