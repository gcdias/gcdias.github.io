// Maps the wallpaper's brightness onto a two-colour gradient whose colours
// slowly cycle through a palette. Set MIX below 1.0 to keep some original colour.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float MIX = 0.9;      // 0 = original, 1 = pure duotone
const float SPEED = 0.03;   // palette cycles per second

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

// Cosine palette (Inigo Quilez): smooth, looping colours for t in [0,1].
vec3 palette(float t) {
    return 0.5 + 0.5 * cos(6.2831853 * (t + vec3(0.0, 0.33, 0.67)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    lum = smoothstep(0.05, 0.95, lum);

    float t = iTime * SPEED;
    vec3 shadow = palette(t) * 0.25;              // dark, saturated
    vec3 light = mix(palette(t + 0.45), vec3(1.0), 0.35); // bright, soft
    vec3 duo = mix(shadow, light, lum);

    fragColor = vec4(mix(col, duo, MIX), 1.0);
}
