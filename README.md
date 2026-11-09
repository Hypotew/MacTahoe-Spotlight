# MacTahoe Spotlight

Lanceur d'applications compact façon Spotlight pour GNOME Shell 51 : une petite barre
au centre de l'écran, on tape, Entrée lance l'application. Cherche aussi les fichiers et fait calculatrice.

Inspiré de [itsnin/spotlight](https://github.com/itsnin/spotlight) (GPL-3.0), dont il reprend
la fenêtre de préférences et les réglages. Le cœur a été réécrit : l'original déplaçait la
recherche de la vue d'ensemble de GNOME dans sa propre fenêtre, ce qui faisait planter
gnome-shell 51. Cette version a sa propre recherche et ne touche pas à la vue d'ensemble.

## Fonctionnement

- `lib/appSearch.js` : recherche d'applications avec le même moteur que GNOME
  (`Shell.AppSystem.search`), classée par fréquence d'utilisation.
- `lib/calculator.js` : calculatrice (petit analyseur dédié, jamais `eval`).
- `lib/fileSearch.js` : recherche de fichiers via le fournisseur de recherche de Fichiers
  (Nautilus, index localsearch), comme la vue d'ensemble de GNOME.
- `lib/launcher.js` : la fenêtre (calque transparent plein écran + barre centrée).
- `extension.js` : branchement du raccourci clavier, et redirection de `Main.overview.toggle()`
  (touche Super, bouton Activités, coin actif) vers le lanceur. La vue d'ensemble reste
  accessible par les gestes et le dock, et n'est plus affichée à la connexion.

## Installation

```sh
ln -sfn ~/PP/MacTahoe-Spotlight ~/.local/share/gnome-shell/extensions/mactahoe-spotlight@hypotew
glib-compile-schemas ~/PP/MacTahoe-Spotlight/schemas/
# se déconnecter / reconnecter, puis :
gnome-extensions enable mactahoe-spotlight@hypotew
```

Après une modification du code : se déconnecter / reconnecter.

## Utilisation

| Action | Touche |
|---|---|
| Ouvrir / fermer | `Super`, `Super+Espace` (réglable) ou bouton en haut à gauche |
| Vue d'ensemble GNOME | balayage 3 doigts vers le haut, ou bouton grille du dock |
| Naviguer | `↑` `↓` ou `Tab` |
| Lancer | `Entrée` ou clic |
| Fermer | `Échap` ou clic à côté |
| Fichiers | à partir de 3 caractères, section « Fichiers » sous les applis ; `Entrée` ouvre le fichier |
| Calculer | taper `12*8`, `(3,5+2)^2`… puis `Entrée` copie le résultat |

Réglages (raccourci, thème clair/sombre) : `gnome-extensions prefs mactahoe-spotlight@hypotew`.
