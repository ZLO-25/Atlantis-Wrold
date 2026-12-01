@group(0) @binding(1) var shT: texture_depth_2d;
@group(0) @binding(2) var shS: sampler_comparison;
@group(0) @binding(3) var lgT: texture_2d<u32>;
@group(0) @binding(4) var<storage, read> lts: array<vec4f>;
@group(0) @binding(5) var<storage, read> boids: array<Boid>;

struct VO {
  @builtin(position) @invariant pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) q: vec4f,
  @location(3) @interpolate(flat) ip: vec4f,
};

struct FI {
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) q: vec4f,
  @location(3) @interpolate(flat) ip: vec4f,
};

@vertex fn vsS(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @location(3) r0: vec4f,
  @location(4) r1: vec4f,
  @location(5) r2: vec4f,
  @location(6) ip: vec4f,
) -> VO {
  var o: VO;
  let w = wpi(p, r0, r1, r2);
  o.wp = w;
  o.n = nmi(n, r0, r1, r2);
  o.pos = g.vp * vec4f(w, 1.0);
  o.q = q;
  o.ip = ip;
  return o;
}

@vertex fn vsP(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @location(3) r0: vec4f,
  @location(4) r1: vec4f,
  @location(5) r2: vec4f,
  @location(6) ip: vec4f,
) -> @builtin(position) @invariant vec4f {
  return g.vp * vec4f(wpi(p, r0, r1, r2), 1.0);
}

@vertex fn vsV(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @location(3) r0: vec4f,
  @location(4) r1: vec4f,
  @location(5) r2: vec4f,
  @location(6) ip: vec4f,
) -> VO {
  var o: VO;
  var w = wpi(p, r0, r1, r2);
  let t = g.cam.w;
  let hq = q.x;
  let ph = w.x * 0.17 + w.z * 0.13;
  let a = ip.w * hq * hq;
  w.x += sin(t * 0.8 + ph + hq * 3.0) * a;
  w.z += cos(t * 0.65 + ph * 1.3 + hq * 2.2) * a;
  o.wp = w;
  o.n = nmi(n, r0, r1, r2);
  o.pos = g.vp * vec4f(w, 1.0);
  o.q = q;
  o.ip = ip;
  return o;
}

fn hv3(n: u32) -> vec3f {
  var x = vec3u(n * 747796405u + 2891336453u, n * 2654435761u + 97u, n * 1597334677u + 13u);
  x = x ^ (x >> vec3u(16u));
  x = x * vec3u(2246822519u, 3266489917u, 668265263u);
  x = x ^ (x >> vec3u(15u));
  x = x * vec3u(1274126177u, 2654435761u, 2246822519u);
  x = x ^ (x >> vec3u(13u));
  return vec3f(x) * 2.3283064e-10;
}

@vertex fn vsF(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @builtin(instance_index) ii: u32,
) -> VO {
  var o: VO;
  let t = g.cam.w;
  let b = boids[ii];
  let p0 = b.pos.xyz;
  let v = b.vel.xyz;
  let spd = length(v);
  let panic = b.vel.w;
  let s = u32(b.pos.w + 0.5) % 6u;
  let B = g.sch[6u + s];
  let h = hv3(ii);

  let f = normalize(select(vec3f(1.0, 0.0, 0.0), v, spd > 0.01));
  let upRef = select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(f.y) > 0.95);
  let sd = normalize(cross(f, upRef));
  let up = cross(sd, f);
  let sz = B.z * (0.8 + 0.5 * h.x) * smoothstep(4.0, 11.0, length(p0 - g.cam.xyz));

  let flutter = 9.0 + spd * 1.1 + panic * 10.0;
  let amp = 0.09 * (1.0 + panic * 0.65);
  var lp = p;
  lp.z += sin(q.x * 6.0 - t * flutter + h.y * 20.0) * amp * q.x * q.x * (1.0 + q.x);

  let w = p0 + (f * lp.x + up * lp.y + sd * lp.z) * sz;
  let nn = normalize(f * n.x + up * n.y + sd * n.z);
  o.wp = w;
  o.n = nn;
  o.pos = g.vp * vec4f(w, 1.0);
  o.q = q;
  o.ip = vec4f(10.0, fract(f32(s) * 0.19 + 0.02), 0.0, 0.0);
  return o;
}

fn mantaPos(id: u32, t: f32) -> vec3f {
  let A = g.sch[12u + id];
  let B = g.sch[20u + id];
  let a = t * B.x + B.y;
  return A.xyz + vec3f(cos(a) * A.w, sin(a * 2.0) * 3.0, sin(a) * A.w * 0.85);
}

@vertex fn vsM(
  @location(0) p: vec3f,
  @location(1) n: vec4f,
  @location(2) q: vec4f,
  @builtin(instance_index) ii: u32,
) -> VO {
  var o: VO;
  let t = g.cam.w;
  let B = g.sch[20u + ii];
  let p0 = mantaPos(ii, t);
  let p1 = mantaPos(ii, t + 0.4);
  var f = normalize(p1 - p0 + vec3f(0.0001, 0.0, 0.0));
  if (B.x < 0.0) {
    f = -f;
  }
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  var lp = p;
  let zz = q.x;
  lp.y += sin(t * 1.3 - zz * 2.2 + B.y) * 1.5 * pow(zz, 1.5);
  let w = p0 + (f * lp.x + up * lp.y + sd * lp.z) * B.z;
  let nn = normalize(f * n.x + up * n.y + sd * n.z);
  o.wp = w;
  o.n = nn;
  o.pos = g.vp * vec4f(w, 1.0);
  o.q = q;
  o.ip = vec4f(11.0, 0.55, 0.0, 0.0);
  return o;
}

fn hh(p: vec3f) -> f32 {
  let q = bitcast<vec3u>(vec3i(floor(p)));
  var h = q.x * 374761393u + q.y * 668265263u + q.z * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32(h ^ (h >> 16u)) * 2.3283064e-10;
}

fn n3(x: vec3f) -> vec4f {
  let i = floor(x);
  let f = fract(x);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = hh(i);
  let b = hh(i + vec3f(1.0, 0.0, 0.0));
  let c = hh(i + vec3f(0.0, 1.0, 0.0));
  let d = hh(i + vec3f(1.0, 1.0, 0.0));
  let e = hh(i + vec3f(0.0, 0.0, 1.0));
  let ff = hh(i + vec3f(1.0, 0.0, 1.0));
  let gg = hh(i + vec3f(0.0, 1.0, 1.0));
  let h = hh(i + vec3f(1.0, 1.0, 1.0));
  let k1 = b - a;
  let k2 = c - a;
  let k3 = e - a;
  let k4 = a - b - c + d;
  let k5 = a - c - e + gg;
  let k6 = a - b - e + ff;
  let k7 = -a + b + c - d + e - ff - gg + h;
  let v = a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
  let dv = du * vec3f(
    k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
    k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
    k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
  );
  return vec4f(v, dv);
}

fn fb(p: vec3f) -> vec4f {
  var s = vec4f(0.0);
  var a = 0.5;
  var q = p;
  var fq = 1.0;
  for (var i = 0; i < 3; i++) {
    let n = n3(q);
    s += a * vec4f(n.x, n.yzw * fq);
    q = q * 2.03 + vec3f(1.7, 9.2, 3.1);
    a *= 0.5;
    fq *= 2.03;
  }
  return s;
}

fn caust(p0: vec2f, t: f32) -> f32 {
  let p = p0 - 6.2831853 * floor(p0 / 6.2831853) - 250.0;
  var i = p;
  var c = 1.0;
  let inten = 0.005;
  for (var n = 0; n < 3; n++) {
    let tt = t * (1.0 - 3.5 / f32(n + 1));
    i = p + vec2f(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2f(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 3.0;
  c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}

fn hc(h: f32) -> vec3f {
  var a = array<vec3f, 8>(
    vec3f(1.0, 0.72, 0.2),
    vec3f(1.0, 0.4, 0.18),
    vec3f(1.0, 0.12, 0.6),
    vec3f(0.55, 0.22, 1.0),
    vec3f(0.18, 0.45, 1.0),
    vec3f(0.1, 0.85, 1.0),
    vec3f(0.2, 1.0, 0.65),
    vec3f(1.0, 0.72, 0.2)
  );
  let x = fract(h) * 7.0;
  let i = i32(x);
  return mix(a[i], a[min(i + 1, 7)], fract(x));
}

fn fogC(d: vec3f, y: f32) -> vec3f {
  let yy = clamp(y / 90.0, 0.0, 1.0);
  let up = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  let deep = vec3f(0.003, 0.008, 0.045);
  let teal = vec3f(0.005, 0.05, 0.11);
  let cy = vec3f(0.09, 0.46, 0.60);
  var c = mix(deep, teal, smoothstep(0.05, 0.8, yy * 0.7 + (up - 0.5) * 0.9 + 0.2));
  c = mix(c, cy, smoothstep(0.62, 1.2, yy * 0.5 + up * 0.8));
  let abyssMix = smoothstep(-10.0, -85.0, y);
  return mix(c, vec3f(0.001, 0.003, 0.015), abyssMix);
}

fn fogA(c: vec3f, wp: vec3f) -> vec3f {
  let d = wp - g.cam.xyz;
  let L = length(d);
  let dir = d / max(L, 0.001);
  let midY = g.cam.y + d.y * 0.5;
  let abyssD = smoothstep(-10.0, -85.0, midY);
  let sig = SIG * mix(1.0, 1.48, abyssD);
  let T = exp(-sig * L);
  let ins = fogC(dir, midY);
  let sl = pow(max(dot(dir, g.sun.xyz), 0.0), 5.0) * (1.0 - abyssD * 0.85);
  return c * T + (ins + vec3f(0.05, 0.16, 0.18) * sl) * (vec3f(1.0) - T);
}

fn sunC(y: f32) -> vec3f {
  let path = max(90.0 - y, 0.0) / max(g.sun.y, 0.3);
  let abyssAtt = mix(1.0, 0.14, smoothstep(-15.0, -85.0, y));
  return vec3f(1.0, 0.93, 0.8) * exp(-vec3f(0.0085, 0.0035, 0.0026) * path) * abyssAtt;
}

fn shad(wp: vec3f, n: vec3f) -> f32 {
  let sp = g.sv * vec4f(wp + n * 0.4, 1.0);
  let uv = vec2f(sp.x * 0.5 + 0.5, 0.5 - sp.y * 0.5);
  if (uv.x < 0.003 || uv.y < 0.003 || uv.x > 0.997 || uv.y > 0.997) {
    return 1.0;
  }
  let z = sp.z + 0.0009;
  let e = 1.0 / f32(textureDimensions(shT).x);
  var s = 0.0;
  s += textureSampleCompareLevel(shT, shS, uv + vec2f(-e, -e), z);
  s += textureSampleCompareLevel(shT, shS, uv + vec2f(e, -e), z);
  s += textureSampleCompareLevel(shT, shS, uv + vec2f(-e, e), z);
  s += textureSampleCompareLevel(shT, shS, uv + vec2f(e, e), z);
  return s * 0.25;
}

fn pln(p: vec3f, n: vec3f) -> vec2f {
  if (abs(n.y) > 0.7) {
    return p.xz;
  }
  let t = normalize(vec2f(-n.z, n.x) + vec2f(0.0001, 0.0));
  return vec2f(dot(p.xz, t), p.y);
}

fn segd(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

fn rune(p: vec2f, t: f32) -> f32 {
  let cs = 1.5;
  let cell = floor(p / cs);
  let f = fract(p / cs) - 0.5;
  if (hh(vec3f(0.0, cell.y, 9.0)) < 0.4) {
    return 0.0;
  }
  if (hh(vec3f(cell, 1.0)) < 0.22) {
    return 0.0;
  }
  var d = 1.0;
  for (var k = 0; k < 12; k++) {
    if (hh(vec3f(cell, f32(k) + 2.0)) > 0.42) {
      continue;
    }
    var a: vec2f;
    var b: vec2f;
    if (k < 6) {
      let j = k / 2;
      let i = k % 2;
      a = vec2f(0.3 * f32(i - 1), 0.3 * f32(j - 1));
      b = a + vec2f(0.3, 0.0);
    } else {
      let m = k - 6;
      let i = m / 2;
      let j = m % 2;
      a = vec2f(0.3 * f32(i - 1), 0.3 * f32(j - 1));
      b = a + vec2f(0.0, 0.3);
    }
    d = min(d, segd(f, a, b));
  }
  let pulse = 0.6 + 0.4 * sin(p.x * 0.7 - t * 2.0 + cell.y * 1.3);
  return (exp(-d * d * 1100.0) + 0.25 * exp(-d * d * 90.0)) * pulse;
}

fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: vec3f) -> vec3f {
  let h = normalize(v + l);
  let nh = max(dot(n, h), 0.0);
  let a = rough * rough;
  let a2 = a * a;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  let D = a2 / (3.14159 * d * d + 1e-5);
  let vh = max(dot(v, h), 0.0);
  let F = f0 + (vec3f(1.0) - f0) * pow(1.0 - vh, 5.0);
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 1e-3);
  let k = a * 0.5;
  return D * F * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k) + 1e-4) * nl;
}

@fragment fn fsM(i: FI, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let wp = i.wp;
  var n = normalize(i.n);
  if (!ff) {
    n = -n;
  }
  let t = g.cam.w;
  let mat = i32(i.ip.x + 0.5);
  let hue = i.ip.y;
  let gl = i.ip.z;
  let rm = i.ip.w;
  let toC = g.cam.xyz - wp;
  let dist = length(toC);
  let vd = toC / max(dist, 0.001);
  let L = g.sun.xyz;

  var alb = vec3f(0.5);
  var em = vec3f(0.0);
  var rough = 0.6;
  var met = 0.0;
  var wrap = 0.0;
  var nn = n;
  var f0 = vec3f(0.04);
  let specK = 1.0;
  let fbn = fb(wp * 0.8);
  let pc = pln(wp, n);
  let lod = exp(-dist * 0.025);
  let gold = (mat == 1) || (mat == 0 && i.q.w > 0.5);
  let ndv = max(dot(n, vd), 0.0);
  let fres = pow(1.0 - ndv, 3.0);
  var rn = 0.0;
  var rcol = vec3f(0.25, 0.95, 1.0);

  if (gold) {
    nn = normalize(n - 0.25 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
    let verd = smoothstep(0.7, 0.9, n3(wp * 0.45 + 3.0).x + 0.2 * fbn.x - 0.1 * n.y) * 0.7;
    alb = mix(vec3f(0.62, 0.31, 0.07) * (0.7 + 0.55 * fbn.x), vec3f(0.10, 0.50, 0.42), verd);
    met = 1.0 - verd * 0.7;
    rough = 0.16 + 0.18 * fbn.x + verd * 0.3;
    f0 = alb;
    rcol = vec3f(1.0, 0.72, 0.25);
  } else if (mat == 0 || mat == 9) {
    nn = normalize(n - 0.30 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
    let base = mix(vec3f(0.74, 0.77, 0.72), vec3f(0.56, 0.70, 0.72), hue);
    let row = floor(pc.y / 1.2);
    let uu = pc.x / 2.4 + row * 0.37;
    let lu = min(fract(uu), 1.0 - fract(uu)) * 2.4;
    let lv = min(fract(pc.y / 1.2), 1.0 - fract(pc.y / 1.2)) * 1.2;
    let jt = (1.0 - smoothstep(0.0, 0.07, min(lu, lv))) * lod;
    alb = base * (0.62 + 0.55 * fbn.x) * (1.0 - 0.5 * jt);
    let alg = smoothstep(0.45, 0.78, n3(wp * 0.22 + 7.0).x * 0.7 + fbn.x * 0.3 + n.y * 0.35 - wp.y * 0.008);
    alb = mix(alb, vec3f(0.10, 0.32, 0.26), alg * 0.65);
    alb *= mix(0.5, 1.0, smoothstep(-35.0, 5.0, wp.y));
    rough = 0.82;
  } else if (mat == 2) {
    let c = hc(hue);
    let ins = n3(wp * 0.4 + vd * 1.6 + vec3f(0.0, t * 0.1, 0.0)).x;
    alb = c * 0.12;
    rough = 0.12;
    f0 = vec3f(0.06);
    let pulse = 0.75 + 0.25 * sin(t * 1.5 + hue * 30.0 + wp.x * 0.05);
    em = (c * gl * pulse * (0.5 + 1.4 * ins * ins + 0.9 * i.q.x * i.q.x + 0.7 * (1.0 - i.q.x)) + c * fres * gl * 0.9) * 0.6 * mix(0.35, 1.0, smoothstep(2.0, 14.0, dist));
    wrap = 0.5;
  } else if (mat == 3) {
    let io = hc(hue + 0.5 * pow(1.0 - ndv, 2.0) + 0.15 * n.y + n3(wp * 0.3).x * 0.2 + i.q.z * 0.12);
    alb = io * io * 0.38;
    rough = 0.3;
    wrap = 0.6;
    f0 = vec3f(0.08);
    em = io * gl * (0.02 + 1.1 * pow(i.q.x, 3.0)) * (0.8 + 0.2 * sin(t * 1.6 + wp.x * 0.3 + wp.z * 0.2)) + io * fres * 0.3 * pow(1.0 - ndv, 2.0);
    nn = normalize(n - 0.2 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
  } else if (mat == 4) {
    nn = normalize(n - 0.55 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
    let sl = 1.0 - n.y;
    let rip = sin(dot(wp.xz, vec2f(0.8, 0.6)) * 1.7 + fbn.x * 7.0) * 0.5 + 0.5;
    let sand = mix(vec3f(0.18, 0.23, 0.21), vec3f(0.31, 0.34, 0.30), rip * 0.45 + fbn.x * 0.55);
    let rock = vec3f(0.16, 0.21, 0.25) * (0.6 + 0.8 * fbn.x);
    let rk = smoothstep(0.28, 0.5, sl + fbn.x * 0.25 - 0.1);
    alb = mix(sand, rock, rk);
    let r = length(wp.xz);
    let pat = n3(wp * 0.07 + vec3f(4.0, 0.0, 2.0)).x;
    let band = smoothstep(52.0, 70.0, r) * (1.0 - smoothstep(135.0, 170.0, r));
    alb = mix(alb, hc(0.2 + pat * 0.35) * 0.38, smoothstep(0.55, 0.72, pat) * (1.0 - rk) * band);
    alb = mix(alb, vec3f(0.07, 0.17, 0.15), smoothstep(0.5, 0.8, n3(wp * 0.3).x) * 0.4 * (1.0 - rk));
    // Darken abyssal basalt sediment below -30m
    let abys = smoothstep(-25.0, -75.0, wp.y);
    alb = mix(alb, vec3f(0.04, 0.06, 0.09) * (0.6 + 0.7 * fbn.x), abys * 0.75);
    rough = 0.9;
  } else if (mat == 5) {
    let s1 = fb(wp * 0.55 + vec3f(0.0, t * 0.35, 0.0));
    let s2 = fb(wp * 0.25 - vec3f(t * 0.15, 0.0, t * 0.1));
    let heat = s1.x * 1.3 + s2.x;
    let pulse = 0.85 + 0.15 * sin(t * 1.7);
    let c = mix(vec3f(1.0, 0.22, 0.02), vec3f(1.0, 0.5, 0.12), smoothstep(0.45, 1.3, heat));
    alb = vec3f(0.0);
    em = c * (3.2 + 3.5 * gl * pulse + 1.5 * fres);
  } else if (mat == 6) {
    let c = hc(hue);
    alb = c * 0.22;
    wrap = 0.6;
    rough = 0.5;
    em = c * gl * (0.05 + 1.2 * pow(i.q.x, 2.4)) * (0.7 + 0.3 * sin(t * 2.0 + wp.x * 0.7 + wp.z * 0.5)) + c * i.q.w * gl * 0.9;
  } else if (mat == 7) {
    nn = normalize(n - 0.45 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
    alb = mix(vec3f(0.12, 0.16, 0.2), vec3f(0.3, 0.36, 0.36), fbn.x) * (0.7 + 0.6 * n3(wp * 0.9).x);
    alb = mix(alb, vec3f(0.09, 0.26, 0.2), smoothstep(0.35, 0.8, n.y * 0.6 + n3(wp * 0.2).x * 0.6) * 0.5);
    rough = 0.85;
  } else if (mat == 8) {
    nn = normalize(n - 0.4 * lod * (fbn.yzw - dot(fbn.yzw, n) * n));
    let gr = n3(vec3f(wp.x * 0.5, wp.y * 6.0, wp.z * 0.5) + wp.zxy * 1.5).x;
    alb = mix(vec3f(0.11, 0.07, 0.045), vec3f(0.24, 0.17, 0.11), gr) * (0.6 + 0.8 * fbn.x);
    let bn = smoothstep(0.5, 0.72, n3(wp * 1.7).x);
    alb = mix(alb, vec3f(0.4, 0.48, 0.45), bn * 0.25);
    alb = mix(alb, vec3f(0.08, 0.30, 0.22), smoothstep(0.4, 0.8, n3(wp * 0.3).x * 0.7 + n.y * 0.4) * 0.6);
    rough = 0.8;
  } else if (mat == 10) {
    let belly = i.q.y;
    let io = hc(hue + 0.3 * fres);
    alb = mix(io * 0.55, vec3f(0.8, 0.88, 0.9), belly);
    met = 0.4;
    rough = 0.25;
    f0 = vec3f(0.5, 0.6, 0.65);
    em = io * 0.7 * (0.6 + 0.4 * sin(t * 2.0 + wp.x * 0.3)) * (0.4 + 0.6 * (1.0 - belly));
    wrap = 0.3;
  } else if (mat == 12) {
    let cl = n3(wp * vec3f(2.0, 0.6, 2.0)).x;
    alb = mix(vec3f(0.35, 0.30, 0.22), vec3f(0.55, 0.5, 0.4), cl) * (0.6 + 0.6 * fbn.x);
    alb = mix(alb, vec3f(0.08, 0.28, 0.22), smoothstep(0.4, 0.8, n3(wp * 0.4).x) * 0.6);
    rough = 0.9;
    wrap = 0.6;
  } else {
    let spot = smoothstep(0.55, 0.7, n3(wp * vec3f(1.4, 1.4, 1.4)).x);
    alb = mix(vec3f(0.025, 0.05, 0.15), vec3f(0.72, 0.76, 0.82), i.q.y) * (1.0 - 0.5 * spot * (1.0 - i.q.y));
    rough = 0.45;
    wrap = 0.3;
    em = vec3f(0.01, 0.03, 0.05) * i.q.y;
  }

  // Runes, Avenue Ley-lines & Astrolabe Awakening
  let awakeAstro = g.q.z;
  let mask = u32(g.q.w + 0.5);
  if (rm > 0.5 && i.q.y > 0.5) {
    if (rm > 2.5) {
      let aveIdx = u32(clamp(round(rm) - 3.0, 0.0, 3.0));
      let awake = (mask & (1u << aveIdx)) != 0u;
      let r = length(wp.xz);
      let axisDist = min(abs(wp.x), abs(wp.z));
      let centerMask = exp(-axisDist * axisDist * 4.5);
      let flow = 0.5 + 0.5 * sin(r * 0.55 + t * select(1.4, 5.2, awake));
      let rPattern = max(rune(pc, t * select(0.7, 2.2, awake)), centerMask * (0.45 + 0.55 * flow));
      if (awake) {
        rn = rPattern * (1.45 + 0.65 * flow) * gl;
        rcol = mix(vec3f(0.22, 0.96, 1.0), vec3f(1.0, 0.78, 0.26), 0.55 + 0.35 * flow);
      } else {
        rn = rPattern * 0.22 * gl;
        rcol = vec3f(0.18, 0.65, 0.82);
      }
    } else if (rm > 1.5) {
      let r = length(wp.xz);
      let ang = atan2(wp.z, wp.x);
      let rl = min(fract(r * 0.25), 1.0 - fract(r * 0.25)) * 4.0;
      let spk = abs(fract(ang * 24.0 / 6.2831853) - 0.5) * r * 0.26;
      rn = exp(-rl * rl * 30.0) * 0.8 + exp(-spk * spk * 60.0) * 0.6 * smoothstep(32.0, 34.0, r);
      rn = max(rn, rune(vec2f(ang * (floor(r / 1.5) * 1.5 + 0.75), r), t * (1.0 + awakeAstro * 1.6)) * 1.3);
      rn *= gl * (1.0 + awakeAstro * 1.15);
      rcol = mix(rcol, vec3f(1.0, 0.78, 0.28), awakeAstro * 0.75);
    } else {
      rn = rune(pc, t * (1.0 + awakeAstro * 0.9)) * gl * (1.0 + awakeAstro * 0.65);
      rcol = mix(rcol, vec3f(1.0, 0.76, 0.28), awakeAstro * 0.4);
    }
  }

  let ndlW = clamp((dot(nn, L) + wrap) / (1.0 + wrap), 0.0, 1.0);
  let sh = shad(wp, n);
  let sunc = sunC(wp.y) * 2.3;
  let q2 = wp.xz - L.xz / max(L.y, 0.25) * wp.y;
  let cp = q2 * 0.75 + 3.0 * sin(q2.yx * 0.13);
  let cR = caust(cp, t * 0.6);
  let cB = caust(cp + vec2f(0.4, 0.25), t * 0.6);
  let cau = vec3f(cR, (cR + cB) * 0.5, cB);
  let cm = mix(0.55, 1.0, clamp(n.y, 0.0, 1.0));
  let sunT = sunc * ndlW * sh * (0.45 + 2.6 * cau * cm);
  let ao = mix(0.55, 1.0, smoothstep(-35.0, 3.5, wp.y)) * (0.75 + 0.5 * fbn.x);
  let amb = mix(vec3f(0.025, 0.07, 0.10), vec3f(0.11, 0.34, 0.42), nn.y * 0.5 + 0.5) * ao * mix(0.16, 0.85, clamp((wp.y + 60.0) / 120.0, 0.0, 1.0));

  var pl = vec3f(0.0);
  let cell = clamp(vec2i(floor((wp.xz + 360.0) / 22.5)), vec2i(0), vec2i(31));
  let idx = textureLoad(lgT, cell, 0);
  for (var k = 0; k < 4; k++) {
    let li = idx[k];
    if (li < 255u) {
      let lp = lts[li * 2u];
      let lc = lts[li * 2u + 1u];
      let d = lp.xyz - wp;
      let dd = length(d);
      let att = pow(clamp(1.0 - dd / lp.w, 0.0, 1.0), 2.0);
      let nl = clamp(dot(nn, d / max(dd, 0.001)) * 0.65 + 0.35, 0.0, 1.0);
      pl += lc.rgb * att * nl;
    }
  }

  // Diver Spotlight [L]
  var spotDiff = vec3f(0.0);
  var spotSpec = vec3f(0.0);
  if (g.fwd.w > 0.005) {
    let sDir = normalize(g.fwd.xyz);
    let toFrag = wp - g.cam.xyz;
    let sDist = length(toFrag);
    let fDir = toFrag / max(sDist, 0.001);
    let cosTheta = dot(fDir, sDir);
    let innerCone = smoothstep(0.915, 0.975, cosTheta);
    let outerCone = smoothstep(0.76, 0.93, cosTheta);
    let cone = innerCone * 0.75 + outerCone * 0.35;
    if (cone > 0.001 && sDist < 145.0) {
      let att = exp(-0.020 * sDist) * (1.0 - smoothstep(105.0, 145.0, sDist));
      let sL = -fDir;
      let sNdl = clamp((dot(nn, sL) + wrap) / (1.0 + wrap), 0.0, 1.0);
      let beamCol = vec3f(0.92, 0.98, 1.0) * 6.5 * g.fwd.w * cone * att;
      spotDiff = beamCol * sNdl;
      spotSpec = ggx(nn, vd, sL, rough, f0) * beamCol * specK;
    }
  }

  let kd = 1.0 - met;
  var col = alb * kd * (sunT + amb + pl + spotDiff);
  let r = reflect(-vd, nn);
  let F = f0 + (vec3f(1.0) - f0) * pow(1.0 - max(dot(nn, vd), 0.0), 5.0);
  let env = fogC(r, wp.y) * 1.5 + vec3f(1.0, 0.9, 0.7) * pow(max(dot(r, L), 0.0), 50.0) * 2.0 * sh;
  col += env * F * (1.0 - rough * 0.65) * specK * mix(1.0, 2.2, met);
  col += ggx(nn, vd, L, rough, f0) * sunc * sh * (0.6 + 2.0 * cau.g) * specK;
  col += spotSpec;
  col += alb * met * (pl * 0.8 + sunT * 0.3 + amb * 0.7 + spotDiff * 0.45);
  col += em;
  col += select(vec3f(0.0), rcol * rn * 1.5, rn > 0.0);

  // Sonar Resonance Wave [F]
  if (g.sonar.w >= 0.0) {
    let sDist = length(wp - g.sonar.xyz);
    let ringD = abs(sDist - g.sonar.w);
    let ring = exp(-ringD * ringD * 0.055) + 0.32 * exp(-ringD * ringD * 0.008);
    let fade = 1.0 - smoothstep(160.0, 260.0, g.sonar.w);
    let pulseCol = mix(vec3f(0.18, 0.92, 1.0), vec3f(1.0, 0.80, 0.28), smoothstep(0.4, 0.9, ring));
    let runeBoost = select(1.0, 2.2, rm > 0.5);
    col += pulseCol * ring * fade * runeBoost * 1.45;
  }

  return vec4f(fogA(col, wp), 1.0);
}

// Sky + Surface
struct SV {
  @builtin(position) pos: vec4f,
  @location(0) nd: vec2f,
};

@vertex fn vsFull(@builtin(vertex_index) vi: u32) -> SV {
  var o: SV;
  let x = f32((vi << 1u) & 2u);
  let y = f32(vi & 2u);
  o.nd = vec2f(x * 2.0 - 1.0, 1.0 - y * 2.0);
  o.pos = vec4f(o.nd.x, o.nd.y, 0.0, 1.0);
  return o;
}

@fragment fn fsSky(i: SV) -> @location(0) vec4f {
  let dir = normalize(g.fwd.xyz + g.rgt.xyz * i.nd.x + g.upv.xyz * i.nd.y);
  let t = g.cam.w;
  var c = fogC(dir, g.cam.y);
  if (dir.y > 0.03) {
    let tt = (90.0 - g.cam.y) / dir.y;
    let sp = g.cam.xz + dir.xz * tt;
    let rp = caust(sp * 0.22, t * 0.5);
    let rp2 = caust(sp * 0.6 + 5.0, t * 0.8);
    let win = smoothstep(0.58, 0.72, dir.y);
    let glare = pow(max(dot(dir, g.sun.xyz), 0.0), 24.0);
    let br = vec3f(0.35, 0.95, 1.0) * (0.9 + 0.9 * rp + 0.5 * rp2) + vec3f(1.0, 0.95, 0.8) * glare * 3.0;
    let T = exp(-SIG * tt * 0.35);
    let surf = mix(fogC(dir, 80.0) * 0.8, br, win);
    c = surf * T + c * (vec3f(1.0) - T);
  }
  return vec4f(c, 1.0);
}

// Particles (Marine Snow + Hydrothermal / Coral Vents)
struct PO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec4f,
  @location(2) wp: vec3f,
  @location(3) smk: f32,
};

fn quad(vi: u32) -> vec2f {
  var cs = array<vec2f, 6>(
    vec2f(-1.0, -1.0),
    vec2f(1.0, -1.0),
    vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0),
    vec2f(1.0, -1.0),
    vec2f(1.0, 1.0)
  );
  return cs[vi];
}

@vertex fn vsSnow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PO {
  var o: PO;
  let t = g.cam.w;
  let h = hv3(ii);
  let h2 = hv3(ii + 77777u);
  let s = 64.0;
  let rel = fract(h - g.cam.xyz / s + (vec3f(0.35, -0.14, 0.22) + (h2 - 0.5) * 0.25) * t / s) - 0.5;
  let w = g.cam.xyz + rel * s;
  let fade = 1.0 - smoothstep(0.38, 0.5, max(abs(rel.x), max(abs(rel.y), abs(rel.z))));
  let sz = 0.012 + 0.028 * h.y;
  let c = quad(vi);
  let r = normalize(g.rgt.xyz);
  let u = normalize(g.upv.xyz);
  let wp = w + (r * c.x + u * c.y) * sz;
  o.pos = g.vp * vec4f(wp, 1.0);
  o.uv = c;
  o.wp = wp;
  o.col = vec4f(vec3f(0.5, 0.85, 0.95) * (0.35 + 0.65 * h2.x * h2.x) * fade * (0.7 + 0.3 * sin(t * 2.0 + h.x * 80.0)), 1.0);
  o.smk = 0.0;
  return o;
}

@vertex fn vsBub(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PO {
  var o: PO;
  let t = g.cam.w;
  let h = hv3(ii);
  let v = g.sch[28u + (ii % 16u)];
  let isSmoker = v.w > 0.5;
  let riseH = select(65.0, 52.0, isSmoker);
  let speed = select(0.05 + 0.04 * h.y, 0.09 + 0.07 * h.y, isSmoker);
  let y = fract(h.x + t * speed) * riseH;
  let spread = select(3.0, 1.4 + y * 0.16, isSmoker);
  let sway = select(1.0 + y * 0.04, 1.5 + y * 0.08, isSmoker);
  let w = v.xyz + vec3f(
    (h.y - 0.5) * spread + sin(t * 1.3 + h.z * 50.0) * 0.5 * sway,
    y,
    (h.z - 0.5) * spread + cos(t * 1.1 + h.y * 50.0) * 0.5 * sway
  );
  let sz = select((0.07 + 0.2 * h.z * h.z) * (1.0 + y * 0.01), (0.28 + 0.55 * h.z) * (0.85 + y * 0.035), isSmoker);
  let c = quad(vi);
  let r = normalize(g.rgt.xyz);
  let u = normalize(g.upv.xyz);
  let wp = w + (r * c.x + u * c.y) * sz;
  o.pos = g.vp * vec4f(wp, 1.0);
  o.uv = c;
  o.wp = wp;
  let lifeFade = smoothstep(0.0, 1.5, y) * (1.0 - smoothstep(riseH * 0.72, riseH, y));
  o.col = vec4f(1.0, 1.0, 1.0, lifeFade);
  o.smk = select(0.0, clamp(1.0 - y / 18.0, 0.12, 1.0), isSmoker);
  return o;
}

@fragment fn fsSnow(i: PO) -> @location(0) vec4f {
  let d = length(i.uv);
  if (d > 1.0) {
    discard;
  }
  let a = smoothstep(1.0, 0.1, d);
  let T = exp(-SIG * length(i.wp - g.cam.xyz));
  return vec4f(i.col.rgb * a * T * 0.8, 0.0);
}

@fragment fn fsBub(i: PO) -> @location(0) vec4f {
  let d = length(i.uv);
  if (d > 1.0) {
    discard;
  }
  let T = exp(-SIG * length(i.wp - g.cam.xyz));
  if (i.smk > 0.01) {
    let soft = smoothstep(1.0, 0.05, d);
    let ember = pow(i.smk, 2.0);
    let plumeCol = mix(vec3f(0.06, 0.14, 0.22), vec3f(1.0, 0.42, 0.10) * 1.4, ember);
    return vec4f(plumeCol * soft * T * i.col.a * 0.55, 0.0);
  }
  let ring = smoothstep(0.55, 0.95, d) * smoothstep(1.0, 0.9, d);
  let hl = exp(-dot(i.uv - vec2f(-0.4, 0.4), i.uv - vec2f(-0.4, 0.4)) * 18.0);
  return vec4f((vec3f(0.5, 0.85, 1.0) * (0.1 + ring * 0.55) + vec3f(1.0) * hl * 0.9) * T * i.col.a, 0.0);
}
