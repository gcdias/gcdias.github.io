import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const HAS_SNIPPET_API = typeof Clutter.ShaderEffect.new_with_snippet === 'function';
const LegacyShaderEffect = HAS_SNIPPET_API ? null : GObject.registerClass(
    class LegacyWallpaperShaderEffect extends Shell.GLSLEffect {
        _init(shaderSource) {
            super._init();
            this._shaderSource = shaderSource;
        }

        vfunc_build_pipeline() {
            this.add_glsl_snippet(
                Cogl.SnippetHook.TEXTURE_LOOKUP,
                '',
                this._shaderSource,
                false,
            );
        }
    },
);

export default class WallpaperShader extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._shaderSource = this._readShaderSource();

        this._backgroundGroup = Main.layoutManager._backgroundGroup;
        if (!this._backgroundGroup)
            throw new Error('GNOME Shell wallpaper background group is unavailable');

        this._effects = new Map();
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

        for (const [actor, effect] of this._effects)
            actor.remove_effect(effect);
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

        for (const [actor, effect] of this._effects)
            actor.remove_effect(effect);

        this._effects.clear();
        this._effects = null;
        this._backgroundGroup = null;
        this._shaderSource = null;
        this._settings = null;
    }

    _applyShader(actor) {
        if (this._effects.has(actor))
            return;

        const effect = this._createEffect();
        actor.add_effect(effect);
        this._effects.set(actor, effect);
    }

    _createEffect() {
        if (!HAS_SNIPPET_API)
            return new LegacyShaderEffect(this._shaderSource);

        const snippet = Cogl.Snippet.new(
            Cogl.SnippetHook.TEXTURE_LOOKUP,
            null,
            this._shaderSource,
        );
        return Clutter.ShaderEffect.new_with_snippet(snippet);
    }

    _removeShader(actor) {
        const effect = this._effects.get(actor);
        if (!effect)
            return;

        actor.remove_effect(effect);
        this._effects.delete(actor);
    }
}
