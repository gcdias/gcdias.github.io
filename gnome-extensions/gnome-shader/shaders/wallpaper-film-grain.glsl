// Old-film look over the wallpaper: animated grain, flicker, vignette,
// faded warm tones and the occasional vertical scratch.
uniform vec2 iResolution;
uniform float iTime;
uniform float iRandom;
uniform vec2 iRandom2D;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;
uniform sampler2D iNoise24b256;

const float GRAIN = 0.12;
const float FLICKER = 0.04;
const float VIGNETTE = 0.55;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;

    // A tiny per-frame jitter, like a film gate.
    vec2 jitter = (iRandom2D - 0.5) * 1.5;
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord + jitter)).rgb;

    // Faded, warm grade.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(lum), 0.35);
    col = col * vec3(1.06, 0.98, 0.86) + vec3(0.03, 0.02, 0.0);

    // Grain: per-frame RGB noise at 1:1 pixels, stronger in the mid-tones.
    float g = texture2D(iNoise24b256, fragCoord / 256.0).r - 0.5;
    col += g * GRAIN * (1.0 - abs(lum - 0.5) * 1.2);

    // Flicker.
    col *= 1.0 + (iRandom - 0.5) * FLICKER * 2.0;

    // Scratch: one thin line that jumps around now and then.
    float x = fract(floor(iTime * 3.0) * 0.618034);
    float scratch = smoothstep(1.5, 0.0, abs(fragCoord.x - x * iResolution.x));
    col += scratch * 0.15 * step(0.6, fract(iTime * 0.37 + x));

    // Vignette.
    vec2 q = uv - 0.5;
    col *= 1.0 - VIGNETTE * dot(q, q) * 2.0;

    fragColor = vec4(col, 1.0);
}
