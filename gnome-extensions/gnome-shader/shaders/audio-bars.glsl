// Waveform and stereo level meters.
// Needs "Allow microphone" in the extension settings.
uniform vec2 iResolution;
uniform sampler2D iMic;
uniform vec2 iStereoMic;

void mainImage(out vec4 fragColor, in vec2 fragCoord){
    vec2 uv = fragCoord / iResolution;
    // iMic holds 1024 samples, 32 per row.
    float i = floor(uv.x * 1024.0);
    vec2 tc = (vec2(mod(i, 32.0), floor(i / 32.0)) + 0.5) / 32.0;
    float wave = texture2D(iMic, tc).r;
    float line = smoothstep(0.006, 0.0, abs(uv.y - wave));
    float meter = uv.x < 0.5 ? iStereoMic.x : iStereoMic.y;
    float bar = step(uv.y, clamp(meter * 3.0, 0.0, 1.0)) * 0.25;
    vec3 col = vec3(0.04, 0.05, 0.08) + vec3(0.2, 0.9, 0.6) * line + vec3(0.3, 0.2, 0.6) * bar;
    fragColor = vec4(col, 1.0);
}
