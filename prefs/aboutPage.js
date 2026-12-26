// MacTahoe Spotlight: about preferences page
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';

export function buildAboutPage(metadata) {
    const group = new Adw.PreferencesGroup({title: 'À propos'});
    group.add(new Adw.ActionRow({
        title: 'MacTahoe Spotlight',
        subtitle: 'Lanceur d\'applications compact pour GNOME Shell.',
    }));
    group.add(new Adw.ActionRow({
        title: 'Version',
        subtitle: metadata['version-name'],
    }));
    group.add(new Adw.ActionRow({
        title: 'Licence',
        subtitle: 'GPL-3.0-or-later',
    }));
    group.add(new Adw.ActionRow({
        title: 'Crédits',
        subtitle: 'Préférences et réglages repris de itsnin/spotlight (GPL-3.0).',
    }));
    return group;
}
