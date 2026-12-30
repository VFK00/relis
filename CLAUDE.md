# Relis

Correcteur de français (et d'anglais, d'espagnol, d'allemand) : moteur de règles, éditeur web, API et extension Firefox.
Priorité du projet : **peu de fausses alertes**. Une correction automatique fausse coûte plus cher qu'une faute manquée.

Installation, commandes, API : [`README.md`](README.md). Mesure de la qualité : [`bench/README.md`](bench/README.md).

## Modifier une règle

1. Suivre « Contribuer : ajouter une règle » du `README.md` : cas positif **et** cas sans fausse alerte, puis
   `RULES_VERSION` incrémenté.
2. `safe: true` seulement si la correction est vraie à coup sûr. **« Tout corriger » applique toute alerte
   `confident`** : une suggestion unique l'est d'office, sauf style, redondance et orthographe. Dans le doute, poser
   `confident: false` : la correction demande alors un clic. Omettre `safe` ne suffit pas.
3. `npm run bench:quality`, et commiter `quality.ts`. Ce fichier est généré : jamais modifié à la main.
4. `npm run verify`, puis `npm run test:firefox` si l'extension est touchée.

Après `packages/engine/scripts/build-lexicon.mjs`, lancer `npm run dicts` : le moteur lit la copie, pas la source.

## Mesurer honnêtement

- Comparer deux versions sur un **échantillon fixe** (même graine). Le jeu de fautes synthétiques dépend des phrases sans
  alerte : il change d'une version à l'autre, et deux scores bruts ne se comparent pas.
- Donner **les deux scores** : avec les corrections relues de la référence (`clean-fixes.tsv`) et sans (`--no-fixes`).
- N'inscrire dans `clean-fixes.tsv` que des fautes incontestables du texte de référence, jamais un choix de style.
- Un gain sur les fautes synthétiques n'est pas un gain sur les fautes réelles : dire lequel a été mesuré.

## Ne jamais faire

- **Changer l'identifiant Gecko** `relis-correcteur@relis.local` (`apps/firefox-extension/static/manifest.json`) : ce serait
  une autre extension, sans mise à jour pour les utilisateurs actuels. Pour une nouvelle version, augmenter `version`.
- **Commiter `bench/corpus/`** : il contient WiCoPaCo, sous GFDL. Seul `bench/corpus-ci/` est versionné.
- **Écrire quoi que ce soit de privé** dans le dépôt : il est public, historique compris.
- **Publier** : l'envoi sur addons.mozilla.org revient au mainteneur.
- Ajouter une permission à l'extension sans la justifier dans la PR : l'extension déclare ne collecter aucune donnée.

## Textes

Français, sans tiret long ni demi-cadratin dans l'interface et la documentation. Exception : les données que le code
traite (règles typographiques, tokeniseur, tests de tirets).
