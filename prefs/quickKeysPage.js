// MacTahoe Spotlight: quick keys preferences page
// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import {QUICK_KEYS, MAX_LENGTH, normalizeKey, getQuickKeys, setQuickKey, resetQuickKeys}
    from '../lib/quickKeys.js';

export function buildQuickKeysPage(settings) {
    const group = new Adw.PreferencesGroup({
        title: 'Raccourcis d’actions',
        description: 'Taper ces lettres dans la barre place l’action en premier. ' +
            'Laisser vide pour ne pas en avoir.',
    });

    const rows = new Map();
    let loading = false;

    // A key that cannot be used is flagged and not saved.
    const findProblem = (id, key) => {
        if (/[^\p{L}\p{N}]/u.test(key))
            return 'Lettres et chiffres seulement';
        const other = key && QUICK_KEYS.find(q =>
            q.id !== id && normalizeKey(rows.get(q.id).entry.text) === key);
        return other ? `Déjà utilisé : ${other.title}` : '';
    };

    // Freeing a key can make the same one valid in another row: check them all.
    const sync = () => {
        if (loading)
            return;
        const saved = getQuickKeys(settings);
        for (const [id, {row, entry}] of rows) {
            const key = normalizeKey(entry.text);
            const problem = findProblem(id, key);
            row.subtitle = problem;
            if (problem)
                entry.add_css_class('error');
            else
                entry.remove_css_class('error');
            if (!problem && key !== saved.get(id))
                setQuickKey(settings, id, key);
        }
    };

    const load = () => {
        loading = true;
        for (const [id, key] of getQuickKeys(settings))
            rows.get(id).entry.text = key;
        loading = false;
        sync();
    };

    for (const {id, title} of QUICK_KEYS) {
        const row = new Adw.ActionRow({title});
        const entry = new Gtk.Entry({
            max_length: MAX_LENGTH,
            width_chars: MAX_LENGTH + 2,
            max_width_chars: MAX_LENGTH + 2,
            valign: Gtk.Align.CENTER,
        });
        entry.connect('changed', sync);
        row.add_suffix(entry);
        row.set_activatable_widget(entry);
        rows.set(id, {row, entry});
        group.add(row);
    }

    const resetRow = new Adw.ActionRow({title: 'Rétablir les raccourcis par défaut'});
    const resetButton = new Gtk.Button({label: 'Rétablir', valign: Gtk.Align.CENTER});
    resetButton.connect('clicked', () => {
        resetQuickKeys(settings);
        load();
    });
    resetRow.add_suffix(resetButton);
    group.add(resetRow);

    load();
    return group;
}
