// MacTahoe Spotlight: clipboard preferences page
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {_} from '../lib/i18n.js';

export function buildClipboardPage(settings) {
    const group = new Adw.PreferencesGroup({
        title: _('Clipboard'),
        description: _('Copied texts stay in memory, never on the disk. ' +
            'They are erased when the screen locks or when you log out.'),
    });
    const row = new Adw.SwitchRow({
        title: _('Keep a History'),
        subtitle: _('The last 50 copied texts. Turning it off erases everything.'),
    });
    settings.bind('clipboard-history', row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return group;
}
