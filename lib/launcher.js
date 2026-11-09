// MacTahoe Spotlight: launcher popup
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {searchApps} from './appSearch.js';
import {evaluate, formatResult} from './calculator.js';

const MAX_RESULTS = 8;
const ICON_SIZE = 32;
// Fraction of the monitor height above the popup, like macOS Spotlight.
const TOP_OFFSET = 0.22;

// A full-monitor transparent layer holding the popup. It lives in its own
// actor in uiGroup and never touches the overview, so GNOME's own layouts are
// left alone. Clicking the layer outside the popup closes it.
export const Launcher = GObject.registerClass(
class Launcher extends St.Widget {
    _init(settings) {
        super._init({
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            visible: false,
        });
        this._settings = settings;
        this._ifaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._grab = null;
        this._items = [];
        this._rows = [];
        this._selected = -1;

        this._box = new St.BoxLayout({
            style_class: 'spotlight-container',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            // BinLayout only honours START alignment for expanding children.
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
        });
        this.add_child(this._box);

        this._entry = new St.Entry({
            style_class: 'spotlight-entry',
            hint_text: 'Rechercher une application',
            can_focus: true,
            x_expand: true,
        });
        this._entry.set_primary_icon(new St.Icon({
            icon_name: 'edit-find-symbolic',
            style_class: 'spotlight-entry-icon',
        }));
        this._box.add_child(this._entry);

        this._results = new St.BoxLayout({
            style_class: 'spotlight-results',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._box.add_child(this._results);

        const text = this._entry.clutter_text;
        text.connectObject(
            'text-changed', () => this._update(),
            // ClutterText consumes Return itself and emits 'activate' instead.
            'activate', () => this._launch(this._selected),
            'key-press-event', (_actor, event) => this._onKeyPress(event),
            this);

        this.connect('button-press-event', (_actor, event) => {
            if (!this._box.contains(global.stage.get_event_actor(event)))
                this.close();
            return Clutter.EVENT_PROPAGATE;
        });

        this._settings.connectObject('changed::theme-preference',
            () => this._syncTheme(), this);
        this._ifaceSettings.connectObject('changed::color-scheme',
            () => this._syncTheme(), this);
        this._syncTheme();

        Main.uiGroup.add_child(this);
    }

    get isOpen() {
        return this._grab !== null;
    }

    toggle() {
        if (this.isOpen)
            this.close();
        else
            this.open();
    }

    open() {
        if (this.isOpen)
            return;

        const monitor = Main.layoutManager.currentMonitor;
        this.set_position(monitor.x, monitor.y);
        this.set_size(monitor.width, monitor.height);
        this._box.translation_y = Math.round(monitor.height * TOP_OFFSET);

        Main.uiGroup.set_child_above_sibling(this, null);
        this.show();

        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        this._entry.grab_key_focus();
    }

    close() {
        if (!this.isOpen)
            return;
        Main.popModal(this._grab);
        this._grab = null;
        this.hide();
        this._entry.set_text('');
    }

    _syncTheme() {
        let theme = this._settings.get_string('theme-preference');
        if (theme !== 'light' && theme !== 'dark')
            theme = this._ifaceSettings.get_string('color-scheme') === 'prefer-light' ? 'light' : 'dark';

        if (theme === 'light')
            this._box.add_style_class_name('theme-light');
        else
            this._box.remove_style_class_name('theme-light');
    }

    // Each result is {name, createIcon, activate, hint?}. A calculation, when
    // the query is one, comes first so Enter copies it straight away.
    _buildItems(query) {
        if (!query)
            return [];
        const items = [];

        const value = evaluate(query);
        if (value !== null) {
            const result = formatResult(value);
            items.push({
                name: `= ${result}`,
                hint: 'Entrée pour copier',
                createIcon: () => new St.Icon({
                    icon_name: 'accessories-calculator',
                    icon_size: ICON_SIZE,
                }),
                activate: () => St.Clipboard.get_default().set_text(
                    St.ClipboardType.CLIPBOARD, result),
            });
        }

        for (const app of searchApps(query, MAX_RESULTS - items.length)) {
            items.push({
                name: app.get_name(),
                createIcon: () => app.create_icon_texture(ICON_SIZE),
                activate: () => {
                    if (Main.overview.visible)
                        Main.overview.hide();
                    app.activate();
                },
            });
        }
        return items;
    }

    _update() {
        const query = this._entry.get_text().trim();
        this._results.destroy_all_children();
        this._rows = [];
        this._items = this._buildItems(query);

        for (const item of this._items) {
            const row = new St.Button({
                style_class: 'spotlight-result',
                x_expand: true,
                reactive: true,
                track_hover: true,
                can_focus: false,
            });
            const content = new St.BoxLayout({
                style_class: 'spotlight-result-content',
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
            });
            content.add_child(item.createIcon());
            content.add_child(new St.Label({
                text: item.name,
                style_class: 'spotlight-result-name',
                y_align: Clutter.ActorAlign.CENTER,
            }));
            if (item.hint) {
                content.add_child(new St.Label({
                    text: item.hint,
                    style_class: 'spotlight-result-hint',
                    y_align: Clutter.ActorAlign.CENTER,
                }));
            }
            row.set_child(content);
            const index = this._rows.length;
            row.connect('clicked', () => this._launch(index));
            row.connect('notify::hover', () => {
                if (row.hover)
                    this._select(index);
            });
            this._results.add_child(row);
            this._rows.push(row);
        }

        this._results.visible = this._rows.length > 0;
        this._select(this._rows.length > 0 ? 0 : -1);
    }

    _select(index) {
        this._rows[this._selected]?.remove_style_pseudo_class('selected');
        this._selected = index;
        this._rows[index]?.add_style_pseudo_class('selected');
    }

    _launch(index) {
        const item = this._items[index];
        if (!item)
            return;
        this.close();
        item.activate();
    }

    _onKeyPress(event) {
        const n = this._rows.length;
        switch (event.get_key_symbol()) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
        case Clutter.KEY_Tab:
            if (n > 0)
                this._select((this._selected + 1) % n);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
        case Clutter.KEY_ISO_Left_Tab:
            if (n > 0)
                this._select((this._selected - 1 + n) % n);
            return Clutter.EVENT_STOP;
        default:
            return Clutter.EVENT_PROPAGATE;
        }
    }

    destroy() {
        this.close();
        this._settings.disconnectObject(this);
        this._ifaceSettings.disconnectObject(this);
        this._entry.clutter_text.disconnectObject(this);
        super.destroy();
    }
});
