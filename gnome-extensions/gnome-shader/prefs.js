import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {UNIFORMS, prepareShader} from './uniforms.js';

function readFile(file) {
    const [, contents] = file.load_contents(null);
    return new TextDecoder().decode(contents);
}

export default class GnomeShaderPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(820, 760);
        window._settings = settings; // keep alive with the window

        window.add(this._shaderPage(window, settings));
        window.add(this._playbackPage(settings));
        window.add(this._uniformsPage());
    }

    _shaderDir() {
        return Gio.File.new_for_path(GLib.build_filenamev([this.path, 'shaders']));
    }

    _examples() {
        const names = [];
        try {
            const e = this._shaderDir().enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = e.next_file(null))) {
                if (info.get_name().endsWith('.glsl'))
                    names.push(info.get_name());
            }
        } catch (e) {
            console.warn(`gnome-shader: no examples: ${e.message}`);
        }
        return names.sort((a, b) => (a === 'default.glsl' ? -1 : b === 'default.glsl' ? 1 : a.localeCompare(b)));
    }

    _currentSource(settings) {
        const source = settings.get_string('shader-source');
        if (source.trim())
            return source;
        try {
            return readFile(this._shaderDir().get_child('default.glsl'));
        } catch {
            return '';
        }
    }

    _shaderPage(window, settings) {
        const page = new Adw.PreferencesPage({title: 'Shader', icon_name: 'applications-graphics-symbolic'});

        // --- examples -----------------------------------------------------
        const examples = this._examples();
        const exampleGroup = new Adw.PreferencesGroup();
        const exampleRow = new Adw.ActionRow({
            title: 'Examples',
            subtitle: 'Load an example into the editor (press Apply to use it)',
        });
        const exampleDrop = Gtk.DropDown.new_from_strings(examples.map(n => n.replace(/\.glsl$/, '')));
        exampleDrop.valign = Gtk.Align.CENTER;
        const loadExample = new Gtk.Button({label: 'Load', valign: Gtk.Align.CENTER});
        exampleRow.add_suffix(exampleDrop);
        exampleRow.add_suffix(loadExample);
        exampleGroup.add(exampleRow);
        page.add(exampleGroup);

        // --- editor -------------------------------------------------------
        const group = new Adw.PreferencesGroup({
            title: 'Fragment shader',
            description: 'GlCanvas / Shadertoy style: define mainImage(out vec4 fragColor, in vec2 fragCoord), ' +
                'or main() writing gl_FragColor. Uniforms from the Uniforms tab are declared for you if missing. ' +
                'Ctrl+S applies.',
        });

        const buffer = new Gtk.TextBuffer();
        buffer.set_text(this._currentSource(settings), -1);
        const editor = new Gtk.TextView({
            buffer,
            monospace: true,
            wrap_mode: Gtk.WrapMode.NONE,
            top_margin: 8, bottom_margin: 8, left_margin: 8, right_margin: 8,
        });
        const scroller = new Gtk.ScrolledWindow({
            min_content_height: 420,
            hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
            child: editor,
            css_classes: ['card'],
        });
        group.add(scroller);

        // --- actions ------------------------------------------------------
        const status = new Adw.ActionRow({title: 'Status', subtitle: 'Saved shader loaded'});
        const box = new Gtk.Box({spacing: 6, valign: Gtk.Align.CENTER});
        const openBtn = new Gtk.Button({icon_name: 'document-open-symbolic', tooltip_text: 'Open a .glsl file'});
        const saveBtn = new Gtk.Button({icon_name: 'document-save-as-symbolic', tooltip_text: 'Save to a .glsl file'});
        const revertBtn = new Gtk.Button({label: 'Revert', tooltip_text: 'Reload the shader that is running'});
        const applyBtn = new Gtk.Button({label: 'Apply', css_classes: ['suggested-action']});
        [openBtn, saveBtn, revertBtn, applyBtn].forEach(b => box.append(b));
        status.add_suffix(box);
        group.add(status);
        page.add(group);

        const getText = () => {
            const [start, end] = buffer.get_bounds();
            return buffer.get_text(start, end, true);
        };
        const setStatus = text => {
            status.subtitle = GLib.markup_escape_text(text, -1);
        };

        const apply = () => {
            const source = getText();
            try {
                const {uniforms} = prepareShader(source);
                const names = uniforms.map(u => u.name);
                if ((names.includes('iMic') || names.includes('iStereoMic')) && !settings.get_boolean('enable-microphone'))
                    setStatus('Applied. iMic/iStereoMic stay silent until "Allow microphone" is on (Playback tab).');
                else
                    setStatus(`Applied. Uniforms in use: ${names.join(', ')}. GLSL compile errors go to the journal (see below).`);
            } catch (e) {
                setStatus(`Not applied: ${e.message}`);
                return;
            }
            // Same text would not emit "changed"; reset first so Apply always reloads.
            if (settings.get_string('shader-source') === source)
                settings.reset('shader-source');
            settings.set_string('shader-source', source);
        };

        applyBtn.connect('clicked', apply);
        revertBtn.connect('clicked', () => {
            buffer.set_text(this._currentSource(settings), -1);
            setStatus('Reverted to the running shader');
        });
        loadExample.connect('clicked', () => {
            const name = examples[exampleDrop.selected];
            if (!name)
                return;
            try {
                buffer.set_text(readFile(this._shaderDir().get_child(name)), -1);
                setStatus(`Loaded example ${name}; press Apply to use it`);
            } catch (e) {
                setStatus(`Could not load ${name}: ${e.message}`);
            }
        });

        const filter = new Gtk.FileFilter({name: 'GLSL shaders'});
        ['*.glsl', '*.frag', '*.fs', '*.txt'].forEach(p => filter.add_pattern(p));
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);

        openBtn.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({title: 'Open shader', filters});
            dialog.open(window, null, (d, res) => {
                try {
                    const file = d.open_finish(res);
                    buffer.set_text(readFile(file), -1);
                    setStatus(`Opened ${file.get_basename()}; press Apply to use it`);
                } catch (e) {
                    if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                        setStatus(`Could not open: ${e.message}`);
                }
            });
        });
        saveBtn.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({title: 'Save shader', initial_name: 'shader.glsl', filters});
            dialog.save(window, null, (d, res) => {
                try {
                    const file = d.save_finish(res);
                    file.replace_contents(new TextEncoder().encode(getText()), null, false,
                        Gio.FileCreateFlags.REPLACE_DESTINATION, null);
                    setStatus(`Saved ${file.get_basename()}`);
                } catch (e) {
                    if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                        setStatus(`Could not save: ${e.message}`);
                }
            });
        });

        const shortcuts = new Gtk.ShortcutController();
        shortcuts.add_shortcut(new Gtk.Shortcut({
            trigger: Gtk.ShortcutTrigger.parse_string('<Control>s'),
            action: Gtk.CallbackAction.new(() => {
                apply();
                return true;
            }),
        }));
        editor.add_controller(shortcuts);

        const showError = () => {
            const err = settings.get_string('last-error');
            if (err)
                setStatus(`Extension error: ${err}`);
        };
        window._errorId = settings.connect('changed::last-error', showError);
        window.connect('close-request', () => settings.disconnect(window._errorId));
        showError();

        // --- debugging hint -----------------------------------------------
        const hint = new Adw.PreferencesGroup({
            title: 'Compile errors',
            description: 'The GPU compiles the shader inside GNOME Shell. If the wallpaper turns black or ' +
                'does not change, read the error with:\n  journalctl -f -o cat /usr/bin/gnome-shell\n' +
                'Line numbers in those messages match the editor.',
        });
        page.add(hint);

        return page;
    }

    _playbackPage(settings) {
        const page = new Adw.PreferencesPage({title: 'Playback', icon_name: 'media-playback-start-symbolic'});

        const group = new Adw.PreferencesGroup({title: 'Animation'});
        const fps = new Adw.SpinRow({
            title: 'Frames per second',
            subtitle: 'Lower values use less GPU and battery',
            adjustment: new Gtk.Adjustment({lower: 1, upper: 144, step_increment: 1, page_increment: 10}),
        });
        settings.bind('fps', fps, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(fps);

        const paused = new Adw.SwitchRow({title: 'Paused', subtitle: 'Keep the current frame'});
        settings.bind('paused', paused, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(paused);
        page.add(group);

        const inputs = new Adw.PreferencesGroup({title: 'Inputs'});
        const mic = new Adw.SwitchRow({
            title: 'Allow microphone',
            subtitle: 'Feeds iMic and iStereoMic. Only opened when the shader uses them.',
        });
        settings.bind('enable-microphone', mic, 'active', Gio.SettingsBindFlags.DEFAULT);
        inputs.add(mic);

        const sensors = new Adw.SwitchRow({
            title: 'Use device sensors',
            subtitle: 'Orientation (iAccelerometer, iGravity) and iAmbientLight from iio-sensor-proxy, on devices that have them',
        });
        settings.bind('enable-sensors', sensors, 'active', Gio.SettingsBindFlags.DEFAULT);
        inputs.add(sensors);
        page.add(inputs);

        return page;
    }

    _uniformsPage() {
        const page = new Adw.PreferencesPage({title: 'Uniforms', icon_name: 'accessories-dictionary-symbolic'});
        const group = new Adw.PreferencesGroup({
            title: 'Available uniforms',
            description: 'Same names and types as common/glcanvas.js. Click a row to copy its declaration.',
        });
        for (const u of UNIFORMS) {
            const decl = `uniform ${u.type} ${u.name};`;
            const row = new Adw.ActionRow({
                title: decl,
                subtitle: GLib.markup_escape_text(u.desc, -1),
                activatable: true,
                css_classes: ['monospace'],
            });
            row.connect('activated', () => {
                Gdk.Display.get_default().get_clipboard().set(decl);
            });
            group.add(row);
        }
        page.add(group);
        return page;
    }
}
