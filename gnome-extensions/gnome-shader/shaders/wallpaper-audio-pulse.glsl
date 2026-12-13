// The wallpaper reacts to sound: it zooms and brightens with the level,
// and the left/right channels tint each side of the screen.
// Needs "Allow microphone" in the extension settings.
uniform vec2 iResolution;
uniform float iTime;
uniform vec2 iStereoMic;
uniform sampler2D iWallpaper;
uniform vec2 iWallpaperResolution;

const float GAIN = 3.0;

vec2 coverUV(vec2 fragCoord) {
    vec2 scale = iResolution / iWallpaperResolution;
    float s = max(scale.x, scale.y);
    return (fragCoord - 0.5 * iResolution) / (iWallpaperResolution * s) + 0.5;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    vec2 level = clamp(iStereoMic * GAIN, 0.0, 1.0);
    float mono = 0.5 * (level.x + level.y);

    vec2 c = 0.5 * iResolution;
    vec2 p = c + (fragCoord - c) / (1.0 + 0.04 * mono);
    vec3 col = texture2D(iWallpaper, coverUV(p)).rgb;

    col *= 1.0 + 0.3 * mono;
    col += vec3(0.9, 0.2, 0.5) * level.x * smoothstep(0.5, 0.0, uv.x) * 0.25;
    col += vec3(0.2, 0.5, 1.0) * level.y * smoothstep(0.5, 1.0, uv.x) * 0.25;
    fragColor = vec4(col, 1.0);
}
