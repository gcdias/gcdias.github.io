// https://gjs-docs.gnome.org/gjs/

import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf'; 
import Soup from 'gi://Soup?version=3.0';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import { Logger as log } from './utils/logger.js';
import { Utils as utils } from './utils/utils.js';

import { Bing } from './wp/bing.js';
import { Picsum } from './wp/picsum.js';
import { Wiki } from './wp/wiki.js';
import { Nasa } from './wp/nasa.js';
import { Wall } from './wp/wall.js';


Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');

function getUserImageFiles(folderPath) {
    const folder = Gio.File.new_for_path(folderPath);
    const enumerator = folder.enumerate_children(
        'standard::name,standard::type,standard::content-type',
        Gio.FileQueryInfoFlags.NONE,
        null,
    );
    const files = [];
    try {
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            if (info.get_file_type() !== Gio.FileType.REGULAR)
                continue;

            const contentType = info.get_content_type();
            const mimeType = contentType
                ? Gio.content_type_get_mime_type(contentType)
                : null;
            if (mimeType?.startsWith('image/'))
                files.push(folder.get_child(info.get_name()).get_path());
        }
    } finally {
        enumerator.close(null);
    }

    return files.sort();
}

function blurPixbuf(pixbuf, radius) {
    const width = pixbuf.get_width();
    const height = pixbuf.get_height();
    const channels = pixbuf.get_n_channels();
    const rowstride = pixbuf.get_rowstride();
    const source = pixbuf.get_pixels();
    const rgb = new Uint8Array(width * height * 3);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const sourceIndex = y * rowstride + x * channels;
            const targetIndex = (y * width + x) * 3;
            rgb[targetIndex] = source[sourceIndex];
            rgb[targetIndex + 1] = source[sourceIndex + 1];
            rgb[targetIndex + 2] = source[sourceIndex + 2];
        }
    }

    const blurRadius = Math.min(
        Math.max(0, Math.round(radius)),
        Math.max(width, height),
    );
    const kernelSize = blurRadius * 2 + 1;
    const horizontal = new Uint8Array(rgb.length);
    const blurred = new Uint8Array(rgb.length);

    for (let y = 0; y < height; y++) {
        for (let channel = 0; channel < 3; channel++) {
            let sum = 0;
            for (let offset = -blurRadius; offset <= blurRadius; offset++) {
                const x = Math.max(0, Math.min(width - 1, offset));
                sum += rgb[(y * width + x) * 3 + channel];
            }

            for (let x = 0; x < width; x++) {
                horizontal[(y * width + x) * 3 + channel] = Math.round(sum / kernelSize);
                const leavingX = Math.max(0, x - blurRadius);
                const enteringX = Math.min(width - 1, x + blurRadius + 1);
                sum += rgb[(y * width + enteringX) * 3 + channel]
                    - rgb[(y * width + leavingX) * 3 + channel];
            }
        }
    }

    for (let x = 0; x < width; x++) {
        for (let channel = 0; channel < 3; channel++) {
            let sum = 0;
            for (let offset = -blurRadius; offset <= blurRadius; offset++) {
                const y = Math.max(0, Math.min(height - 1, offset));
                sum += horizontal[(y * width + x) * 3 + channel];
            }

            for (let y = 0; y < height; y++) {
                blurred[(y * width + x) * 3 + channel] = Math.round(sum / kernelSize);
                const leavingY = Math.max(0, y - blurRadius);
                const enteringY = Math.min(height - 1, y + blurRadius + 1);
                sum += horizontal[(enteringY * width + x) * 3 + channel]
                    - horizontal[(leavingY * width + x) * 3 + channel];
            }
        }
    }

    const bytes = GLib.Bytes.new(blurred);
    return GdkPixbuf.Pixbuf.new_from_bytes(
        bytes,
        GdkPixbuf.Colorspace.RGB,
        false,
        8,
        width,
        height,
        width * 3,
    );
}

const IGnome = {
    
    settings: new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}),
    
    YARU: {
        'Yaru-red': 'red',
        'Yaru': 'orange',
        'Yaru-yellow': 'yellow',
        'Yaru-olive': 'green',
        'Yaru-prussiangreen': 'teal',
        'Yaru-blue': 'blue',
        'Yaru-purple': 'purple',
        'Yaru-magenta': 'pink'
    },

    PTYXIS: [
        'Omni',
        'Birds Of Paradise',
        'Elic',
        'Pali',
        'Dracula',
        'Catppuccin Mocha',
        'Gogh',
        'Elemental'
    ],

    CIDX: [ 0, 1, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7 ],

    connect: function(fn){
        return [IGnome.settings, IGnome.settings.connect('changed::color-scheme', () => {
            IGnome.prefersDark = IGnome.settings.get_string('color-scheme') === 'prefer-dark';
            fn();
        })];
    },

    isDarkMode: function() {
        log.s('gnome.isDarkMode()');
        IGnome.prefersDark = IGnome.settings.get_string('color-scheme') === 'prefer-dark';
        log.r(`Dark mode: ${IGnome.prefersDark}`);
        return IGnome.prefersDark;
    },
    
    setTheme: function(setting, hue){
        log.s(`gnome.setTheme(setting:${setting}, hue:${hue}`);
        const value = IGnome.getThemeName(hue);
        IGnome.settings.set_string(setting, value);
        log.r(`set ${setting} to ${value}`);
        return value;
    },

    setColor: function(setting, hue){
        log.s(`gnome.setColor(setting:${setting}, hue:${hue}`);
        const value = IGnome.getColorName(hue);
        IGnome.settings.set_string(setting, value);
        log.r(`set ${setting} to ${value}`);
        return value;
    },
    
    setPtyxisPal: function(name){
        try {
            const a = new Gio.Settings({schema_id: 'org.gnome.Ptyxis'});
            const b = a.get_string('default-profile-uuid');
            const c = new Gio.Settings({ schema_id: 'org.gnome.Ptyxis.Profile', path: `/org/gnome/Ptyxis/Profiles/${b}/`,});
            c.set_string('palette', name);
        } catch (error) {
            log.e(`IGnome.setPtyxisPal: ${error.message}`);
        }
    },

    genPtyxisPalette: function(app_path, hue, sat){
        
        const hsl2hex = (h,s,l) => {
            const c = utils.hsl2rgb(h,s,l);
            return utils.rgbToHex(c[0],c[1],c[2]);
        };
        const h = [ hue, 0, 90, 30, 240, 300, 180 ];
        const s = [ sat/8, sat/4, sat ];
        const l = [ 0.15, 0.50, 0.90, 0.50, 0.60, 0.30, 0.50 ];
        
        let i = utils.loadText(app_path, 'res/ptyxis.palette');
        i = i.replaceAll('(','${hsl2hex(').replaceAll(')',')}');
        i = eval("`" + i + "`");
        
        console.log(i);
        const palettesDir = GLib.build_filenamev([
            GLib.get_user_data_dir(),
            'org.gnome.Ptyxis',
            'palettes',
        ]);
        GLib.mkdir_with_parents(palettesDir, 0o755);

        const path = GLib.build_filenamev([palettesDir, 'Gnome-Tint.palette']);
        GLib.file_set_contents(path, i);
        IGnome.setPtyxisPal('Gnome-Tint');
    },

    getDefaultSettings: function(){
        return {
            'icon-theme':   IGnome.settings.get_string('icon-theme'),
            'gtk-theme':    IGnome.settings.get_string('gtk-theme'),
            'accent-color': IGnome.settings.get_string('accent-color'),
        };
    },
    getColor: function(hue){
        log.s(`gnome.getColor(hue:${hue})`);
        const len = IGnome.CIDX.length;
        const colors = Object.entries(IGnome.YARU);
        const i = Math.max(0, Math.floor(utils.normHue(hue + 180 / len) / 360 * len) % len);
        const index = IGnome.CIDX[i];
        const out = colors[index];
        log.r(`Color: ${out} (index: ${index})`);
        return out;
    },
    
    getThemeName: function(hue) {
        log.s(`gnome.getThemeName(hue:${hue})`);
        const name = IGnome.getColor(hue)[0] + (IGnome.prefersDark ? '-dark' : '');
        log.r(`getThemeName: ${name}`);
        return name;
    },

    getColorName: function(hue) {
        log.s(`gnome.getColorName(hue:${hue})`);
        const name = IGnome.getColor(hue)[1];
        log.r(`getColorName: ${name}`);
        return name;
    },
}

const wallpaper = {

    settings: new Gio.Settings({schema_id: 'org.gnome.desktop.background'}),
    //loginScr: new Gio.Settings({schema_id: 'com.ubuntu.login-screen'}),
    prefersDark: true,
    wpUriKey: 'picture-uri-dark',
    loginKey: 'background-picture-uri',
    width: 1920,
    height: 1080,
    
    init: function(prefersDark, cacheDir){
        wallpaper.setPrefersDark(prefersDark);
        wallpaper.updateResolution();
        wallpaper.cacheDir = cacheDir;
    },
    
    updateResolution: function(){
        log.s('wallpaper.updateResolution()');
        const monitor = Main.layoutManager.primaryMonitor;
        const scale = monitor?.geometry_scale ?? 1;
        log.i(`geometry: [ ${monitor?.width}, ${monitor?.height} ], scale: ${scale}`);
        [ wallpaper.width, wallpaper.height ] = monitor ? 
            [ Math.round(monitor.width * scale), Math.round(monitor.height * scale) ] : 
            [ 1920, 1080 ];
        log.r(`res: ${wallpaper.width} x ${wallpaper.height}`);
    },

    setPrefersDark: function(prefersDark){
        wallpaper.prefersDark = prefersDark;
        // GNOME 42+ has separate keys for light and dark mode
        wallpaper.wpUriKey = prefersDark ? 'picture-uri-dark' : 'picture-uri';
    },
    
    getBackgroundUri: function(){
        return wallpaper.settings.get_string(wallpaper.wpUriKey);
    },

    setBackground: function(filePath){
        const uri = Gio.File.new_for_path(filePath).get_uri();
        wallpaper.settings.set_string(wallpaper.wpUriKey, uri);
        //wallpaper.loginScr.set_string(wallpaper.loginKey, uri);
    },

    getPath: function() {
        log.s(`wallpaper.getPath()`);
        let path = null;
        // "none" means no image, only a solid/gradient color
        if (wallpaper.settings.get_string('picture-options') !== 'none'){
            const uri = wallpaper.getBackgroundUri();
            path = uri ? Gio.File.new_for_uri(uri).get_path() : null;   // null if not a local file
            // Test for day-night or other xml config wallpaper and get first file occurence
            if (path && path.endsWith('.xml')) {
                const [ok, bytes] = GLib.file_get_contents(path);
                const match = ok ? new TextDecoder().decode(bytes).match(/<file[^>]*>\s*([^<\s]+)\s*<\/file>/) : null;
                path = match ? match[1] : null;
            }
        }
        log.r(`Wallpaper path: ${path ? path : 'null'}`);
        return path;
    },

    getAverageColor: function() {
        log.s(`wallpaper.getAverageColor()`);
        let path = wallpaper.getPath();
        let [r, g, b] = [ 0, 0, 0 ];
        if (path){
            const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 64, 64, true);
            const one = pixbuf.scale_simple(1, 1, GdkPixbuf.InterpType.HYPER);
            [r, g, b] = one.get_pixels();
        }
        log.r(`Average color: rgb(${r}, ${g}, ${b})`);
        return {r, g, b};
    },

    createOverviewImage: function(inputUri, outputPath, intensity, resize = 1) {
        log.s(`wallpaper.createOverviewImage(inputUri:${inputUri}, outputPath:${outputPath}, intensity:${intensity})`);
        if (intensity === 0)
            return inputUri;

        try {
            const inputPath = Gio.File.new_for_uri(inputUri).get_path();
            if (!inputPath)
                throw new Error(`Wallpaper URI is not a local file: ${inputUri}`);

            const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(
                inputPath,
                Math.max(1, Math.round(wallpaper.width / resize)),
                Math.max(1, Math.round(wallpaper.height / resize)),
                true,
            );
            const image = intensity === 5
                ? pixbuf.scale_simple(1, 1, GdkPixbuf.InterpType.HYPER)
                : blurPixbuf(pixbuf, 10 * intensity);
            image.savev(outputPath, 'png', [], []);
            log.r(`Overview image saved to ${outputPath}`);
            return Gio.File.new_for_path(outputPath).get_uri();
        } catch (error) {
            log.e(`Failed to create overview image: ${error.message}`);
            log.r(`Returning original image URI: ${inputUri}`);
            return inputUri;
        }
    }
}




export default class GnomeTint extends Extension {

    _loadWp(){
        log.s(`GnomeTint._loadWp()`);
        if (this._settings.get_string('wp-source') === 'off') {
            log.r('GnomeTint._loadWp: wallpaper source is off');
            return;
        }

        if (this._settings.get_string('wp-source') === 'user') {
            try {
                const folderPath = this._settings.get_string('wp-user-folder');
                if (!folderPath)
                    throw new Error('No user wallpaper folder is configured');

                const files = getUserImageFiles(folderPath);
                if (files.length === 0)
                    throw new Error(`No image files found in ${folderPath}`);

                const dayOfYear = GLib.DateTime.new_now_local().get_day_of_year();
                wallpaper.setBackground(files[dayOfYear % files.length]);
                this._update();
            } catch (error) {
                log.e(`GnomeTint._loadWp user folder: ${error.message}`);
            }
            return;
        }

        const engine = this._getEngine();
        if (engine){
            engine.init(this._settings);
            engine.download()
                .then(meta => this._update())
                .catch(error => log.e(`GnomeTint._loadWp.catch ${error}`));
        }
        log.r('end _loadWp');
    }

    _apply(key, mode, fn, hue){
        this._lastSettings[key] = mode !== 'user' ? fn(key, hue) : this._defaultSettings[key];
    }

    _unloadStylesheet(){
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        if (this._customStylesheet) {
            this._theme.unload_stylesheet(this._customStylesheet);
            if (theme !== this._theme)
                theme.unload_stylesheet(this._customStylesheet);
        }
        this._theme = theme;
    }

    _loadStylesheet(stylesheet){
        const path = GLib.build_filenamev([this._cacheDir, 'theme-color.css']);
        GLib.file_set_contents(path, stylesheet);
        this._customStylesheet = Gio.File.new_for_path(path);
        this._theme.load_stylesheet(this._customStylesheet);
        log.i(`Custom Stylesheet written to ${path} and loaded`);
    }

    _replace(css, palette) {
        log.s(`GnomeTint._applyPalette(<css>, palette:${palette})`);
        let c = `${css}`;
        for (const [key, value] of Object.entries(palette)) {
            c = c.replaceAll(key, value);
        }
        log.r(`done`);
        return c;
    }

    _nextWallpaper() {
        const engine = this._getEngine();
        if (!engine)
            return;
        engine.next();
        this._loadWp();
    }

    _createStatusIcon() {
        const iconPath = GLib.build_filenamev([this.path, 'res', 'gnome-tint-color-symbolic.svg']);
        const icon = new St.Icon({
            gicon: new Gio.FileIcon({ file: Gio.File.new_for_path(iconPath) }),
            style_class: 'system-status-icon',
            style: '-st-icon-style: regular;',
        });
        this._statusIcon = new PanelMenu.Button(0.0, 'Gnome-Tint');
        this._statusIcon.add_child(icon);
        const preferencesItem = new PopupMenu.PopupMenuItem('Settings');
        preferencesItem.connect('activate', () => this.openPreferences());
        this._statusIcon.menu.addMenuItem(preferencesItem);
        const nextItem = new PopupMenu.PopupMenuItem('Next Wallpaper');
        nextItem.connect('activate', () => this._nextWallpaper());
        this._statusIcon.menu.addMenuItem(nextItem);
        Main.panel.addToStatusArea('Gnome-Tint', this._statusIcon);
        this._updateStatusIcon();
    }

    _updateStatusIcon() {
        this._statusIcon.visible = this._settings.get_boolean('show-status-icon');
    }

    _logUpdate(){
        log.updateSettings(this._settings);
    }

    _loadAuthConfig(){
        let auth_config = utils.loadText(this._cacheDir,'user.cfg');
        if (auth_config && (auth_config = JSON.parse(auth_config))){
            const wiki_auth = auth_config.auth?.wiki;
            const nasa_auth = auth_config.auth?.nasa;
            const wall_auth = auth_config.auth?.wall;
            log.i(`found auth-config: wiki=${wiki_auth}, nasa=${nasa_auth}`);
            this._settings.set_string('wiki-key', wiki_auth);
            this._settings.set_string('nasa-key', nasa_auth);
            this._settings.set_string('wall-key', wall_auth);
        } else {
            const cfg_file = utils.loadText(this.path,'res/user.src');
            console.log(cfg_file);
            utils.saveText(this._cacheDir, 'user.cfg', cfg_file);
            
            const configPath = GLib.build_filenamev([this._cacheDir, 'user.cfg']);
            const configFile = Gio.File.new_for_path(configPath);

            try {
                Gio.AppInfo.launch_default_for_uri(configFile.get_uri(), null);
            } catch (error) {
                log.e(`Could not open user.cfg: ${error.message}`);
            }
        }
    }

    _getEngine(){
        const id = this._settings.get_string('wp-source');
        return this._engines[id];
    }




    enable() {
        this._settings = this.getSettings();

        this._engines = {
            'bing': new Bing(wallpaper),
            'picsum': new Picsum(wallpaper),
            'wiki': new Wiki(wallpaper),
            'nasa': new Nasa(wallpaper),
            'wall': new Wall(wallpaper)
        }

        log.init(this._settings);
        log.s('GnomeTint.enable()');
        this._createStatusIcon();
        
        this._theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        
        this._bingIndex = 0;
        this._customStylesheet = null;
        this._defaultSettings = IGnome.getDefaultSettings();
        this._lastSettings = {};

        this._prefersDark = IGnome.isDarkMode();
        this._cacheDir = GLib.build_filenamev([GLib.get_user_cache_dir(), this.uuid]);
        GLib.mkdir_with_parents(this._cacheDir, 0o755);
        this._gtkDir = GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-4.0']);
        GLib.mkdir_with_parents(this._gtkDir, 0o755);

        this._loadAuthConfig();

        wallpaper.init(this._prefersDark, this._cacheDir);

        this._ids = [
            [wallpaper.settings, wallpaper.settings.connect('changed',           () => this._update())],
            [IGnome.settings, IGnome.settings.connect('changed::color-scheme',   () => this._update())],
            [this._settings, this._settings.connect('changed::wp-source',        () => this._loadWp())],
            [this._settings, this._settings.connect('changed::wp-user-folder',   () => {
                if (this._settings.get_string('wp-source') === 'user')
                    this._loadWp();
            })],
            [this._settings, this._settings.connect('changed::wp-index',         () => this._loadWp())],
            [this._settings, this._settings.connect('changed::show-in-overview',  () => this._update())],
            [this._settings, this._settings.connect('changed::icon-theme-src',   () => this._update())],
            [this._settings, this._settings.connect('changed::gtk-theme-src',    () => this._update())],
            [this._settings, this._settings.connect('changed::accent-color-src', () => this._update())],
            [this._settings, this._settings.connect('changed::ptyxis-theme-src', () => this._update())],
            [this._settings, this._settings.connect('changed::saturation',       () => this._update())],
            [this._settings, this._settings.connect('changed::hue-shell-shift',  () => this._update())],
            [this._settings, this._settings.connect('changed::hue-accent-shift', () => this._update())],
            [this._settings, this._settings.connect('changed::debug-timestamp',  () => this._logUpdate())],
            [this._settings, this._settings.connect('changed::debug-level',      () => this._logUpdate())],
            [this._settings, this._settings.connect('changed::show-status-icon', () => this._updateStatusIcon())],
            
        ];
        
        const bingMetadata = this._settings.get_string('wp-metadata');
        this._bingMetadata = bingMetadata ? JSON.parse(bingMetadata) : null;

        this._update();
        this._loadWp(); 
        log.r('end enable()');
    }
    
    disable() {
        log.s('GnomeTint.disable()');
        this._statusIcon.destroy();
        this._statusIcon = null;
        if (this._customStylesheet)
            this._theme.unload_stylesheet(this._customStylesheet);
        this._ids.forEach(([obj, id]) => {
            obj.disconnect(id);
        });
        this._ids = null;
        this._customStylesheet = null;
        this._theme = null;
        this._settings = null;
        this._defaultSettings = null;
        this._lastSettings = null;
        this._engines = null;
        log.r('end disable()');
        log.dismiss();
    }

    _update(id) {
        log.s(`GnomeTint._update(${id ? id : ''})`);
        this._prefersDark = IGnome.isDarkMode();

        const config = {
            iconMode:    this._settings.get_string('icon-theme-src'),
            accentMode:  this._settings.get_string('accent-color-src'),
            gtkMode:     this._settings.get_string('gtk-theme-src'),
            ptyxisMode:  this._settings.get_string('ptyxis-theme-src'),
            accentShift: this._settings.get_string('hue-accent-shift'),
            shellShift:  this._settings.get_string('hue-shell-shift'),
        }

        const avgRGB = wallpaper.getAverageColor(this._prefersDark);
        
        const [h, s, l] = utils.rgb2hsl(avgRGB.r, avgRGB.g, avgRGB.b);  
        const hue_accent = config.accentMode === 'shift' ? h + config.accentShift : h;
        const hue_shell  = config.gtkMode    === 'shift' ? h + config.shellShift  : h;
        const sat = this._settings.get_int('saturation') / 100;

        this._apply('icon-theme',   config.iconMode,   IGnome.setTheme, hue_accent);
        this._apply('gtk-theme',    config.gtkMode,    IGnome.setTheme, hue_shell);
        this._apply('accent-color', config.accentMode, IGnome.setColor, hue_accent);
        
        //this._applyTheme('icon-theme','icon-theme-src', hue_accent, gnome.getThemeName);
        //this._applyTheme('accent-color','accent-color-src', hue_accent, gnome.getColorName);
        //this._applyTheme('gtk-theme','gtk-theme-src', hue_shell, gnome.getThemeName);

        let hex = utils.hsl2rgb(hue_shell, sat, 0.5);
        hex = utils.rgbToHex(hex[0], hex[1], hex[2]);
        let cssSat = [ utils.pct(0.2 + sat * 0.8), utils.pct(sat * 0.4), utils.pct(sat * 0.2), utils.pct(0.6) ];
        let gtkSat = sat / 5;

        log.i(`avg-in: rgb(${avgRGB.r}, ${avgRGB.g}, ${avgRGB.b}) hue: ${h}, sat: ${sat}, hueShell: ${hue_shell}, hueAccent: ${hue_accent}, accentHex: ${hex}`);

        const styleSheetPalette = {
            '-st-accent-color': hex,
            '-st-sat0': cssSat[0],
            '-st-sat1': cssSat[1],
            '-st-sat2': cssSat[2],
            '-st-w6'  : cssSat[3]
        }

        const gtkPalette = {
            '@base_color': hex,
            '@base-sat'  : gtkSat
        }

        let stylesheet = this._replace(utils.loadText(this.path,'res/stylesheet'), styleSheetPalette);
        const blur = this._settings.get_int('show-in-overview');
        if (blur < 6){
            const overview = GLib.build_filenamev([this._cacheDir, 'overview.png']);
            const imageUri = wallpaper.createOverviewImage(
                wallpaper.getBackgroundUri(),
                overview,
                blur,
            );
            stylesheet += "\n" + utils.loadText(this.path,'res/overview').replaceAll('@wpuri', imageUri);
        }

        this._unloadStylesheet();
        this._loadStylesheet(stylesheet);

        const gtkcss = this._replace(utils.loadText(this.path,'res/gtk.css'), gtkPalette);
        utils.saveText(this._gtkDir, 'gtk.css', gtkcss);

        if (config.ptyxisMode !== 'user'){
            //IGnome.setPtyxis(hue_shell);
            IGnome.genPtyxisPalette(this.path,hue_shell,sat);
        }
            
        
        log.r('end _update()');
    }
}
