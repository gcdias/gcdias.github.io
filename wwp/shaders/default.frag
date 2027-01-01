// Sky, clouds, mountains, stars and rain driven by the current weather.
// The precision header and main() are added by common/glcanvas.js.

// Cloud ray marching steps at night and by day: lower is faster, higher is denser
#define CLOUDS_MIN 20
#define CLOUDS_MAX 60
#define CLOUD_OCTAVES 5
#define MOUNTAIN_OCTAVES 10
// Brightest the mountains can get, relative to the sky behind them
#define MOUNTAIN_MAX 0.7

uniform vec2  iResolution;
uniform float iTime;
uniform float uSunPosition; // elevation, radians
uniform float uClouds;      // 0..1
uniform float uCloudLow;    // 0..1
uniform float uHumidity;    // 0..1
uniform float uMoon;        // phase, 0..1
uniform float uRain;        // mm
uniform float uTemperature; // kelvin
uniform float uWind;        // km/h
uniform float uOffsetX;

const float PI = 3.14159265359;
const vec2  I  = vec2(0.0, 1.0);

#define clip(x) clamp(x, 0.0, 1.0)
#define luma(c) dot(c, vec3(0.2126, 0.7152, 0.0722))
#define R11(x)  fract(sin(x) * 43758.5453)
#define R13(p)  (fract(sin(dot(p, vec3(12.345, 67.89, 412.12))) * 42123.45) * 2.0 - 1.0)

// ---------------------------------------------------------------- atmosphere

const float ZENITH_R = 8400.0; // Rayleigh optical length at zenith, m
const float ZENITH_M = 1250.0; // Mie optical length at zenith, m
const float MIE_G    = 0.8;    // Mie asymmetry

const float SUN_ARC    = 0.99982672;  // cosine of the sun disk radius
const float SUN_CUTOFF = PI / 1.792;  // twilight end
const vec3  NIGHT      = vec3(0.0005, 0.0025, 0.035);

float sunIntensity(float cosGamma) {
  float angle = SUN_CUTOFF - acos(cosGamma) + 0.0035; // 0.0035: refraction
  return mix(1000.0, 900.0, uClouds) * max(0.0, 1.0 - exp(-0.66 * angle));
}

// Rayleigh coefficient: 8 pi^3 (n^2 - 1)^2 (6 + 3p) / (3 N lambda^4 (6 - 7p))
// for air at 1018 mbar, with depolarization p = 0.0279
vec3 betaRayleigh(vec3 lambda) {
  // refractive index of air minus one
  // https://emtoolbox.nist.gov/Wavelength/Documentation.asp#AppendixB
  float t = uTemperature - 273.15;
  float n = 0.0800148 / uTemperature - 1.5e-11 * uHumidity * (t * t + 160.0);
  float n2 = n * (n + 2.0); // n^2 - 1
  float N = 7.3733451e27 / uTemperature; // molecules per m^3
  vec3 l2 = lambda * lambda;
  return 86.657541 * n2 * n2 / (N * l2 * l2);
}

vec3 betaMie(vec3 lambda) {
  vec3 k = 2.0 * PI / lambda;
  float turbidity = 1.0 + 10.0 * uHumidity * uCloudLow;
  return 9.135123e-21 * turbidity * k * k * vec3(0.686, 0.678, 0.666);
}

// Inverse relative air mass (Young 1994)
// https://github.com/pvlib/pvlib-python/blob/main/pvlib/atmosphere.py
float inverseAirMass(float c) {
  return (((c + 0.149864) * c + 0.0102963) * c + 0.000303978)
    / ((1.002432 * c + 0.148386) * c + 0.0096467);
}

vec3 acesFilmic(vec3 x) {
  return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
}

// ----------------------------------------------------------------- mountains
// https://www.shadertoy.com/view/fsdGWf

float ridge(float x) {
  float p = 0.0, amp = 1.0;
  for (int i = 0; i < MOUNTAIN_OCTAVES; i++) {
    x *= 2.0;
    amp *= 0.5;
    float c = floor(x);
    p += amp * mix(R11(c), R11(c + 1.0), x - c);
  }
  return p;
}

// Ridge between heights lo and hi (hi is the highest point)
float mountain(vec2 uv, float scale, float offset, float hi, float lo) {
  if (uv.y > hi + 0.001)
    return 0.0;
  float h = mix(hi, lo, ridge(scale * uv.x + offset));
  return 1.0 - smoothstep(h, h + 0.001, uv.y);
}

float renderMountains(vec2 uv) {
  vec2 p = vec2(0.5 * (uv.x + uOffsetX), uv.y - 0.08);
  float m = mountain(p, 2.40, 7.0, -0.005, -0.07); // back
  m += max(m, mountain(p, 1.44,  9.0, 0.035, -0.10));
  m += max(m, mountain(p, 2.04, 11.0, 0.105, -0.10));
  m += max(m, mountain(p, 3.00, 16.0, 0.175, -0.10)); // front
  float haze = 0.5 + 4.0 * smoothstep(0.9, 1.0, uHumidity * uCloudLow);
  return m * (1.0 - haze * uv.y);
}

// Color of the mountains, lit by the clear sky. They are always darker than what
// is behind them: their brightness levels off at MOUNTAIN_MAX * behind.
vec3 shadeMountains(vec3 sky, float behind, float m, float cosGamma) {
  float s = 0.5 * smoothstep(0.01, 0.1, cosGamma) * length(sky) * uCloudLow;
  vec3 shade = mix(vec3(1.13, 1.04, 1.1), vec3(0.5 * s), uCloudLow);
  float k = m * pow(uCloudLow, 3.0) * (1.0 - pow(uHumidity, 3.0)) * cosGamma;
  vec3 color = max(s * mix(sky, shade * mix(1.0, uCloudLow, m), k), 0.0);
  float excess = luma(color) / max(MOUNTAIN_MAX * behind, 1e-4);
  excess *= excess;
  return color / sqrt(sqrt(1.0 + excess * excess));
}

// --------------------------------------------------------------------- stars
// https://www.shadertoy.com/view/NtsBzB

vec3 H33(vec3 p) {
  p = fract(p * vec3(127.1, 311.7, 74.7));
  p += dot(p, p.yzx + 19.19);
  return fract(sin(p) * 43758.5453123);
}

float gradientNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * (3.0 - 2.0 * f);
  #define G(o) dot(H33(i + o), f - o)
  return mix(
    mix(mix(G(I.xxx), G(I.yxx), u.x), mix(G(I.xyx), G(I.yyx), u.x), u.y),
    mix(mix(G(I.xxy), G(I.yxy), u.x), mix(G(I.xyy), G(I.yyy), u.x), u.y),
    u.z);
}

float renderStars(vec2 uv) {
  float fade = min(smoothstep(0.10, 0.30, -uSunPosition), 1.0 - uClouds);
  vec3 dir = normalize(vec3(uv * 2.0 - 1.0, 1.0));
  float sharpness = 6.0 + 4.0 * smoothstep(0.5, 1.0, 1.0 - fade);
  float star = clip(pow(max(gradientNoise(dir * 200.0), 0.0), sharpness) * fade * 500.0);
  if (star < 0.001)
    return 0.0;
  float dim = 0.4 - 0.3 * uCloudLow;
  float twinkle = gradientNoise(dir * 100.0 + iTime);
  return fade * star * (dim + 0.2 * (1.0 + 5.0 * uHumidity) * twinkle);
}

// -------------------------------------------------------------------- clouds

float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(R13(i), R13(i + I.yxx), s.x),
        mix(R13(i + I.xyx), R13(i + I.yyx), s.x), s.y),
    mix(mix(R13(i + I.xxy), R13(i + I.yxy), s.x),
        mix(R13(i + I.xyy), R13(i + I.yyy), s.x), s.y),
    s.z);
}

// Fractal noise. Anything up to minDensity is empty sky, so it stops as soon as
// the remaining octaves, which add less than amp, cannot exceed it.
float cloudDensity(vec3 p, float minDensity) {
  float f = 0.0, amp = 0.5;
  for (int i = 0; i < CLOUD_OCTAVES; i++) {
    f += amp * valueNoise(p);
    if (f + amp <= minDensity)
      break;
    amp *= 0.5;
    p *= 2.02;
  }
  return smoothstep(minDensity, 1.0, f);
}

// Grey level of a cloud. light: 0.05 at night to 1 by day, less if overcast
#define cloudGrey(alpha, light) mix(light, 0.5 + alpha, light)

vec3 addClouds(vec3 sky, vec2 uv, float day, float light) {
  float minDensity = 0.5 - 0.5 * uClouds;
  int steps = int(mix(float(CLOUDS_MIN), float(CLOUDS_MAX), uClouds * uClouds * uClouds * day));

  vec3 stride = 0.05 * normalize(vec3(uv.x * iResolution.x / iResolution.y, -uv.y, 1.0));
  vec3 p = vec3(0.0, 0.32, -1.5) + vec3(0.0, 0.1, 1.0) * iTime * uWind * 0.001;
  float alpha = 0.0;
  for (int i = 0; i < CLOUDS_MAX; i++) {
    alpha += cloudDensity(p, minDensity) * (1.0 - alpha) * 0.4545;
    // what lies behind an opaque cloud is not visible
    if (i > steps || alpha > 0.996)
      break;
    p += stride;
  }
  alpha = pow(alpha, 0.4545);
  return mix(sky, vec3(cloudGrey(alpha, light)), uClouds * alpha);
}

// ---------------------------------------------------------------------- rain

float renderRain(vec2 fragCoord) {
  vec2 u = 5.0 * vec2(fragCoord.x, fragCoord.y + 4.0 * fragCoord.x) / iResolution;
  float x = u.x - 0.5 - 51.0 * fract(iTime);
  // spread: 50 = heavy rain, 1000 = light rain
  float column = R11(u.y) * mix(1000.0, 50.0, smoothstep(0.0, 10.0, uRain));
  float drop = 1.5 * R11(x + column) - abs(x + 5.0 * column);
  return clip((0.2 + pow(16.0, 0.21 + 0.01 * uRain)) * drop - 1.9);
}

// ---------------------------------------------------------------------- main

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2  uv        = fragCoord / iResolution;
  vec3  sunDir    = normalize(vec3(0.0, uSunPosition, -1.0));
  vec3  direction = normalize(vec3(1.2 * uv.x, 1.2 * uv.y - 0.048, -sunDir.z));
  float cosGamma  = sunDir.y; // sun: 0 at horizon, 1 at zenith
  float cosTheta  = dot(sunDir, direction);

  float humidity3 = uHumidity * uHumidity * uHumidity;
  float cloudLow3 = uCloudLow * uCloudLow * uCloudLow;
  float clouds3   = uClouds * uClouds * uClouds;
  float overcast  = step(0.92, uClouds);

  // extinction (absorption + out scattering)
  float sunEx = sunIntensity(cosGamma);
  float sunFd = exp(min(cosGamma, 0.0));
  vec3 lambda = mix(vec3(650e-9, 550e-9, 450e-9), vec3(460e-9, 455e-9, 450e-9),
    smoothstep(0.8, 1.0, uClouds) * smoothstep(-0.12, 0.12, uSunPosition));
  vec3 betaR = betaRayleigh(lambda)
    * (exp(0.15 / (cosGamma * cosGamma + 0.1)) + sunFd - 0.5);
  vec3 betaM = betaMie(lambda);
  float airMass = 1.0 / mix(inverseAirMass(max(direction.y, 0.0)), clouds3, overcast);
  vec3 Fex = exp(-airMass * (betaR * ZENITH_R + betaM * ZENITH_M));

  // in scattering
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + cosTheta * cosTheta);
  float hg     = 1.0 + MIE_G * MIE_G - 2.0 * MIE_G * cosTheta;
  float phaseM = (1.0 - MIE_G * MIE_G) / (4.0 * PI * hg * sqrt(hg));
  vec3 scatter = sunEx * (betaR * phaseR + betaM * phaseM) / (betaR + betaM);

  vec3 L = scatter * (1.0 - Fex);
  L *= sqrt(L) * mix(vec3(0.5), sqrt(scatter * Fex), clip(pow(1.0 - cosGamma, 5.0)));
  float m = renderMountains(uv);
  float sunDisk = m > 0.0 ? 0.0 : smoothstep(SUN_ARC, SUN_ARC + 2e-5, cosTheta);
  vec3 L0 = Fex * (0.1 * (1.0 - overcast) + 190.0 * sunEx * sunDisk);
  vec3 sky = pow(0.04 * (L + L0), vec3(1.0 / (1.0 + sunFd)));

  if (uSunPosition <= -0.12 && uClouds <= 0.9 && m <= 0.0)
    sky += renderStars(uv);

  sky = acesFilmic(sky);

  float day = mix(0.05, 1.0, smoothstep(0.02, 0.12, cosGamma));
  float cloudLight = min(day,
    mix(1.0, mix(0.6, 0.3, clip(uRain * 0.2)), smoothstep(0.95, 1.0, uClouds)));
  if (m <= 0.0 && uClouds > 0.0)
    sky = addClouds(sky, uv, day, cloudLight);

  // moonlight according to the moon phase
  sky += NIGHT * (1.0 - cosGamma) * (1.0 + sin(PI * uMoon * (1.0 - clouds3)));

  if (m > 0.0) {
    // the clouds behind are not drawn, so assume their darkest grey
    float behind = luma(sky);
    behind = mix(behind, min(behind, cloudGrey(0.0, cloudLight)), uClouds);
    sky = shadeMountains(sky, behind, m, cosGamma);
  }

  if (uClouds > 0.89) {
    float sc = smoothstep(0.0, 0.8, uv.y * cosGamma);
    float haze = 0.5 * humidity3 * cloudLow3 * sc;
    sky = sky * (1.0 - haze) + haze * sc;
  }

  if (uRain > 0.0)
    sky += renderRain(fragCoord);

  fragColor = vec4(sky, 1.0);
}
