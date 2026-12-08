// Uniform table and GLSL preprocessing shared by extension.js and prefs.js.
// Names and types follow ../../common/glcanvas.js so the same fragment
// shaders run in the browser (GlCanvas) and on the desktop.
//
// This module must not import GNOME Shell or GTK modules: prefs.js uses it too.

export const UNIFORMS = [
    {name: 'iResolution', type: 'vec2', desc: 'Wallpaper size in pixels'},
    {name: 'iTime', type: 'float', desc: 'Seconds since the shader started'},
    {name: 'iMouse', type: 'vec3', desc: 'Pointer position in pixels (origin bottom-left), z = 1 while the left button is held'},
    {name: 'iRandom', type: 'float', desc: 'New random value in [0,1) every frame'},
    {name: 'iRandom2D', type: 'vec2', desc: 'Two new random values in [0,1) every frame'},
    {name: 'iNoise8b256', type: 'sampler2D', desc: '256×256 grey noise texture, generated once'},
    {name: 'iNoise24b256', type: 'sampler2D', desc: '256×256 RGB noise texture, changes every frame'},
    {name: 'iWallpaper', type: 'sampler2D', desc: 'The wallpaper image (picture-uri, or picture-uri-dark in dark style), stretched over [0,1]; sample it at fragCoord / iResolution'},
    {name: 'iWallpaperResolution', type: 'vec2', desc: 'Size of the iWallpaper image in pixels (1×1 until it has loaded)'},
    {name: 'iMic', type: 'sampler2D', desc: '32×32 texture with the last 1024 microphone samples (0.5 = silence); needs microphone access'},
    {name: 'iStereoMic', type: 'vec2', desc: 'Left/right microphone level (RMS, 0–1); needs microphone access'},
    {name: 'iAccelerometer', type: 'vec3', desc: 'Gravity vector from the device orientation (iio-sensor-proxy), m/s²'},
    {name: 'iGravity', type: 'vec3', desc: 'Same as iAccelerometer'},
    {name: 'iLinearAcceleration', type: 'vec3', desc: 'Always 0 on the desktop'},
    {name: 'iGyroscope', type: 'vec3', desc: 'Always 0 on the desktop'},
    {name: 'iMagnetometer', type: 'vec3', desc: 'Always 0 on the desktop'},
    {name: 'iRelativeOrientation', type: 'vec3', desc: 'Always 0 on the desktop'},
    {name: 'iAbsoluteOrientation', type: 'vec3', desc: 'Always 0 on the desktop'},
    {name: 'iAmbientLight', type: 'float', desc: 'Ambient light level in lux (iio-sensor-proxy)'},
];

const COMPONENTS = {float: 1, vec2: 2, vec3: 3, vec4: 4};

function stripComments(code) {
    return code
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/\/\/[^\n]*/g, '');
}

/**
 * Turns user GLSL (GlCanvas / Shadertoy style) into the declarations and the
 * replacement code of a Cogl FRAGMENT snippet.
 *
 * Accepted forms:
 *   - void mainImage(out vec4 fragColor, in vec2 fragCoord) { ... }
 *   - void main() { ... gl_FragColor = ...; }   (gl_FragCoord also works)
 *
 * Known uniforms that the code uses but does not declare are declared
 * automatically. A declared type that differs from the table (for example
 * Shadertoy's `uniform vec3 iResolution`) is kept: the extension sends the
 * number of components that type needs.
 *
 * @param {string} source user GLSL
 * @returns {{declarations: string, replace: string, uniforms: object[]}}
 *   uniforms: [{name, type, components, sampler}] for every uniform in use
 * @throws {Error} when the code has neither mainImage() nor main()
 */
export function prepareShader(source) {
    let code = source.replace(/^[ \t]*#version[^\n]*$/gm, '');
    const plain = stripComments(code);

    const isMainImage = /\bvoid\s+mainImage\s*\(/.test(plain);
    const isMain = /\bvoid\s+main\s*\(\s*(void)?\s*\)/.test(plain);
    if (!isMainImage && !isMain)
        throw new Error('The shader needs a mainImage(out vec4, in vec2) or a main() function.');

    const header = [];
    const uniforms = [];
    for (const u of UNIFORMS) {
        // iResolution is always needed to compute fragCoord.
        const used = u.name === 'iResolution' || new RegExp(`\\b${u.name}\\b`).test(plain);
        if (!used)
            continue;

        const decl = new RegExp(`\\buniform\\s+(?:(?:lowp|mediump|highp)\\s+)?(\\w+)\\s+${u.name}\\b`).exec(plain);
        const type = decl ? decl[1] : u.type;
        if (!decl)
            header.push(`uniform ${u.type} ${u.name};`);

        const sampler = type === 'sampler2D';
        if (!sampler && !(type in COMPONENTS))
            continue;
        if (sampler !== (u.type === 'sampler2D'))
            continue; // a sampler declared as a vector, or the other way round: leave it alone
        uniforms.push({name: u.name, type, components: COMPONENTS[type] ?? 0, sampler});
    }

    // Coordinates come from the wallpaper's texture, not from the framebuffer,
    // so every monitor gets its own (0,0) at its bottom-left corner.
    code = code.replace(/\bgl_FragCoord\b/g, 'gs_FragCoord');

    let call;
    if (isMainImage) {
        call = 'mainImage(gs_FragColor, gs_FragCoord.xy);';
    } else {
        code = code
            .replace(/\bvoid\s+main\s*\(\s*(void)?\s*\)/, 'void gs_main()')
            .replace(/\bgl_FragColor\b/g, 'gs_FragColor');
        call = 'gs_main();';
    }

    const declarations = [
        'vec4 gs_FragCoord;',
        'vec4 gs_FragColor;',
        ...header,
        '#line 1',
        code,
    ].join('\n');

    const replace = [
        'gs_FragCoord = vec4(cogl_tex_coord_in[0].x * iResolution.x,',
        '                    (1.0 - cogl_tex_coord_in[0].y) * iResolution.y, 0.5, 1.0);',
        'gs_FragColor = vec4(0.0, 0.0, 0.0, 1.0);',
        call,
        'cogl_color_out = vec4(clamp(gs_FragColor.rgb, 0.0, 1.0), 1.0) * cogl_color_in.a;',
    ].join('\n');

    return {declarations, replace, uniforms};
}
