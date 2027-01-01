// MacTahoe Spotlight: translations
// Used by both the shell and the preferences window: no shell-only import here.
// SPDX-License-Identifier: GPL-3.0-or-later
import Gettext from 'gettext';

// Same value as gettext-domain in metadata.json, which makes GNOME load locale/.
const DOMAIN = 'mactahoe-spotlight';

export function _(text) {
    return Gettext.dgettext(DOMAIN, text);
}

// Same, for short texts whose meaning depends on where they are used.
export function C_(context, text) {
    return Gettext.dpgettext(DOMAIN, context, text);
}

// Marks a text to translate later: modules load before the translations do.
export function N_(text) {
    return text;
}

export function NC_(_context, text) {
    return text;
}
