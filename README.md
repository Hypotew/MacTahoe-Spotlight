# MacTahoe Spotlight

A compact Spotlight-style launcher for GNOME Shell 51: a small bar in the middle of the
screen, type, press Enter to launch the app. It also searches files and works as a calculator and unit
converter.

Inspired by [itsnin/spotlight](https://github.com/itsnin/spotlight) (GPL-3.0), from which it takes
the preferences window and the settings. The core has been rewritten: the original moved the
GNOME overview's search into its own window, which crashed gnome-shell 51. This version has
its own search and leaves the overview's search alone.

The interface is in English and French, and follows the language of the system.

![The search field and its four buttons](docs/bar.png)

![Every application, in the dark and light styles](docs/applications.png)

![Search with completion, and the list of actions](docs/search.png)

## How it works

- `lib/appSearch.js`: application search using the same engine as GNOME
  (`Shell.AppSystem.search`), ranked by how often you use each app.
- `lib/calculator.js`: calculator (a small dedicated parser, never `eval`).
- `lib/units.js`: unit conversions, computed locally (no currencies).
- `lib/fileSearch.js`: file search through the search provider of Files
  (Nautilus, localsearch index), like the GNOME overview.
- `lib/actions.js`: system actions (lock, suspend, log out, restart, power off, dark style, do not
  disturb, screenshot, empty trash) and the actions applications declare, as in the dock's menu.
- `lib/appCatalog.js`, `lib/recentFiles.js`, `lib/clipboardHistory.js`: what the Applications,
  Files and Clipboard buttons list. Copied texts stay in memory only: locking the screen or
  logging out erases them, and the settings can turn the history off.
- `style.css`, `lib/scaledStyle.js`: the style, enlarged to suit the width of the screen.
- `lib/quickKeys.js`: default quick keys and the ones changed in the settings.
- `lib/launcher.js`: the window (a transparent full-screen layer and a centered bar).
- `lib/glass.js`: the Liquid Glass background (live blur, bent edges, bright rim), with its own
  shader. It does not need Blur my Shell.
- `extension.js`: sets up the keyboard shortcut and redirects `Main.overview.toggle()`
  (Super key, Activities button, hot corner) to the launcher. The overview is still
  available through gestures and the dock, and no longer opens at login.

## Installation

```sh
git clone https://github.com/Hypotew/MacTahoe-Spotlight.git
cd MacTahoe-Spotlight
glib-compile-schemas schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$PWD" ~/.local/share/gnome-shell/extensions/mactahoe-spotlight@hypotew
# log out and back in, then:
gnome-extensions enable mactahoe-spotlight@hypotew
```

After changing or updating the code, run `glib-compile-schemas schemas/` again, then log out and
back in.

## Usage

| Action | Key |
|---|---|
| Open / close | `Super`, `Super+Space` (configurable) or the top-left button |
| GNOME overview | three-finger swipe up, or the dock's app grid button |
| Navigate | `↑` `↓` or `Tab` |
| Launch | `Enter` or click |
| Complete | `→` types in the highlighted end of the name |
| Close | `Esc` or click outside |
| Files | from 3 characters, in the "Files" section below the apps; `Enter` opens the file |
| Actions | from 3 characters, in the "Actions" section: `lock`, `power off`, `private window`… |
| Calculate | type `12*8`, `(3,5+2)^2`… then `Enter` copies the result |
| Convert | type `10 km in miles`, `20 °C in °F`, `3 h in min`, or just `10 km`; `Enter` copies the number |
| Buttons | `Ctrl+1` applications, `Ctrl+2` recent files, `Ctrl+3` actions, `Ctrl+4` clipboard history; or `→` then `Enter`; `Esc` goes back |
| Clipboard | `Enter` copies the text again, `Delete` removes it from the history |
| Quick keys | exact letters put an action first: `lk` lock, `sp` suspend, `lo` log out, `rs` restart, `po` power off, `st` style, `dn` do not disturb, `sc` screenshot, `et` empty trash, `pw` private window. In French: `vr`, `mv`, `sd`, `rd`, `et`, `st`, `np`, `ce`, `vc`, `fp` |

Settings (shortcut, quick keys, clipboard history, light/dark theme, size): `gnome-extensions prefs mactahoe-spotlight@hypotew`.

## Translating

Texts are in English in the code, and translated in `po/`. To add a language, copy
`po/mactahoe-spotlight.pot` to `po/<language>.po`, fill it in, then:

```sh
mkdir -p locale/<language>/LC_MESSAGES
msgfmt --check -o locale/<language>/LC_MESSAGES/mactahoe-spotlight.mo po/<language>.po
```

## License

GPL-3.0-or-later, see [LICENSE](LICENSE).
