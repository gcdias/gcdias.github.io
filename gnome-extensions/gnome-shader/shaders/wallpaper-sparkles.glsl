// Sparkling glints over the current wallpaper, like light catching water or
// glitter. Star-shaped twinkles flash briefly in place, mostly on the bright
// parts of the image, and take their colour from it.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float DENSITY = 0.35;    // share of grid cells that can sparkle, 0–1
const float HIGHLIGHTS = 0.8;  // 0 = sparkles anywhere, 1 = only on bright areas
const float SPEED = 0.35;      // twinkles per second, per sparkle
const float INTENSITY = 1.2;

// Maps screen pixels to wallpaper UVs, filling the screen without stretching.
vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

vec4 hash4(vec2 p) {
    float n = dot(p, vec2(127.1, 311.7));
    return fract(sin(vec4(n, n + 1.7, n + 3.1, n + 5.3)) * vec4(43758.5453, 22578.1459, 19642.3490, 31415.9265));
}

// A four-pointed star with thinner diagonal rays, centred at d = 0.
float star(vec2 d, float size, float angle) {
    float c = cos(angle), s = sin(angle);
    d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
    vec2 a = abs(d);
    vec2 b = abs(vec2(d.x + d.y, d.x - d.y)) * 0.7071;
    float core = exp(-dot(d, d) / (size * size * 0.15));
    float rays = exp(-a.x / (size * 0.04)) * exp(-a.y / size)
               + exp(-a.y / (size * 0.04)) * exp(-a.x / size);
    float diag = exp(-b.x / (size * 0.03)) * exp(-b.y / (size * 0.4))
               + exp(-b.y / (size * 0.03)) * exp(-b.x / (size * 0.4));
    return core + rays + 0.4 * diag;
}

// One layer of sparkles on a grid of `cell`-pixel squares. Each square may hold
// one sparkle; the 3×3 neighbourhood is checked so rays cross cell borders.
vec3 sparkles(vec2 fragCoord, float cell, float seed) {
    vec2 id = floor(fragCoord / cell);
    vec3 light = vec3(0.0);
    for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
            vec2 cid = id + vec2(float(i), float(j));
            vec4 h = hash4(cid + seed);
            vec4 k = hash4(cid * 1.31 + seed + 17.0);

            vec2 centre = (cid + 0.15 + 0.7 * h.xy) * cell;
            vec3 wall = texture2D(iWallpaper, coverUV(centre)).rgb;
            float lum = dot(wall, vec3(0.299, 0.587, 0.114));

            // Bright areas get more sparkles.
            float chance = DENSITY * mix(1.0, pow(lum, 1.5) * 2.0, HIGHLIGHTS);
            if (h.z > chance)
                continue;

            // Short flash, then darkness for the rest of the cycle.
            float life = fract(iTime * SPEED * (0.6 + 0.8 * k.x) + h.w);
            float flash = sin(3.1415927 * clamp(life / 0.3, 0.0, 1.0));
            flash *= flash * flash;
            if (flash < 0.001)
                continue;

            vec2 d = fragCoord - centre;
            float size = cell * (0.12 + 0.18 * k.y) * (0.5 + 0.5 * flash);
            float angle = k.z * 0.8 + iTime * 0.3 * (k.w - 0.5);
            float fade = smoothstep(cell * 1.4, cell * 0.7, length(d)); // no seams at the 3×3 edge

            // The wallpaper's colour, pushed towards white, with a hint of rainbow.
            vec3 tint = mix(wall, vec3(1.0), 0.6);
            tint *= 0.85 + 0.15 * cos(6.2831853 * (k.w + vec3(0.0, 0.33, 0.67)));

            light += tint * star(d, size, angle) * flash * fade;
        }
    }
    return light;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;

    // Scale with the screen so sparkles look the same on any monitor.
    float unit = iResolution.y / 1080.0;
    vec3 light = sparkles(fragCoord, 70.0 * unit, 0.0)          // many small glints
               + sparkles(fragCoord, 190.0 * unit, 41.0) * 0.8; // a few big stars

    // Screen-blend the light so bright wallpapers do not clip to white too fast.
    light = clamp(light * INTENSITY, 0.0, 1.0);
    col = 1.0 - (1.0 - col) * (1.0 - light);
    fragColor = vec4(col, 1.0);
}
