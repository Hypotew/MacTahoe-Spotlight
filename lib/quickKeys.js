// MacTahoe Spotlight: quick keys, the few letters that call an action directly
// Used by both the shell and the preferences window: no shell-only import here.
// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';

const SETTING = 'quick-keys';
export const MAX_LENGTH = 4;

export const QUICK_KEYS = [
    {id: 'lock', key: 'vr', title: 'Verrouiller l’écran'},
    {id: 'suspend', key: 'mv', title: 'Mettre en veille'},
    {id: 'logout', key: 'sd', title: 'Se déconnecter'},
    {id: 'restart', key: 'rd', title: 'Redémarrer'},
    {id: 'power-off', key: 'et', title: 'Éteindre'},
    {id: 'style', key: 'st', title: 'Changer de style (sombre ou clair)'},
    {id: 'do-not-disturb', key: 'np', title: 'Ne pas déranger'},
    {id: 'screenshot', key: 'ce', title: 'Prendre une capture d’écran'},
    {id: 'empty-trash', key: 'vc', title: 'Vider la corbeille'},
    {id: 'private-window', key: 'fp', title: 'Nouvelle fenêtre privée'},
];

export function normalizeKey(text) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

// Only the keys changed by the user are stored, an empty one being removed.
// Reading a key missing from the schema would abort the shell, and the schema
// is compiled by hand: updating the code alone must not do that.
function getChanges(settings) {
    return settings.settings_schema.has_key(SETTING)
        ? settings.get_value(SETTING).deepUnpack() : {};
}

// Returns a Map from action id to quick key, '' when it has none.
export function getQuickKeys(settings) {
    const changes = getChanges(settings);
    return new Map(QUICK_KEYS.map(({id, key}) => [id, changes[id] ?? key]));
}

export function setQuickKey(settings, id, key) {
    const changes = getChanges(settings);
    if (key === QUICK_KEYS.find(q => q.id === id).key)
        delete changes[id];
    else
        changes[id] = key;
    settings.set_value(SETTING, new GLib.Variant('a{ss}', changes));
}

export function resetQuickKeys(settings) {
    settings.reset(SETTING);
}
