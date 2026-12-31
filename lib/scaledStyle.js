// MacTahoe Spotlight: stylesheet at the size of the screen
// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

// St has no unit that follows a scale of our own, so style.css is written for a
// scale of 1 and a copy with every length multiplied is what gets loaded. GNOME
// would load it by itself, unscaled, if it were named stylesheet.css.
export class ScaledStyle {
    constructor(path) {
        this._source = `${path}/style.css`;
        // Kept while loaded: GNOME reads it again when the shell theme changes.
        this._file = Gio.File.new_for_path(GLib.build_filenamev(
            [GLib.get_user_cache_dir(), 'mactahoe-spotlight', 'style.css']));
        this._scale = 0;
    }

    get _theme() {
        return St.ThemeContext.get_for_stage(global.stage).get_theme();
    }

    // Returns whether the scale changed.
    load(scale) {
        if (scale === this._scale)
            return false;
        this.unload();
        const css = new TextDecoder().decode(GLib.file_get_contents(this._source)[1])
            .replace(/(\d+)px/g, (_match, n) => `${n > 1 ? Math.round(n * scale) : n}px`);
        GLib.mkdir_with_parents(this._file.get_parent().get_path(), 0o700);
        GLib.file_set_contents(this._file.get_path(), css);
        this._theme.load_stylesheet(this._file);
        this._scale = scale;
        return true;
    }

    unload() {
        if (!this._scale)
            return;
        this._theme.unload_stylesheet(this._file);
        GLib.unlink(this._file.get_path());
        this._scale = 0;
    }
}
