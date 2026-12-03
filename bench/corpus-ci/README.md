# Corpus de texte propre de la CI

Échantillons figés par `bench/scripts/make-ci-corpus.mjs`, utilisés par `npm run bench:check` et
`npm run bench:quality` pour calculer `packages/engine/src/rules/quality.ts`. Ces données ne sont pas
sous licence MIT : chaque fichier garde la licence de sa source.

| Fichier | Source | Licence |
|---|---|---|
| `clean/ud-french-gsd.txt.gz` | Universal Dependencies, UD_French-GSD r2.19 (texte des lignes `# text =`, sans les phrases annotées `Typo=Yes`) : https://github.com/UniversalDependencies/UD_French-GSD | CC BY-SA 4.0 : https://github.com/UniversalDependencies/UD_French-GSD/blob/r2.19/LICENSE.txt |
| `clean/an-reponses-ministerielles-l16.txt.gz` | Assemblée nationale, réponses du Gouvernement aux questions écrites de la 16e législature (une ligne sur deux d'un échantillon de 957 réponses) : https://data.assemblee-nationale.fr/ | Licence Ouverte : https://data.assemblee-nationale.fr/licence-ouverte-open-licence |
| `clean/wikisource-xxe.txt.gz` | Wikisource, textes validés de Proust (*Du côté de chez Swann*, *À l'ombre des jeunes filles en fleurs*), Leblanc (*L'Aiguille creuse*), A. France (*Les dieux ont soif*), Mirbeau (*Le Journal d'une femme de chambre*), Gide (*La Porte étroite*), une ligne sur deux | Œuvres du domaine public ; transcriptions Wikisource sous CC BY-SA 4.0 : https://fr.wikisource.org/ |

Le texte « propre » n'est pas sans faute : GSD contient des avis et des blogs, les réponses
ministérielles écrivent « l'Etat » et « 65% », Wikisource garde l'orthographe d'époque
(« grand’mère »). Le banc mesure donc des alertes sur un texte publié et relu, pas sur un texte parfait.
