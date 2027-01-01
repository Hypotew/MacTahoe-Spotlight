// MacTahoe Spotlight: about preferences page
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import {_} from '../lib/i18n.js';

export function buildAboutPage(metadata) {
    const group = new Adw.PreferencesGroup({title: _('About')});
    group.add(new Adw.ActionRow({
        title: 'MacTahoe Spotlight',
        subtitle: _('A compact application launcher for GNOME Shell.'),
    }));
    group.add(new Adw.ActionRow({
        title: _('Version'),
        subtitle: metadata['version-name'],
    }));
    group.add(new Adw.ActionRow({
        title: _('License'),
        subtitle: 'GPL-3.0-or-later',
    }));
    group.add(new Adw.ActionRow({
        title: _('Credits'),
        subtitle: _('Preferences and settings based on itsnin/spotlight (GPL-3.0).'),
    }));
    return group;
}
