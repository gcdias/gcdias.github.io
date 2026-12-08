# Gnome-Shader

A GNOME Shell extension (GNOME 48–51) that runs a GLSL fragment shader as a live wallpaper.
You write the shader in the extension's preferences; the uniforms have the same names and
types as [`common/glcanvas.js`](../../common/glcanvas.js), so a shader that runs in GlCanvas
in the browser also runs on the desktop.

## Install

```sh
make install
gnome-extensions enable gnome-shader@gcdias   # on Wayland, log out and in the first time
gnome-extensions prefs gnome-shader@gcdias
```

`make zip` builds `gnome-shader-latest.zip`.

## Writing a shader

Use either form:

```glsl
void mainImage(out vec4 fragColor, in vec2 fragCoord) { ... }   // GlCanvas / Shadertoy
void main() { gl_FragColor = ...; }                             // gl_FragCoord also works
```

`fragCoord` / `gl_FragCoord` is in pixels, origin at the bottom-left of each monitor.
Alpha is ignored: the wallpaper is always opaque.

Declare the uniforms you use as in GlCanvas (`uniform float iTime;`). If you forget one,
the extension declares it for you. Shadertoy declarations such as `uniform vec3 iResolution;`
also work: the extension sends as many components as the declared type has.

| Uniform | Type | Value on the desktop |
| --- | --- | --- |
| `iResolution` | `vec2` | Wallpaper size in pixels |
| `iTime` | `float` | Seconds since the shader started |
| `iMouse` | `vec3` | Pointer position in pixels (bottom-left origin); `z` = 1 while the left button is held |
| `iRandom` | `float` | New random value each frame |
| `iRandom2D` | `vec2` | Two new random values each frame |
| `iNoise8b256` | `sampler2D` | 256×256 grey noise, generated once |
| `iNoise24b256` | `sampler2D` | 256×256 RGB noise, changes every frame |
| `iMic` | `sampler2D` | 32×32 texture holding the last 1024 microphone samples (0.5 = silence) |
| `iStereoMic` | `vec2` | Left/right microphone level (RMS) |
| `iAccelerometer`, `iGravity` | `vec3` | Gravity vector from the screen orientation (iio-sensor-proxy) |
| `iAmbientLight` | `float` | Ambient light in lux (iio-sensor-proxy) |
| `iGyroscope`, `iMagnetometer`, `iLinearAcceleration`, `iRelativeOrientation`, `iAbsoluteOrientation` | `vec3` | Always 0: desktops do not expose these sensors |

Differences from GlCanvas:

- `iMouse` uses the same bottom-left origin as `fragCoord`, so `fragCoord - iMouse.xy` works.
  GlCanvas passes the browser's top-left client coordinates.
- `iStereoMic` is the RMS level of each channel instead of a single sample.
- The microphone is off until you turn on **Allow microphone** in the Playback tab, and it
  is only opened when the shader uses `iMic` or `iStereoMic`.

Examples are in [`shaders/`](shaders/); load them from the preferences.

## Errors

The preferences check the shader structure before applying it. GLSL compile errors happen
inside GNOME Shell; read them with:

```sh
journalctl -f -o cat /usr/bin/gnome-shell
```

Line numbers in those messages match the editor.

## Files

- `extension.js`: adds a `Clutter.ShaderEffect` to each wallpaper actor and updates the uniforms at the chosen frame rate.
- `uniforms.js`: the uniform table and the code that turns your GLSL into a Cogl snippet. Shared with `prefs.js`.
- `prefs.js`: editor, examples, playback settings and a uniform reference.
