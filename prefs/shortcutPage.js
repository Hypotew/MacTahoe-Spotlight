// MacTahoe Spotlight: shortcut preferences page
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later

import Gtk from 'gi://Gtk';
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import {_} from '../lib/i18n.js';

export function buildShortcutPage(settings) {
    const group = new Adw.PreferencesGroup({
        title: _('Keyboard Shortcut'),
        description: _('The shortcut that opens the launcher'),
    });

    const shortcutRow = new Adw.ActionRow({
        title: _('Open / Close'),
        subtitle: _('Click here, then press a key combination'),
    });

    const shortcutLabel = new Gtk.Label({
        label: formatShortcut(settings.get_strv('toggle-shortcut')),
        halign: Gtk.Align.END,
        valign: Gtk.Align.CENTER,
    });
    shortcutRow.add_suffix(shortcutLabel);
    shortcutRow.set_activatable(true);

    const eventController = new Gtk.EventControllerKey();
    let capturing = false;

    shortcutRow.connect('activated', () => {
        capturing = true;
        shortcutLabel.label = _('Press a combination…');
        shortcutRow.grab_focus();
    });

    eventController.connect('key-pressed', (controller, keyval, keycode, state) => {
        if (!capturing)
            return false;

        if (keyval === Gdk.KEY_Control_L || keyval === Gdk.KEY_Control_R ||
            keyval === Gdk.KEY_Shift_L || keyval === Gdk.KEY_Shift_R ||
            keyval === Gdk.KEY_Alt_L || keyval === Gdk.KEY_Alt_R ||
            keyval === Gdk.KEY_Super_L || keyval === Gdk.KEY_Super_R ||
            keyval === Gdk.KEY_Caps_Lock) {
            return true;
        }

        const mask = state & Gtk.accelerator_get_default_mod_mask();
        const binding = Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask);
        if (!binding)
            return true;
        settings.set_strv('toggle-shortcut', [binding]);
        shortcutLabel.label = formatShortcut([binding]);
        capturing = false;
        return true;
    });

    eventController.connect('key-released', () => {
        if (capturing) {
            capturing = false;
            shortcutLabel.label = formatShortcut(settings.get_strv('toggle-shortcut'));
        }
    });

    shortcutRow.add_controller(eventController);
    group.add(shortcutRow);

    const resetRow = new Adw.ActionRow({
        title: _('Restore the Default'),
        subtitle: _('Go back to Super+Space'),
    });
    const resetButton = new Gtk.Button({
        label: _('Restore'),
        valign: Gtk.Align.CENTER,
    });
    resetButton.connect('clicked', () => {
        settings.set_strv('toggle-shortcut', ['<Super>space']);
        shortcutLabel.label = formatShortcut(settings.get_strv('toggle-shortcut'));
    });
    resetRow.add_suffix(resetButton);
    group.add(resetRow);

    return group;
}

function formatShortcut(shortcutArray) {
    if (!shortcutArray || shortcutArray.length === 0)
        return _('Not set');
    const shortcut = shortcutArray[0];
    return shortcut
        .replace(/<Super>/g, 'Super+')
        .replace(/<Meta>/g, 'Meta+')
        .replace(/<Control>/g, 'Ctrl+')
        .replace(/<Shift>/g, 'Shift+')
        .replace(/<Alt>/g, 'Alt+');
}
