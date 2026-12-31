// MacTahoe Spotlight: launcher popup
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {searchApps} from './appSearch.js';
import {evaluate, formatResult} from './calculator.js';
import {searchFiles, openFile, warmUp} from './fileSearch.js';

const MAX_APPS = 6;
const MAX_FILES = 5;
// File search hits a D-Bus service and an index: wait for a pause in typing
// and for enough characters to give meaningful matches.
const FILE_SEARCH_DELAY_MS = 200;
const FILE_SEARCH_MIN_CHARS = 3;
const ICON_SIZE = 32;
// Fraction of the monitor height above the popup, like macOS Spotlight.
const TOP_OFFSET = 0.22;
// ease() skips these when the user turns animations off in GNOME.
const OPEN_MS = 160;
const CLOSE_MS = 110;
const RESIZE_MS = 140;
const CLOSED_SCALE = 0.96;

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
        this._fileSearchTimeoutId = 0;
        this._fileSearchCancellable = null;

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
        this._box.set_pivot_point(0.5, 0.5);
        this.add_child(this._box);

        this._entry = new St.Entry({
            style_class: 'spotlight-entry',
            hint_text: 'Rechercher une application ou un fichier',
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
            // Rows stay inside while the height is animated.
            clip_to_allocation: true,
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

        // Reopened during the closing animation: finish that one first.
        this._box.remove_all_transitions();
        this._entry.set_text('');

        Main.uiGroup.set_child_above_sibling(this, null);
        this.reactive = true;
        this.show();

        this._box.opacity = 0;
        this._box.set_scale(CLOSED_SCALE, CLOSED_SCALE);
        this._box.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: OPEN_MS,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });

        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        this._entry.grab_key_focus();
        warmUp();
    }

    close() {
        if (!this.isOpen)
            return;
        Main.popModal(this._grab);
        this._grab = null;
        this._cancelFileSearch();

        // The keyboard is already released: let clicks through as well.
        this.reactive = false;
        this._box.ease({
            opacity: 0,
            scale_x: CLOSED_SCALE,
            scale_y: CLOSED_SCALE,
            duration: CLOSE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                this.hide();
                this._entry.set_text('');
            },
        });
    }

    _syncTheme() {
        let theme = this._settings.get_string('theme-preference');
        if (theme !== 'light' && theme !== 'dark')
            // GNOME's light mode is stored as 'default', not 'prefer-light'.
            theme = this._ifaceSettings.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light';

        if (theme === 'light')
            this._box.add_style_class_name('theme-light');
        else
            this._box.remove_style_class_name('theme-light');
    }

    // Each result is {name, createIcon, activate, hint?}. A calculation, when
    // the query is one, comes first so Enter copies it straight away.
    _buildItems(query) {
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

        for (const app of searchApps(query, MAX_APPS)) {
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
        this._cancelFileSearch();
        const query = this._entry.get_text().trim();
        const oldHeight = this._resultsHeight();
        this._results.destroy_all_children();
        // Its top border would show as a stray line; _addItems() shows it again.
        this._results.hide();
        this._rows = [];
        this._items = [];

        if (query) {
            this._addItems(this._buildItems(query));
            if (query.length >= FILE_SEARCH_MIN_CHARS)
                this._scheduleFileSearch(query);
        }
        this._select(this._rows.length > 0 ? 0 : -1);
        this._animateResults(oldHeight);
    }

    _resultsHeight() {
        return this._results.visible ? this._results.height : 0;
    }

    // Glides to a taller list. Opening from nothing and shrinking are instant:
    // animating them shows a panel without its rows, which flashes while typing.
    _animateResults(oldHeight) {
        this._results.remove_transition('height');
        this._results.set_height(-1);
        if (!this._results.visible) {
            this._box.remove_style_class_name('has-results');
            return;
        }
        this._box.add_style_class_name('has-results');

        const [, natural] = this._results.get_preferred_height(-1);
        const height = natural - this._results.margin_top - this._results.margin_bottom;
        if (oldHeight === 0 || height <= oldHeight)
            return;
        this._results.set_height(oldHeight);
        this._results.ease({
            height,
            duration: RESIZE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => this._results.set_height(-1),
        });
    }

    _scheduleFileSearch(query) {
        const cancellable = new Gio.Cancellable();
        this._fileSearchCancellable = cancellable;
        this._fileSearchTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            FILE_SEARCH_DELAY_MS, () => {
                this._fileSearchTimeoutId = 0;
                const terms = query.split(/\s+/);
                searchFiles(terms, MAX_FILES, cancellable).then(files => {
                    // A newer keystroke or a close cancels this search.
                    if (cancellable.is_cancelled() || files.length === 0)
                        return;
                    const oldHeight = this._resultsHeight();
                    this._addSection('Fichiers');
                    this._addItems(files.map(file => ({
                        name: file.name,
                        hint: file.description,
                        createIcon: () => new St.Icon({
                            gicon: file.gicon,
                            fallback_icon_name: 'text-x-generic',
                            icon_size: ICON_SIZE,
                        }),
                        activate: () => openFile(file.id, terms),
                    })));
                    if (this._selected < 0)
                        this._select(0);
                    this._animateResults(oldHeight);
                });
                return GLib.SOURCE_REMOVE;
            });
    }

    _cancelFileSearch() {
        if (this._fileSearchTimeoutId) {
            GLib.source_remove(this._fileSearchTimeoutId);
            this._fileSearchTimeoutId = 0;
        }
        this._fileSearchCancellable?.cancel();
        this._fileSearchCancellable = null;
    }

    _addSection(title) {
        this._results.add_child(new St.Label({
            text: title,
            style_class: 'spotlight-section',
        }));
    }

    _addItems(items) {
        for (const item of items) {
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
            this._items.push(item);
        }
        this._results.visible = this._rows.length > 0;
    }

    _select(index) {
        this._rows[this._selected]?.remove_style_pseudo_class('selected');
        this._selected = index;
        this._rows[index]?.add_style_pseudo_class('selected');
    }

    _launch(index) {
        const item = this._items[index];
        // Rows stay on screen, hence clickable, while the popup fades out.
        if (!item || !this.isOpen)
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
        this._cancelFileSearch();
        this._settings.disconnectObject(this);
        this._ifaceSettings.disconnectObject(this);
        this._entry.clutter_text.disconnectObject(this);
        super.destroy();
    }
});
