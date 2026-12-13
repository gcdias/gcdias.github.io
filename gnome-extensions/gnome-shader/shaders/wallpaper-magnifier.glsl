// A lens that follows the pointer and magnifies the wallpaper under it,
// with a little chromatic fringe at the rim. Hold the left button to zoom more.
uniform vec2 iResolution;
uniform vec3 iMouse;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float RADIUS = 160.0; // pixels
const float ZOOM = 1.8;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 d = fragCoord - iMouse.xy;
    float r = length(d) / RADIUS;
    float zoom = mix(ZOOM, ZOOM * 1.8, iMouse.z);

    vec3 col;
    if (r < 1.0) {
        // Barrel-shaped lens: strongest zoom in the middle, none at the rim.
        float k = mix(1.0 / zoom, 1.0, r * r);
        vec2 fringe = d * 0.015 * r * r;
        col.r = texture2D(iWallpaper, coverUV(iMouse.xy + d * k + fringe)).r;
        col.g = texture2D(iWallpaper, coverUV(iMouse.xy + d * k)).g;
        col.b = texture2D(iWallpaper, coverUV(iMouse.xy + d * k - fringe)).b;
        col += 0.12 * smoothstep(0.75, 1.0, r);                  // rim light
        col += 0.08 * smoothstep(0.3, 0.0, length(d / RADIUS - vec2(-0.35, 0.35))); // glint
    } else {
        col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;
        col *= 1.0 - 0.35 * smoothstep(1.25, 1.0, r);            // soft shadow
    }
    fragColor = vec4(col, 1.0);
}
