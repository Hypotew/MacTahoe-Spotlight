// MacTahoe Spotlight: quick keys, the few letters that call an action directly
// Used by both the shell and the preferences window: no shell-only import here.
// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import {C_, N_, NC_} from './i18n.js';

const SETTING = 'quick-keys';
export const MAX_LENGTH = 4;

// The letters depend on the language, like the titles they stand for.
export const QUICK_KEYS = [
    {id: 'lock', key: NC_('quick key', 'lk'), title: N_('Lock Screen')},
    {id: 'suspend', key: NC_('quick key', 'sp'), title: N_('Suspend')},
    {id: 'logout', key: NC_('quick key', 'lo'), title: N_('Log Out')},
    {id: 'restart', key: NC_('quick key', 'rs'), title: N_('Restart')},
    {id: 'power-off', key: NC_('quick key', 'po'), title: N_('Power Off')},
    {id: 'style', key: NC_('quick key', 'st'), title: N_('Switch Style (Dark or Light)')},
    {id: 'do-not-disturb', key: NC_('quick key', 'dn'), title: N_('Do Not Disturb')},
    {id: 'screenshot', key: NC_('quick key', 'sc'), title: N_('Take a Screenshot')},
    {id: 'empty-trash', key: NC_('quick key', 'et'), title: N_('Empty Trash')},
    {id: 'private-window', key: NC_('quick key', 'pw'), title: N_('New Private Window')},
];

function getDefault({key}) {
    return C_('quick key', key);
}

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
    return new Map(QUICK_KEYS.map(q => [q.id, changes[q.id] ?? getDefault(q)]));
}

export function setQuickKey(settings, id, key) {
    const changes = getChanges(settings);
    if (key === getDefault(QUICK_KEYS.find(q => q.id === id)))
        delete changes[id];
    else
        changes[id] = key;
    settings.set_value(SETTING, new GLib.Variant('a{ss}', changes));
}

export function resetQuickKeys(settings) {
    settings.reset(SETTING);
}
