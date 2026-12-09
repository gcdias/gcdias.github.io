// Mostly calm wallpaper that glitches in short bursts: shifted bands,
// split colour channels and blocky noise.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;
uniform sampler2D iNoise8b256;
uniform sampler2D iNoise24b256;

const float EVERY = 6.0;     // seconds between bursts
const float LENGTH = 0.6;    // seconds a burst lasts

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

float hash(float n) { return fract(sin(n) * 43758.5453); }

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;

    float cycle = floor(iTime / EVERY);
    float local = iTime - cycle * EVERY;
    float on = step(local, LENGTH) * step(0.3, hash(cycle)); // some bursts are skipped
    float step8 = floor(iTime * 12.0);                       // glitch pattern changes 12×/s

    // Horizontal bands that slide sideways.
    float band = floor(uv.y * 24.0);
    float r = hash(band * 13.7 + step8);
    float shift = (r - 0.5) * 120.0 * step(0.75, r) * on;

    // Blocky noise mask.
    vec2 block = floor(fragCoord / vec2(64.0, 16.0));
    float blk = texture2D(iNoise8b256, (block + step8 * 7.0) / 256.0).r;
    float blocky = step(0.92, blk) * on;

    vec2 p = fragCoord + vec2(shift, 0.0);
    float split = 10.0 * on * (0.5 + r);
    vec3 col;
    col.r = texture2D(iWallpaper, coverUV(p + vec2(split, 0.0))).r;
    col.g = texture2D(iWallpaper, coverUV(p)).g;
    col.b = texture2D(iWallpaper, coverUV(p - vec2(split, 0.0))).b;

    vec3 noise = texture2D(iNoise24b256, fragCoord / 256.0).rgb;
    col = mix(col, noise, blocky * 0.8);
    col = mix(col, col.gbr, blocky * step(0.5, hash(block.x + block.y * 31.0)));

    fragColor = vec4(col, 1.0);
}
