// MacTahoe Spotlight: all applications, by category
// SPDX-License-Identifier: GPL-3.0-or-later
import Shell from 'gi://Shell';
import {_, N_} from './i18n.js';

const MAX_SUGGESTIONS = 5;

// The first line that matches one of the categories an application declares
// wins, so the most telling ones come first.
const CATEGORIES = [
    [N_('Games'), ['Game']],
    [N_('Development'), ['Development']],
    [N_('Creativity'), ['Graphics', 'AudioVideo', 'Audio', 'Video']],
    [N_('Productivity'), ['Office']],
    [N_('Internet'), ['Network']],
    [N_('Education and Science'), ['Education', 'Science']],
    [N_('System'), ['System', 'Settings']],
    [N_('Utilities'), ['Utility']],
];
const OTHER = N_('Other');
// Order on screen, everyday applications first.
const ORDER = [N_('Productivity'), N_('Creativity'), N_('Internet'), N_('Development'), N_('Games'),
    N_('Education and Science'), N_('Utilities'), N_('System'), OTHER];

// Returns [{title, apps}], starting with the most used applications.
export function getCatalog() {
    const appSystem = Shell.AppSystem.get_default();
    const groups = new Map(ORDER.map(title => [title, []]));

    for (const info of appSystem.get_installed()) {
        const app = info.should_show() ? appSystem.lookup_app(info.get_id()) : null;
        if (!app)
            continue;
        const declared = (info.get_categories() ?? '').split(';');
        const [title] = CATEGORIES.find(([, names]) =>
            names.some(name => declared.includes(name))) ?? [OTHER];
        groups.get(title).push(app);
    }

    const suggestions = Shell.AppUsage.get_default().get_most_used()
        .filter(app => app.get_app_info()?.should_show())
        .slice(0, MAX_SUGGESTIONS);
    const catalog = [{title: _('Suggestions'), apps: suggestions}];
    for (const [title, apps] of groups) {
        apps.sort((a, b) => a.get_name().localeCompare(b.get_name()));
        catalog.push({title: _(title), apps});
    }
    return catalog.filter(({apps}) => apps.length > 0);
}
