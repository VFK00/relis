# Relis

**Correcteur d'orthographe, de grammaire, de typographie et de style, avec reformulation par IA.**
Un seul moteur en TypeScript, utilisé à trois endroits : une API compatible avec le format `/v2/check` de LanguageTool, un éditeur web avec tableau de bord, et une extension Firefox qui corrige les champs de texte de n'importe quel site.

Fonctionne **sans serveur et hors ligne** : l'éditeur et l'extension embarquent le moteur et les dictionnaires.

![L'éditeur Relis : texte souligné par catégorie, note de relecture, Tout corriger et liste des alertes](docs/captures/editeur-clair.png)

| Thème sombre | Reformuler (IA) |
|---|---|
| ![Thème sombre](docs/captures/editeur-sombre.png) | ![Onglet Reformuler](docs/captures/reformuler.png) |

| Extension Firefox dans un champ de texte | Après « Tout corriger » |
|---|---|
| ![Soulignements et pastille dans un champ](docs/captures/extension-champ.png) | ![Message « 5 corrections appliquées » avec Annuler](docs/captures/extension-tout-corriger.png) |

> « LanguageTool » est une marque de ses détenteurs. Relis est une réalisation indépendante : elle reprend le **format** de l'API publique `/v2/check` pour rester compatible avec ses clients, sans code ni ressources du projet d'origine.

---

## Sommaire

1. [Fonctionnalités](#1-fonctionnalités)
2. [Démarrage rapide](#2-démarrage-rapide)
3. [Organisation du dépôt](#3-organisation-du-dépôt)
4. [Architecture](#4-architecture)
5. [Le moteur](#5-le-moteur-packagesengine)
6. [L'API](#6-lapi-servicesapi)
7. [L'éditeur web](#7-léditeur-web-appsweb)
8. [La reformulation par IA](#8-la-reformulation-par-ia)
9. [L'extension Firefox](#9-lextension-firefox-appsfirefox-extension)
10. [Commandes](#10-commandes)
11. [Tests et qualité](#11-tests-et-qualité)
12. [Déploiement](#12-déploiement)
13. [Contribuer : ajouter une règle](#13-contribuer--ajouter-une-règle)
14. [Limites connues](#14-limites-connues)
15. [Licences](#15-licences)

---

## 1. Fonctionnalités

**Correction**
- Orthographe (dictionnaires Hunspell compilés, suggestions classées : « chevals » → « chevaux », « erreure » → « erreur »).
- Grammaire : participe passé après auxiliaire, subjonctif après « il faut que », « a » / « à », « si j'aurais », « plus meilleur », accords du groupe nominal, du verbe et de l'attribut avec le sujet, confusions courantes (sa/ça, on/ont, ou/où, tout/tous, leur/leurs, tache/tâche…).
- Typographie et ponctuation : espaces avant `; : ! ?`, espaces en trop, élision, majuscules. Le **mode exigeant** ajoute apostrophe ’, guillemets « », tirets, espaces insécables.
- Style : pléonasmes, répétitions (« c'est c'est »), tournures familières (« malgré que », « au niveau de »).
- Langues : **français**, **anglais** (US, GB…), **espagnol**, **allemand** (DE, AT, CH), détection automatique.

**Éditeur web**
- Soulignements colorés par catégorie, bulle de correction au clic, liste d'alertes filtrable.
- Tableau de bord : verdict et note de relecture sur 100, **Tout corriger** (corrections sûres seulement, annulable), statistiques repliables (mots, temps de lecture, lisibilité).
- Onglet **Reformuler** : 3 propositions dans le ton choisi, avec un modèle local (Ollama, par défaut) ou Claude.
- Thème clair et sombre, dictionnaire personnel, règles désactivables, brouillon conservé si vous l'activez.

**Extension Firefox**
- Corrige les `textarea`, champs texte et éditeurs riches (`contenteditable`) de tous les sites : webmails, réseaux sociaux, forums.
- Pastille en bas du champ, bulle de correction, **Tout corriger** avec **Annuler**, Ctrl+Z conservé.
- Éditeur et tableau de bord embarqués : le texte d'un champ s'ouvre dans l'éditeur en un clic.

**API**
- `POST /v2/check` compatible avec les clients LanguageTool, plus `/v2/languages`, `/v2/rules`, `/v2/words`.
- Cache mémoire ou Redis, clés d'API facultatives, journaux qui ne contiennent jamais le texte.

## 2. Démarrage rapide

Prérequis : **Node.js ≥ 20** (la vérification GitHub utilise Node 22) et npm ≥ 10. Docker est facultatif.

> Toutes les commandes se lancent **dans ce dossier** (celui qui contient ce `README.md` et `package.json`). Depuis un autre dossier, npm répond `Could not read package.json`.

```bash
npm install          # installe tous les espaces de travail
npm run dicts        # compile les dictionnaires (≈ 6 s, une seule fois)
npm run dev          # API → http://localhost:8010, éditeur → http://localhost:5173
```

Ouvrez <http://localhost:5173>, cliquez sur **Exemple** : le texte se souligne.

Autres points d'entrée :

```bash
npm run firefox      # Firefox s'ouvre avec l'extension chargée, sur une page de test
docker compose up --build   # API → :8010, éditeur → http://localhost:8080
```

Essayer l'API :

```bash
npm run api
curl -s -X POST http://localhost:8010/v2/check \
  --data-urlencode "text=Je suis aller a l'ecole!" -d language=fr-FR
```

## 3. Organisation du dépôt

```
relis/
├── packages/engine/          Moteur partagé (TypeScript) : règles, orthographe, détection de langue, cache
│   ├── src/rules/            Règles par langue : fr.ts et fr-*.ts, en.ts, es-de.ts, generic.ts
│   ├── src/spell/            Correcteur orthographique (liste compacte + distance d'édition pondérée)
│   ├── src/client/           Fonctions pour les interfaces (appliquer des corrections, catégories…)
│   ├── scripts/              Compilation des dictionnaires (npm run dicts) et du lexique français
│   ├── lexicon/              Lexique morphologique français (versionné)
│   ├── dictionaries/         Dictionnaires compilés (générés, non versionnés) et leurs licences
│   └── test/                 Tests unitaires du moteur
├── services/api/             API HTTP (Fastify) : /v2/check, /v2/languages, /v2/rules, /v2/words
├── apps/web/                 Éditeur web (React 19, Vite, Tailwind CSS v4)
│   └── src/lib/rephrase.ts   Reformulation : Ollama, Claude, API compatible OpenAI
├── apps/firefox-extension/   Extension Firefox (Manifest V3, esbuild)
│   ├── FIREFOX.md            Audit Gecko, positionnement, checklist de test manuel
│   └── test-pages/           Page de test des champs difficiles
├── scripts/                  dev.mjs, firefox.mjs (lanceur), firefox-check.mjs (tests dans le vrai Firefox)
├── bench/                    Banc de fiabilité : fausses alertes et fautes corrigées, mesurées règle par règle
├── stress/                   Stress test : scripts, pages pièges, résultats et RAPPORT.md
├── docs/captures/            Captures d'écran de ce README
├── docker-compose.yml        API + éditeur (+ Redis en option)
└── LICENSE                   Licence MIT du code
```

## 4. Architecture

```
                       ┌──────────────────────────────── packages/engine (TypeScript, partagé) ───────────────────────────────┐
                       │                                                                                                      │
 texte ──► découpage en paragraphes ──► cache (hash langue+segment+version règles+options) ──► tokenisation (UTF-16) ──►       │
           (unité de cache)              │ hit : positions + messages                         phrases ──► règles :            │
                                         │                                                    • orthographe (liste compacte   │
                                         ▼                                                      + Levenshtein/phonétique)     │
                                 assemblage des « matches » ◄─────────────────────────────────  • grammaire / confusions        │
                                 (contexte, phrase, offsets)                                    • typographie / ponctuation    │
                                         │                         adaptateur LLM optionnel ──► • style / pléonasmes / répét.  │
                       └─────────────────┼──────────────────────────────────────────────────────────────────────────────────┘
                                         │
        ┌────────────────────────────────┼─────────────────────────────────────────┐
        ▼                                ▼                                         ▼
 services/api (Node)              apps/web (navigateur)                    apps/firefox-extension
 POST /v2/check ◄──── HTTP ─────  CheckerService                           background.js ◄── runtime.sendMessage ── content.js
 GET  /v2/languages               ├─ serveur /v2/check (fetch + Abort)      ├─ serveur /v2/check (hors CSP de la page)   (champs de la page,
 GET  /v2/rules, /v2/words        └─ secours : Web Worker (même moteur)    └─ secours : moteur intégré (Web Worker)      MutationObserver,
 cache mémoire ou Redis           dictionnaires téléchargés à la demande    dictionnaires embarqués dans le paquet       soulignements)
```

**Choix d'architecture et arbitrages**

- **Un seul moteur, exécuté partout.** L'API, l'éditeur (dans un Web Worker) et l'extension utilisent le même code : résultats identiques, mode hors ligne réel, et **offsets UTF-16 natifs** (les chaînes JavaScript sont en UTF-16, donc `text.slice(offset, offset + length)` est exact). `packages/engine/src/text/utf16.ts` fournit les conversions pour les clients d'autres langages (Python compte en points de code).
- **Dictionnaires précompilés.** Charger un `.aff/.dic` Hunspell avec nspell coûte environ 2,5 s et 300 Mo pour le français. `npm run dicts` développe les affixes une fois et produit une liste triée « front-codée » (français : 451 000 formes, 1,9 Mo, environ 330 Ko compressé), chargée en une chaîne et des offsets avec recherche binaire. Contrepartie : pas de morphologie Hunspell (genre, nombre), composés allemands acceptés par une heuristique.
- **Règles déterministes d'abord, IA en option.** Les règles sont rapides (moins de 5 ms par paragraphe), reproductibles et testées. L'IA ne sert qu'à la reformulation (côté éditeur) et à un adaptateur de style facultatif côté API, désactivé par défaut.
- **Cache par paragraphe.** Modifier une ligne ne réanalyse qu'elle. Les clés sont des empreintes (aucun texte en clair) et les valeurs ne contiennent ni contexte ni phrase.
- **Précision plutôt que rappel** pour les règles grammaticales : une règle s'abstient en cas de doute (« Marie les trouve » n'est pas pris pour « les + nom »).

## 5. Le moteur (`packages/engine`)

**Règles par langue** (règles communes comprises) : français 40, anglais 19, espagnol 16, allemand 15. Liste complète : `GET /v2/rules?language=fr-FR`.

**Confiance des suggestions.** Chaque alerte peut porter deux drapeaux, extensions ignorées par les clients LanguageTool :

| Drapeau | Sens | Usage |
|---|---|---|
| `safe` | Une seule correction possible, sans ambiguïté (espace en trop, élision). | Correction automatique sans risque. |
| `confident` | La première suggestion est nettement la meilleure (« chevals » → « chevaux »), mais d'autres existent. | **Tout corriger** n'applique que les alertes `confident` ; les autres restent « à vérifier une par une ». |

**Limites de sécurité** (ajoutées après les stress tests, voir `stress/RAPPORT.md` et `stress/passe2/RAPPORT.md`) :

| Limite | Valeur | Effet |
|---|---|---|
| Longueur d'un mot analysé | 45 caractères | Au-delà, le mot est ignoré (URL, chaînes collées). |
| Longueur d'un mot pour les suggestions | 30 caractères | Pas de calcul de suggestions coûteux. |
| Phrase recopiée dans une alerte | 600 caractères | Borne la taille de la réponse. |
| Alertes par réponse | 2 000 | Au-delà : `warnings.incompleteResults = true`. |
| Budget de suggestions par vérification | 3 000 000 recherches (≈ 1 s) | Les deux premiers tiers peuvent servir aux fautes de deux lettres ; au-delà, suggestions limitées puis absentes. Un paragraphe écourté n'est pas mis en cache : il est complété aux vérifications suivantes. |

Langue détectée mais non prise en charge (portugais, italien) : l'orthographe est désactivée plutôt que de signaler chaque mot, et le résultat est marqué incomplet.

## 6. L'API (`services/api`)

### `POST /v2/check`

Accepte `application/x-www-form-urlencoded` (format des clients LanguageTool) **ou** JSON. Aussi disponible en `GET`.

| Paramètre | Description |
|---|---|
| `text` ou `data` | Texte brut, ou texte annoté JSON `{"annotation":[{"text":"…"},{"markup":"<b>","interpretAs":""}]}` (offsets renvoyés dans le texte d'origine, balisage compris). |
| `language` | `fr-FR`, `fr`, `en-US`, `en-GB`, `es`, `de-DE`, `de-AT`, `de-CH`… ou `auto`. Repli générique : `fr-LU` → `fr`. Langue inconnue → 400. |
| `preferredVariants` | Par exemple `en-GB,de-AT` (avec `auto` ou un code court). |
| `enabledRules`, `disabledRules`, `enabledCategories`, `disabledCategories` | Listes séparées par des virgules. |
| `enabledOnly` | `true` : seules les règles et catégories activées explicitement. |
| `level` | `default` ou `picky` (typographie fine). |
| `username` / `apiKey` | Dictionnaire personnel côté serveur ; `apiKey` obligatoire si `API_KEYS` est défini. |

Chaque paramètre doit être une chaîne : un tableau ou un nombre est refusé (400).

Réponse (extrait) :

```json
{
  "language": { "name": "French (France)", "code": "fr-FR", "detectedLanguage": { "code": "fr-FR", "confidence": 0.65 } },
  "matches": [{
    "message": "Après l’auxiliaire « suis », on attend un participe passé (« allé ») et non un infinitif.",
    "shortMessage": "Participe passé",
    "offset": 8, "length": 5,
    "replacements": [{ "value": "allé" }, { "value": "allée" }],
    "context": { "text": "Je suis aller a l'ecole!", "offset": 8, "length": 5 },
    "sentence": "Je suis aller a l'ecole!",
    "type": { "typeName": "Other" },
    "rule": { "id": "FR_AUX_INFINITIF", "description": "…", "issueType": "grammar", "category": { "id": "GRAMMAR", "name": "Grammaire" } }
  }],
  "warnings": { "incompleteResults": false }
}
```

### Autres routes

| Route | Rôle |
|---|---|
| `GET /v2/languages` | Langues prises en charge (`name`, `code`, `longCode`). |
| `GET /v2/rules?language=fr-FR` | Règles disponibles (extension). |
| `GET /v2/words?username=…` | Dictionnaire personnel. |
| `POST /v2/words/add`, `POST /v2/words/delete` | `word` et `username` ou `apiKey`. 400 si le mot est invalide, 429 si une limite est atteinte (10 000 utilisateurs, 5 000 mots chacun, mots de 100 caractères au plus). Avec `API_KEYS`, chaque dictionnaire est rangé sous la clé qui l'a créé : une autre clé ne le voit pas, même avec le même `username`. |
| `GET /health` | Santé du service. |

Une requête venant d'une origine non autorisée est refusée avec **403** (`origin_not_allowed`).

### Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT`, `HOST` | `8010`, `0.0.0.0` | Adresse d'écoute. |
| `CORS_ORIGINS` | *(vide)* | Origines autorisées en plus de localhost et des extensions (`moz-extension://`, `chrome-extension://`). `*` autorise tout. |
| `MAX_TEXT_LENGTH` | `100000` | Longueur maximale d'un texte (caractères). |
| `CACHE` | `memory` (`redis` si `REDIS_URL` est défini) | `memory`, `redis` ou `none`. |
| `REDIS_URL` | - | Par exemple `redis://redis:6379`. |
| `CACHE_TTL_SECONDS`, `CACHE_MAX_ENTRIES` | `600`, `5000` | Durée de vie et taille du cache. |
| `PRELOAD_LANGUAGES` | `fr-FR,en-US` | Dictionnaires chargés au démarrage. |
| `DICTIONARY_DIR` | dictionnaires du moteur | Autre dossier de dictionnaires compilés. |
| `API_KEYS` | - | Liste de clés : si elle est définie, chaque requête doit fournir `apiKey`. |
| `WORDS_FILE` | - | Fichier JSON où persister les dictionnaires personnels (sinon en mémoire). Écriture différée de 500 ms, vidée à l'arrêt. |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_TIMEOUT_MS` | - | Adaptateur de style facultatif (API compatible OpenAI). |
| `LOG_LEVEL` | `info` | Niveau des journaux. |
| `WORKERS` | nombre de cœurs − 1, 4 au plus | Threads de vérification : une requête lourde n'occupe qu'un thread, `/health` et les autres requêtes restent servis. Chaque thread charge ses dictionnaires (≈ 15 Mo par langue). `0` : tout dans le thread principal. |
| `QUEUE_LIMIT` | `2000` | Requêtes en cours ou en attente au-delà desquelles `/v2/check` répond **503** avec `Retry-After: 1`. |

### Confidentialité

Aucun texte n'est stocké. Les journaux contiennent méthode, chemin (sans query string), statut et durée, jamais le contenu (un test automatisé le vérifie). Redis, désactivé par défaut, ne reçoit que des empreintes et des positions ; dans `docker-compose.yml` il tourne sans persistance disque.

## 7. L'éditeur web (`apps/web`)

- **Zone de texte** superposée à un calque qui reproduit le texte et dessine les surlignages : rouge (orthographe), orange (grammaire), bleu (ponctuation et typographie), violet (style). Un clic sur un passage ouvre la bulle de correction.
- **Tableau de bord** (colonne de gauche) : verdict et note de relecture sur 100, **Tout corriger** (une seule étape, bouton **Annuler** et Ctrl+Z), puis une ligne de statistiques qui se déplie : mots, caractères, phrases, paragraphes, temps de lecture et à voix haute, lisibilité (Kandel-Moles en français, Flesch sinon).
- **Panneau d'alertes** filtrable par catégorie (avec un bouton pour corriger d'un coup la catégorie filtrée), suggestions en un clic (une suggestion faite seulement de ponctuation s'affiche avec le mot qui précède, par exemple « équestre, »), **Ignorer**, **Ajouter au dictionnaire**, **Désactiver la règle**. Les cartes s'affichent par 100 (« Afficher plus »).
- **Temps réel** : analyse 350 ms après la dernière frappe, requêtes obsolètes annulées, soulignements recalés immédiatement pendant la frappe. Reste fluide jusqu'à 100 000 caractères (36 ms par touche à 99 000 caractères).
- **Moteur** : *Automatique* (serveur, puis moteur local si le serveur ne répond pas, avec un nouvel essai espacé de 30 s à 10 min), *Serveur uniquement* ou *Moteur local*. La ligne en bas du texte indique lequel est utilisé.
- **Réglages** (icône d'engrenage) : langue, mode exigeant, moteur, URL de l'API, dictionnaire personnel, règles désactivées, conservation du brouillon, reformulation. Tout est stocké dans le navigateur (`localStorage`) ; le brouillon n'est conservé que si vous l'activez.

## 8. La reformulation par IA

Onglet **Reformuler** : choisissez la phrase sous le curseur, une sélection ou tout le texte (6 000 caractères au plus), puis un ton : *Plus fluide*, *Plus formel*, *Décontracté*, *Plus concis*, *Plus simple*. Trois propositions s'affichent, les mots modifiés surlignés en vert. **Remplacer** insère la proposition (Ctrl+Z pour revenir) ; si le texte a changé entre-temps, le bouton est désactivé.

Trois moteurs au choix, dans **Réglages → Reformulation** :

| Moteur | Où va le texte | Mise en place |
|---|---|---|
| **Local (Ollama)**, par défaut | Nulle part : tout reste sur l'ordinateur. | Installer [Ollama](https://ollama.com), puis `ollama pull qwen2.5:7b`. Les modèles installés sont détectés et proposés. Le premier appel charge le modèle en mémoire (quelques secondes). |
| **Claude** | Envoyé à Anthropic. | Clé API Anthropic (stockée dans le navigateur, envoyée seulement à Anthropic). Modèle `claude-opus-5-5` par défaut, ou Sonnet 5.5, Haiku 5.5. SDK officiel `@anthropic-ai/sdk`, chargé à la demande, sortie JSON structurée. |
| **Autre API compatible OpenAI** | Envoyé au serveur indiqué. | URL, clé et modèle : LM Studio, vLLM, etc. |

Ollama n'accepte par défaut que les pages servies depuis cet ordinateur (`localhost`) : l'éditeur lancé avec `npm run dev` ou Docker fonctionne tel quel. **Dans l'extension**, Ollama refuserait les requêtes (origine `moz-extension://`, erreur 403) ; l'extension retire donc l'en-tête `Origin` de ses propres requêtes vers Ollama sur cet ordinateur, et seulement des siennes : aucune configuration n'est nécessaire, et les sites web restent filtrés par Ollama. **Éditeur publié sur un domaine** : lancez Ollama avec `OLLAMA_ORIGINS="https://votre-domaine" ollama serve` (le message d'erreur donne la commande exacte).

## 9. L'extension Firefox (`apps/firefox-extension`)

- **Champs pris en charge** : `textarea`, `input` de type texte (jamais `password`), éditeurs `contenteditable` (Gmail, messageries, forums), Shadow DOM, iframes `srcdoc` et `designMode`. **Ignorés** : `spellcheck="false"` (éditeurs de code), `data-relis="off"`, lecture seule, champs trop petits.
- **Interface** : soulignements, pastille en bas à droite du champ (nombre d'alertes), bulle de correction, **Tout corriger (N)** puis **Annuler** pendant 6 secondes, lien **Ouvrir dans l'éditeur Relis ↗** qui transmet le texte du champ à l'éditeur embarqué.
- **Panneau latéral** (comme Bitwarden) : l'éditeur Relis complet à côté de la page. On l'ouvre par la popup (**Ouvrir le panneau latéral**), par **Alt+Maj+R** (modifiable dans `about:addons` → engrenage → *Gérer les raccourcis*) ou par la barre latérale de Firefox. Quand il est ouvert, **Ouvrir dans l'éditeur Relis ↗** y envoie le texte du champ au lieu d'ouvrir un onglet.
- **Corrections** appliquées par `execCommand('insertText')` : l'historique Ctrl+Z est conservé et React, Vue ou Angular voient la modification. Dans un éditeur riche, seuls les caractères modifiés sont remplacés (la mise en forme est préservée).
- **Permissions** : `storage`, `activeTab`, accès aux sites (pour corriger leurs champs) et `webRequest` / `webRequestBlocking`, utilisées uniquement pour la reformulation avec Ollama (voir § 8).
- **Réseau** uniquement depuis l'arrière-plan (la CSP des sites ne bloque pas l'API). Sans serveur, le moteur intégré prend le relais dans un Web Worker : tout fonctionne hors ligne.
- **Performances** : champs instrumentés seulement au premier focus, un rendu par image, mesures groupées, champs hors écran ignorés. Redimensionner une page de 500 champs : 36 ms.
- Texte de plus de 20 000 caractères : signalé par une pastille « … » au lieu d'un faux « aucune erreur ».
- **Options** : URL de l'API (`http://localhost:8010` par défaut), identifiant et clé d'API, langue, niveau, domaines exclus, dictionnaire personnel, règles désactivées (`browser.storage.local`).

### Installer l'extension

Firefox 140 ou plus récent (142 sur Android).

**Pour l'utiliser** : [Relis sur addons.mozilla.org](https://addons.mozilla.org/firefox/addon/relis-correcteur/). Elle est signée par Mozilla et reste installée.

**Pour la développer** : `npm run firefox` ouvre un Firefox jetable avec l'extension déjà chargée. Pour charger votre version dans votre Firefox habituel :

```bash
npm run build:extension          # produit apps/firefox-extension/dist/
```

1. Ouvrir `about:debugging#/runtime/this-firefox` → **Charger un module complémentaire temporaire…**
2. Choisir `apps/firefox-extension/dist/manifest.json`.
3. Si la popup affiche « Relis n'a pas encore accès aux pages web », cliquer **Autoriser l'accès**.
4. Recharger les onglets ouverts, puis écrire « Je suis aller a l'ecole » dans un champ.

L'extension temporaire disparaît à la fermeture de Firefox. Pour publier une nouvelle version, l'archive à envoyer à Mozilla se construit avec `npm run dicts` puis `npm run package -w @relis/firefox-extension` (nécessite `zip`).

Détails techniques (divergences Gecko, positionnement, latence) et checklist de test manuel : [`apps/firefox-extension/FIREFOX.md`](apps/firefox-extension/FIREFOX.md).

## 10. Commandes

| Commande | Effet |
|---|---|
| `npm run dicts` | Compile les dictionnaires (nécessaire une fois ; les autres commandes le font au besoin). |
| `npm run dev` | API (:8010) + éditeur en développement (:5173). |
| `npm run dev:api`, `npm run dev:web` | L'un ou l'autre, avec rechargement. |
| `npm run api` | API seule (:8010). |
| `npm run build` | Éditeur web statique dans `dist/` (dictionnaires inclus dans `dist/dicts`). |
| `npm run build:extension` | Extension dans `apps/firefox-extension/dist/`, éditeur embarqué compris. |
| `npm run build:all` | Éditeur, extension et vérification des types. |
| `npm run firefox` | Lance Firefox avec l'extension et la page de test (`-- --verbose`, `-- --firefox=deved`). |
| `npm test` | Tests unitaires (moteur, API, éditeur). |
| `npm run verify` | Tests, construction de tout et vérification des types. Lancé par la vérification GitHub. |
| `npm run bench:check` | Vérifie que la qualité mesurée des règles est à jour (~1,5 min). Lancé par la vérification GitHub. |
| `npm run bench:quality` | Régénère cette mesure après avoir modifié une règle (à commiter). |
| `npm run bench` | Mesure complète, rapport dans `bench/report/` (~10 min). |
| `npm run test:firefox` | Vérification automatique de l'extension dans le vrai Firefox, sans fenêtre. |
| `npm run typecheck` | Vérification TypeScript de tous les paquets. |

## 11. Tests et qualité

- **`npm test`** : tests unitaires (Vitest) sur le moteur (règles, offsets UTF-16, suggestions, détection de langue, régressions du stress test), l'API (formats, erreurs, CORS, limites, confidentialité des journaux, pool de threads, cloisonnement par clé, persistance) et la reformulation (analyse des réponses, différences mot à mot, erreurs).
- **`npm run test:firefox`** : installe l'extension dans Firefox sans fenêtre et vérifie ses contrôles sur la page de test ; liste et options dans [`FIREFOX.md`](apps/firefox-extension/FIREFOX.md).
- **Banc de fiabilité** ([`bench/README.md`](bench/README.md)) : mesure, règle par règle, les fausses alertes sur du texte publié et relu, et les fautes bien corrigées. Après avoir modifié une règle, lancer `npm run bench:quality`, sinon la vérification GitHub échoue.
- **Vérification GitHub** (`.github/workflows/ci.yml`) : lance `npm run verify` et `npm run bench:check` à chaque envoi sur `main` et à chaque pull request (ou à la main : onglet *Actions* → *CI* → *Run workflow*).
- **Lint du paquet** : `npx web-ext lint -s apps/firefox-extension/dist` (0 erreur ; 2 avertissements `UNSAFE_VAR_ASSIGNMENT` venant du code interne de React : Relis n'utilise pas `dangerouslySetInnerHTML`).

### Stress test

Le dossier `stress/` contient les scripts, les pages pièges et les rapports ([`stress/RAPPORT.md`](stress/RAPPORT.md), puis [`stress/passe2/RAPPORT.md`](stress/passe2/RAPPORT.md) pour la seconde passe). Principaux gains après correction :

| Cas | Avant | Après |
|---|---|---|
| « Mot » de 10 000 lettres | plus de 20 s | 3 ms |
| « a.a.a.… » (50 000 caractères) | 12 s | 0,5 s |
| 20 000 parenthèses imbriquées | 1,5 s | 0,24 s |
| Frappe dans l'éditeur à 99 000 caractères | 220 ms par touche | 36 ms |
| Redimensionnement d'une page de 500 champs (extension) | 722 ms | 36 ms |
| 5 000 caractères de mots inconnus (langue étrangère, charabia) | 14,6 s | 0,6 s |
| Suggestions pour une vraie faute | 27 ms par mot | 9 ms, meilleures à deux fautes |
| `/health` pendant 10 requêtes hostiles de 100 000 caractères | 7,9 s | 31 ms |

## 12. Déploiement

**Docker Compose** :

```bash
docker compose up --build                     # API → :8010, éditeur (nginx) → :8080
docker compose --profile redis up --build     # avec un cache Redis partagé
```

Pensez à ajouter l'adresse publique de l'éditeur à `CORS_ORIGINS` et, pour une API exposée sur Internet, à définir `API_KEYS`.

**Éditeur seul, sans serveur** : `npm run build` produit un site statique (`dist/`) qui fonctionne avec le moteur local du navigateur. Il peut être servi par n'importe quel hébergement statique.

## 13. Contribuer : ajouter une règle

1. Créer un objet `Rule` (`packages/engine/src/rules/types.ts`). Les assistants `wordPatternRule` (suite de mots) et `regexRule` (expressions régulières) couvrent la plupart des besoins.
2. L'ajouter à la liste de sa langue : `fr.ts` ou l'un des `fr-*.ts`, `en.ts`, `es-de.ts`, ou `generic.ts` pour toutes les langues.
3. Si la correction est sans ambiguïté, renvoyer `safe: true` ; si la première suggestion est fiable, `confident: true`.
4. Incrémenter `RULES_VERSION` dans `packages/engine/src/rules/index.ts` (invalide les caches).
5. Ajouter un cas positif **et** un cas sans fausse alerte dans `packages/engine/test/rules.test.ts`, puis `npm test`.
6. Lancer `npm run bench:quality` et commiter `packages/engine/src/rules/quality.ts` (généré, jamais modifié à la main).

Avant de proposer une modification : `npm test`, `npm run typecheck` et, si l'extension est touchée, `npm run test:firefox`.

## 14. Limites connues

- **Couverture grammaticale** : une cinquantaine de règles ciblées. Sans analyse morphosyntaxique complète, beaucoup d'accords (sujet et verbe, genre, participe avec avoir comme « je les ai vu ») ne sont pas détectés. C'est très en deçà d'un moteur de plusieurs milliers de règles.
- **Allemand** : le dictionnaire ne contient pas les mots composés ; une heuristique les accepte (« Fußball », « Hausgarten »), donc des fautes dans des composés peuvent passer. Espagnol et allemand n'ont que quelques règles spécifiques.
- **Langues** : français, anglais, espagnol, allemand et leurs variantes. Une autre langue demandée explicitement est refusée (400).
- **Extension** : Google Docs (dessiné dans un canvas), les iframes d'autres origines et les éditeurs de code (CodeMirror, Monaco) ne sont pas pris en charge. Le texte des éditeurs riches est reconstruit à partir des nœuds (sauts de ligne virtuels entre blocs). `data_collection_permissions` est déclaré `none` : si l'extension est pointée vers un serveur distant, les textes y sont envoyés, ce qu'il faudrait alors déclarer pour la version publiée sur addons.mozilla.org.
- **Moteur local du navigateur** : environ 1,9 Mo à télécharger pour le français (330 Ko compressé) au premier usage, environ 15 Mo de mémoire.
- **Reformulation** : la qualité dépend du modèle. Un petit modèle local peut s'écarter du sens ; relisez toujours la proposition avant de remplacer.

## 15. Licences

- **Dictionnaires** : français MPL-2.0, anglais (SCOWL, licence permissive), espagnol LGPL/MPL, allemand GPL-2.0/3.0. `npm run dicts` copie leurs textes dans `packages/engine/dictionaries/LICENSE-*.txt`, et ils sont distribués avec l'éditeur et l'extension (`dicts/LICENSE-*.txt`). Vérifiez-les avant toute redistribution, en particulier l'allemand (GPL).
- **Lexique morphologique français** (`packages/engine/lexicon/fr-lexicon.txt`, versionné, régénérable par `node packages/engine/scripts/build-lexicon.mjs`) : dérivé du lexique Grammalecte v7.7 (© Olivier R., <https://grammalecte.net/>), ces données restent sous MPL-2.0 (`LICENSE-fr-lexicon.txt`, copié dans `dicts/` avec l'éditeur et l'extension) ; le code qui les lit reste sous MIT.
- **Code de Relis** : licence MIT (voir [`LICENSE`](LICENSE)). Elle couvre le code du dépôt, pas les dictionnaires, qui gardent leurs propres licences ci-dessus.
