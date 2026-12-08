// Ripples over the current wallpaper, scaled to cover the screen like "zoom".
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

// Maps screen pixels to wallpaper UVs, filling the screen without stretching.
vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 p = (fragCoord - 0.5 * iResolution) / iResolution.y;
    float d = length(p);
    vec2 offset = p / max(d, 1e-3) * sin(d * 40.0 - iTime * 2.0) * 3.0;
    fragColor = vec4(texture2D(iWallpaper, coverUV(fragCoord + offset)).rgb, 1.0);
}
