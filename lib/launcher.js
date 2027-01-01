// MacTahoe Spotlight: launcher popup
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {ActionSearch} from './actions.js';
import {getCatalog} from './appCatalog.js';
import {searchApps} from './appSearch.js';
import {evaluate, formatResult} from './calculator.js';
import {ClipboardHistory, formatAge} from './clipboardHistory.js';
import {Glass} from './glass.js';
import {_, N_} from './i18n.js';
import {normalizeKey} from './quickKeys.js';
import {getRecentFiles, openUri} from './recentFiles.js';
import {ScaledStyle} from './scaledStyle.js';
import {convert} from './units.js';
import {searchFiles, openFile, warmUp} from './fileSearch.js';

// Every size below is for a scale of 1, see _applyScale().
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
// Same values as in style.css.
const PANEL_RADIUS = 31;
const PANEL_PADDING = 9;
const BAR_HEIGHT = 63;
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

// The four buttons on the right of the search field, each opening a view of its
// own. Their proportions come from the same clips. The panel is always as wide
// as the bar and the buttons together, only the glass changes shape.
const MODES = [
    {id: 'apps', title: N_('Applications')},
    {id: 'files', title: N_('Files')},
    {id: 'actions', title: N_('Actions')},
    {id: 'clipboard', title: N_('Clipboard')},
];
const HINT = N_('Search');
const PANEL_WIDTH = 640; // Same value as width in style.css.
// On a Mac the panel keeps the same size in centimetres. GNOME cannot tell how
// large things look, so by default it takes that share of the screen's width.
const SCREEN_SHARE = 0.38;
const MAX_AUTO_SCALE = 1.6;
const SCALES = {small: 1, medium: 1.25, large: 1.5, huge: 1.75};
const BUTTON_GAP = 11;
const BUTTON_SIZE = 2 * PANEL_RADIUS;
const BAR_WIDTH = PANEL_WIDTH - MODES.length * (BUTTON_SIZE + BUTTON_GAP);
const BUTTON_CENTERS = MODES.map((_mode, i) =>
    BAR_WIDTH + (i + 1) * (BUTTON_SIZE + BUTTON_GAP) - PANEL_RADIUS);
// While the bar swallows them, the buttons rush towards it, shrink and melt.
const BUTTON_TRAVEL = 0.29 * PANEL_WIDTH;
const BUTTON_SHRINK = 0.3;
const BUTTON_MELT = 26;
const MODE_MAX_RESULTS = 20;
const MODE_MAX_HEIGHT = 560;
const GRID_COLUMNS = 5;
const GRID_ICON_SIZE = 60;
// Hardware codes of the 1 to 4 keys: French keyboards type other signs there.
const DIGIT_KEYCODES = [10, 11, 12, 13];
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
    _init(settings, path) {
        super._init({
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            visible: false,
        });
        this._settings = settings;
        this._ifaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._actionSearch = new ActionSearch(settings);
        this._clipboard = new ClipboardHistory(settings);
        this._path = path;
        this._style = new ScaledStyle(path);
        this._scale = 1;
        this._maxRows = 0;
        this._maxModeHeight = MODE_MAX_HEIGHT;
        this._mode = null;
        this._pointed = -1;
        this._merge = 0;
        this._mergeTarget = 0;
        this._mergeTimeline = null;
        this._scroll = null;
        this._grid = null;
        this._expanded = new Set();
        this._recentFiles = null;
        this._foundFiles = null;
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

        // Hidden by the glass: they only cast its shadow.
        const start = {
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.START,
        };
        this._barShadow = new St.Widget({style_class: 'spotlight-shadow', ...start});
        this._panel.add_child(this._barShadow);
        this._buttonShadows = MODES.map(() => new St.Widget({
            style_class: 'spotlight-button-shadow',
            pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
            y_align: Clutter.ActorAlign.START,
            ...start,
        }));
        this._buttonShadows.forEach(shadow => this._panel.add_child(shadow));

        this._glass = new Glass();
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
            hint_text: _(HINT),
            can_focus: true,
            x_expand: true,
        });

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
        this._field = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        this._field.add_child(this._entry);
        this._field.add_child(this._completion);

        // Keyboard shortcut of the button under the pointer, inside the bar.
        this._keys = new St.BoxLayout({
            style_class: 'spotlight-keys',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._keyLabel = new St.Label({style_class: 'spotlight-quick-key'});
        this._keys.add_child(new St.Label({text: 'Ctrl', style_class: 'spotlight-quick-key'}));
        this._keys.add_child(this._keyLabel);
        this._field.add_child(this._keys);
        this._box.add_child(this._field);

        this._results = new St.BoxLayout({
            style_class: 'spotlight-results',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
            // Rows stay inside while the height is animated.
            clip_to_allocation: true,
        });
        this._box.add_child(this._results);

        this._buttons = MODES.map(({id, title}, i) => {
            const button = new St.Button({
                style_class: 'spotlight-button',
                accessible_name: _(title),
                can_focus: false,
                track_hover: true,
                y_align: Clutter.ActorAlign.START,
                ...start,
                child: this._createModeIcon(id),
            });
            button.connect('clicked', () => this._setMode(id));
            button.connect('notify::hover', () => {
                if (button.hover)
                    this._point(i);
                else if (this._pointed === i)
                    this._point(-1);
            });
            this._panel.add_child(button);
            return button;
        });
        this._applyScale(1);
        this._syncMode();

        const text = this._entry.clutter_text;
        text.connectObject(
            'text-changed', () => this._update(),
            // ClutterText consumes Return itself and emits 'activate' instead.
            'activate', () => this._activate(),
            'captured-event', (_actor, event) => this._onEvent(event),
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
        this._applyScale(this._chooseScale(monitor));
        const room = monitor.height * (1 - TOP_OFFSET);
        this._maxRows = Math.max(1, Math.floor(
            (room - this._px(PANEL_EXTRA_HEIGHT)) / this._px(ROW_HEIGHT)));
        this._maxModeHeight = Math.min(this._px(MODE_MAX_HEIGHT),
            Math.floor(room - this._px(PANEL_EXTRA_HEIGHT / 2)));
        this._actionSearch.refresh();
        this._glass.setLive(true);
        this._syncGlass();

        // Reopened during the closing animation: finish that one first.
        this._panel.remove_all_transitions();
        this._reset();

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
                this._reset();
                this._stopFullRedrawsLater();
            },
        });
    }

    _px(size) {
        return Math.round(size * this._scale);
    }

    _chooseScale(monitor) {
        const schema = this._settings.settings_schema;
        const size = schema.has_key('size') ? this._settings.get_string('size') : 'auto';
        const scale = SCALES[size] ??
            Math.min(MAX_AUTO_SCALE, monitor.width * SCREEN_SHARE / PANEL_WIDTH);
        // Never wider than the screen, whatever the setting.
        return Math.min(Math.max(1, scale), monitor.width * 0.95 / PANEL_WIDTH);
    }

    // Sizes the style sheet, then what is not set there.
    _applyScale(scale) {
        this._scale = scale;
        if (!this._style.load(scale))
            return;
        const button = this._px(BUTTON_SIZE);
        [...this._buttons, ...this._buttonShadows].forEach(b => b.set_size(button, button));
        this._field.height = this._px(BAR_HEIGHT) - 2 * this._px(PANEL_PADDING);
        this._keys.translation_x = this._px(BAR_WIDTH) - this._px(PANEL_WIDTH);
        this._glass.setScale(scale, this._px(PANEL_RADIUS));
        this._setMerge(this._merge);
    }

    // Back to the bare search field and its buttons, without any motion.
    _reset() {
        this._mode = null;
        this._expanded.clear();
        this._foundFiles = null;
        this._recentFiles = null;
        this._syncMode();
        this._entry.set_text('');
        this._clearResults();
        this._stopMerge();
        this._setMerge(0);
    }

    _createModeIcon(id) {
        const file = Gio.File.new_for_path(`${this._path}/icons/spotlight-${id}-symbolic.svg`);
        return new St.Icon({
            gicon: new Gio.FileIcon({file}),
            style_class: 'spotlight-button-icon',
        });
    }

    // Shows a button's name and shortcut in the bar, or none for -1.
    _point(index) {
        if (index >= 0 && (this._mode || this._mergeTarget > 0))
            return;
        this._buttons[this._pointed]?.remove_style_pseudo_class('selected');
        this._pointed = index;
        this._buttons[index]?.add_style_pseudo_class('selected');
        this._keyLabel.text = `${index + 1}`;
        this._keys.visible = index >= 0;
        this._entry.hint_text = _(MODES[index]?.title ?? HINT);
    }

    // Icon and hint of the search field for the current mode.
    _syncMode() {
        this._point(-1);
        const mode = MODES.find(({id}) => id === this._mode);
        this._entry.hint_text = _(mode?.title ?? HINT);
        const icon = mode ? this._createModeIcon(mode.id)
            : new St.Icon({icon_name: 'edit-find-symbolic'});
        icon.style_class = 'spotlight-entry-icon';
        this._entry.set_primary_icon(icon);
    }

    // Opens a view, or goes back to the plain search with null. What is already
    // typed is kept when opening one, and then filters it.
    _setMode(id) {
        if (!this.isOpen || this._mode === id)
            return;
        this._mode = id;
        this._syncMode();
        if (id === 'files')
            this._loadRecentFiles();
        if (id === null && this._entry.get_text())
            this._entry.set_text('');
        else
            this._update();
    }

    _loadRecentFiles() {
        getRecentFiles().then(files => {
            // Closed, or even destroyed, in the meantime.
            if (!this.isOpen || this._mode !== 'files')
                return;
            this._recentFiles = files;
            this._fillMode(this._entry.get_text().trim());
        });
    }

    // From 0, the buttons beside the bar, to 1, the bar alone at full width.
    _setMerge(merge) {
        this._merge = merge;
        const width = this._px(BAR_WIDTH + (PANEL_WIDTH - BAR_WIDTH) * merge);
        const centers = BUTTON_CENTERS.map((x, i) =>
            this._scale * (x - merge * BUTTON_TRAVEL * (i + 1) / MODES.length));
        const scale = 1 - BUTTON_SHRINK * merge;
        // Drops only attract each other on the way, never at rest.
        const melt = this._scale * BUTTON_MELT * Math.min(1, merge * 8, (1 - merge) * 5);
        const half = this._px(BAR_HEIGHT) / 2;
        this._glass.setShape(width, merge < 1
            ? {centers, y: half, radius: half * scale, melt} : null);

        this._barShadow.width = width;
        // What sticks out of the bar would otherwise show before it gets there.
        if (merge < 1)
            this._box.set_clip(0, 0, width, 10000);
        else
            this._box.remove_clip();
        this._buttons.forEach((button, i) => {
            const shadow = this._buttonShadows[i];
            button.visible = shadow.visible = merge < 1;
            button.translation_x = shadow.translation_x = centers[i] - this._px(BUTTON_SIZE) / 2;
            button.opacity = 255 * Math.max(0, 1 - merge * 5);
            button.reactive = merge < 0.1;
            shadow.opacity = 255 * Math.max(0, 1 - merge * 2);
            shadow.set_scale(scale, scale);
        });
    }

    _animateMerge(target) {
        if (this._mergeTarget === target)
            return;
        this._stopMerge();
        this._mergeTarget = target;
        if (target)
            this._keys.hide();
        if (!this.isOpen || !St.Settings.get().enable_animations) {
            this._setMerge(target);
            return;
        }
        const from = this._merge;
        const timeline = new Clutter.Timeline({actor: this, duration: SPRING_MS});
        this._mergeTimeline = timeline;
        timeline.connect('new-frame', (_timeline, elapsed) => {
            const merge = from + (target - from) * spring(elapsed / 1000);
            this._setMerge(Math.min(1, Math.max(0, merge)));
        });
        timeline.connect('completed', () => {
            this._mergeTimeline = null;
            this._setMerge(target);
        });
        timeline.start();
    }

    _stopMerge() {
        this._mergeTimeline?.stop();
        this._mergeTimeline = null;
        this._mergeTarget = this._merge < 1 ? 0 : 1;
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
                hint: _('Enter to copy'),
                createIcon: () => new St.Icon({
                    icon_name: 'accessories-calculator',
                    icon_size: this._px(ICON_SIZE),
                }),
                activate: () => St.Clipboard.get_default().set_text(
                    St.ClipboardType.CLIPBOARD, result),
            });
        }

        for (const app of searchApps(query, MAX_APPS)) {
            items.push({
                name: app.get_name(),
                completes: true,
                createIcon: () => app.create_icon_texture(this._px(ICON_SIZE)),
                activate: () => this._launchApp(app),
            });
        }
        return items;
    }

    _launchApp(app) {
        if (Main.overview.visible)
            Main.overview.hide();
        app.activate();
    }

    _toFileItem(file, activate) {
        return {
            name: file.name,
            completes: true,
            hint: file.description,
            createIcon: () => new St.Icon({
                gicon: file.gicon,
                fallback_icon_name: 'text-x-generic',
                icon_size: this._px(ICON_SIZE),
            }),
            activate,
        };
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
            createIcon: () => action.app?.create_icon_texture(this._px(ICON_SIZE)) ?? new St.Icon({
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
        this._animateMerge(this._mode || query ? 1 : 0);
        if (this._mode) {
            this._fillMode(query);
            if (this._mode === 'files' && query.length >= FILE_SEARCH_MIN_CHARS)
                this._scheduleFileSearch(query);
            return;
        }

        const items = query ? this._buildItems(query) : [];
        let actions = query.length >= ACTION_SEARCH_MIN_CHARS
            ? this._buildActionItems(query) : [];
        if (query)
            actions = this._promoteAction(query, items, actions);

        if (items.length + actions.length > 0) {
            const shown = this._results.visible;
            const oldHeight = this._dropRows();
            this._addItems(items);
            this._addSection(_('Actions'), actions);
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

    // Lists what the current mode offers for the query, all of it when empty.
    _fillMode(query) {
        const oldHeight = this._dropRows();
        const list = new St.BoxLayout({
            style_class: 'spotlight-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._scroll = new St.ScrollView({
            style_class: 'spotlight-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            overlay_scrollbars: true,
            x_expand: true,
            child: list,
        });
        this._results.add_child(this._scroll);

        switch (this._mode) {
        case 'apps':
            if (query)
                this._addItems(this._buildAppItems(query));
            else
                this._addCatalog();
            break;
        case 'files':
            this._addItems(this._buildFileItems(query));
            break;
        case 'actions':
            this._addItems(this._buildModeActions(query));
            break;
        case 'clipboard':
            this._addItems(this._buildClipboardItems(query));
            break;
        }

        if (this._rows.length === 0) {
            // Still loading: wait for the files instead of claiming there are none.
            if (this._mode === 'files' && !this._recentFiles) {
                this._clearResults();
                return;
            }
            list.add_child(new St.Label({
                text: this._mode === 'clipboard' && !this._clipboard.enabled
                    ? _('The history is turned off in the settings')
                    : _('No results'),
                style_class: 'spotlight-message',
                x_align: Clutter.ActorAlign.CENTER,
            }));
        }

        // Nothing is selected in a full list, so Enter alone never acts.
        this._select(query && this._rows.length > 0 ? 0 : -1);
        // Sizes are only right once the rows are styled, hence shown.
        this._results.show();
        this._fitScroll();
        this._showResults(oldHeight);
    }

    _fitScroll() {
        this._scroll.set_height(-1);
        const [, height] = this._scroll.child.get_preferred_height(
            this._px(PANEL_WIDTH) - 2 * this._px(PANEL_PADDING));
        this._scroll.set_height(Math.min(height, this._maxModeHeight));
    }

    _buildAppItems(query) {
        return searchApps(query, MODE_MAX_RESULTS).map(app => ({
            name: app.get_name(),
            completes: true,
            createIcon: () => app.create_icon_texture(this._px(ICON_SIZE)),
            activate: () => this._launchApp(app),
        }));
    }

    _buildFileItems(query) {
        const typed = normalizeKey(query);
        const recent = (this._recentFiles ?? [])
            .filter(file => normalizeKey(file.name).includes(typed));
        const known = new Set(recent.map(file => file.id));
        const found = this._foundFiles?.query === query
            ? this._foundFiles.files.filter(file => !known.has(file.id)) : [];
        return [
            ...recent.map(file => this._toFileItem(file, () => openUri(file.id))),
            ...found.map(file => this._toFileItem(file,
                () => openFile(file.id, query.split(/\s+/)))),
        ];
    }

    _buildModeActions(query) {
        if (!query)
            return this._actionSearch.list().map(action => this._toItem(action));
        const items = [];
        const others = this._promoteAction(query, items,
            this._actionSearch.search(query, MODE_MAX_RESULTS)
                .map(action => this._toItem(action)));
        return [...items, ...others];
    }

    _buildClipboardItems(query) {
        const typed = normalizeKey(query);
        const items = this._clipboard.entries
            .filter(entry => normalizeKey(entry.text).includes(typed))
            .map(entry => ({
                name: entry.text.trim().replace(/\s+/g, ' ').slice(0, 200),
                hint: formatAge(entry),
                createIcon: () => new St.Icon({
                    icon_name: 'edit-paste-symbolic',
                    style_class: 'spotlight-action-icon',
                }),
                activate: () => St.Clipboard.get_default().set_text(
                    St.ClipboardType.CLIPBOARD, entry.text),
                remove: () => this._clipboard.remove(entry),
            }));
        if (items.length > 0 && !query) {
            items.push({
                name: _('Clear History'),
                createIcon: () => new St.Icon({
                    icon_name: 'user-trash-symbolic',
                    style_class: 'spotlight-action-icon',
                }),
                activate: () => this._clipboard.clear(),
            });
        }
        return items;
    }

    // Every application as a grid, a line for each category that can be opened.
    _addCatalog() {
        this._grid = [];
        for (const {title, apps} of getCatalog()) {
            const header = new St.BoxLayout({style_class: 'spotlight-grid-header'});
            header.add_child(new St.Label({
                text: title,
                style_class: 'spotlight-section',
                x_expand: true,
            }));
            const expanded = this._expanded.has(title);
            if (apps.length > GRID_COLUMNS) {
                const more = new St.Button({
                    style_class: 'spotlight-more',
                    label: expanded ? _('Show Less') : _('Show All'),
                    can_focus: false,
                });
                more.connect('clicked', () => this._toggleCategory(title));
                header.add_child(more);
            }
            this._scroll.child.add_child(header);

            const shown = expanded ? apps : apps.slice(0, GRID_COLUMNS);
            for (let i = 0; i < shown.length; i += GRID_COLUMNS) {
                const line = new St.BoxLayout();
                this._scroll.child.add_child(line);
                this._grid.push(shown.slice(i, i + GRID_COLUMNS)
                    .map(app => this._addTile(line, app)));
            }
        }
    }

    _toggleCategory(title) {
        if (!this._expanded.delete(title))
            this._expanded.add(title);
        const {value} = this._scroll.vadjustment;
        this._fillMode('');
        // The new list only knows its height once laid out.
        const scroll = this._scroll;
        const id = scroll.vadjustment.connect('changed', adjustment => {
            adjustment.disconnect(id);
            adjustment.value = value;
        });
    }

    _addTile(line, app) {
        const tile = new St.Button({
            style_class: 'spotlight-tile',
            track_hover: true,
            can_focus: false,
        });
        const content = new St.BoxLayout({
            style_class: 'spotlight-tile-content',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const icon = app.create_icon_texture(this._px(GRID_ICON_SIZE));
        icon.x_align = Clutter.ActorAlign.CENTER;
        content.add_child(icon);
        content.add_child(new St.Label({
            text: app.get_name(),
            style_class: 'spotlight-tile-name',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        tile.set_child(content);
        line.add_child(tile);
        return this._register(tile, {
            name: app.get_name(),
            activate: () => this._launchApp(app),
        });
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
        this._completion.hide();
        if (!this._entry.get_text().trim())
            return;
        const end = this._missingEnd();
        // Like macOS, a match elsewhere in the name is shown in full: "ton — Bouton".
        const text = end ?? (item?.completes ? ` — ${item.name}` : '');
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
        this._completion.translation_x = Math.ceil(left) + this._px(3);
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
        this._scroll = null;
        this._grid = null;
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
        this._grid = null;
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
                const max = this._mode ? MODE_MAX_RESULTS : MAX_FILES;
                searchFiles(terms, max, cancellable).then(files => {
                    // A newer keystroke or a close cancels this search.
                    if (cancellable.is_cancelled() || files.length === 0)
                        return;
                    if (this._mode) {
                        this._foundFiles = {query, files};
                        this._fillMode(query);
                        return;
                    }
                    // Nothing listed means the panel is closed or rolling up.
                    const oldHeight = this._rows.length > 0 && this._results.visible
                        ? this._results.height : this._dropRows();
                    this._addSection(_('Files'), files.map(file =>
                        this._toFileItem(file, () => openFile(file.id, terms))));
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
        // A mode scrolls, the plain search only lists what fits.
        const parent = this._scroll?.child ?? this._results;
        const room = this._scroll ? items.length
            : Math.max(0, this._maxRows - this._rows.length);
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
            parent.add_child(row);
            this._register(row, item);
        }
    }

    // Makes a row or a tile selectable, and returns its index.
    _register(row, item) {
        const index = this._rows.length;
        row.connect('clicked', () => this._launch(index));
        row.connect('notify::hover', () => {
            if (row.hover)
                this._select(index);
        });
        this._rows.push(row);
        this._items.push(item);
        return index;
    }

    _select(index) {
        this._rows[this._selected]?.remove_style_pseudo_class('selected');
        this._selected = index;
        this._rows[index]?.add_style_pseudo_class('selected');
        this._syncCompletion();
    }

    // Selects with the keyboard: what is out of sight scrolls into view.
    _moveTo(index) {
        this._select(index);
        if (!this._scroll)
            return;
        if (index === 0)
            this._scroll.vadjustment.value = 0;
        else
            ensureActorVisibleInScrollView(this._scroll, this._rows[index]);
    }

    _moveInGrid(columns, lines) {
        const line = this._grid.findIndex(indexes => indexes.includes(this._selected));
        if (line < 0) {
            this._moveTo(0);
        } else if (columns) {
            this._moveTo(Math.min(this._rows.length - 1,
                Math.max(0, this._selected + columns)));
        } else {
            const column = this._grid[line].indexOf(this._selected);
            const target = this._grid[line + lines];
            if (target)
                this._moveTo(target[Math.min(column, target.length - 1)]);
        }
    }

    // Enter: the pointed button when nothing is typed, else the selected result.
    _activate() {
        if (!this._mode && this._pointed >= 0 && !this._entry.get_text())
            this._setMode(MODES[this._pointed].id);
        else
            this._launch(this._selected);
    }

    _launch(index) {
        const item = this._items[index];
        // Rows stay on screen, hence clickable, while the popup fades out.
        if (!item || !this.isOpen)
            return;
        this.close(item.instant);
        item.activate();
    }

    // ClutterText handles the arrows, End and Backspace before 'key-press-event'
    // is emitted, so keys are caught earlier. They pass here twice: the first
    // time, the input method still has to see them, to compose characters.
    _onEvent(event) {
        if (event.type() !== Clutter.EventType.KEY_PRESS)
            return Clutter.EVENT_PROPAGATE;
        const composing = Main.inputMethod._context && Main.inputMethod._currentSource;
        if (composing && !(event.get_flags() & Clutter.EventFlags.FLAG_INPUT_METHOD))
            return Clutter.EVENT_PROPAGATE;
        return this._onKeyPress(event);
    }

    _onKeyPress(event) {
        const n = this._rows.length;
        const symbol = event.get_key_symbol();
        const empty = !this._entry.get_text();

        if (event.get_state() & Clutter.ModifierType.CONTROL_MASK) {
            const mode = MODES[DIGIT_KEYCODES.indexOf(event.get_key_code())];
            if (mode) {
                this._setMode(mode.id);
                return Clutter.EVENT_STOP;
            }
        }

        if (this._grid) {
            const move = {
                [Clutter.KEY_Left]: [-1, 0],
                [Clutter.KEY_Right]: [1, 0],
                [Clutter.KEY_Up]: [0, -1],
                [Clutter.KEY_Down]: [0, 1],
            }[symbol];
            if (move) {
                this._moveInGrid(...move);
                return Clutter.EVENT_STOP;
            }
        }

        // With nothing typed, the arrows walk through the buttons.
        if (!this._mode && empty) {
            const last = MODES.length - 1;
            if (symbol === Clutter.KEY_Right || symbol === Clutter.KEY_Tab) {
                this._point(this._pointed < last ? this._pointed + 1 : 0);
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_Left || symbol === Clutter.KEY_ISO_Left_Tab) {
                this._point(this._pointed > 0 ? this._pointed - 1 : last);
                return Clutter.EVENT_STOP;
            }
        }

        switch (symbol) {
        case Clutter.KEY_Escape:
            if (this._mode)
                this._setMode(null);
            else
                this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_BackSpace:
            if (!this._mode || !empty)
                return Clutter.EVENT_PROPAGATE;
            this._setMode(null);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Delete: {
            const item = this._items[this._selected];
            if (!item?.remove || !empty)
                return Clutter.EVENT_PROPAGATE;
            const index = this._selected;
            item.remove();
            this._fillMode('');
            // The last row, which clears everything, is never selected this way.
            if (this._rows.length > 1)
                this._moveTo(Math.min(index, this._rows.length - 2));
            return Clutter.EVENT_STOP;
        }
        case Clutter.KEY_Down:
        case Clutter.KEY_Tab:
            if (n > 0)
                this._moveTo((this._selected + 1) % n);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
        case Clutter.KEY_ISO_Left_Tab:
            if (n > 0)
                this._moveTo(this._selected > 0 ? this._selected - 1 : n - 1);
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
        this._stopMerge();
        this._stopFullRedraws();
        this._clipboard.destroy();
        this._style.unload();
        this._actionSearch.destroy();
        this._settings.disconnectObject(this);
        this._ifaceSettings.disconnectObject(this);
        this._entry.clutter_text.disconnectObject(this);
        super.destroy();
    }
});
