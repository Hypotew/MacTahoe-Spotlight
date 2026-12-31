// MacTahoe Spotlight: launcher popup
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {ActionSearch} from './actions.js';
import {searchApps} from './appSearch.js';
import {evaluate, formatResult} from './calculator.js';
import {Glass} from './glass.js';
import {normalizeKey} from './quickKeys.js';
import {convert} from './units.js';
import {searchFiles, openFile, warmUp} from './fileSearch.js';

const MAX_APPS = 6;
const MAX_FILES = 5;
const MAX_ACTIONS = 5;
// Actions wait for a real word, so a hasty Enter does not trigger one.
const ACTION_SEARCH_MIN_CHARS = 3;
// Height of a result row with its spacing, and what the panel needs besides
// rows (search field, section titles, margin below), to fit small screens.
const ROW_HEIGHT = 46;
const PANEL_EXTRA_HEIGHT = 160;
// File search hits a D-Bus service and an index: wait for a pause in typing
// and for enough characters to give meaningful matches.
const FILE_SEARCH_DELAY_MS = 200;
const FILE_SEARCH_MIN_CHARS = 3;
const ICON_SIZE = 32;
// Same value as border-radius in stylesheet.css.
const PANEL_RADIUS = 31;
// Fraction of the monitor height above the popup, like macOS Spotlight.
const TOP_OFFSET = 0.22;
// Motion measured on Apple's macOS Tahoe demo clips: the bar itself shows up
// almost at once, and the results unroll on a spring that overshoots by 3.5 %
// after 210 ms, then settles.
const FADE_MS = 80;
const SPRING_MS = 400;
const SPRING_DAMPING = 0.73;
const SPRING_FREQUENCY = 22; // rad/s
// The results open once typing pauses, so they do not flash between keystrokes.
const REVEAL_DELAY_MS = 180;
const ROWS_FADE_MS = 130;
// How long full redraws outlive the launcher, so its last frame is wiped too.
const FULL_REDRAW_LINGER_MS = 200;

// Position of a spring released at 0 and pulled towards 1, after t seconds.
function spring(t) {
    const decay = SPRING_DAMPING * SPRING_FREQUENCY;
    const damped = SPRING_FREQUENCY * Math.sqrt(1 - SPRING_DAMPING ** 2);
    return 1 - Math.exp(-decay * t) *
        (Math.cos(damped * t) + decay / damped * Math.sin(damped * t));
}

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
        this._actionSearch = new ActionSearch(settings);
        this._maxRows = 0;
        this._grab = null;
        this._items = [];
        this._rows = [];
        this._selected = -1;
        this._fileSearchTimeoutId = 0;
        this._fileSearchCancellable = null;
        this._revealTimeoutId = 0;
        this._heightTimeline = null;
        this._fullRedraws = false;
        this._fullRedrawTimeoutId = 0;

        // The panel stacks the glass and, on top of it, the actual content.
        this._panel = new St.Widget({
            style_class: 'spotlight-panel',
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            // BinLayout only honours START alignment for expanding children.
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
        });
        this.add_child(this._panel);

        this._glass = new Glass(PANEL_RADIUS);
        this._glass.set({x_expand: true, y_expand: true});
        this._panel.add_child(this._glass);
        this._panel.connect('notify::allocation', () => this._syncGlass());

        this._box = new St.BoxLayout({
            style_class: 'spotlight-container',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
        });
        this._panel.add_child(this._box);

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

        // The completion is drawn over the entry, right after the typed text,
        // which itself is never altered.
        this._completion = new St.Label({
            style_class: 'spotlight-completion',
            // BinLayout only honours START alignment for expanding children.
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        const field = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        field.add_child(this._entry);
        field.add_child(this._completion);
        this._box.add_child(field);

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
            if (!this._panel.contains(global.stage.get_event_actor(event)))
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
        this._panel.translation_y = Math.round(monitor.height * TOP_OFFSET);
        this._maxRows = Math.max(1, Math.floor(
            (monitor.height * (1 - TOP_OFFSET) - PANEL_EXTRA_HEIGHT) / ROW_HEIGHT));
        this._actionSearch.refresh();
        this._glass.setLive(true);
        this._syncGlass();

        // Reopened during the closing animation: finish that one first.
        this._panel.remove_all_transitions();
        this._entry.set_text('');
        this._clearResults();

        this._startFullRedraws();
        Main.uiGroup.set_child_above_sibling(this, null);
        this.reactive = true;
        this.show();

        this._panel.opacity = 0;
        this._panel.ease({
            opacity: 255,
            duration: FADE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        this._entry.grab_key_focus();
        warmUp();
    }

    close(instantly = false) {
        if (!this.isOpen)
            return;
        Main.popModal(this._grab);
        this._grab = null;
        this._cancelFileSearch();
        this._cancelReveal();

        // The keyboard is already released: let clicks through as well.
        this.reactive = false;
        this._panel.ease({
            opacity: 0,
            duration: instantly ? 0 : FADE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                this.hide();
                this._glass.setLive(false);
                this._entry.set_text('');
                this._clearResults();
                this._stopFullRedrawsLater();
            },
        });
    }

    // GNOME normally sends only the changed parts of the screen to the display.
    // On some hardware the shadow of a panel that just shrank stays behind, on
    // the display only: screenshots and recordings do not show it. Redraw the
    // whole screen while the launcher is up.
    _startFullRedraws() {
        this._cancelFullRedrawTimeout();
        if (!this._fullRedraws) {
            Clutter.add_debug_flags(0, Clutter.DrawDebugFlag.DISABLE_CLIPPED_REDRAWS, 0);
            this._fullRedraws = true;
        }
    }

    _stopFullRedrawsLater() {
        this._cancelFullRedrawTimeout();
        global.stage.queue_redraw();
        this._fullRedrawTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            FULL_REDRAW_LINGER_MS, () => {
                this._fullRedrawTimeoutId = 0;
                this._stopFullRedraws();
                return GLib.SOURCE_REMOVE;
            });
    }

    _stopFullRedraws() {
        this._cancelFullRedrawTimeout();
        if (this._fullRedraws) {
            Clutter.remove_debug_flags(0, Clutter.DrawDebugFlag.DISABLE_CLIPPED_REDRAWS, 0);
            this._fullRedraws = false;
        }
    }

    _cancelFullRedrawTimeout() {
        if (this._fullRedrawTimeoutId) {
            GLib.source_remove(this._fullRedrawTimeoutId);
            this._fullRedrawTimeoutId = 0;
        }
    }

    _syncTheme() {
        let theme = this._settings.get_string('theme-preference');
        if (theme !== 'light' && theme !== 'dark')
            // GNOME's light mode is stored as 'default', not 'prefer-light'.
            theme = this._ifaceSettings.get_string('color-scheme') === 'prefer-dark' ? 'dark' : 'light';

        if (theme === 'light')
            this._panel.add_style_class_name('theme-light');
        else
            this._panel.remove_style_class_name('theme-light');
        this._glass.setTheme(theme);
    }

    _syncGlass() {
        const {x1, y1} = this._panel.get_allocation_box();
        this._glass.setOrigin(this.x + x1, this.y + y1 + this._panel.translation_y);
    }

    // Each result is {name, createIcon, activate, hint?, completes?}; completes
    // offers its name in the search field. A calculation, when
    // the query is one, comes first so Enter copies it straight away.
    _buildItems(query) {
        const items = [];

        const value = evaluate(query);
        const conversion = value === null ? convert(query) : null;
        if (value !== null || conversion) {
            const result = conversion ? conversion.value : formatResult(value);
            items.push({
                name: conversion ? `= ${result} ${conversion.unit}` : `= ${result}`,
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
                completes: true,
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

    _buildActionItems(query) {
        return this._actionSearch.search(query, MAX_ACTIONS)
            .map(action => this._toItem(action));
    }

    _toItem(action) {
        return {
            name: action.name,
            hint: action.hint,
            quickKey: action.quickKey,
            careful: action.careful,
            completes: true,
            instant: action.instant,
            createIcon: () => action.app?.create_icon_texture(ICON_SIZE) ?? new St.Icon({
                icon_name: action.iconName,
                style_class: 'spotlight-action-icon',
            }),
            activate: action.activate,
        };
    }

    // Moves to the top the action the user clearly asks for: its quick key was
    // typed, or its name starts with the query while no application has a word
    // starting with it (GNOME also matches applications on hidden keywords).
    _promoteAction(query, items, actions) {
        const quick = this._actionSearch.findByQuickKey(query);
        let top = quick ? this._toItem(quick) : null;
        if (!top) {
            const typed = normalizeKey(query);
            const named = items.some(item => !item.completes ||
                normalizeKey(item.name).split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(typed)) ||
                normalizeKey(item.name).startsWith(typed));
            if (!named) {
                top = actions.find(action => !action.careful &&
                    normalizeKey(action.name).startsWith(typed));
            }
        }
        if (!top)
            return actions;
        items.unshift(top);
        return actions.filter(a => a.name !== top.name || a.hint !== top.hint);
    }

    _update() {
        this._cancelFileSearch();
        this._cancelReveal();
        const query = this._entry.get_text().trim();
        const items = query ? this._buildItems(query) : [];
        let actions = query.length >= ACTION_SEARCH_MIN_CHARS
            ? this._buildActionItems(query) : [];
        if (query)
            actions = this._promoteAction(query, items, actions);

        if (items.length + actions.length > 0) {
            const shown = this._results.visible;
            const oldHeight = this._dropRows();
            this._addItems(items);
            this._addSection('Actions', actions);
            this._select(0);
            if (shown)
                this._showResults(oldHeight);
            else
                this._scheduleReveal();
        } else if (query) {
            // No match while typing: close at once. Rolling up here would flash
            // an emptied panel between two letters.
            this._clearResults();
        } else {
            this._rollUpResults();
        }

        if (query.length >= FILE_SEARCH_MIN_CHARS)
            this._scheduleFileSearch(query);
        this._syncCompletion();
    }

    // The rest of the selected result's name when the typed text starts it,
    // ignoring case and accents, or null.
    _missingEnd() {
        const item = this._items[this._selected];
        const typed = this._entry.get_text().trimStart();
        if (!item?.completes || !typed)
            return null;
        const start = item.name.slice(0, typed.length);
        const same = start.localeCompare(typed, undefined, {sensitivity: 'base'}) === 0;
        return same ? item.name.slice(typed.length) : null;
    }

    _syncCompletion() {
        const item = this._items[this._selected];
        const end = this._missingEnd();
        // Like macOS, a match elsewhere in the name is shown in full: "ton — Bouton".
        const text = end ?? (item?.completes ? ` — ${item.name}` : '');
        this._completion.hide();
        if (!text)
            return;

        const clutterText = this._entry.clutter_text;
        // Measured on the text itself: cursor coordinates are still those of the
        // previous, possibly scrolled, text at this point.
        const [typedWidth] = clutterText.get_layout().get_pixel_size();
        const left = clutterText.get_allocation_box().x1 + typedWidth;
        this._completion.text = text;
        const [, width] = this._completion.get_preferred_width(-1);
        if (left + width > this._entry.width)
            return;
        // A little further, to leave the cursor visible.
        this._completion.translation_x = Math.ceil(left) + 3;
        this._completion.show();
    }

    // Right or End at the end of the text types the completion in.
    _acceptCompletion() {
        const end = this._missingEnd();
        const text = this._entry.clutter_text;
        const length = [...this._entry.get_text()].length;
        const atEnd = text.cursor_position === -1 || text.cursor_position === length;
        if (!end || !this._completion.visible || !atEnd || text.get_selection())
            return Clutter.EVENT_PROPAGATE;
        this._entry.set_text(this._items[this._selected].name);
        return Clutter.EVENT_STOP;
    }

    // Removes the rows, stopping any motion, and returns the height they had.
    _dropRows() {
        const height = this._results.visible ? this._results.height : 0;
        this._stopSpring();
        this._results.remove_all_transitions();
        this._results.opacity = 255;
        this._results.destroy_all_children();
        this._rows = [];
        this._items = [];
        this._selected = -1;
        return height;
    }

    _clearResults() {
        this._cancelReveal();
        this._dropRows();
        this._results.hide();
    }

    _scheduleReveal() {
        this._revealTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            REVEAL_DELAY_MS, () => {
                this._revealTimeoutId = 0;
                this._showResults(0);
                return GLib.SOURCE_REMOVE;
            });
    }

    _cancelReveal() {
        if (this._revealTimeoutId) {
            GLib.source_remove(this._revealTimeoutId);
            this._revealTimeoutId = 0;
        }
    }

    // Unrolls the current rows from the given height. A shorter list is applied
    // at once: gliding down would show an empty panel below the last row.
    _showResults(fromHeight) {
        this._cancelReveal();
        this._results.show();
        this._results.set_height(-1);
        const [, height] = this._results.get_preferred_height(-1);
        if (height > fromHeight)
            this._springHeight(fromHeight, height, () => this._results.set_height(-1));
    }

    // Rolls the panel up to the bare search field. The old rows fade out on the
    // way, but can no longer be selected or launched.
    _rollUpResults() {
        if (!this.isOpen || !this._results.visible) {
            this._clearResults();
            return;
        }
        this._rows = [];
        this._items = [];
        this._selected = -1;
        this._results.ease({
            opacity: 0,
            duration: ROWS_FADE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        this._springHeight(this._results.height, 0, () => this._clearResults());
    }

    _springHeight(from, to, onDone) {
        this._stopSpring();
        if (!St.Settings.get().enable_animations) {
            onDone();
            return;
        }
        this._results.set_height(from);
        const timeline = new Clutter.Timeline({actor: this, duration: SPRING_MS});
        this._heightTimeline = timeline;
        timeline.connect('new-frame', (_timeline, elapsed) => {
            const height = from + (to - from) * spring(elapsed / 1000);
            this._results.set_height(Math.max(0, Math.round(height)));
        });
        timeline.connect('completed', () => {
            this._stopSpring();
            onDone();
        });
        timeline.start();
    }

    _stopSpring() {
        this._heightTimeline?.stop();
        this._heightTimeline = null;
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
                    // Nothing listed means the panel is closed or rolling up.
                    const oldHeight = this._rows.length > 0 && this._results.visible
                        ? this._results.height : this._dropRows();
                    this._addSection('Fichiers', files.map(file => ({
                        name: file.name,
                        completes: true,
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
                    this._showResults(oldHeight);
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

    _addSection(title, items) {
        if (items.length === 0 || this._rows.length >= this._maxRows)
            return;
        this._results.add_child(new St.Label({
            text: title,
            style_class: 'spotlight-section',
        }));
        this._addItems(items);
    }

    _addItems(items) {
        const room = Math.max(0, this._maxRows - this._rows.length);
        for (const item of items.slice(0, room)) {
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
                x_align: item.quickKey
                    ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.START,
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
            if (item.quickKey) {
                content.add_child(new St.Label({
                    text: item.quickKey,
                    style_class: 'spotlight-quick-key',
                    x_expand: true,
                    x_align: Clutter.ActorAlign.END,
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
    }

    _select(index) {
        this._rows[this._selected]?.remove_style_pseudo_class('selected');
        this._selected = index;
        this._rows[index]?.add_style_pseudo_class('selected');
        this._syncCompletion();
    }

    _launch(index) {
        const item = this._items[index];
        // Rows stay on screen, hence clickable, while the popup fades out.
        if (!item || !this.isOpen)
            return;
        this.close(item.instant);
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
        case Clutter.KEY_Right:
        case Clutter.KEY_End:
            return this._acceptCompletion();
        default:
            return Clutter.EVENT_PROPAGATE;
        }
    }

    destroy() {
        this.close();
        this._cancelFileSearch();
        this._cancelReveal();
        this._stopSpring();
        this._stopFullRedraws();
        this._actionSearch.destroy();
        this._settings.disconnectObject(this);
        this._ifaceSettings.disconnectObject(this);
        this._entry.clutter_text.disconnectObject(this);
        super.destroy();
    }
});
