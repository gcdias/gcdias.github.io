import St from 'gi://St';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';

import { Logger as log } from './logger.js';

// Blur radius in logical pixels for each 'show-in-overview' level (index = level).
// Level 0 shows the wallpaper unblurred. Levels 5 and 6 don't use this overlay.
const RADIUS = [0, 15, 30, 45, 60];
const DEFAULT_BRIGHTNESS = 1.0;

// Draws the current wallpaper (live, one copy per monitor) at the bottom of the
// overview, blurred on the GPU. Same approach as GNOME's lock screen
// (js/ui/unlockDialog.js). BackgroundManager reads picture-uri / picture-uri-dark
// itself and follows wallpaper changes, so nothing here needs the URI.
export class OverviewBlur {
    constructor() {
        this._level = -1;
        this._brightness = DEFAULT_BRIGHTNESS;
        this._bgManagers = [];
        this._group = new St.Widget({ name: 'gnomeTintOverviewBlur', visible: false });
        Main.layoutManager.overviewGroup.insert_child_at_index(this._group, 0);

        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._rebuild());
        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._scaleId = this._themeContext.connect('notify::scale-factor', () => this._updateEffects());
    }

    // level: the 'show-in-overview' value (0..6)
    setLevel(level) {
        log.s(`OverviewBlur.setLevel(${level})`);
        this._level = level;
        const visible = level >= 0 && level < RADIUS.length;
        if (visible && this._bgManagers.length === 0)
            this._rebuild();
        else if (!visible)
            this._clear();
        this._group.visible = visible;
        this._updateEffects();
        log.r(`visible: ${visible}`);
    }

    setBrightness(brightness) {
        this._brightness = brightness;
        this._updateEffects();
    }

    destroy() {
        Main.layoutManager.disconnect(this._monitorsId);
        this._themeContext.disconnect(this._scaleId);
        this._clear();
        this._group.destroy();
        this._group = null;
        this._themeContext = null;
    }

    _clear() {
        this._bgManagers.forEach(m => m.destroy());
        this._bgManagers = [];
        this._group.destroy_all_children();
    }

    _rebuild() {
        this._clear();
        if (!(this._level >= 0 && this._level < RADIUS.length))
            return;

        Main.layoutManager.monitors.forEach((monitor, monitorIndex) => {
            const widget = new St.Widget({
                x: monitor.x,
                y: monitor.y,
                width: monitor.width,
                height: monitor.height,
                effect: new Shell.BlurEffect({ name: 'blur' }),
            });
            this._bgManagers.push(new Background.BackgroundManager({
                container: widget,
                monitorIndex,
                controlPosition: false,
            }));
            this._group.add_child(widget);
        });
        this._updateEffects();
    }

    _updateEffects() {
        const radius = RADIUS[this._level] ?? 0;
        const scale = this._themeContext.scale_factor;
        for (const widget of this._group) {
            const effect = widget.get_effect('blur');
            if (!effect)
                continue;
            effect.enabled = radius > 0;
            effect.set({ radius: radius * scale, brightness: this._brightness });
        }
    }
}
