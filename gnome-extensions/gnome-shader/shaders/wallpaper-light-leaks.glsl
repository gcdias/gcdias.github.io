// Warm light leaks that drift in from the edges, like an old camera
// letting in light, plus a gentle bloom on the brightest areas.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;
uniform sampler2D iNoise8b256;

const float STRENGTH = 0.6;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

float blob(vec2 p, vec2 c, float r) {
    return exp(-dot(p - c, p - c) / (r * r));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;

    // Cheap bloom: average of a few wide taps, keeping only bright parts.
    vec3 blur = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        blur += texture2D(iWallpaper, coverUV(fragCoord + vec2(cos(a), sin(a)) * 24.0)).rgb;
    }
    blur /= 8.0;
    col += max(blur - 0.6, 0.0) * 0.8;

    // Leaks: large coloured blobs sliding along the edges, shaped by noise.
    float t = iTime * 0.04;
    float n = texture2D(iNoise8b256, uv * 0.3 + t * 0.2).r;
    vec3 leak = vec3(0.0);
    leak += vec3(1.0, 0.35, 0.1) * blob(uv, vec2(-0.05, 0.5 + 0.4 * sin(t * 1.3)), 0.35);
    leak += vec3(1.0, 0.75, 0.3) * blob(uv, vec2(1.05, 0.5 + 0.4 * cos(t * 0.9)), 0.30);
    leak += vec3(0.9, 0.2, 0.4) * blob(uv, vec2(0.5 + 0.45 * sin(t * 0.7 + 1.0), 1.05), 0.25);
    leak *= (0.6 + 0.8 * n) * (0.7 + 0.3 * sin(iTime * 0.5));

    // Screen blend.
    leak = clamp(leak * STRENGTH, 0.0, 1.0);
    col = 1.0 - (1.0 - col) * (1.0 - leak);
    fragColor = vec4(col, 1.0);
}
