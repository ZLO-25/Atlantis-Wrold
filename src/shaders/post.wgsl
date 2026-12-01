@group(0) @binding(1) var hdrT: texture_2d<f32>;
@group(0) @binding(2) var depT: texture_depth_2d;
@group(0) @binding(3) var shT: texture_depth_2d;
@group(0) @binding(4) var shS: sampler_comparison;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var srcT: texture_2d<f32>;
@group(0) @binding(7) var rayT: texture_2d<f32>;
@group(0) @binding(8) var blmT: texture_2d<f32>;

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

fn ign(p: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

@fragment fn fsRays(i: SV) -> @location(0) vec4f {
  let uv = vec2f(i.nd.x * 0.5 + 0.5, 0.5 - i.nd.y * 0.5);
  let dim = vec2f(textureDimensions(depT));
  let pix = vec2i(clamp(uv * g.k.xy * dim, vec2f(0.0), dim - vec2f(1.0)));
  let d = textureLoad(depT, pix, 0);
  let n = g.k.z;
  let f = g.k.w;
  let ze = n * f / (n + d * (f - n));

  let dv = g.fwd.xyz + g.rgt.xyz * i.nd.x + g.upv.xyz * i.nd.y;
  let dl = length(dv);
  let dn = dv / max(dl, 0.0001);
  let smax = min(ze, 190.0 / max(dl, 0.0001));
  let steps = max(i32(g.sun.w), 1);
  let jit = ign(i.pos.xy + vec2f(g.cam.w * 37.0, g.cam.w * 17.0));
  let L = g.sun.xyz;
  var acc = 0.0;
  let t = g.cam.w;

  for (var k = 0; k < steps; k++) {
    let s = smax * (f32(k) + jit) / f32(steps);
    let p = g.cam.xyz + dv * s;
    let sp = g.sv * vec4f(p, 1.0);
    let suv = vec2f(sp.x * 0.5 + 0.5, 0.5 - sp.y * 0.5);
    var lit = 1.0;
    if (suv.x > 0.0 && suv.y > 0.0 && suv.x < 1.0 && suv.y < 1.0) {
      lit = textureSampleCompareLevel(shT, shS, suv, sp.z + 0.001);
    }
    let q2 = p.xz - L.xz / max(L.y, 0.25) * p.y;
    let pp = q2 * 0.22;
    let cs = 0.05 + 3.2 * pow(caust(pp, t * 0.35), 0.8) + 1.2 * caust(pp * 2.3 + 7.0, t * 0.5);
    let wd = exp(-0.022 * max(90.0 - p.y, 0.0));
    let tc = exp(-0.0125 * s * dl);
    acc += lit * cs * wd * tc;
  }

  acc *= smax * dl / f32(steps);
  let ph = 0.35 + 1.4 * pow(max(dot(dn, L), 0.0), 4.0);
  let rv = acc * ph * 0.036 * g.q.x;
  var outCol = vec3f(0.30, 0.80, 0.86) * rv * rv * 4.0;

  // Diver spotlight near-field volumetric cone contribution
  if (g.fwd.w > 0.01) {
    let sDir = normalize(g.fwd.xyz);
    let rNrm = normalize(g.rgt.xyz);
    let uNrm = normalize(g.upv.xyz);
    let spotOrg = g.cam.xyz + rNrm * 0.34 - uNrm * 0.26;
    let maxSpotDist = min(ze * dl, 48.0);
    let spotSteps = 8;
    var sAcc = 0.0;
    for (var k = 0; k < spotSteps; k++) {
      let dist = 0.8 + (maxSpotDist - 0.8) * (f32(k) + jit) / f32(spotSteps);
      let p = g.cam.xyz + dn * dist;
      let toP = p - spotOrg;
      let pLen = length(toP);
      let cosT = dot(toP / max(pLen, 0.001), sDir);
      let cone = smoothstep(0.84, 0.96, cosT);
      let scatter = exp(-0.042 * dist) * cone;
      sAcc += scatter;
    }
    sAcc *= (maxSpotDist / f32(spotSteps));
    outCol += vec3f(0.45, 0.88, 0.98) * sAcc * 0.014 * g.fwd.w * g.q.x;
  }

  return vec4f(outCol, 1.0);
}

fn tapH(uv: vec2f) -> vec3f {
  let m = g.k.xy;
  let dim = vec2f(textureDimensions(hdrT));
  let e = 0.5 / dim;
  return textureSampleLevel(hdrT, smp, clamp(uv * m, e, m - e), 0.0).rgb;
}

@fragment fn fsDown0(i: SV) -> @location(0) vec4f {
  let uv = vec2f(i.nd.x * 0.5 + 0.5, 0.5 - i.nd.y * 0.5);
  let tx = 1.0 / vec2f(textureDimensions(hdrT)) / g.k.xy;
  var c = vec3f(0.0);
  c += tapH(uv + tx * vec2f(-1.0, -1.0));
  c += tapH(uv + tx * vec2f(1.0, -1.0));
  c += tapH(uv + tx * vec2f(-1.0, 1.0));
  c += tapH(uv + tx * vec2f(1.0, 1.0));
  c *= 0.25;
  let br = max(c.r, max(c.g, c.b));
  let w = max(br - 1.0, 0.0) / max(br, 1e-4);
  return vec4f(min(c * w, vec3f(60.0)), 1.0);
}

fn sr(uv: vec2f) -> vec3f {
  return textureSampleLevel(srcT, smp, uv, 0.0).rgb;
}

@fragment fn fsDown(i: SV) -> @location(0) vec4f {
  let uv = vec2f(i.nd.x * 0.5 + 0.5, 0.5 - i.nd.y * 0.5);
  let tx = 1.0 / vec2f(textureDimensions(srcT));
  var c = sr(uv) * 0.125;
  c += sr(uv + tx * vec2f(-2.0, -2.0)) * 0.03125 + sr(uv + tx * vec2f(2.0, -2.0)) * 0.03125
     + sr(uv + tx * vec2f(-2.0, 2.0)) * 0.03125 + sr(uv + tx * vec2f(2.0, 2.0)) * 0.03125;
  c += sr(uv + tx * vec2f(-2.0, 0.0)) * 0.0625 + sr(uv + tx * vec2f(2.0, 0.0)) * 0.0625
     + sr(uv + tx * vec2f(0.0, -2.0)) * 0.0625 + sr(uv + tx * vec2f(0.0, 2.0)) * 0.0625;
  c += sr(uv + tx * vec2f(-1.0, -1.0)) * 0.125 + sr(uv + tx * vec2f(1.0, -1.0)) * 0.125
     + sr(uv + tx * vec2f(-1.0, 1.0)) * 0.125 + sr(uv + tx * vec2f(1.0, 1.0)) * 0.125;
  return vec4f(c, 1.0);
}

@fragment fn fsUp(i: SV) -> @location(0) vec4f {
  let uv = vec2f(i.nd.x * 0.5 + 0.5, 0.5 - i.nd.y * 0.5);
  let tx = 1.0 / vec2f(textureDimensions(srcT));
  var c = sr(uv) * 4.0;
  c += sr(uv + tx * vec2f(-1.0, 0.0)) * 2.0 + sr(uv + tx * vec2f(1.0, 0.0)) * 2.0
     + sr(uv + tx * vec2f(0.0, -1.0)) * 2.0 + sr(uv + tx * vec2f(0.0, 1.0)) * 2.0;
  c += sr(uv + tx * vec2f(-1.0, -1.0)) + sr(uv + tx * vec2f(1.0, -1.0))
     + sr(uv + tx * vec2f(-1.0, 1.0)) + sr(uv + tx * vec2f(1.0, 1.0));
  return vec4f(c / 16.0 * 0.75, 1.0);
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

fn lum(c: vec3f) -> f32 {
  return dot(c, vec3f(0.299, 0.587, 0.114));
}

@fragment fn fsComp(i: SV) -> @location(0) vec4f {
  let uv = vec2f(i.nd.x * 0.5 + 0.5, 0.5 - i.nd.y * 0.5);
  let dim = vec2f(textureDimensions(hdrT));
  let px = 1.0 / (dim * g.k.xy);
  let awake = g.q.z;
  let ex = 1.1 + 0.07 * awake;
  let blRaw = textureSampleLevel(blmT, smp, uv, 0.0).rgb;
  let goldShimmer = mix(vec3f(1.0), vec3f(1.12, 1.0, 0.80), awake * 0.45);
  let bl = blRaw * 0.55 * g.q.y * goldShimmer;
  let rp = 2.6 / vec2f(textureDimensions(rayT));
  let ry = (
    textureSampleLevel(rayT, smp, uv + vec2f(rp.x, rp.y), 0.0).rgb +
    textureSampleLevel(rayT, smp, uv + vec2f(-rp.x, rp.y), 0.0).rgb +
    textureSampleLevel(rayT, smp, uv + vec2f(rp.x, -rp.y), 0.0).rgb +
    textureSampleLevel(rayT, smp, uv + vec2f(-rp.x, -rp.y), 0.0).rgb
  ) * 0.25;

  let c0 = tapH(uv) + bl + ry;
  let tc = aces(c0 * ex);
  let cN = aces((tapH(uv + vec2f(0.0, -px.y)) + bl + ry) * ex);
  let cS = aces((tapH(uv + vec2f(0.0, px.y)) + bl + ry) * ex);
  let cE = aces((tapH(uv + vec2f(px.x, 0.0)) + bl + ry) * ex);
  let cW = aces((tapH(uv + vec2f(-px.x, 0.0)) + bl + ry) * ex);
  let lo = min(lum(tc), min(min(lum(cN), lum(cS)), min(lum(cE), lum(cW))));
  let hi = max(lum(tc), max(max(lum(cN), lum(cS)), max(lum(cE), lum(cW))));
  let ct = hi - lo;
  let aa = clamp((ct - 0.05) * 3.0, 0.0, 0.7);
  var o = mix(tc, (tc + cN + cS + cE + cW) * 0.2, aa);

  let v = i.nd * 0.5;
  o *= 1.0 - 0.55 * dot(v, v) * 1.6;
  o = pow(o, vec3f(1.0 / 2.2));
  let nz = fract(sin(dot(i.pos.xy + g.cam.w * 60.0, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
  o += nz * 0.012;
  return vec4f(o, 1.0);
}
