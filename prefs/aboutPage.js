// MacTahoe Spotlight: about preferences page
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';

export function buildAboutPage() {
    const group = new Adw.PreferencesGroup({title: 'About'});
    group.add(new Adw.ActionRow({
        title: 'MacTahoe Spotlight',
        subtitle: 'Lanceur d\'applications compact pour GNOME Shell.',
    }));
    group.add(new Adw.ActionRow({
        title: 'Version',
        subtitle: '2026.11-1',
    }));
    group.add(new Adw.ActionRow({
        title: 'License',
        subtitle: 'GPL-3.0-or-later',
    }));
    return group;
}
