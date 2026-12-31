// MacTahoe Spotlight: clipboard preferences page
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

export function buildClipboardPage(settings) {
    const group = new Adw.PreferencesGroup({
        title: 'Presse-papiers',
        description: 'Les textes copiés restent en mémoire, jamais sur le disque. ' +
            'Ils sont effacés quand l’écran se verrouille ou à la déconnexion.',
    });
    const row = new Adw.SwitchRow({
        title: 'Garder un historique',
        subtitle: 'Les 50 derniers textes copiés. Désactiver efface tout.',
    });
    settings.bind('clipboard-history', row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return group;
}
