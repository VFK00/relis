# Stress test « hardcore » de Relis - seconde passe

Date : 02/12/2026. Machine : 24 cœurs, 29 Go de RAM, Node 24.22.3, Firefox 161 (sans fenêtre, profil jetable).
Branche : `stress/passe2`. Toutes les anomalies ci-dessous sont **corrigées et couvertes par des tests** (`packages/engine/test/stress-passe2.test.ts`, `services/api/test/api-passe2.test.ts`), sauf mention contraire.

Légende : **[OBSERVÉ]** = mesuré ou reproduit ; **[EXTRAPOLÉ]** = calculé à partir d'une mesure plus petite.

La première passe (`stress/RAPPORT.md`, 30/11) avait traité les mots géants, la taille des réponses, « Tout corriger » et les performances de l'interface. Cette passe vise ce qu'elle n'avait pas couvert : les mots inconnus *de taille normale*, les invariants du moteur sur des milliers de textes mutés, les expressions régulières de chaque règle, la concurrence de l'API, le mode `API_KEYS`, `WORDS_FILE`, et l'annulation dans les workers du navigateur.

---

## Synthèse

| # | Gravité | Problème | Avant | Après |
|---|---|---|---|---|
| P1 | **bloquant** | Texte de mots inconnus (langue non prise en charge, charabia, code) : 25 ms par mot, l'API et le worker du navigateur gèlent | 5 000 car. : 14,6 s ; 100 000 car. : ≈ 5 min [EXTRAPOLÉ] | 0,6 s ; 1 s |
| P2 | **bloquant** | API : une vérification lourde bloque toutes les autres requêtes et `/health` (un seul thread) | `/health` : 7,9 s | 31 ms |
| P3 | **grave** | Allemand : les noms sans majuscule (« das haus ») ne sont jamais signalés | 0 alerte | « Haus » proposé |
| P4 | **grave** | `API_KEYS` : un client lit et vide le dictionnaire personnel d'un autre en donnant son `username` | accès croisé | cloisonné par clé |
| P5 | gênant | `WORDS_FILE` : écriture non atomique ; un fichier illisible était écrasé au premier ajout (perte de tous les dictionnaires) | perte possible | écriture atomique, fichier mis de côté |
| P6 | gênant | Éditeur et extension : « annuler » une vérification ne l'arrêtait pas ; les vérifications obsolètes s'empilaient | calcul complet | arrêt au paragraphe suivant |
| P7 | gênant | Suggestions non déterministes (budget en temps) : résultats différents selon la charge de la machine | variables | identiques |
| P8 | gênant | Élision appliquée devant une faute (« Je ense » → « J'ense ») ; pas d'élision devant « un/une » (« que un ») | | corrigé |
| P9 | mineur | Suggestion avec apostrophe droite dans un texte en apostrophes courbes (« aujourd'hui » au lieu de « aujourd’hui ») | | corrigé |
| P10 | mineur | « demain ;matin », « monde .Bonjour » : deux corrections successives au lieu d'une | 2 étapes | 1 étape |
| P11 | mineur | « va » → « Va » proposé comme correction sûre (abréviation) | confiant | non confiant |
| P12 | mineur | Redis connecté mais bloqué : `/v2/check` suspendu sans limite | illimité | 250 ms |
| P13 | mineur | Test « ne journalise jamais le texte » instable (« 4242 » pouvait sortir d'un horodatage) | échec aléatoire | stable |

---

## P1 - Mots inconnus : 25 ms par mot

**[OBSERVÉ]** `stress/passe2/probe-gibberish.ts` : 5 000 caractères de mots inventés distincts (8 lettres) en `fr-FR` prennent **14 552 ms** ; anglais, allemand, espagnol : 8,6 à 8,9 s pour des mots de 14 lettres. Le texte n'a rien de pathologique : c'est ce que produit un texte en néerlandais vérifié en français, une liste de références, du code collé.

Cause : pour chaque mot inconnu, la recherche des fautes de deux lettres (distance 2) recevait un budget de **25 ms de temps** et, faute de candidat, le consommait toujours en entier (~640 000 recherches dans le dictionnaire). Sur 100 000 caractères, environ 11 000 mots : **≈ 5 minutes** de calcul [EXTRAPOLÉ], boucle d'événements de l'API bloquée, worker de l'éditeur inutilisable.

Corrections (`packages/engine/src/spell/speller.ts`, `wordlist.ts`, `engine.ts`) :
1. **Préfixe vivant** : une modification en position *i* garde les *i* premiers caractères. Au-delà du plus long préfixe par lequel commence au moins un mot du dictionnaire, aucune variante ne peut aboutir : elle n'est plus construite. Pour un mot inventé, ce préfixe ne dépasse guère 2 ou 3 lettres. `PackedWordList.hasPrefix` (recherche binaire de la borne inférieure) et un mémo par mot.
2. **Budget compté en recherches**, pas en temps : 40 000 par mot pour la distance 2. Les suggestions ne dépendent plus de la charge de la machine (P7 : la version d'origine donnait 34,0 %, 35,1 % ou 35,6 % de rappel selon l'exécution).
3. **Budget par vérification** (3 000 000 de recherches ≈ 1 s) partagé par tous les mots : les deux premiers tiers peuvent servir à la distance 2, puis seulement aux fautes d'une lettre, puis plus de suggestion (le mot reste signalé). Un paragraphe écourté n'est pas mis en cache : la vérification suivante le complète (les paragraphes en cache ne coûtent rien).

Mesures après correction :

| Texte (fr-FR sauf mention) | Avant | Après |
|---|---|---|
| 5 000 car. de mots inventés de 8 lettres | 14 552 ms | 594 ms |
| 5 000 car., mots de 14 lettres | 9 957 ms | 630 ms |
| 5 000 car., anglais / allemand / espagnol | 8 597 / 8 638 / 8 924 ms | 528 / 573 / 628 ms |
| 100 000 car. de mots inventés (pire des 4 langues) | ≈ 5 min [EXTRAPOLÉ] | 978 ms |

**Qualité des suggestions** (`stress/passe2/bench-quality.ts`, 600 mots du dictionnaire altérés par 1 ou 2 fautes, même dictionnaire pour les deux versions) :

| Langue | 1 faute : rappel@1 | 2 fautes : rappel@1 (avant → après) | 2 fautes : rappel@5 | Temps par mot |
|---|---|---|---|---|
| français | 84,4 % (identique) | 35,6 → **57,1 %** | 47,1 → 72,3 % | 27,2 → 9,3 ms |
| anglais | 83,4 % (identique) | 50,3 → **55,7 %** | 63,8 → 69,7 % | 23,6 → 7,7 ms |
| espagnol | 83,1 % (identique) | 31,2 → **45,2 %** | 47,3 → 68,3 % | 24,9 → 8,5 ms |
| allemand | 88,1 % (identique) | 36,5 → **57,1 %** | 50,3 → 77,2 % | 24,3 → 8,5 ms |

Plus rapide **et** meilleur : l'élagage permet d'explorer bien plus de candidats dans un budget trois fois plus petit.

## P2 - API : un seul thread

**[OBSERVÉ]** `stress/passe2/api-pressure.mjs`, `/health` interrogé toutes les 50 ms pendant chaque vague :

| Vague (requêtes simultanées) | Avant : durée / `/health` max | Après (4 threads) : durée / `/health` max |
|---|---|---|
| 200 × 2 000 car. réalistes | 0,7 s / 500 ms | 0,4 s / 100 ms |
| 50 × 20 000 car. réalistes | 0,7 s / 555 ms | 0,3 s / 21 ms |
| 10 × 100 000 car. de mots inventés | 8,1 s / **7 921 ms** | 3,8 s / **31 ms** |
| 100 × 5 000 car. de mots inventés | 1,9 s / 1 717 ms | 5,1 s / 45 ms |

Correction : `services/api/src/pool.ts` et `check-worker.ts`. Chaque thread a son moteur et son cache ; un même document (même langue, même début) va au même thread pour profiter de son cache de paragraphes, sauf si ce thread est nettement plus chargé. Annulation transmise au thread (client parti), thread planté remplacé, **503 + `Retry-After`** quand la file dépasse `QUEUE_LIMIT`. `WORKERS=0` garde l'ancien fonctionnement.

La dernière ligne est plus lente : dans un seul thread, les 100 textes partageaient un même cache de suggestions (les mots courts se répètent d'un texte à l'autre) ; répartis sur 4 threads, chacun le remplit de son côté. La répartition est bien égale (25 requêtes par thread, mesuré). Ce cas est synthétique ; le gain de réactivité (`/health`) vaut pour tous.

## P3 - Allemand : majuscule des noms jamais vérifiée

**[OBSERVÉ]** « Ich wohne in berlin, das haus ist groß. » : aucune alerte. Le dictionnaire compilé contenait « haus », « tisch », « buch », « berlin » en minuscules.

Cause (`packages/engine/scripts/build-dictionaries.mjs`) : le dictionnaire Hunspell allemand liste ces formes avec le drapeau `ONLYINCOMPOUND` (elles n'existent qu'à l'intérieur d'un composé, « Rathaus »), et des règles d'affixe vides (`PFX k 0 0/coy`) les redonnent avec ce même drapeau. nspell ignore ces drapeaux ; la compilation gardait donc ces formes, puis supprimait « Haus » comme doublon de « haus ». Les mots marqués `FORBIDDENWORD` étaient aussi acceptés.

Correction : les entrées `ONLYINCOMPOUND` et `FORBIDDENWORD` sont retirées avant l'expansion, ainsi que les règles d'affixe dont le résultat porte `ONLYINCOMPOUND` (21 556 entrées et règles en allemand, 3 en anglais). « das haus » → « Haus » (correction confiante) ; « Rathaus », « Haustür », « Autobahnausbau », « gehen » restent acceptés. Un texte allemand correct de 700 caractères ne donne aucune fausse faute d'orthographe (une seule remarque de style, une répétition).

## P4 à P5, P12 - API

- **P4** `API_KEYS` : `userId` valait `username` s'il était fourni, quelle que soit la clé. **[OBSERVÉ]** la clé B lisait et supprimait les mots de `alice` créés avec la clé A. Désormais `key:<clé>:<username>`.
- **P5** `WORDS_FILE` : `writeFileSync` direct. Un arrêt pendant l'écriture laissait un JSON tronqué ; au démarrage suivant, le fichier était ignoré (« corrompu ») puis **écrasé** au premier ajout. Désormais : fichier temporaire puis renommage ; un fichier illisible est renommé en `words.json.illisible-<horodatage>`.
- **P12** Redis : aucune limite de temps par commande. `commandTimeout: 250` ms.

## P6 - Annulation dans les workers du navigateur

`apps/web/src/lib/engine.worker.ts` et `apps/firefox-extension/src/engine.worker.ts` notaient l'annulation dans un ensemble, mais `engine.check` tournait jusqu'au bout. Le moteur rend la main entre deux paragraphes : la vérification suivante s'intercalait et les deux se partageaient le processeur. Le worker reçoit maintenant un `AbortSignal` ; une vérification obsolète s'arrête au paragraphe suivant. L'éditeur remplace aussi un worker planté au lieu de lui envoyer des requêtes qui ne reçoivent jamais de réponse.

**[OBSERVÉ]** Éditeur web, moteur local, Firefox (`stress/passe2/web-foreign.mjs`), collage de 99 000 caractères puis 30 frappes au milieu :

| Texte collé | Copie figée du 30/11 : par touche / gel max | Après : par touche / gel max |
|---|---|---|
| néerlandais (vérifié en fr-FR) | 5 227 ms / 5 560 ms, 6,2 Go de RSS Firefox | 39 ms / 28 ms |
| mots inventés | 42 ms, mais **aucun soulignement** : worker bloqué | 32 ms / 25 ms, 1 613 soulignements |
| français réaliste (juste après) | 0 soulignement : worker toujours bloqué | 54 ms / 54 ms, 1 639 soulignements |

La copie « avant » (`stress/web-dist`) date d'avant les corrections de la première passe : l'écart cumule les deux passes. La part de cette passe est le worker qui ne se bloque plus sur les mots inconnus.

## P7 à P11 - Précision (fuzzer d'invariants)

`stress/passe2/fuzz-engine.ts` : textes du corpus mutés (caractères invisibles, diacritiques combinants, émojis ZWJ, surrogates isolés, `\r\n`, U+2028, casse, NFD, transpositions, mélange de langues), langues fixes et `auto`, niveaux `default` et `picky`. Pour chaque texte :
- offsets dans les bornes, pas de paire de substitution coupée, contexte et phrase cohérents ;
- même résultat au 2ᵉ passage (cache) et avec un moteur sans cache ;
- chaque correction confiante appliquée seule fait disparaître son alerte ;
- « Tout corriger » répété converge sans osciller et ne crée pas de surrogate isolé.

Deux campagnes de 1 600 textes chacune, la seconde sur le code corrigé : **aucune exception, aucune erreur de règle, aucun offset invalide, aucune oscillation**, p99 < 100 ms. Écarts trouvés puis corrigés : P7 (moteur avec et sans cache en désaccord sur des suggestions), P8, P9, P10, P11.

Restent signalées par le fuzzer, et normales : une correction qui en révèle une autre (« ça va » → « Ça va » puis apostrophe typographique en mode exigeant ; « texte texte . » → « texte . » → « texte. »). « Tout corriger » converge en 4 passes au plus.

## Expressions régulières des règles

`stress/passe2/redos-rules.ts` : chaque mot cité dans le code des règles (1 009) répété sur 30 000 caractères avec 8 séparateurs (`' '`, `', '`, `'. '`, `"'"`, `'-'`, `'  '`, `' « '`, `' ('`), dans les 4 langues : **32 288 vérifications, pire cas 166 ms**. Aucun comportement quadratique.

## Vérifications de non-régression

- `npm run verify` : 152 tests, constructions de l'éditeur et de l'extension, types : tout passe.
- `npm run test:firefox` (extension dans le vrai Firefox) : 25 contrôles sur 25, lancé deux fois sur le code final.

## Non traité, limites

- **Extension déjà soumise** : la version 1.0.0 envoyée sur addons.mozilla.org le 02/12 ne contient pas ces corrections (moteur embarqué, worker). Il faudra construire et soumettre une 1.0.1. Le dossier `release/` n'a pas été modifié.
- **Pas de limitation de débit par client** dans l'API : un client peut encore occuper les threads avec des requêtes d'environ 1 s. `QUEUE_LIMIT` protège le serveur (503), pas l'équité entre clients ; à faire au niveau du proxy inverse.
- **Redis** non testé en conditions réelles (aucune instance disponible) ; le délai de 250 ms est vérifié par lecture du code, pas par une mesure.
- **Mémoire du pool** : chaque thread charge ses propres dictionnaires. Avec 4 threads et le préchargement fr + en, compter environ 4 × 25 Mo.
- **Allemand** : le retrait des formes réservées aux composés rend la vérification plus stricte ; la règle heuristique des composés n'a été vérifiée que sur des exemples courants.

## Fichiers

- Moteur : `probe-gibberish.ts`, `probe-speller.ts`, `bench-quality.ts` (+ `speller-orig.ts`, copie de la version d'origine), `fuzz-engine.ts`, `redos-rules.ts`, `probe-cases.ts`, `probe-de.ts`.
- API : `api-pressure.mjs`, `bench-pool.ts`, `bench-threads.ts`.
- Navigateur : `web-foreign.mjs` (utilise `../ff.mjs`).
- Résultats : `results-*.json|txt`.
- Relancer : `node_modules/.bin/tsx stress/passe2/<script>.ts` depuis la racine de l'application ; l'API : `cd services/api && PORT=18011 HOST=127.0.0.1 ../../node_modules/.bin/tsx src/server.ts`, puis `node stress/passe2/api-pressure.mjs 18011`.
