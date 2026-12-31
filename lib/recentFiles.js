// MacTahoe Spotlight: recently used files
// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {shortenHome} from './fileSearch.js';

const MAX_FILES = 20;
const ATTRIBUTES = 'standard::display-name,standard::icon';

function readFile(file) {
    return new Promise((resolve, reject) => {
        file.load_contents_async(null, (_file, result) => {
            try {
                resolve(file.load_contents_finish(result)[1]);
            } catch (e) {
                reject(e);
            }
        });
    });
}

// Resolves to null for a file that is gone.
function describe(uri) {
    const file = Gio.File.new_for_uri(uri);
    return new Promise(resolve => {
        file.query_info_async(ATTRIBUTES, Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (_file, result) => {
                try {
                    const info = file.query_info_finish(result);
                    resolve({
                        id: uri,
                        name: info.get_display_name(),
                        description: shortenHome(file.get_parent()?.get_path() ?? ''),
                        gicon: info.get_icon(),
                    });
                } catch {
                    resolve(null);
                }
            });
    });
}

// The list GTK applications share, latest first, in the format of searchFiles().
// It stays empty when file history is turned off in GNOME's privacy settings.
export async function getRecentFiles() {
    try {
        const path = GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']);
        const bookmarks = new GLib.BookmarkFile();
        bookmarks.load_from_data(await readFile(Gio.File.new_for_path(path)));
        const uris = bookmarks.get_uris()
            .filter(uri => uri.startsWith('file://'))
            .map(uri => [uri, bookmarks.get_modified_date_time(uri).to_unix()])
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_FILES)
            .map(([uri]) => uri);
        return (await Promise.all(uris.map(describe))).filter(file => file);
    } catch (e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            console.warn(`MacTahoe Spotlight: cannot list recent files: ${e.message}`);
        return [];
    }
}

export function openUri(uri) {
    Gio.AppInfo.launch_default_for_uri_async(uri,
        global.create_app_launch_context(0, -1), null, (_source, result) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(result);
            } catch (e) {
                console.warn(`MacTahoe Spotlight: cannot open ${uri}: ${e.message}`);
            }
        });
}
