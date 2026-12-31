// MacTahoe Spotlight: system and application actions
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Screenshot from 'resource:///org/gnome/shell/ui/screenshot.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import {getQuickKeys, normalizeKey} from './quickKeys.js';

function callSession(name, path, iface, method, params) {
    Gio.DBus.session.call(name, path, iface, method, params, null,
        Gio.DBusCallFlags.NONE, -1, null, (connection, result) => {
            try {
                connection.call_finish(result);
            } catch (e) {
                console.warn(`MacTahoe Spotlight: ${method} failed: ${e.message}`);
            }
        });
}

// Lowercase words without accents, so that "eteindre" finds "Éteindre".
function toWords(text) {
    return text.normalize('NFD').replace(/[\p{M}\u00AD]/gu, '').toLowerCase()
        .split(/[^\p{L}\p{N}]+/u).filter(word => word);
}

function matches(words, queryWords) {
    return queryWords.every(q => words.some(word => word.startsWith(q)));
}

// Actions that lose work (log out, restart, power off, empty the trash) all go
// through the confirmation dialog of GNOME or Files.
export class ActionSearch {
    constructor(settings) {
        this._settings = settings;
        this._system = SystemActions.getDefault();
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._notifications = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        this._appActions = null;
        Shell.AppSystem.get_default().connectObject('installed-changed',
            () => (this._appActions = null), this);
    }

    destroy() {
        Shell.AppSystem.get_default().disconnectObject(this);
    }

    // What the system allows can change, call this each time the launcher opens.
    refresh() {
        this._system.forceUpdate();
    }

    // Returns [{name, hint, activate, iconName | app, quickKey?, instant?, careful?}].
    // instant: the launcher must be gone before the action runs.
    // careful: never move it ahead of the applications by itself.
    search(query, maxResults) {
        const queryWords = toWords(query);
        if (queryWords.length === 0)
            return [];

        const usage = Shell.AppUsage.get_default();
        const fromApps = this._getAppActions().filter(a => matches(a.words, queryWords));
        // "private" should find private windows before the actions of an
        // application that merely has the word in its own name.
        fromApps.sort((a, b) =>
            matches(b.nameWords, queryWords) - matches(a.nameWords, queryWords) ||
            usage.compare(a.app.get_id(), b.app.get_id()));

        return this._getSystemActions()
            .filter(a => a.available && matches(toWords(`${a.name} ${a.keywords}`), queryWords))
            .concat(fromApps)
            .slice(0, maxResults)
            .map(a => this._withQuickKey(a));
    }

    // Every action, those of the system first.
    list() {
        return this._getSystemActions().filter(a => a.available)
            .concat([...this._getAppActions()].sort((a, b) =>
                a.hint.localeCompare(b.hint)))
            .map(a => this._withQuickKey(a));
    }

    // The action whose quick key is exactly the query, or null.
    findByQuickKey(query) {
        const typed = normalizeKey(query);
        if (!typed)
            return null;
        for (const [id, key] of getQuickKeys(this._settings)) {
            if (key !== typed)
                continue;
            const action = id === 'private-window' ? this._getPrivateWindow()
                : this._getSystemActions().find(a => a.id === id && a.available);
            return action ? this._withQuickKey(action) : null;
        }
        return null;
    }

    _withQuickKey(action) {
        const id = action === this._getPrivateWindow() ? 'private-window' : action.id;
        return {...action, quickKey: getQuickKeys(this._settings).get(id)};
    }

    // Private window of the default browser, else of the most used one.
    _getPrivateWindow() {
        const usage = Shell.AppUsage.get_default();
        const browser = Gio.AppInfo.get_default_for_uri_scheme('https')?.get_id();
        return this._getAppActions().filter(a => a.isPrivateWindow).sort((a, b) =>
            (b.app.get_id() === browser) - (a.app.get_id() === browser) ||
            usage.compare(a.app.get_id(), b.app.get_id()))[0] ?? null;
    }

    _getSystemActions() {
        const system = this._system;
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        const banners = this._notifications.get_boolean('show-banners');
        return [{
            id: 'lock',
            name: 'Verrouiller l’écran',
            keywords: 'lock session',
            iconName: 'system-lock-screen-symbolic',
            available: system.canLockScreen,
            activate: () => system.activateLockScreen(),
        }, {
            id: 'suspend',
            name: 'Mettre en veille',
            keywords: 'suspendre dormir suspend sleep',
            iconName: 'weather-clear-night-symbolic',
            available: system.canSuspend,
            activate: () => system.activateSuspend(),
        }, {
            id: 'logout',
            name: 'Se déconnecter',
            careful: true,
            keywords: 'déconnexion fermer session logout log out',
            iconName: 'system-log-out-symbolic',
            // GNOME hides its own action when there is a single user.
            available: !Main.sessionMode.isLocked,
            activate: () => callSession('org.gnome.SessionManager',
                '/org/gnome/SessionManager', 'org.gnome.SessionManager',
                'Logout', new GLib.Variant('(u)', [0])),
        }, {
            id: 'restart',
            name: 'Redémarrer',
            careful: true,
            keywords: 'redémarrage reboot restart',
            iconName: 'system-reboot-symbolic',
            available: system.canRestart,
            activate: () => system.activateRestart(),
        }, {
            id: 'power-off',
            name: 'Éteindre',
            careful: true,
            keywords: 'arrêter arrêt shutdown power off',
            iconName: 'system-shutdown-symbolic',
            available: system.canPowerOff,
            activate: () => system.activatePowerOff(),
        }, {
            id: 'style',
            name: dark ? 'Passer au style clair' : 'Passer au style sombre',
            keywords: 'mode thème sombre clair dark light theme',
            iconName: 'dark-mode-symbolic',
            available: true,
            activate: () => {
                Main.layoutManager.screenTransition.run();
                this._interface.set_string('color-scheme', dark ? 'default' : 'prefer-dark');
            },
        }, {
            id: 'do-not-disturb',
            name: banners ? 'Activer Ne pas déranger' : 'Désactiver Ne pas déranger',
            keywords: 'notifications silence do not disturb dnd',
            iconName: 'notifications-disabled-symbolic',
            available: true,
            activate: () => this._notifications.set_boolean('show-banners', !banners),
        }, {
            id: 'screenshot',
            name: 'Prendre une capture d’écran',
            keywords: 'vidéo enregistrer screenshot screencast record',
            iconName: 'screenshooter-symbolic',
            available: true,
            instant: true,
            activate: () => Screenshot.showScreenshotUI(),
        }, {
            id: 'empty-trash',
            name: 'Vider la corbeille',
            careful: true,
            keywords: 'supprimer empty trash',
            iconName: 'user-trash-symbolic',
            available: true,
            activate: () => callSession('org.gnome.Nautilus',
                '/org/gnome/Nautilus/FileOperations2', 'org.gnome.Nautilus.FileOperations2',
                'EmptyTrash', new GLib.Variant('(ba{sv})', [true, {}])),
        }].map(action => ({...action, hint: 'Système'}));
    }

    // The actions applications declare themselves, as in the dock's menu.
    _getAppActions() {
        if (this._appActions)
            return this._appActions;

        const appSystem = Shell.AppSystem.get_default();
        this._appActions = [];
        for (const info of appSystem.get_installed()) {
            const app = info.should_show() ? appSystem.lookup_app(info.get_id()) : null;
            if (!app)
                continue;
            for (const id of info.list_actions()) {
                const name = info.get_action_name(id);
                if (!name)
                    continue;
                this._appActions.push({
                    name,
                    hint: app.get_name(),
                    app,
                    isPrivateWindow: /private|incognito/i.test(id),
                    nameWords: toWords(name),
                    words: toWords(`${name} ${app.get_name()}`),
                    activate: () => {
                        Main.overview.hide();
                        app.launch_action(id, global.get_current_time(), -1);
                    },
                });
            }
        }
        return this._appActions;
    }
}
