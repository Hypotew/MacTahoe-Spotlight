// MacTahoe Spotlight: preferences window
// Based on itsnin/spotlight (https://github.com/itsnin/spotlight), GPL-3.0-or-later
// SPDX-License-Identifier: GPL-3.0-or-later
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import Adw from 'gi://Adw';
import {_} from './lib/i18n.js';
import {buildShortcutPage} from './prefs/shortcutPage.js';
import {buildQuickKeysPage} from './prefs/quickKeysPage.js';
import {buildClipboardPage} from './prefs/clipboardPage.js';
import {buildAppearancePage} from './prefs/appearancePage.js';
import {buildAboutPage} from './prefs/aboutPage.js';

// Each category gets its own page tab in the sidebar covering keyboard
// shortcuts, appearance theme and the about section.
export default class SpotlightPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const keyboardPage = new Adw.PreferencesPage({
            title: _('Keyboard'),
            icon_name: 'input-keyboard-symbolic',
        });
        keyboardPage.add(buildShortcutPage(settings));
        keyboardPage.add(buildQuickKeysPage(settings));
        window.add(keyboardPage);

        const clipboardPage = new Adw.PreferencesPage({
            title: _('Clipboard'),
            icon_name: 'edit-paste-symbolic',
        });
        clipboardPage.add(buildClipboardPage(settings));
        window.add(clipboardPage);

        const appearancePage = new Adw.PreferencesPage({
            title: _('Appearance'),
            icon_name: 'applications-graphics-symbolic',
        });
        appearancePage.add(buildAppearancePage(settings));
        window.add(appearancePage);

        const aboutPage = new Adw.PreferencesPage({
            title: _('About'),
            icon_name: 'help-about-symbolic',
        });
        aboutPage.add(buildAboutPage(this.metadata));
        window.add(aboutPage);

        window.set_search_enabled(true);
    }
}
