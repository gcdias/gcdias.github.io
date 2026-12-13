// A lens flare over the wallpaper. The light source drifts along a slow arc;
// hold the left button to drag it with the pointer instead.
uniform vec2 iResolution;
uniform float iTime;
uniform vec3 iMouse;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;
uniform sampler2D iNoise8b256;

const float STRENGTH = 1.0;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

// A soft disc of radius r at c.
float ghost(vec2 p, vec2 c, float r) {
    float d = length(p - c);
    return smoothstep(r, r * 0.6, d) * 0.6 + smoothstep(r, r * 0.95, d) * 0.4 * step(d, r);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;

    // Coordinates centred on the screen, y in [-0.5, 0.5].
    vec2 p = (fragCoord - 0.5 * iResolution) / iResolution.y;
    float aspect = iResolution.x / iResolution.y;

    vec2 sun = vec2(sin(iTime * 0.05) * 0.4 * aspect, 0.3 + 0.08 * cos(iTime * 0.07));
    if (iMouse.z > 0.5)
        sun = (iMouse.xy - 0.5 * iResolution) / iResolution.y;

    vec2 d = p - sun;
    float r = length(d);
    float ang = atan(d.y, d.x);

    // Core and glow.
    vec3 flare = vec3(1.0, 0.95, 0.85) * (0.012 / (r + 0.004));
    flare += vec3(1.0, 0.7, 0.4) * exp(-r * 6.0) * 0.35;

    // Streaks: rays from noise, plus a horizontal anamorphic streak.
    float rays = texture2D(iNoise8b256, vec2(ang * 0.3 + iTime * 0.005, 0.1)).r;
    flare += vec3(1.0, 0.9, 0.7) * pow(rays, 4.0) * exp(-r * 4.0) * 0.8;
    flare += vec3(0.5, 0.7, 1.0) * exp(-abs(d.y) * 180.0) * exp(-abs(d.x) * 1.5) * 0.5;

    // Halo ring.
    flare += vec3(0.4, 0.6, 1.0) * smoothstep(0.02, 0.0, abs(r - 0.3)) * 0.12;

    // Ghosts along the line from the light through the screen centre.
    flare += vec3(0.3, 0.6, 1.0) * ghost(p, sun * -0.4, 0.05) * 0.25;
    flare += vec3(0.4, 1.0, 0.5) * ghost(p, sun * -0.7, 0.09) * 0.12;
    flare += vec3(1.0, 0.5, 0.8) * ghost(p, sun * -1.1, 0.03) * 0.30;
    flare += vec3(1.0, 0.8, 0.3) * ghost(p, sun * 0.3, 0.02) * 0.25;
    flare += vec3(0.6, 0.4, 1.0) * ghost(p, sun * -1.5, 0.15) * 0.06;

    // Screen blend keeps highlights from clipping harshly.
    flare *= STRENGTH;
    col = 1.0 - (1.0 - col) * (1.0 - clamp(flare, 0.0, 1.0));
    fragColor = vec4(col, 1.0);
}
