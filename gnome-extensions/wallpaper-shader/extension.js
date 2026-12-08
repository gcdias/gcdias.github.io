import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const HAS_SNIPPET_API = typeof Clutter.ShaderEffect.new_with_snippet === 'function';
const LegacyShaderEffect = HAS_SNIPPET_API ? null : GObject.registerClass(
    class LegacyWallpaperShaderEffect extends Shell.GLSLEffect {
        _init(shaderSource, isShadertoyShader) {
            super._init();
            this._shaderSource = shaderSource;
            this._isShadertoyShader = isShadertoyShader;
        }

        vfunc_build_pipeline() {
            if (this._isShadertoyShader) {
                this.add_glsl_snippet(
                    Cogl.SnippetHook.FRAGMENT,
                    `uniform vec2 iResolution;
uniform float iTime;
${this._shaderSource}`,
                    'vec4 shaderColor = vec4(0.0);'
                    + 'mainImage(shaderColor, gl_FragCoord.xy);'
                    + 'cogl_color_out = shaderColor;',
                    true,
                );
            } else {
                this.add_glsl_snippet(
                    Cogl.SnippetHook.TEXTURE_LOOKUP,
                    '',
                    this._shaderSource,
                    false,
                );
            }
        }
    },
);

const SHADERTOY_UNIFORMS = `uniform vec2 iResolution;
uniform float iTime;
`;
const SHADERTOY_FRAGMENT = `vec4 shaderColor = vec4(0.0);
mainImage(shaderColor, gl_FragCoord.xy);
cogl_color_out = shaderColor;
`;

export default class WallpaperShader extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._shaderSource = this._readShaderSource();
        this._startTime = GLib.get_monotonic_time();

        this._backgroundGroup = Main.layoutManager._backgroundGroup;
        if (!this._backgroundGroup)
            throw new Error('GNOME Shell wallpaper background group is unavailable');

        this._effects = new Map();
        this._laters = global.compositor.get_laters();
        this._laterId = 0;
        this._childAddedId = this._backgroundGroup.connect(
            'child-added',
            (_group, actor) => this._applyShader(actor),
        );
        this._childRemovedId = this._backgroundGroup.connect(
            'child-removed',
            (_group, actor) => this._removeShader(actor),
        );
        this._settingsChangedId = this._settings.connect(
            'changed::shader-source',
            () => this._reloadShader(),
        );

        for (const actor of this._backgroundGroup.get_children())
            this._applyShader(actor);
    }

    _isShadertoyShader() {
        return /\bvoid\s+mainImage\s*\(/.test(this._shaderSource);
    }

    _readShaderSource() {
        const configuredSource = this._settings.get_string('shader-source');
        if (configuredSource)
            return configuredSource;

        const shaderFile = Gio.File.new_for_path(
            GLib.build_filenamev([this.path, 'shader.glsl']),
        );
        const [success, contents] = shaderFile.load_contents(null);
        if (!success)
            throw new Error(`Could not load wallpaper shader at ${shaderFile.get_path()}`);

        return new TextDecoder().decode(contents);
    }

    _reloadShader() {
        const shaderSource = this._readShaderSource();
        if (shaderSource === this._shaderSource)
            return;

        for (const actor of this._effects.keys())
            this._removeShader(actor);
        this._effects.clear();

        this._shaderSource = shaderSource;
        for (const actor of this._backgroundGroup.get_children())
            this._applyShader(actor);
    }

    disable() {
        if (!this._backgroundGroup)
            return;

        this._settings.disconnect(this._settingsChangedId);
        this._backgroundGroup.disconnect(this._childAddedId);
        this._backgroundGroup.disconnect(this._childRemovedId);

        for (const actor of this._effects.keys())
            this._removeShader(actor);

        this._effects.clear();
        this._effects = null;
        this._laters = null;
        this._backgroundGroup = null;
        this._shaderSource = null;
        this._startTime = null;
        this._settings = null;
    }

    _applyShader(actor) {
        if (this._effects.has(actor))
            return;

        const effect = this._createEffect();
        actor.add_effect(effect);
        this._effects.set(actor, effect);
        if (this._isShadertoyShader())
            this._ensureFrameCallback();
        this._updateUniforms(actor, effect);
    }

    _ensureFrameCallback() {
        if (this._laterId)
            return;

        this._laterId = this._laters.add(Meta.LaterType.BEFORE_REDRAW, () => {
            for (const [actor, effect] of this._effects) {
                this._updateUniforms(actor, effect);
                actor.queue_redraw();
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _createEffect() {
        const isShadertoyShader = this._isShadertoyShader();
        if (!HAS_SNIPPET_API)
            return new LegacyShaderEffect(this._shaderSource, isShadertoyShader);

        const snippet = isShadertoyShader
            ? Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, SHADERTOY_UNIFORMS + this._shaderSource, null)
            : Cogl.Snippet.new(Cogl.SnippetHook.TEXTURE_LOOKUP, null, this._shaderSource);
        if (isShadertoyShader)
            snippet.set_replace(SHADERTOY_FRAGMENT);

        return Clutter.ShaderEffect.new_with_snippet(snippet);
    }

    _updateUniforms(actor, effect) {
        if (!this._isShadertoyShader())
            return;

        const width = Math.max(actor.get_width(), 1);
        const height = Math.max(actor.get_height(), 1);
        const elapsed = (GLib.get_monotonic_time() - this._startTime) / 1000000;

        effect.set_uniform_float(
            'iResolution',
            2,
            2,
            [width, height],
        );
        effect.set_uniform_float('iTime', 1, 1, [elapsed]);
    }

    _removeShader(actor) {
        const effect = this._effects.get(actor);
        if (!effect)
            return;

        actor.remove_effect(effect);
        this._effects.delete(actor);

        if (this._effects.size === 0 && this._laterId) {
            this._laters.remove(this._laterId);
            this._laterId = 0;
        }
    }
}
