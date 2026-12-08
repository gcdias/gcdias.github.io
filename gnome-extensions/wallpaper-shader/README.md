# Wallpaper Shader

This GNOME Shell extension applies a GLSL texture-lookup snippet to each desktop
wallpaper actor. The included shader desaturates the wallpaper while preserving
some of its original color.
Open the extension preferences to edit the shader and apply changes immediately.
Custom shader text is saved in extension settings; an empty setting uses the
bundled `shader.glsl`.

The shader snippet runs after Mutter's wallpaper rendering, so GNOME continues
to manage wallpaper selection, transitions, and monitor-specific backgrounds.
Windows and desktop icons are not processed.

## Install

Run `make install` from this directory, then enable the extension:

```sh
gnome-extensions enable wallpaper-shader@gcdias
```

Open the extension's preferences from GNOME Extensions to edit the shader.
The editor accepts a Cogl texture-lookup snippet, not a complete GLSL shader:
omit `#version` and `main()`, and modify `cogl_texel` to change the wallpaper
image texture.

Log out and back in if your GNOME Shell session requires it.
