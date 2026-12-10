// Fireflies drifting over the current wallpaper, which is dimmed slightly so
// they stand out. The wallpaper is scaled to cover the screen like "zoom".
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float COUNT = 48.0;   // number of fireflies
const float DIM = 0.75;     // wallpaper brightness under the fireflies
const vec3 GLOW = vec3(1.0, 0.85, 0.35);

// Maps screen pixels to wallpaper UVs, filling the screen without stretching.
vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

vec4 hash4(float n) {
    return fract(sin(vec4(n, n + 1.7, n + 3.1, n + 5.3)) * vec4(43758.5453, 22578.1459, 19642.3490, 31415.9265));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb * DIM;

    // Work in units of screen height so the fireflies look the same on any monitor.
    vec2 p = fragCoord / iResolution.y;
    float aspect = iResolution.x / iResolution.y;

    vec3 light = vec3(0.0);
    for (float i = 0.0; i < COUNT; i++) {
        vec4 h = hash4(i * 7.13);
        vec4 k = hash4(i * 3.71 + 11.0);

        // A slow wandering path: two sine waves per axis with random speeds and phases.
        float t = iTime * (0.04 + 0.06 * h.z);
        vec2 pos = vec2(
            h.x * aspect + 0.25 * sin(t * 2.0 + k.x * 6.28) + 0.08 * sin(t * 7.0 + k.y * 6.28),
            h.y + 0.20 * cos(t * 1.7 + k.z * 6.28) + 0.06 * sin(t * 5.0 + k.w * 6.28));
        pos.x = mod(pos.x, aspect);
        pos.y = 0.05 + mod(pos.y, 0.9);

        // Each firefly lights up for a short part of its own cycle.
        float blink = sin(iTime * (0.5 + 0.8 * k.x) + h.w * 6.28);
        blink = smoothstep(0.3, 1.0, blink);

        float d = length(p - pos);
        float size = 0.002 + 0.002 * k.y;
        float core = 1.0 - smoothstep(0.0, size, d);
        float r2 = size * size * 25.0;
        float halo = 0.6 * r2 / (d * d + r2);   // soft glow, half strength at 5× the core radius

        vec3 tint = mix(GLOW, vec3(0.7, 1.0, 0.4), k.z * 0.6);
        light += tint * (core + halo) * blink;
    }

    // Screen-blend the light so bright wallpapers do not clip to white too fast.
    col = 1.0 - (1.0 - col) * (1.0 - clamp(light, 0.0, 1.0));
    fragColor = vec4(col, 1.0);
}
