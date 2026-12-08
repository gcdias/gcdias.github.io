import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class WallpaperShaderPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const configuredSource = settings.get_string('shader-source');
        let shaderSource = configuredSource;

        if (!shaderSource) {
            const shaderFile = Gio.File.new_for_path(
                GLib.build_filenamev([this.path, 'shader.glsl']),
            );
            const [success, contents] = shaderFile.load_contents(null);
            if (!success)
                throw new Error(`Could not load wallpaper shader at ${shaderFile.get_path()}`);

            shaderSource = new TextDecoder().decode(contents);
        }

        const page = new Adw.PreferencesPage({
            title: 'Shader',
            icon_name: 'applications-graphics-symbolic',
        });
        const group = new Adw.PreferencesGroup({
            title: 'Shadertoy-style GLSL shader',
            description: 'Define mainImage(out vec4 fragColor, in vec2 fragCoord). The iResolution and iTime uniforms are updated live.',
        });
        const buffer = new Gtk.TextBuffer();
        buffer.set_text(shaderSource, -1);

        const editor = new Gtk.TextView({
            buffer,
            monospace: true,
            wrap_mode: Gtk.WrapMode.NONE,
            top_margin: 8,
            bottom_margin: 8,
            left_margin: 8,
            right_margin: 8,
        });
        const scrolledWindow = new Gtk.ScrolledWindow({
            min_content_height: 400,
            min_content_width: 600,
            hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
            child: editor,
        });
        group.add(scrolledWindow);

        const applyRow = new Adw.ActionRow({
            title: 'Apply shader',
            subtitle: 'The change takes effect immediately and is saved in extension settings. Legacy texture snippets are also supported.',
        });
        const applyButton = new Gtk.Button({
            label: 'Apply',
            valign: Gtk.Align.CENTER,
        });
        applyButton.connect('clicked', () => {
            const [start, end] = buffer.get_bounds();
            const source = buffer.get_text(start, end, true);
            if (!source.trim()) {
                applyRow.subtitle = 'Shader source cannot be empty.';
                return;
            }

            if (!settings.set_string('shader-source', source)) {
                applyRow.subtitle = 'Could not save shader source to extension settings.';
                return;
            }

            applyRow.subtitle = 'Shader applied.';
        });
        applyRow.add_suffix(applyButton);
        group.add(applyRow);
        page.add(group);
        window.add(page);
    }
}
