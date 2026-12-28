# Banc de fiabilité

Mesure ce que le correcteur fait sur du vrai texte, règle par règle :

- **fausses alertes** sur du texte publié et relu (pour 10 000 mots) ;
- **« Tout corriger »** sur ce même texte : chaque modification est une erreur introduite ;
- **fautes trouvées et bien corrigées**, sur des fautes synthétiques typées et des fautes réelles ;
- **cohérence** : après « Tout corriger », une nouvelle vérification ne doit rien signaler sur le passage corrigé.

## Commandes

| Commande | Rôle | Durée |
|---|---|---|
| `npm run bench:check` | CI : recalcule la qualité sur `corpus-ci/` et échoue si `packages/engine/src/rules/quality.ts` n'est plus à jour | ~1,5 min |
| `npm run bench:quality` | Régénère `quality.ts` après une modification de règle (à commiter) | ~1,5 min |
| `npm run bench` | Mesure complète : `corpus/` (texte propre + fautes), rapport dans `bench/report/` | ~10 min |

Options de `bench/run.ts` : `--out <dossier>`, `--max-lines <n>`, `--per-type <n>` (fautes synthétiques
par type, 500), `--max-real <n>` (fautes réelles, 5000), `--seed <n>` (42), `--clean <dossier>`,
`--errors <dossier>`, `--ci`.

Le rapport (`RAPPORT.md`) donne le résumé, les alertes par source et par règle, et le taux de
fautes trouvées par type. `exemples.md` liste les fausses alertes, les corrections incohérentes et
les fautes manquées. Pour revoir toutes les alertes d'une règle :
`node_modules/.bin/tsx bench/scripts/rule-hits.ts FRENCH_ELISION 200`.

## Score hardcore

Un seul nombre de 0 à 100, dans `RAPPORT.md` et `latest.json` : `100 × √(fiabilité × couverture)`.

- **Fiabilité** = `1 / (1 + E/10)`, avec E pour 10 000 mots de texte correct = alertes vues au
  niveau par défaut + 10 × modifications de « Tout corriger » + 10 × corrections incohérentes.
  Une correction automatique fausse coûte dix fausses alertes.
- **Couverture** = moyenne géométrique, par type de faute (sauf `_ambigu`, fautes réelles comptées
  deux fois), de la borne basse de Wilson à 95 % du taux corrigé au premier choix, plancher 1 %.
  Un type négligé fait chuter le score ; un bon résultat sur peu de cas compte peu.

Repères : E = 1 et 90 % partout donnent ~90 ; E = 10 et 50 % partout, ~50.

## Qualité générée

`quality.ts` est produit par le banc, jamais à la main :

- plus de **1 fausse alerte pour 10 000 mots** (et au moins 3) : la règle passe au niveau
  « exigeant » (elle reste disponible si on l'active explicitement) ;
- « Tout corriger » qui modifie du texte propre plus de **0,5 fois pour 10 000 mots** (au moins 2) :
  la correction demande un clic.

L'orthographe (catégorie TYPOS) n'est pas rétrogradée : sa confiance est réglée dans la règle elle-même.

## Corpus

`corpus-ci/` est versionné (voir son README pour les licences). `corpus/` ne l'est pas : il se
reconstruit avec les scripts de `scripts/` (Python 3, `python3 -I`, sans dépendance).

| Fichier | Source | Licence | Script |
|---|---|---|---|
| `clean/ud-french-{gsd,sequoia,fqb,pud}.txt` | Universal Dependencies 2.x (GitHub `UniversalDependencies/UD_French-*`) | GSD CC BY-SA 4.0, Sequoia et FQB LGPL-LR, PUD CC BY-SA 3.0 | `extract_conllu.py` |
| `clean/an-reponses-ministerielles-l16.txt` | data.assemblee-nationale.fr, questions écrites 16e législature | Licence Ouverte | `extract_an_reponses.py` |
| `clean/wikisource-xxe.txt` | fr.wikisource.org (API `action=parse`) | domaine public, transcriptions CC BY-SA 4.0 | `fetch_wikisource.py`, `extract_wikisource.py` |
| `errors/wicopaco.jsonl` | WiCoPaCo v2 et étiquettes v3 (LIMSI) | GFDL : **ne pas commiter** | `extract_wicopaco.py` |
| `errors/ud-french-typo.jsonl` | phrases UD annotées `Typo=Yes` avec `CorrectForm` | celle du treebank | `extract_conllu.py` |

Les fautes synthétiques (`lib/corrupt.ts`) sont générées à partir des phrases propres sans alerte,
avec une graine fixe : homophones (a/à, on/ont, son/sont…), accords, accents, fautes de frappe AZERTY,
élision défaite. Les types suffixés `_ambigu` n'ont pas de bonne réponse unique hors contexte.

`scripts/make-ci-corpus.mjs` refait `corpus-ci/` à partir de `corpus/` (échantillon déterministe).

## Limites

- Le texte « propre » contient de vraies fautes (avis de GSD, « l'Etat » des réponses ministérielles,
  orthographe d'époque) : une partie des « fausses alertes » est juste. Les taux sont donc des majorants.
- Les fautes synthétiques sont plus faciles que les vraies ; les fautes réelles (WiCoPaCo) viennent
  de Wikipédia et sous-représentent les fautes de grammaire des textes courants.
