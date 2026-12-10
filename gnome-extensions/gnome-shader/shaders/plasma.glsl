// Slow colour plasma.
uniform vec2 iResolution;
uniform float iTime;
uniform vec2 iMouse;

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 p = (2.0 * fragCoord - iResolution) / min(iResolution.x, iResolution.y);
    float t = iTime * 0.15;
    float v = sin(p.x * 3.0 + t)
            + sin((p.y * 3.0 + t) * iMouse.x/iResolution.x)
            + sin((p.x + p.y) * 2.0 + t * iMouse.y/iResolution.y)
            + sin(length(p * 4.0) - t * 2.0);
    vec3 col = 0.5 + 0.5 * cos(v * 1.2 + vec3(0.0, 2.1, 4.2));
    fragColor = vec4(col * 0.8, col.r);
}
