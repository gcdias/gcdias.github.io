// Heat shimmer: the wallpaper wobbles as if seen through hot air,
// strongest at the bottom of the screen.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;
uniform sampler2D iNoise8b256;

const float STRENGTH = 2.0; // pixels

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    vec2 nuv = fragCoord / 1200.0;
    float n1 = texture2D(iNoise8b256, nuv + vec2(0.0, -iTime * 0.04)).r;
    float n2 = texture2D(iNoise8b256, nuv * 1.7 + vec2(0.37, -iTime * 0.07)).r;
    vec2 off = (vec2(n1, n2) - 0.5) * 2.0 * STRENGTH;
    off *= mix(1.0, 0.25, uv.y);

    vec3 col = texture2D(iWallpaper, coverUV(fragCoord + off)).rgb;
    col *= vec3(1.03, 1.0, 0.96); // a touch warmer
    fragColor = vec4(col, 1.0);
}
