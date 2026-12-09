// Chromatic aberration that grows towards the edges and pulses slowly,
// with faint scanlines and a rolling brightness band, like an old monitor.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float ABERRATION = 6.0;  // pixels of red/blue split at the corners
const float SCANLINES = 0.06;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    vec2 q = uv - 0.5;
    vec2 dir = q * 2.0;
    float amount = ABERRATION * (0.6 + 0.4 * sin(iTime * 0.8)) * dot(dir, dir);
    vec2 off = normalize(q + 1e-5) * amount;

    vec3 col;
    col.r = texture2D(iWallpaper, coverUV(fragCoord + off)).r;
    col.g = texture2D(iWallpaper, coverUV(fragCoord)).g;
    col.b = texture2D(iWallpaper, coverUV(fragCoord - off)).b;

    col *= 1.0 - SCANLINES * (0.5 + 0.5 * sin(fragCoord.y * 3.14159));
    col *= 1.0 + 0.04 * smoothstep(0.1, 0.0, abs(fract(uv.y * 0.5 - iTime * 0.05) - 0.5));
    fragColor = vec4(col, 1.0);
}
