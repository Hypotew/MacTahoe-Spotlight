// MacTahoe Spotlight: clipboard history
// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import {_} from './i18n.js';

const SETTING = 'clipboard-history';
const MAX_ENTRIES = 50;
const MAX_CHARS = 100000;
// Set by password managers on what they copy.
const SECRET_TYPE = 'x-kde-passwordManagerHint';

// Texts copied since the session was unlocked. They are kept in memory only,
// never written anywhere: locking the screen or logging out erases them.
export class ClipboardHistory {
    constructor(settings) {
        this._settings = settings;
        this.entries = [];
        // Without a freshly compiled schema, reading the key would abort the shell.
        this._available = settings.settings_schema.has_key(SETTING);
        this._selection = global.display.get_selection();
        this._selection.connectObject('owner-changed', (_selection, type, source) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD && source)
                this._read();
        }, this);
        if (this._available) {
            settings.connectObject(`changed::${SETTING}`, () => {
                if (!this.enabled)
                    this.clear();
            }, this);
        }
    }

    get enabled() {
        return this._available && this._settings.get_boolean(SETTING);
    }

    _read() {
        const clipboard = St.Clipboard.get_default();
        const type = St.ClipboardType.CLIPBOARD;
        if (!this.enabled || clipboard.get_mimetypes(type).includes(SECRET_TYPE))
            return;
        clipboard.get_text(type, (_clipboard, text) => {
            // It may have been turned off, or destroyed, in the meantime.
            if (!this._selection || !this.enabled || !text?.trim() || text.length > MAX_CHARS)
                return;
            this.entries = [
                {text, time: GLib.get_monotonic_time()},
                ...this.entries.filter(entry => entry.text !== text),
            ].slice(0, MAX_ENTRIES);
        });
    }

    remove(entry) {
        this.entries = this.entries.filter(e => e !== entry);
    }

    clear() {
        this.entries = [];
    }

    destroy() {
        this._selection.disconnectObject(this);
        this._selection = null;
        this._settings.disconnectObject(this);
        this.clear();
    }
}

export function formatAge(entry) {
    const minutes = Math.floor((GLib.get_monotonic_time() - entry.time) / 60e6);
    if (minutes < 1)
        return _('Just now');
    return minutes < 60 ? _('%d min ago').replace('%d', minutes)
        : _('%d h ago').replace('%d', Math.floor(minutes / 60));
}
