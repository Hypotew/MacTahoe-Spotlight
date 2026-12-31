// MacTahoe Spotlight: a compact app launcher for GNOME Shell
// SPDX-License-Identifier: GPL-3.0-or-later
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import {Launcher} from './lib/launcher.js';

export default class SpotlightExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._launcher = new Launcher(this._settings, this.path);
        // POPUP mode is included so the same shortcut closes the launcher while it
        // holds the keyboard. Mutter follows changes to the key on its own.
        Main.wm.addKeybinding('toggle-shortcut', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._launcher.toggle());

        // The Super key, the Activities button and the hot corner all go through
        // overview.toggle(). Redirecting that single method sends them to the
        // launcher; gestures and the dock's app grid still reach the overview.
        Main.overview.toggle = () => {
            if (Main.overview.visible)
                Main.overview.hide();
            else
                this._launcher.toggle();
        };

        // GNOME opens the overview after login; land on the desktop instead.
        if (Main.layoutManager._startingUp) {
            Main.layoutManager.connectObject('startup-complete',
                () => Main.overview.hide(), this);
        }
    }

    disable() {
        Main.layoutManager.disconnectObject(this);
        // Drop the instance override so the prototype method is used again.
        delete Main.overview.toggle;
        Main.wm.removeKeybinding('toggle-shortcut');
        this._launcher.destroy();
        this._launcher = null;
        this._settings = null;
    }
}
