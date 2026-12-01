@group(0) @binding(1) var<storage, read> boidsIn: array<Boid>;
@group(0) @binding(2) var<storage, read_write> boidsOut: array<Boid>;
@group(0) @binding(3) var<uniform> sim: vec4f; // x: dt, y: activeCount, z: timeSec, w: sonarActive

fn fh_i(a: i32, b: i32, c: i32) -> f32 {
  var h = bitcast<u32>(a) * 374761393u + bitcast<u32>(b) * 668265263u + bitcast<u32>(c) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32(h ^ (h >> 16u)) * 2.3283064e-10;
}

fn vn2(x: f32, z: f32) -> f32 {
  let ix = i32(floor(x));
  let iz = i32(floor(z));
  var fx = x - f32(ix);
  var fz = z - f32(iz);
  fx = fx * fx * (3.0 - 2.0 * fx);
  fz = fz * fz * (3.0 - 2.0 * fz);
  let c0 = 91;
  let h00 = fh_i(ix, 0, iz + c0);
  let h10 = fh_i(ix + 1, 0, iz + c0);
  let h01 = fh_i(ix, 0, iz + 1 + c0);
  let h11 = fh_i(ix + 1, 0, iz + 1 + c0);
  return mix(mix(h00, h10, fx), mix(h01, h11, fx), fz);
}

fn fbm2(x: f32, z: f32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var cx = x;
  var cz = z;
  for (var i = 0; i < 5; i++) {
    s += a * vn2(cx, cz);
    cx = cx * 2.02 + 17.3;
    cz = cz * 2.02 + 9.1;
    a *= 0.5;
  }
  return s;
}

fn terrainY(x: f32, z: f32) -> f32 {
  let r = length(vec2f(x, z));
  var h = (fbm2(x * 0.012, z * 0.012) - 0.4) * 7.0 * smoothstep(50.0, 85.0, r);
  let ringD = (r - 85.0) / 4.5;
  h -= 3.4 * exp(-ringD * ringD);
  let a = smoothstep(168.0, 225.0, r);
  h += a * a * (8.0 + 75.0 * pow(max(fbm2(x * 0.008 + 5.0, z * 0.008 - 3.0), 0.0), 2.4));
  h += smoothstep(165.0, 185.0, r) * (fbm2(x * 0.05, z * 0.05) - 0.4) * 4.0;

  var d = length(vec2f(x - 57.0, z - 100.0));
  h = mix(-8.0, h, smoothstep(13.0, 36.0, d));
  d = length(vec2f(x - 57.0, z + 100.0));
  h = mix(0.0, h, smoothstep(22.0, 40.0, d));
  d = length(vec2f(x + 113.0, z - 113.0));
  h += 3.2 * exp(-(d * d) / 400.0);

  if (r > 176.0) {
    let rMask = smoothstep(176.0, 208.0, r) * (1.0 - smoothstep(315.0, 355.0, r));
    let ang = atan2(z, x);
    let rArc = 250.0 + 18.0 * sin(ang * 3.0 + 0.7);
    let diff = ang + 1.88;
    let dAng = abs(atan2(sin(diff), cos(diff)));
    let arcMask = 1.0 - smoothstep(0.32, 0.72, dAng);
    let rw = (r - rArc) / 42.0;
    let radWidthMask = exp(-rw * rw);
    let trenchFactor = rMask * arcMask * radWidthMask;
    if (trenchFactor > 0.0) {
      let floorNoise = -95.0 + 3.5 * (fbm2(x * 0.04, z * 0.04) - 0.5);
      h = mix(h, floorNoise, clamp(trenchFactor * 1.15, 0.0, 1.0));
    }
    let dAbyss = length(vec2f(x + 78.0, z + 245.0));
    if (dAbyss < 24.0) {
      h = mix(-95.0, h, smoothstep(11.0, 24.0, dAbyss));
    }
  }
  return h;
}

@compute @workgroup_size(64)
fn computeBoids(@builtin(global_invocation_id) gid: vec3u) {
  let count = u32(sim.y + 0.5);
  if (gid.x >= count || count == 0u) {
    return;
  }

  let dt = clamp(sim.x, 0.001, 0.05);
  let t = sim.z;
  let b = boidsIn[gid.x];
  let pos = b.pos.xyz;
  var vel = b.vel.xyz;
  var panic = b.vel.w;

  let schoolIdx = u32(b.pos.w + 0.5) % 6u;
  let A = g.sch[schoolIdx];
  let B = g.sch[6u + schoolIdx];
  let a = t * B.x + B.y;
  let schoolCenter = A.xyz + vec3f(
    cos(a) * A.w,
    sin(a * 1.7 + B.y) * A.w * 0.14,
    sin(a) * A.w * 0.8
  );

  var sep = vec3f(0.0);
  var ali = vec3f(0.0);
  var coh = vec3f(0.0);
  var nCount = 0.0;

  for (var step = 1u; step <= 8u; step++) {
    let ni = (gid.x + step * 73u + 17u) % count;
    let nb = boidsIn[ni];
    let diff = pos - nb.pos.xyz;
    let d = length(diff);
    if (d > 0.001 && d < 18.0) {
      if (d < 2.2) {
        sep += (diff / d) * (2.2 - d) * 5.2;
      }
      ali += nb.vel.xyz;
      coh += nb.pos.xyz;
      nCount += 1.0;
    }
  }

  var force = vec3f(0.0);
  let toTarget = schoolCenter - pos;
  let tgtDist = length(toTarget);
  let spreadScale = max(B.w * 0.12, 0.7);
  force += toTarget * (0.52 / spreadScale);

  // Subtle orbital tangency around school center
  let orbitTan = normalize(vec3f(-sin(a), 0.0, cos(a)) + vec3f(0.0001, 0.0, 0.0));
  force += orbitTan * (1.8 / (1.0 + tgtDist * 0.04));

  force += sep * 2.2;
  if (nCount > 0.0) {
    let avgVel = ali / nCount;
    let avgPos = coh / nCount;
    force += (avgVel - vel) * 0.85;
    force += (avgPos - pos) * 0.45;
  }

  // Player proximity repulsion
  let toCam = pos - g.cam.xyz;
  let camDist = length(toCam);
  if (camDist < 18.0) {
    let away = toCam / max(camDist, 0.05);
    let strength = 1.0 - camDist / 18.0;
    force += away * (38.0 * strength * strength + 14.0 * strength);
    panic = min(1.0, max(panic, strength * 1.15));
  }

  // Sonar curiosity [F]
  if (g.sonar.w > 0.0 || sim.w > 0.5) {
    if (g.sonar.w > 0.0) {
      let toSonar = pos - g.sonar.xyz;
      let sd = length(toSonar);
      let waveDist = abs(sd - g.sonar.w);
      if (waveDist < 28.0 && sd > 0.5) {
        let sDir = -toSonar / sd;
        let swirl = normalize(cross(vec3f(0.0, 1.0, 0.0), sDir) + vec3f(0.001, 0.0, 0.0));
        let cur = 1.0 - waveDist / 28.0;
        force += (sDir * 11.0 + swirl * 15.0) * cur;
      }
    }
  }

  // Terrain floor & water surface boundary avoidance
  let floorY = terrainY(pos.x, pos.z) + 2.2;
  if (pos.y < floorY) {
    force.y += (floorY - pos.y) * 20.0;
  }
  if (pos.y > 76.0) {
    force.y -= (pos.y - 76.0) * 16.0;
  }

  // Soft outer basin containment
  let rHoriz = length(pos.xz);
  if (rHoriz > 325.0) {
    let rOver = rHoriz - 325.0;
    force.x -= (pos.x / rHoriz) * rOver * 1.8;
    force.z -= (pos.z / rHoriz) * rOver * 1.8;
  }

  vel += force * dt;
  let spd = length(vel);
  let maxSpd = mix(12.5, 22.0, panic);
  let clampedSpd = clamp(spd, 3.5, maxSpd);
  vel = (vel / max(spd, 0.01)) * clampedSpd;

  var nextPos = pos + vel * dt;
  nextPos.y = clamp(nextPos.y, floorY - 0.4, 80.0);
  panic = max(0.0, panic - dt * 0.45);

  boidsOut[gid.x] = Boid(vec4f(nextPos, b.pos.w), vec4f(vel, panic));
}
