// Film grain over a gradient, using the per-frame noise texture.
uniform vec2 iResolution;
uniform float iTime;
uniform sampler2D iNoise24b256;
uniform sampler2D iNoise8b256;

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    float clouds = texture2D(iNoise8b256, uv * 0.5 + vec2(iTime * 0.01, 0.0)).r;
    vec3 grain = texture2D(iNoise24b256, fragCoord / 256.0).rgb;
    vec3 col = mix(vec3(0.15, 0.10, 0.25), vec3(0.85, 0.45, 0.30), uv.y);
    col = mix(col, col * clouds * 1.5, 0.3);
    fragColor = vec4(col + (grain - 0.5) * 0.08, 1.0);
}
