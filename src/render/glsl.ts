/** Shared GLSL: water optics, sun and caustics, glow volume, layered PBR texturing. */

export const COMMON = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler3D;
precision highp sampler2DShadow;

uniform float uTime;
uniform vec3 uCam;
uniform vec3 uFwd;
uniform vec3 uSun;        // unit vector toward the refracted sun
uniform vec3 uSunCol;
uniform mat4 uShadowM;
uniform sampler2DShadow uShadow;
uniform float uShadowTexel;
uniform sampler2DArray uCaustics;
uniform sampler3D uGlow;
uniform vec3 uGlowMin;      // city box
uniform vec3 uGlowInv;
uniform vec3 uRiftMin;      // second box, stacked above the city slices in the same texture
uniform vec3 uRiftInv;
uniform sampler2D uGround;   // height, normal.x, normal.z, wear
uniform vec4 uPL[20];        // position + radius, colour + unused
uniform vec4 uLamp;          // rgb colour * intensity, beam tightness
uniform vec4 uSonar;         // origin, radius
uniform float uAwake;
uniform float uDark;         // 0 day .. 1 abyssal night
uniform mat4 uPrevVP;        // last frame's view, for motion
uniform float uDt;
uniform float uFrame;        // turns the noise a little every frame so the frames average out

#define PI 3.14159265
#define SURF 90.0
#ifdef VS
#define FRAG vec2(0.0)
#else
#define FRAG (gl_FragCoord.xy + 5.588238 * uFrame)
#endif

float sat(float x) { return clamp(x, 0.0, 1.0); }
float h11(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Screen distance a point covered by its own motion, on top of the camera's. */
vec2 drift(vec3 now, vec3 was) {
  vec4 a = uPrevVP * vec4(now, 1.0), b = uPrevVP * vec4(was, 1.0);
  return (b.xy / b.w - a.xy / a.w) * 0.5;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

/* ---- water ---------------------------------------------------------- */
const vec3 SIGMA = vec3(0.0540, 0.0200, 0.0112);   // extinction along the view ray, 1/m
const vec3 KD = vec3(0.0088, 0.0060, 0.0042);      // loss of daylight with depth, 1/m

vec3 daylight(float y) { return exp(-KD * max(0.0, SURF - y)); }

/** Radiance scattered into a ray that never hits anything. */
vec3 waterCol(vec3 d, float y) {
  float yy = clamp(y + d.y * 42.0, -110.0, SURF);
  float up = sat(d.y * 0.5 + 0.5);
  vec3 e = mix(vec3(0.0030, 0.014, 0.090), vec3(0.024, 0.235, 0.580), pow(up, 2.3)) * daylight(yy);
  float m = max(dot(d, uSun), 0.0);
  e += uSunCol * daylight(yy) * vec3(0.035, 0.105, 0.15) * (0.20 * pow(m, 5.0) + 0.42 * pow(m, 40.0));
  float deep = smoothstep(-6.0, -72.0, y);
  return mix(e, e * vec3(0.16, 0.10, 0.22) + vec3(0.0012, 0.0042, 0.0115), deep);
}
vec3 fog(vec3 c, vec3 p) {
  vec3 r = p - uCam;
  float d = length(r);
  vec3 T = exp(-SIGMA * d);
  return c * T + waterCol(r / max(d, 1e-3), uCam.y) * (1.0 - exp(-SIGMA.zzz * vec3(1.05, 1.25, 1.32) * d));
}

/* ---- sun ------------------------------------------------------------- */
float sunShadow(vec3 p, vec3 n) {
  vec4 q = uShadowM * vec4(p + n * 0.22, 1.0);
  vec3 s = q.xyz * 0.5 + 0.5;
  if (s.x < 0.002 || s.x > 0.998 || s.y < 0.002 || s.y > 0.998 || s.z > 1.0) return 1.0;
  float a = ign(FRAG) * 6.2832, r = 0.0;
  for (int i = 0; i < SHADOW_TAPS; i++) {
    float t = (float(i) + 0.5) / float(SHADOW_TAPS);
    float b = a + float(i) * 2.39996;
    r += texture(uShadow, vec3(s.xy + vec2(cos(b), sin(b)) * sqrt(t) * uShadowTexel * 2.6, s.z - 0.0004));
  }
  return r / float(SHADOW_TAPS);
}
vec2 causUv(vec3 p) { return (p.xz - uSun.xz / uSun.y * p.y) / 10.5 + vec2(uTime * 0.004, uTime * 0.0025); }
/** Two nets of light at unlike scales and angles. Their product breaks into short bright threads, soft where the water is deep. */
#ifdef VS
float net(vec3 p, float b) { return textureLod(uCaustics, p, b + 1.0).r; }
#else
float net(vec3 p, float b) { return texture(uCaustics, p, b).r; }
#endif
vec3 caustics(vec3 p) {
  float f = fract(uTime / 6.5) * 32.0, k = floor(f), w = f - k, k2 = mod(k + 1.0, 32.0);
  vec2 uv = causUv(p), u1 = uv * 2.05, u2 = mat2(0.80, 0.60, -0.60, 0.80) * uv * 3.40 + vec2(0.37, 0.61);
  float soft = 0.15 + 0.75 * smoothstep(SURF - 20.0, 0.0, p.y);
  #if HQ == 2
    vec2 e = uSun.xz * 0.0019;
    vec3 a = vec3(net(vec3(u1 - e, k), soft), net(vec3(u1, k), soft), net(vec3(u1 + e, k), soft));
    vec3 b = vec3(net(vec3(u1 - e, k2), soft), net(vec3(u1, k2), soft), net(vec3(u1 + e, k2), soft));
    vec3 c = mix(a, b, w);
  #else
    vec3 c = vec3(mix(net(vec3(u1, k), soft), net(vec3(u1, k2), soft), w));
  #endif
  float fine = mix(net(vec3(u2, k2), soft), net(vec3(u2, mod(k + 2.0, 32.0)), soft), w);
  float swell = net(vec3(uv.yx * 0.19 + 0.37, k), 3.0);     // long waves brighten and dim whole patches
  c = c * (0.55 + 2.6 * fine) * 2.3;
  c = c * c * 0.62 + c * 0.30;
  c = c / (1.0 + 0.16 * c);                                            // the brightest knots must not burn out the sand
  float near = exp(-distance(p, uCam) * 0.020);                      // far away the net blurs into plain light
  return mix(vec3(1.0), c, 0.18 + 0.46 * near) * (0.60 + 1.60 * swell);
}

/* ---- glow of crystals, runes and the core ---------------------------- */
vec3 glowVol(vec3 p) {
  bool rift = p.y < -20.0;
  vec3 q = rift ? (p - uRiftMin) * uRiftInv : (p - uGlowMin) * uGlowInv;
  vec3 e = smoothstep(0.0, 0.06, q) * smoothstep(0.0, 0.06, 1.0 - q);
  q.y = rift ? mix(30.5 / 48.0, 47.5 / 48.0, sat(q.y)) : mix(0.5 / 48.0, 29.5 / 48.0, sat(q.y));
  return texture(uGlow, q).rgb * e.x * e.y * e.z;
}

/* ---- shading ----------------------------------------------------------- */
struct Surf { vec3 p, n, alb, emi; float rough, metal, ao, wrap; };

float ggx(float nh, float a) { float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (PI * d * d); }
vec3 spec(vec3 n, vec3 v, vec3 l, vec3 f0, float rough) {
  vec3 h = normalize(l + v);
  float a = max(0.045, rough * rough), nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
  float k = a * 0.5;
  float g = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k) * 4.0);
  return (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * ggx(nh, a) * g * nl;
}
vec3 sonarGlow(vec3 p, vec3 n) {
  if (uSonar.w < 0.0) return vec3(0.0);
  float d = distance(p, uSonar.xyz), x = d - uSonar.w;
  float ring = exp(-x * x * 0.55) + 0.22 * exp(min(0.0, x) * 0.16) * step(x, 0.0);
  vec3 g = abs(fract(p * 0.5) - 0.5);
  float line = smoothstep(0.035, 0.0, min(g.x, min(g.y, g.z)) * 0.9);
  return vec3(0.10, 0.85, 1.0) * ring * (0.35 + 1.6 * line) * exp(-uSonar.w * 0.012) * (0.4 + 0.6 * abs(n.y));
}
vec3 shade(Surf s) {
  vec3 v = uCam - s.p;
  float dist = length(v);
  v /= max(dist, 1e-3);
  vec3 f0 = mix(vec3(0.035), s.alb, s.metal), dif = s.alb * (1.0 - s.metal);
  vec3 day = daylight(s.p.y);
  float night = 1.0 - uDark;
  // sun through moving water
  float nl = dot(s.n, uSun), nw = sat((nl + s.wrap) / (1.0 + s.wrap));
  vec3 sun = vec3(0.0);
  if (nw > 0.0) sun = uSunCol * day * caustics(s.p) * sunShadow(s.p, s.n) * night;
  vec3 c = dif * sun * nw + spec(s.n, v, uSun, f0, s.rough) * sun * 2.2;
  // skylight from the surface, bounce from the sand
  float up = s.n.y * 0.5 + 0.5;
  vec3 amb = day * night * mix(vec3(0.105, 0.150, 0.205), vec3(0.34, 0.57, 0.87), pow(up, 1.4)) + vec3(0.0035, 0.0065, 0.013) + uDark * smoothstep(-20.0, -60.0, s.p.y) * vec3(0.020, 0.060, 0.115) * (0.35 + 1.3 * up);
  vec3 r = reflect(-v, s.n);
  float fres = 0.6 * pow(1.0 - max(dot(s.n, v), 0.0), 5.0); // water hides most of the glance
  vec3 F = f0 + (max(vec3(1.0 - s.rough), f0) - f0) * fres;
  vec3 env = waterCol(r, s.p.y);
  if (s.metal > 0.01) {   // the eye adapts to the blue, so gold must still read as gold; ripples overhead break the reflection
    float sky = smoothstep(-0.35, 0.75, r.y + (vnoise(r * 4.0 + s.p * 0.15) - 0.5) * 0.7);
    env = mix(env, dot(env, vec3(0.3, 0.5, 0.2)) * vec3(1.9, 1.05, 0.55) * (0.12 + 2.1 * sky * sky * sky), 0.88 * s.metal);
  }
  c += s.ao * (dif * amb + F * env * mix(2.6, 1.0, s.rough) * (0.5 + 0.5 * s.ao) * (1.0 + 1.4 * s.metal));
  // baked glow field: direction taken from its gradient
  vec3 g0 = glowVol(s.p + s.n * 1.2);
  if (dot(g0, vec3(1.0)) > 0.002) {
    vec3 g1 = glowVol(s.p + s.n * 4.2 + r * 2.0 * s.metal);
    c += (mix(g0, g1, 0.55)) * (dif * 0.95 + F * 0.8) * (0.35 + 0.65 * s.ao);
  }
  // the burning core: a fire among sixteen columns, which lay their shadows across the plaza
  vec3 lc = vec3(0.0, 14.2, 0.0) - s.p;
  float dc = dot(lc, lc);
  if (dc < 2500.0) {
    float d = sqrt(dc), rc = length(s.p.xz);
    lc /= d;
    vec3 e = mix(vec3(92.0, 27.0, 3.9), vec3(11.0, 38.0, 46.0), uAwake) * (0.92 + 0.08 * sin(uTime * 1.1) * sin(uTime * 2.7)) * smoothstep(2500.0, 400.0, dc) / (1.0 + dc * 0.026) * exp(SIGMA * (0.62 * min(dist, 48.0) - 0.45 * d));      // a fire this hot carries through the water, so part of the loss on the way to the eye is given back
    if (rc > 15.0) {
      float k = abs(fract(atan(s.p.z, s.p.x) * 2.546479) - 0.5) * 0.3927;
      float pen = 0.010 + 0.0016 * max(rc - 17.0, 0.0);
      e *= mix(smoothstep(0.085 - pen, 0.085 + pen, k), 1.0, smoothstep(17.6, 15.6, rc));
      e *= smoothstep(25.0, 22.0, s.p.y);
    }
    c += e * (dif * sat((dot(s.n, lc) + 0.25 + s.wrap) / (1.25 + s.wrap)) * (0.35 + 0.65 * s.ao) + spec(s.n, v, lc, f0, max(s.rough, 0.3)));
  }
  // lights near the diver
  for (int i = 0; i < PLIGHTS; i++) {
    vec4 q = uPL[i * 2];
    if (q.w <= 0.0) continue;
    vec3 l = q.xyz - s.p;
    float d2 = dot(l, l);
    if (d2 > q.w * q.w) continue;
    float d = sqrt(d2);
    l /= max(d, 1e-3);
    float att = sat(1.0 - d2 * d2 / (q.w * q.w * q.w * q.w));
    vec3 e = uPL[i * 2 + 1].rgb * att * att / (1.0 + d2 * 0.06) * exp(-SIGMA * d * 0.6);
    float w = sat((dot(s.n, l) + 0.25 + s.wrap) / (1.25 + s.wrap));
    c += e * (dif * w * (0.4 + 0.6 * s.ao) + spec(s.n, v, l, f0, max(s.rough, 0.3)));
  }
  // helmet lamp: short light path, so it brings the reds back
  if (uLamp.w > 0.0) {
    vec3 toP = -v;
    float cone = pow(smoothstep(0.76, 0.99, dot(toP, uFwd)), 1.6);
    vec3 e = uLamp.rgb * cone * exp(-SIGMA * dist) / (1.0 + dist * dist * 0.011);
    c += e * (dif * sat(dot(s.n, v) * 0.9 + 0.1 + s.wrap * 0.3) * (0.3 + 0.7 * s.ao) + spec(s.n, v, v, f0, max(s.rough, 0.22)) * 0.6);
  }
  return c + s.emi + sonarGlow(s.p, s.n);
}

vec3 hue(float h) {          // crystal colours: amber, coral, magenta, violet, blue, cyan, green
  float x = fract(h) * 7.0;
  vec3 a = vec3(1.0, 0.62, 0.18), b = vec3(1.0, 0.30, 0.16), c = vec3(1.0, 0.12, 0.55), d = vec3(0.52, 0.22, 1.0), e = vec3(0.16, 0.42, 1.0), f = vec3(0.08, 0.80, 1.0), g = vec3(0.16, 1.0, 0.62);
  float t = fract(x);
  if (x < 1.0) return mix(a, b, t);
  if (x < 2.0) return mix(b, c, t);
  if (x < 3.0) return mix(c, d, t);
  if (x < 4.0) return mix(d, e, t);
  if (x < 5.0) return mix(e, f, t);
  if (x < 6.0) return mix(f, g, t);
  return mix(g, a, t);
}
`;

/** Layer order of the two material texture arrays. */
export const LAYERS = ['stone', 'rock', 'sand', 'rubble', 'algae', 'crust', 'bronze', 'wood', 'polyp', 'skin', 'paving'] as const;
export type LayerName = (typeof LAYERS)[number];
export const layerIndex = (n: LayerName): number => LAYERS.indexOf(n);

export const TEXTURING = /* glsl */ `
uniform sampler2DArray uAlb;
uniform sampler2DArray uNor;
struct Tex { vec3 c, n; float h; };

/** Biplanar projection: the two best axes only, whiteout-blended normals. n must be unit length. */
Tex biplanar(vec3 p, vec3 n, float layer, float tile) {
  p /= tile;
  vec3 dx = dFdx(p), dy = dFdy(p), a = abs(n);
  ivec3 ma = (a.x > a.y && a.x > a.z) ? ivec3(0, 1, 2) : (a.y > a.z) ? ivec3(1, 2, 0) : ivec3(2, 0, 1);
  ivec3 mi = (a.x < a.y && a.x < a.z) ? ivec3(0, 1, 2) : (a.y < a.z) ? ivec3(1, 2, 0) : ivec3(2, 0, 1);
  ivec3 me = ivec3(3) - mi - ma;
  float wa = a[ma.x], wb = sat((a[me.x] - 0.577) / 0.423 + 0.5 * step(0.577, a[me.x]));
  wb = a[me.x];
  vec2 w = clamp((vec2(wa, wb) - 0.5773) / (1.0 - 0.5773), 0.0, 1.0);
  w = pow(max(vec2(wa, wb), 1e-3), vec2(9.0));
  w /= w.x + w.y;
  Tex o;
  vec3 ua = vec3(p[ma.y], p[ma.z], layer);
  vec4 na = textureGrad(uNor, ua, vec2(dx[ma.y], dx[ma.z]), vec2(dy[ma.y], dy[ma.z]));
  vec3 ca = textureGrad(uAlb, ua, vec2(dx[ma.y], dx[ma.z]), vec2(dy[ma.y], dy[ma.z])).rgb;
  vec3 r = n;
  vec2 ta = (na.xy * 2.0 - 1.0) * w.x;
  r[ma.y] += ta.x;
  r[ma.z] += ta.y;
  o.c = ca * w.x;
  o.h = na.z * w.x;
  if (w.y > 0.03) {
    vec3 ub = vec3(p[me.y], p[me.z], layer);
    vec4 nb = textureGrad(uNor, ub, vec2(dx[me.y], dx[me.z]), vec2(dy[me.y], dy[me.z]));
    vec3 cb = textureGrad(uAlb, ub, vec2(dx[me.y], dx[me.z]), vec2(dy[me.y], dy[me.z])).rgb;
    vec2 tb = (nb.xy * 2.0 - 1.0) * w.y;
    r[me.y] += tb.x;
    r[me.z] += tb.y;
    o.c += cb * w.y;
    o.h += nb.z * w.y;
  } else { o.c /= w.x; o.h /= w.x; }
  o.n = normalize(r);
  return o;
}
Tex planar(vec2 uv, float layer) {
  Tex o;
  vec4 n = texture(uNor, vec3(uv, layer));
  o.c = texture(uAlb, vec3(uv, layer)).rgb;
  o.n = vec3(n.x * 2.0 - 1.0, 1.0, n.y * 2.0 - 1.0);
  o.h = n.z;
  return o;
}
float groundAt(vec2 p) { return textureLod(uGround, p / 840.0 + 0.5, 0.0).x; }
`;

export const FS_TRI = /* glsl */ `
precision highp float;
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }
`;
