// Slowly rotates the wallpaper's hue; the shift also drifts across the screen
// so colours flow in a gentle wave. Saturation breathes in and out.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float SPEED = 0.05;   // full hue turns per second
const float SPREAD = 0.25;  // extra turns from left to right edge
const float BREATH = 0.25;  // saturation swing

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

// Rotates the hue in YIQ space, which keeps the brightness unchanged.
vec3 hueRotate(vec3 c, float a) {
    const mat3 toYIQ = mat3(0.299, 0.596, 0.211,
                            0.587, -0.274, -0.523,
                            0.114, -0.322, 0.312);
    const mat3 toRGB = mat3(1.0, 1.0, 1.0,
                            0.956, -0.272, -1.106,
                            0.621, -0.647, 1.703);
    vec3 yiq = toYIQ * c;
    float cs = cos(a), sn = sin(a);
    yiq.yz = vec2(yiq.y * cs - yiq.z * sn, yiq.y * sn + yiq.z * cs);
    return toRGB * yiq;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    vec3 col = texture2D(iWallpaper, coverUV(fragCoord)).rgb;

    float wave = uv.x + 0.3 * sin(uv.y * 3.0 + iTime * 0.2);
    col = hueRotate(col, 6.2831853 * (iTime * SPEED + wave * SPREAD));

    float grey = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(grey), col, 1.0 + BREATH * sin(iTime * 0.3));
    fragColor = vec4(col, 1.0);
}
