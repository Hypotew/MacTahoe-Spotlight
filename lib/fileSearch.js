// MacTahoe Spotlight: file search
// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Files' own search provider, the one the overview uses for file results. It
// queries the localsearch index (falling back to recent files) and opening a
// result goes through Files, which picks the right application.
const BUS_NAME = 'org.gnome.Nautilus';
const OBJECT_PATH = '/org/gnome/Nautilus/SearchProvider';
const INTERFACE = 'org.gnome.Shell.SearchProvider2';
const TIMEOUT_MS = 3000;

function call(method, params, replyType, cancellable) {
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call(BUS_NAME, OBJECT_PATH, INTERFACE, method, params,
            replyType ? new GLib.VariantType(replyType) : null,
            Gio.DBusCallFlags.NONE, TIMEOUT_MS, cancellable,
            (connection, result) => {
                try {
                    resolve(connection.call_finish(result));
                } catch (e) {
                    reject(e);
                }
            });
    });
}

function iconFromMeta(meta) {
    // Same precedence as GNOME's remote search: serialized icon, then string.
    if (meta.icon)
        return Gio.icon_deserialize(meta.icon);
    if (meta.gicon)
        return Gio.icon_new_for_string(meta.gicon.deepUnpack());
    return null;
}

export function shortenHome(path) {
    const home = GLib.get_home_dir();
    if (path === home)
        return '~';
    return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

// Resolves to [{id, name, description, gicon}], or [] on error/cancellation.
export async function searchFiles(terms, maxResults, cancellable) {
    try {
        const [ids] = (await call('GetInitialResultSet',
            new GLib.Variant('(as)', [terms]), '(as)', cancellable)).deepUnpack();
        if (ids.length === 0)
            return [];

        const [metas] = (await call('GetResultMetas',
            new GLib.Variant('(as)', [ids.slice(0, maxResults)]), '(aa{sv})', cancellable)).deepUnpack();
        return metas.map(meta => ({
            id: meta.id.deepUnpack(),
            name: meta.name.deepUnpack(),
            description: shortenHome(meta.description?.deepUnpack() ?? ''),
            gicon: iconFromMeta(meta),
        }));
    } catch (e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            console.warn(`MacTahoe Spotlight: file search failed: ${e.message}`);
        return [];
    }
}

export function openFile(id, terms) {
    call('ActivateResult',
        new GLib.Variant('(sasu)', [id, terms, global.get_current_time()]), null, null)
        .catch(e => console.warn(`MacTahoe Spotlight: cannot open ${id}: ${e.message}`));
}

// Files starts on demand and answers its very first query with nothing while
// it boots. Pinging it when the launcher opens hides that cold start behind
// the user's first keystrokes.
export function warmUp() {
    Gio.DBus.session.call(BUS_NAME, OBJECT_PATH, 'org.freedesktop.DBus.Peer', 'Ping',
        null, null, Gio.DBusCallFlags.NONE, TIMEOUT_MS, null, () => {});
}
