vec3 original_color = cogl_texel.rgb;
float luminance = dot(original_color, vec3(0.2126, 0.7152, 0.0722));
cogl_texel.rgb = mix(original_color, vec3(luminance), 0.75);
