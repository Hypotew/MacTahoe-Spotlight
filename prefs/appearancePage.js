// MacTahoe Spotlight: appearance preferences page
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

// Theme options. Default follows the system style, dark and light force a specific appearance.
const THEMES = [
    { value: 'default', label: 'Système', subtitle: 'Suivre le style de GNOME' },
    { value: 'dark', label: 'Sombre', subtitle: 'Toujours en sombre' },
    { value: 'light', label: 'Clair', subtitle: 'Toujours en clair' },
];

export function buildAppearancePage(settings) {
    const group = new Adw.PreferencesGroup({
        title: 'Apparence',
        description: 'Choisir le style visuel',
    });

    const themeRow = new Adw.ComboRow({
        title: 'Thème',
        subtitle: 'Sombre, clair ou comme le système',
    });

    const list = new Gtk.StringList();
    for (const t of THEMES)
        list.append(t.label);
    themeRow.set_model(list);

    const current = settings.get_string('theme-preference');
    themeRow.set_selected(themeValueToIndex(current));

    themeRow.connect('notify::selected', () => {
        settings.set_string(
            'theme-preference',
            themeIndexToValue(themeRow.get_selected()),
        );
    });

    group.add(themeRow);
    return group;
}

function themeValueToIndex(value) {
    for (let i = 0; i < THEMES.length; i++) {
        if (THEMES[i].value === value)
            return i;
    }
    return 0;
}

function themeIndexToValue(idx) {
    if (idx >= 0 && idx < THEMES.length)
        return THEMES[idx].value;
    return 'default';
}
