// MacTahoe Spotlight: appearance preferences page
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import {_, N_} from '../lib/i18n.js';

// Theme options. Default follows the system style, dark and light force a specific appearance.
const THEMES = [
    { value: 'default', label: N_('System') },
    { value: 'dark', label: N_('Dark') },
    { value: 'light', label: N_('Light') },
];

const SIZES = [
    { value: 'auto', label: N_('Automatic') },
    { value: 'small', label: N_('Small') },
    { value: 'medium', label: N_('Medium') },
    { value: 'large', label: N_('Large') },
    { value: 'huge', label: N_('Very Large') },
];

export function buildAppearancePage(settings) {
    const group = new Adw.PreferencesGroup({
        title: _('Appearance'),
        description: _('Choose how the launcher looks'),
    });

    const themeRow = new Adw.ComboRow({
        title: _('Theme'),
        subtitle: _('Dark, light or like the system'),
    });

    const list = new Gtk.StringList();
    for (const t of THEMES)
        list.append(_(t.label));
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

    const sizeRow = new Adw.ComboRow({
        title: _('Size'),
        subtitle: _('Automatic follows the width of the screen'),
        model: Gtk.StringList.new(SIZES.map(size => _(size.label))),
    });
    sizeRow.selected = Math.max(0,
        SIZES.findIndex(size => size.value === settings.get_string('size')));
    sizeRow.connect('notify::selected', () =>
        settings.set_string('size', SIZES[sizeRow.selected].value));
    group.add(sizeRow);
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
