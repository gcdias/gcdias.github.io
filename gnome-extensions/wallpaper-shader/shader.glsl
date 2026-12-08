void mainImage(out vec4 fragColor, in vec2 fragCoord)
{
    vec2 uv = fragCoord / iResolution;
    float wave = 0.5 + 0.5 * sin(iTime + uv.x * 8.0);
    vec3 color = mix(vec3(0.04, 0.08, 0.2), vec3(0.1, 0.55, 0.8), wave);
    fragColor = vec4(color, 1.0);
}
