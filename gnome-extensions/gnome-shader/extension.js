import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {prepareShader} from './uniforms.js';

const NOISE_SIZE = 256;
const MIC_SIZE = 32;
const MIC_SAMPLES = MIC_SIZE * MIC_SIZE;
const STANDARD_GRAVITY = 9.81;
const MAX_WALLPAPER_SIZE = 8192;

function randomBytes(length) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++)
        bytes[i] = (Math.random() * 256) & 0xff;
    return bytes;
}

let effectClassCount = 0;

/**
 * Shell.GLSLEffect builds its base pipeline once per class, so every shader
 * program gets a class of its own.
 */
function effectClass(program) {
    return GObject.registerClass({
        GTypeName: `GnomeShaderEffect${++effectClassCount}_${GLib.get_monotonic_time()}`,
    }, class extends Shell.GLSLEffect {
        vfunc_build_pipeline() {
            this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT,
                program.declarations, program.replace, true);
        }
    });
}

/** Runs a GIO-style async call and resolves with its finish() result. */
function call(start, finish) {
    return new Promise((resolve, reject) => {
        start((_source, res) => {
            try {
                resolve(finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function cogl() {
    return global.stage.context.get_backend().get_cogl_context();
}

/** Noise textures (iNoise8b256, iNoise24b256), as in GlCanvas. */
class NoiseSource {
    constructor() {
        this._grey = null;
        this._color = null;
        this._pool = null;
    }

    grey() {
        if (!this._grey) {
            const pixels = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
            for (let i = 0; i < pixels.length; i += 4) {
                const v = (Math.random() * 256) & 0xff;
                pixels[i] = pixels[i + 1] = pixels[i + 2] = v;
                pixels[i + 3] = 255;
            }
            this._grey = Cogl.Texture2D.new_from_data(cogl(), NOISE_SIZE, NOISE_SIZE,
                Cogl.PixelFormat.RGBA_8888, NOISE_SIZE * 4, pixels);
        }
        return this._grey;
    }

    color() {
        if (!this._color) {
            // Two frames' worth of random bytes; every frame uploads a window
            // at a random offset, which is much cheaper than new random data.
            const frame = NOISE_SIZE * NOISE_SIZE * 4;
            this._pool = randomBytes(frame * 2);
            for (let i = 3; i < this._pool.length; i += 4)
                this._pool[i] = 255;
            this._color = Cogl.Texture2D.new_from_data(cogl(), NOISE_SIZE, NOISE_SIZE,
                Cogl.PixelFormat.RGBA_8888, NOISE_SIZE * 4, this._pool.subarray(0, frame));
        }
        return this._color;
    }

    tick() {
        if (!this._color)
            return;
        const frame = NOISE_SIZE * NOISE_SIZE * 4;
        const offset = Math.floor(Math.random() * NOISE_SIZE * NOISE_SIZE) * 4;
        this._color.set_data(Cogl.PixelFormat.RGBA_8888, NOISE_SIZE * 4,
            this._pool.subarray(offset, offset + frame), 0);
    }

    destroy() {
        this._grey = this._color = this._pool = null;
    }
}

/** Microphone input (iMic, iStereoMic) through GStreamer. Opt-in. */
class MicSource {
    constructor() {
        this.level = [0, 0];
        this._samples = new Float32Array(MIC_SAMPLES);
        this._pixels = new Uint8Array(MIC_SAMPLES * 4).fill(128);
        this._texture = null;
        this._pipeline = null;
        this._sink = null;
    }

    async start() {
        let Gst;
        try {
            Gst = (await import('gi://Gst?version=1.0')).default;
            await import('gi://GstApp?version=1.0');
        } catch (e) {
            console.warn(`gnome-shader: GStreamer is not available, microphone disabled: ${e.message}`);
            return;
        }
        if (this._destroyed)
            return;
        this._Gst = Gst;
        if (!Gst.is_initialized())
            Gst.init(null);

        try {
            this._pipeline = Gst.parse_launch(
                'autoaudiosrc ! audioconvert ! audioresample ! ' +
                'audio/x-raw,format=F32LE,channels=2,rate=48000,layout=interleaved ! ' +
                'appsink name=sink max-buffers=4 drop=true sync=false');
            this._sink = this._pipeline.get_by_name('sink');
            this._pipeline.set_state(Gst.State.PLAYING);
        } catch (e) {
            console.warn(`gnome-shader: could not open the microphone: ${e.message}`);
            this._pipeline = null;
        }
    }

    texture() {
        if (!this._texture) {
            this._texture = Cogl.Texture2D.new_from_data(cogl(), MIC_SIZE, MIC_SIZE,
                Cogl.PixelFormat.RGBA_8888, MIC_SIZE * 4, this._pixels);
        }
        return this._texture;
    }

    tick() {
        if (!this._sink)
            return;

        let sample, got = false;
        // Poll from the main loop: appsink signals would run JS on a streaming thread.
        while ((sample = this._sink.try_pull_sample(0))) {
            const buffer = sample.get_buffer();
            const bytes = buffer.extract_dup(0, buffer.get_size());
            const frames = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.byteLength & ~7)));
            this._push(frames);
            got = true;
        }
        if (!got)
            return;

        for (let i = 0; i < MIC_SAMPLES; i++) {
            const v = Math.max(0, Math.min(255, Math.round(this._samples[i] * 128 + 128)));
            const p = i * 4;
            this._pixels[p] = this._pixels[p + 1] = this._pixels[p + 2] = v;
            this._pixels[p + 3] = 255;
        }
        this._texture?.set_data(Cogl.PixelFormat.RGBA_8888, MIC_SIZE * 4, this._pixels, 0);
    }

    _push(interleaved) {
        const n = interleaved.length >> 1;
        if (n === 0)
            return;
        let l2 = 0, r2 = 0;
        const keep = Math.min(n, MIC_SAMPLES);
        this._samples.copyWithin(0, keep);
        for (let i = 0; i < n; i++) {
            const l = interleaved[2 * i], r = interleaved[2 * i + 1];
            l2 += l * l;
            r2 += r * r;
            if (i >= n - keep)
                this._samples[MIC_SAMPLES - n + i] = (l + r) / 2;
        }
        this.level = [Math.sqrt(l2 / n), Math.sqrt(r2 / n)];
    }

    destroy() {
        this._destroyed = true;
        if (this._pipeline) {
            this._pipeline.set_state(this._Gst.State.NULL);
            this._pipeline = null;
        }
        this._sink = null;
        this._texture = null;
    }
}

/**
 * The wallpaper image (iWallpaper): picture-uri, or picture-uri-dark when
 * org.gnome.desktop.interface color-scheme is 'prefer-dark'. Reloads when any
 * of those keys change or the image file is rewritten in place, and calls
 * onChanged() once the new texture is ready.
 */
class WallpaperSource {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._texture = null;
        this.size = [1, 1];
        this._uri = null;
        this._cancellable = null;
        this._monitor = null;
        this._background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._ids = [
            [this._background, this._background.connect('changed::picture-uri', () => this._load())],
            [this._background, this._background.connect('changed::picture-uri-dark', () => this._load())],
            [this._interface, this._interface.connect('changed::color-scheme', () => this._load())],
        ];
        this._load();
    }

    texture() {
        if (!this._texture) {
            // Black until the image has loaded, or when it cannot be read.
            this._texture = Cogl.Texture2D.new_from_data(cogl(), 1, 1,
                Cogl.PixelFormat.RGBA_8888, 4, new Uint8Array([0, 0, 0, 255]));
        }
        return this._texture;
    }

    _currentUri() {
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        const darkUri = this._background.get_string('picture-uri-dark');
        return dark && darkUri ? darkUri : this._background.get_string('picture-uri');
    }

    _watch(uri) {
        this._monitor?.cancel();
        this._monitor = null;
        const file = Gio.File.new_for_uri(uri);
        if (!file.is_native())
            return;
        try {
            // Watch the folder: tools that update the wallpaper often write a new
            // file and rename it over the old one.
            this._monitor = file.get_parent().monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        } catch (e) {
            console.debug(`gnome-shader: cannot watch ${uri}: ${e.message}`);
            return;
        }
        this._monitor.set_rate_limit(1000);
        this._monitor.connect('changed', (_m, changed, other, event) => {
            const E = Gio.FileMonitorEvent;
            const hit = changed.equal(file) && [E.CHANGES_DONE_HINT, E.CREATED].includes(event) ||
                other?.equal(file) && [E.RENAMED, E.MOVED_IN].includes(event);
            if (hit)
                this._load(true);
        });
    }

    async _load(force = false) {
        const uri = this._currentUri();
        if (uri === this._uri && !force)
            return;
        if (uri !== this._uri)
            this._watch(uri);
        this._uri = uri;
        this._cancellable?.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();

        let texture = null;
        try {
            const pixbuf = await this._readPixbuf(Gio.File.new_for_uri(uri), cancellable);
            texture = this._upload(pixbuf);
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            console.warn(`gnome-shader: cannot load wallpaper ${uri}: ${e.message}`);
        }
        if (cancellable !== this._cancellable)
            return;
        this._texture = texture;
        this.size = texture ? [texture.get_width(), texture.get_height()] : [1, 1];
        this._onChanged();
    }

    async _readPixbuf(file, cancellable) {
        if (file.get_basename()?.endsWith('.xml')) {
            // Slideshow: use its first image.
            const [, contents] = await call(
                cb => file.load_contents_async(cancellable, cb),
                res => file.load_contents_finish(res));
            const m = /<(?:file|size[^>]*)>\s*([^<]+?)\s*</.exec(new TextDecoder().decode(contents));
            if (!m)
                throw new Error('no image in the slideshow');
            file = Gio.File.new_for_path(m[1]);
        }
        const stream = await call(
            cb => file.read_async(GLib.PRIORITY_DEFAULT, cancellable, cb),
            res => file.read_finish(res));
        try {
            return await call(
                cb => GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, cb),
                res => GdkPixbuf.Pixbuf.new_from_stream_finish(res));
        } finally {
            stream.close(null);
        }
    }

    _upload(pixbuf) {
        pixbuf = pixbuf.apply_embedded_orientation() ?? pixbuf;
        const w = pixbuf.get_width(), h = pixbuf.get_height();
        const scale = Math.min(1, MAX_WALLPAPER_SIZE / Math.max(w, h));
        if (scale < 1)
            pixbuf = pixbuf.scale_simple(Math.round(w * scale), Math.round(h * scale), GdkPixbuf.InterpType.BILINEAR);
        // Bottom row first, so texture(iWallpaper, fragCoord / iResolution) is upright.
        pixbuf = pixbuf.flip(false);
        if (!pixbuf.get_has_alpha())
            pixbuf = pixbuf.add_alpha(false, 0, 0, 0);
        return Cogl.Texture2D.new_from_data(cogl(), pixbuf.get_width(), pixbuf.get_height(),
            Cogl.PixelFormat.RGBA_8888, pixbuf.get_rowstride(), pixbuf.read_pixel_bytes().toArray());
    }

    destroy() {
        this._cancellable?.cancel();
        this._monitor?.cancel();
        this._monitor = null;
        for (const [settings, id] of this._ids)
            settings.disconnect(id);
        this._ids = [];
        this._texture = null;
        this._onChanged = () => {};
    }
}

/** Orientation and ambient light from iio-sensor-proxy, when present. */
class SensorSource {
    constructor(wantAccel, wantLight) {
        this.gravity = [0, 0, 0];
        this.light = 0;
        this._wantAccel = wantAccel;
        this._wantLight = wantLight;
        this._proxy = null;
        this._cancellable = new Gio.Cancellable();

        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
            'net.hadess.SensorProxy', '/net/hadess/SensorProxy', 'net.hadess.SensorProxy',
            this._cancellable, (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.debug(`gnome-shader: no sensor proxy: ${e.message}`);
                    return;
                }
                this._claim();
            });
    }

    _prop(name) {
        return this._proxy.get_cached_property(name)?.unpack();
    }

    _call(method) {
        this._proxy.call(method, null, Gio.DBusCallFlags.NONE, -1, null, (p, res) => {
            try {
                p.call_finish(res);
            } catch (e) {
                console.debug(`gnome-shader: ${method} failed: ${e.message}`);
            }
        });
    }

    _claim() {
        if (!this._proxy.get_name_owner())
            return;
        this._accel = this._wantAccel && this._prop('HasAccelerometer');
        this._light = this._wantLight && this._prop('HasAmbientLight');
        if (this._accel)
            this._call('ClaimAccelerometer');
        if (this._light)
            this._call('ClaimLight');
        this._changedId = this._proxy.connect('g-properties-changed', () => this._read());
        this._read();
    }

    _read() {
        if (this._light)
            this.light = this._prop('LightLevel') ?? 0;
        if (this._accel) {
            const g = STANDARD_GRAVITY;
            this.gravity = {
                'normal': [0, g, 0],
                'bottom-up': [0, -g, 0],
                'left-up': [-g, 0, 0],
                'right-up': [g, 0, 0],
            }[this._prop('AccelerometerOrientation')] ?? [0, 0, g];
        }
    }

    destroy() {
        this._cancellable.cancel();
        if (this._proxy) {
            if (this._changedId)
                this._proxy.disconnect(this._changedId);
            if (this._accel)
                this._call('ReleaseAccelerometer');
            if (this._light)
                this._call('ReleaseLight');
            this._proxy = null;
        }
    }
}

export default class GnomeShaderExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._backgroundGroup = Main.layoutManager._backgroundGroup;
        this._effects = new Map();
        this._timerId = 0;

        this._childAddedId = this._backgroundGroup.connect('child-added',
            (_g, actor) => this._attach(actor));
        this._childRemovedId = this._backgroundGroup.connect('child-removed',
            (_g, actor) => this._detach(actor));
        this._settingsIds = [
            this._settings.connect('changed::shader-source', () => this._reload()),
            this._settings.connect('changed::enable-microphone', () => this._reload()),
            this._settings.connect('changed::enable-sensors', () => this._reload()),
            this._settings.connect('changed::fps', () => this._restartTimer()),
            this._settings.connect('changed::paused', () => this._restartTimer()),
        ];

        this._load();
    }

    disable() {
        this._unload();
        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._backgroundGroup.disconnect(this._childAddedId);
        this._backgroundGroup.disconnect(this._childRemovedId);
        this._settingsIds = null;
        this._backgroundGroup = null;
        this._effects = null;
        this._settings = null;
    }

    _readSource() {
        const source = this._settings.get_string('shader-source');
        if (source.trim())
            return source;
        const file = Gio.File.new_for_path(GLib.build_filenamev([this.path, 'shaders', 'default.glsl']));
        const [, contents] = file.load_contents(null);
        return new TextDecoder().decode(contents);
    }

    _load() {
        try {
            this._program = prepareShader(this._readSource());
            this._effectClass = effectClass(this._program);
            this._settings.set_string('last-error', '');
        } catch (e) {
            console.error(`gnome-shader: ${e.message}`);
            this._settings.set_string('last-error', e.message);
            this._program = null;
            this._effectClass = null;
            return;
        }

        const used = new Set(this._program.uniforms.map(u => u.name));
        this._startTime = GLib.get_monotonic_time();
        this._noise = new NoiseSource();

        if (used.has('iWallpaper') || used.has('iWallpaperResolution')) {
            this._wallpaper = new WallpaperSource(() => {
                // Rebind the samplers on every pipeline with the new texture.
                for (const [actor, entry] of this._effects ?? []) {
                    entry.pipeline = null;
                    this._update(actor, entry);
                    entry.effect.queue_repaint();
                }
            });
        }

        if ((used.has('iMic') || used.has('iStereoMic')) && this._settings.get_boolean('enable-microphone')) {
            this._mic = new MicSource();
            this._mic.start().catch(e => console.error(`gnome-shader: ${e.message}`));
        }

        const wantAccel = used.has('iAccelerometer') || used.has('iGravity');
        const wantLight = used.has('iAmbientLight');
        if ((wantAccel || wantLight) && this._settings.get_boolean('enable-sensors'))
            this._sensors = new SensorSource(wantAccel, wantLight);

        for (const actor of this._backgroundGroup.get_children())
            this._attach(actor);
        this._restartTimer();
    }

    _unload() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
        for (const actor of [...this._effects.keys()])
            this._detach(actor);
        this._mic?.destroy();
        this._sensors?.destroy();
        this._noise?.destroy();
        this._wallpaper?.destroy();
        this._mic = this._sensors = this._noise = this._wallpaper = null;
        this._program = null;
        this._effectClass = null;
    }

    _reload() {
        this._unload();
        this._load();
    }

    _restartTimer() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
        if (!this._program)
            return;

        if (this._settings.get_boolean('paused')) {
            this._tick(); // draw one frame so the wallpaper is not left blank
            return;
        }

        const fps = Math.max(1, this._settings.get_int('fps'));
        this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.round(1000 / fps), () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
        GLib.Source.set_name_by_id(this._timerId, '[gnome-shader] frame');
    }

    _attach(actor) {
        if (!this._program || this._effects.has(actor))
            return;
        const effect = new this._effectClass();
        const locations = new Map(this._program.uniforms
            .filter(u => !u.sampler)
            .map(u => [u.name, effect.get_uniform_location(u.name)]));
        actor.add_effect_with_name('gnome-shader', effect);
        this._effects.set(actor, {effect, locations, pipeline: null});
        this._update(actor, this._effects.get(actor));
    }

    _detach(actor) {
        const entry = this._effects.get(actor);
        if (!entry)
            return;
        actor.remove_effect(entry.effect);
        this._effects.delete(actor);
    }

    _tick() {
        this._noise?.tick();
        this._mic?.tick();
        for (const [actor, entry] of this._effects) {
            this._update(actor, entry);
            entry.effect.queue_repaint();
        }
    }

    _bindTextures(entry) {
        // GLSLEffect keeps the same pipeline once it has painted; its layer 0
        // is the actor painted offscreen. Extra layers 1..n carry the samplers.
        const pipeline = entry.effect.get_pipeline();
        if (!pipeline || pipeline === entry.pipeline)
            return;
        entry.pipeline = pipeline;

        const setUnit = (name, unit) =>
            pipeline.set_uniform_1i(pipeline.get_uniform_location(name), unit);

        let layer = 1;
        for (const u of this._program.uniforms) {
            if (!u.sampler)
                continue;
            const texture = {
                iNoise8b256: () => this._noise.grey(),
                iNoise24b256: () => this._noise.color(),
                iMic: () => (this._mic ?? new MicSource()).texture(),
                iWallpaper: () => this._wallpaper.texture(),
            }[u.name]?.();
            if (!texture)
                continue;
            pipeline.set_layer_texture(layer, texture);
            pipeline.set_layer_wrap_mode(layer, u.name === 'iWallpaper'
                ? Cogl.PipelineWrapMode.CLAMP_TO_EDGE : Cogl.PipelineWrapMode.REPEAT);
            pipeline.set_layer_filters(layer, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            setUnit(u.name, layer);
            layer++;
        }
    }

    _update(actor, entry) {
        const {effect, locations} = entry;
        this._bindTextures(entry);

        let [ok, width, height] = effect.get_target_size();
        if (!ok || width < 1 || height < 1)
            [width, height] = [Math.max(actor.width, 1), Math.max(actor.height, 1)];

        for (const u of this._program.uniforms) {
            if (u.sampler)
                continue;
            const value = this._value(u.name, actor, width, height);
            const data = [];
            for (let i = 0; i < u.components; i++)
                data.push(value[i] ?? 0);
            // total_count is the length of `data`; GJS fills it in from the array.
            effect.set_uniform_float(locations.get(u.name), u.components, data);
        }
    }

    _value(name, actor, width, height) {
        switch (name) {
        case 'iResolution':
            return [width, height, 1];
        case 'iTime':
            return [(GLib.get_monotonic_time() - this._startTime) / 1e6];
        case 'iMouse': {
            const [px, py, mods] = global.get_pointer();
            const [, ax, ay] = actor.transform_stage_point(px, py);
            const sx = width / Math.max(actor.width, 1);
            const sy = height / Math.max(actor.height, 1);
            const down = (mods & Clutter.ModifierType.BUTTON1_MASK) ? 1 : 0;
            return [ax * sx, height - ay * sy, down];
        }
        case 'iRandom':
            return [Math.random()];
        case 'iRandom2D':
            return [Math.random(), Math.random()];
        case 'iStereoMic':
            return this._mic?.level ?? [0, 0];
        case 'iAccelerometer':
        case 'iGravity':
            return this._sensors?.gravity ?? [0, 0, 0];
        case 'iWallpaperResolution':
            return this._wallpaper?.size ?? [1, 1];
        case 'iAmbientLight':
            return [this._sensors?.light ?? 0];
        default:
            return [0, 0, 0];
        }
    }
}
