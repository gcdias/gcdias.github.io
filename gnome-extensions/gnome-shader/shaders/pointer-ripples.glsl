// Rings that follow the pointer; brighter while the left button is held.
uniform vec2 iResolution;
uniform float iTime;
uniform vec3 iMouse;

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    float s = min(iResolution.x, iResolution.y);
    float d = length(fragCoord - iMouse.xy) / s;
    float rings = 0.5 + 0.5 * sin(d * 60.0 - iTime * 4.0);
    float fade = exp(-d * 3.0);
    vec3 base = mix(vec3(0.05, 0.07, 0.12), vec3(0.10, 0.05, 0.15), fragCoord.y / iResolution.y);
    vec3 col = base + vec3(0.2, 0.5, 0.9) * rings * fade * (0.5 + iMouse.z);
    fragColor = vec4(col, 1.0);
}
