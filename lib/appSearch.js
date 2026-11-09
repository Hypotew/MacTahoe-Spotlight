// MacTahoe Spotlight: application search
// SPDX-License-Identifier: GPL-3.0-or-later
import Shell from 'gi://Shell';

// Same matching and ranking as GNOME's own application search: Shell.AppSystem
// groups matches by quality (prefix match first, ...), and inside each group the
// most used apps come first. Calling it directly keeps us out of the overview.
export function searchApps(query, maxResults) {
    const appSys = Shell.AppSystem.get_default();
    const usage = Shell.AppUsage.get_default();
    const apps = [];

    for (const group of Shell.AppSystem.search(query)) {
        group.sort((a, b) => usage.compare(a, b));
        for (const id of group) {
            const app = appSys.lookup_app(id);
            if (app)
                apps.push(app);
            if (apps.length >= maxResults)
                return apps;
        }
    }
    return apps;
}
