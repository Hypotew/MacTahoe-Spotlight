// MacTahoe Spotlight: all applications, by category
// SPDX-License-Identifier: GPL-3.0-or-later
import Shell from 'gi://Shell';

const MAX_SUGGESTIONS = 5;

// The first line that matches one of the categories an application declares
// wins, so the most telling ones come first.
const CATEGORIES = [
    ['Jeux', ['Game']],
    ['Développement', ['Development']],
    ['Création', ['Graphics', 'AudioVideo', 'Audio', 'Video']],
    ['Productivité', ['Office']],
    ['Internet', ['Network']],
    ['Éducation et sciences', ['Education', 'Science']],
    ['Système', ['System', 'Settings']],
    ['Utilitaires', ['Utility']],
];
const OTHER = 'Autres';
// Order on screen, everyday applications first.
const ORDER = ['Productivité', 'Création', 'Internet', 'Développement', 'Jeux',
    'Éducation et sciences', 'Utilitaires', 'Système', OTHER];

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
    const catalog = [{title: 'Suggestions', apps: suggestions}];
    for (const [title, apps] of groups) {
        apps.sort((a, b) => a.get_name().localeCompare(b.get_name()));
        catalog.push({title, apps});
    }
    return catalog.filter(({apps}) => apps.length > 0);
}
