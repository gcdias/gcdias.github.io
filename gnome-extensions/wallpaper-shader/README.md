# Wallpaper Shader

This GNOME Shell extension renders a live GLSL shader on each desktop wallpaper
actor. Write a Shadertoy-style `mainImage` function in the extension
preferences; the `iResolution` (`vec2`) and `iTime` (`float`) uniforms are
updated continuously. Custom shader text is saved in extension settings; an
empty setting uses the bundled `shader.glsl`.

The shader runs after Mutter's wallpaper rendering, so GNOME continues to
manage wallpaper selection, transitions, and monitor-specific backgrounds.
Windows and desktop icons are not processed. Previously saved texture-lookup
snippets remain supported.

## Install

Run `make install` from this directory, then enable the extension:

```sh
gnome-extensions enable wallpaper-shader@gcdias
```

Open the extension's preferences from GNOME Extensions to edit the shader.
Provide `mainImage(out vec4 fragColor, in vec2 fragCoord)` without `#version`
or `main()`. `fragCoord` uses pixel coordinates with the origin at the lower
left, as in Shadertoy.

Log out and back in if your GNOME Shell session requires it.
