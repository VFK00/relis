# Relis — correcteur orthographique, grammatical, typographique et stylistique

Monorepo complet inspiré de l'expérience d'un correcteur en ligne type LanguageTool :

| Dossier | Contenu |
|---|---|
| `packages/engine` | **Moteur d'analyse partagé** (TypeScript) : tokenisation, phrases, orthographe (dictionnaires Hunspell compilés + Levenshtein pondérée), règles grammaticales/typographiques/stylistiques, cache, détection de langue, adaptateur LLM optionnel. Tests unitaires. |
| `services/api` | **API HTTP** Fastify + TypeScript : `POST/GET /v2/check`, `GET /v2/languages`, `GET /v2/rules`, `/v2/words` (dictionnaire personnel). CORS, cache mémoire/Redis, journaux sans contenu. Tests. |
| `apps/web` | **Éditeur web** React + TypeScript + Vite + Tailwind CSS v4 : surlignage par catégorie, panneau d'alertes, temps réel (anti-rebond + annulation), mode dégradé hors ligne. |
| `apps/firefox-extension` | **Extension Firefox** (Manifest V3) : champs `textarea`, `input[type=text]`, `contenteditable`, `MutationObserver`, soulignements + pastille + bulle, popup, page d'options. |
| `docker-compose.yml`, `scripts/dev.mjs` | Démarrage local en une commande. |

> « LanguageTool » est une marque de ses détenteurs ; ce projet est une réalisation indépendante qui reprend le **format** de l'API publique `/v2/check` pour être compatible avec ses clients, sans code ni ressources du projet d'origine.

---

## 1. Architecture et flux de données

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
 GET  /v2/rules, /v2/words        └─ secours : Web Worker (même moteur)    └─ secours : moteur intégré (même moteur)     MutationObserver,
 cache mémoire ou Redis           dictionnaires téléchargés à la demande    dictionnaires embarqués dans le paquet       soulignements)
```

**Choix d'architecture (et arbitrages)**

- **Un seul moteur en TypeScript, exécuté partout.** L'API Node, l'éditeur (Web Worker) et l'extension utilisent le même code. Avantages : résultats identiques, mode hors ligne réel, et **offsets UTF-16 natifs** (les chaînes JavaScript *sont* en UTF-16 : `text.slice(offset, offset + length)` est exact par construction). Un backend Python aurait obligé à convertir les offsets (Python compte en points de code) : `packages/engine/src/text/utf16.ts` fournit ces conversions pour les clients d'autres langages.
- **Dictionnaires pré-compilés.** Charger un `.aff/.dic` Hunspell avec nspell coûte ~2,5 s et ~300 Mo pour le français. `npm run dicts` développe une fois les affixes et produit une liste triée « front-codée » (français : 451 000 formes, 1,9 Mo, ~330 Ko gzip) chargée en une structure compacte (une chaîne + offsets, recherche binaire). *Coût* : pas de morphologie Hunspell (genre, nombre) et composés allemands approximés par une heuristique.
- **Règles déterministes d'abord, LLM en option.** Les règles sont rapides (< 5 ms par paragraphe), reproductibles et testées ; un LLM (API compatible OpenAI : Ollama, LM Studio, vLLM…) peut ajouter des suggestions de style (`useStyleAdapter` ou `level=picky`) mais est **désactivé par défaut** : lent, non déterministe, et il envoie le texte à un tiers. Ses positions sont recalculées par recherche du passage cité, jamais prises telles quelles.
- **Cache par paragraphe.** Modifier une ligne ne réanalyse qu'elle. Les clés sont des empreintes (aucun texte en clair) et les valeurs ne contiennent ni contexte ni phrase.
- **Précision plutôt que rappel** pour les règles grammaticales heuristiques (ex. « les + nom singulier » s'abstient si « les » peut être un pronom : « Marie les trouve »).

## 2. API (`services/api`)

### `POST /v2/check`
Accepte `application/x-www-form-urlencoded` (format des clients LanguageTool) **ou** JSON. Aussi disponible en `GET`.

| Paramètre | Description |
|---|---|
| `text` ou `data` | Texte brut, ou texte annoté JSON `{"annotation":[{"text":"…"},{"markup":"<b>","interpretAs":""}]}` (offsets renvoyés dans le texte d'origine, balisage compris). |
| `language` | `fr-FR`, `fr`, `en-US`, `en-GB`, `es`, `de-DE`, `de-AT`, `de-CH`… ou `auto`. Repli générique : `fr-LU` → `fr`. Langue inconnue → 400. |
| `preferredVariants` | Ex. `en-GB,de-AT` (utilisé avec `auto` ou un code court). |
| `enabledRules`, `disabledRules`, `enabledCategories`, `disabledCategories` | Listes séparées par des virgules. |
| `enabledOnly` | `true` : seules les règles/catégories activées explicitement. |
| `level` | `default` ou `picky` (typographie fine : apostrophe ’, guillemets « », tiret –, espace insécable au lieu d'une espace normale). |
| `username` / `apiKey` | Dictionnaire personnel côté serveur (`/v2/words`) ; `apiKey` obligatoire si `API_KEYS` est défini. |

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
    "rule": { "id": "FR_AUX_INFINITIF", "description": "…", "issueType": "grammar", "category": { "id": "GRAMMAR", "name": "Grammaire" } },
    "safe": false
  }]
}
```

`safe` est une **extension** (ignorée par les clients LanguageTool) : correction sans ambiguïté, utilisée par « Tout corriger ».

### Autres routes
- `GET /v2/languages` — langues prises en charge (`name`, `code`, `longCode`).
- `GET /v2/rules?language=fr-FR` — règles disponibles (extension).
- `GET /v2/words?username=…`, `POST /v2/words/add`, `POST /v2/words/delete` (`word`, `username` ou `apiKey`).
- `GET /health`.

### Variables d'environnement
`PORT` (8010), `HOST`, `CORS_ORIGINS` (en plus de localhost et `moz-extension://` ; `*` pour tout), `MAX_TEXT_LENGTH` (100000), `CACHE` (`memory`/`redis`/`none`), `REDIS_URL`, `CACHE_TTL_SECONDS`, `PRELOAD_LANGUAGES`, `API_KEYS`, `WORDS_FILE` (persistance JSON des dictionnaires personnels, désactivée par défaut), `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LOG_LEVEL`.

### Confidentialité
Aucun texte n'est stocké ; les journaux contiennent méthode, chemin (sans query string), statut, durée — jamais le contenu (test automatisé à l'appui). Redis (désactivé par défaut) ne reçoit que des empreintes et des positions ; dans `docker-compose.yml` il tourne sans persistance disque.

## 3. Éditeur web (`apps/web`)
- Zone de saisie superposée à un calque qui reproduit le texte et dessine les surlignages : rouge (orthographe), orange (grammaire), bleu (ponctuation/typographie), violet (style).
- Clic sur un passage → bulle de correction ; panneau latéral filtrable avec suggestions en un clic, **Ignorer**, **Ajouter au dictionnaire**, **Désactiver la règle**.
- Tableau de bord : **note de relecture** (0–100), alertes par catégorie avec correction par catégorie, **Tout corriger** (première suggestion de chaque alerte, une étape, bouton **Annuler** et Ctrl+Z), statistiques (mots, phrases, temps de lecture, lisibilité Kandel-Moles / Flesch), thème clair/sombre.
- Onglet **Reformuler (IA)** : la phrase sous le curseur, la sélection ou tout le texte, 5 tons, 3 propositions avec les changements surlignés, **Remplacer** (Ctrl+Z pour revenir). Moteur au choix dans Réglages → Reformulation :
  - **Local (Ollama)**, par défaut : rien ne quitte l'ordinateur. Installer Ollama (ollama.com) puis `ollama pull qwen2.5:7b` ; les modèles installés sont détectés.
  - **Claude** : clé API Anthropic (stockée dans le navigateur, envoyée seulement à Anthropic), modèle `claude-opus-5-5` par défaut (Sonnet 5.5 ou Haiku 5.5 au choix), effort `low`, sortie JSON structurée, repli automatique si un filtre de sécurité décline. SDK officiel `@anthropic-ai/sdk`, chargé à la demande.
  - **Autre API compatible OpenAI** (LM Studio, vLLM…).
- Barre d'état : état du moteur (serveur connecté / moteur local / serveur injoignable), **Copier le texte**.
- Temps réel : anti-rebond de 350 ms, `AbortController` pour annuler les requêtes obsolètes, recalage immédiat des soulignements pendant la frappe, réponses périmées ignorées.
- Mode **Automatique** (serveur puis moteur local, nouvel essai du serveur toutes les 30 s), **Serveur uniquement**, **Moteur local**. Les corrections passent par `execCommand('insertText')` : Ctrl+Z fonctionne.
- Réglages, dictionnaire personnel et règles désactivées dans `localStorage` ; le brouillon n'est conservé que si vous l'activez.

## 4. Extension Firefox (`apps/firefox-extension`)
- `manifest.json` MV3 avec `browser_specific_settings.gecko.id` = `relis-correcteur@relis.local`, script d'arrière-plan, content script, popup et page d'options.
- Champs pris en charge : `textarea`, `input` de type texte (jamais `password`), éditeurs `contenteditable` (Gmail, messageries, forums). Champs ignorés : `spellcheck="false"` (éditeurs de code), `data-relis="off"`, lecture seule, trop petits.
- `MutationObserver` + `focusin` pour les applications monopage ; nettoyage des champs retirés.
- Interface hors du flux de la page (conteneur `position: fixed`, aucun impact sur la mise en page), styles injectés par le manifeste (non soumis à la CSP du site), positions via CSSOM, contenu via `textContent` uniquement.
- Correction appliquée par `execCommand('insertText')` (historique Ctrl+Z, événements natifs), sinon setter natif de `value` + événements `input`/`change` — React, Vue, Angular détectent la modification.
- Réseau uniquement depuis l'arrière-plan (évite la CSP `connect-src` des sites) ; secours sur le moteur intégré si le serveur est injoignable.
- Options : URL de l'API (`http://localhost:8010` par défaut, ou toute API compatible), identifiant/clé API, langue, niveau, domaines exclus, dictionnaire personnel, règles désactivées (`browser.storage.local`).

## 5. Démarrage et vérification

### Prérequis
Node.js ≥ 20 (testé avec 24) et npm ≥ 10. Docker facultatif.

### Installation
> Toutes les commandes ci-dessous se lancent **dans ce dossier** (celui qui contient ce `README.md` et `package.json`). Depuis le dossier parent, npm répond `Could not read package.json`.

```bash
npm install          # installe tous les espaces de travail
npm run dicts        # compile les dictionnaires (≈ 6 s, une seule fois)
npm test             # 99 tests : moteur, offsets UTF-16, règles, API
```

### Tout lancer en une commande
```bash
docker compose up --build        # API → http://localhost:8010, éditeur → http://localhost:8080
# ou, sans Docker :
npm run dev                      # API → :8010, éditeur (Vite) → http://localhost:5173
```

### Lancer l'API seule
```bash
npm run api                      # http://localhost:8010
curl -s -X POST http://localhost:8010/v2/check \
  --data-urlencode "text=Je suis aller a l'ecole!" -d language=fr-FR
curl -s http://localhost:8010/v2/languages
```

### Construire l'éditeur web (statique)
```bash
npm run build                    # produit dist/ (à servir tel quel, dictionnaires inclus dans dist/dicts)
```

### Tester l'extension dans Firefox en une commande
```bash
npm run firefox                  # Firefox s'ouvre avec l'extension chargée, sur la page de test
npm run test:firefox             # vérification automatique dans le vrai Firefox, sans fenêtre (✅/❌)
```
(voir `apps/firefox-extension/FIREFOX.md` § 0 pour la méthode manuelle via `about:debugging`)

### Construire et charger l'extension
```bash
npm run build:extension          # produit apps/firefox-extension/dist/
```
1. Ouvrir `about:debugging` dans Firefox → **Ce Firefox** → **Charger un module complémentaire temporaire…**
2. Sélectionner `apps/firefox-extension/dist/manifest.json`.
3. Si la popup affiche « Relis n'a pas encore accès aux pages web », cliquer **Autoriser l'accès** (en Manifest V3, Firefox peut laisser l'accès aux sites optionnel).
4. Ouvrir une page avec un champ de texte, écrire « Je suis aller a l'ecole » : soulignements + pastille en bas à droite du champ.

**Validation Firefox** : audit des divergences Gecko, détails du positionnement et checklist de test pas à pas dans `apps/firefox-extension/FIREFOX.md` ; page de test des champs complexes (Shadow DOM, iframes, designMode, React simulé, conteneurs fixes/défilants, zoom) dans `apps/firefox-extension/test-pages/`.

Contrôle qualité du paquet : `npx web-ext lint -s apps/firefox-extension/dist` (0 erreur, 0 avertissement lors de nos essais). Archive installable : `npm run package -w @relis/firefox-extension` (nécessite `zip`).

### Ajouter une règle
Créer un objet `Rule` (`packages/engine/src/rules/types.ts`), l'ajouter à la liste de sa langue (`fr.ts`, `en.ts`, `es-de.ts` ou `generic.ts`), incrémenter `RULES_VERSION` (invalide le cache) et ajouter un cas dans `packages/engine/test/rules.test.ts`. Les assistants `wordPatternRule` (suite de mots) et `regexRule` (expressions) couvrent la plupart des besoins.

## 6. Limites connues et points de vigilance
- **Couverture grammaticale** : ~40 règles ciblées (élision, espaces insécables, accords simples déterminant/nom, participe après auxiliaire, confusions a/à, sa/ça, on/ont, ou/où…, pléonasmes, répétitions, majuscules). Sans analyse morphosyntaxique complète, beaucoup d'accords (sujet/verbe, genre, participe avec avoir) ne sont pas détectés — très en deçà d'un moteur de plusieurs milliers de règles.
- **Allemand** : le dictionnaire développé ne contient pas les mots composés ; une heuristique de découpage les accepte (« Fußball », « Hausgarten »), mais des fautes dans des composés peuvent passer. Espagnol et allemand n'ont que quelques règles spécifiques.
- **Langues** : français, anglais, espagnol, allemand (et variantes). Autres langues → 400.
- **Extension** : testée sur une page de démonstration (textarea, input, contenteditable) ; les éditeurs très spécifiques (Google Docs en canvas, éditeurs dans des iframes cross-origin sans accès, CodeMirror/Monaco) ne sont pas pris en charge. Le texte des éditeurs riches est reconstruit à partir des nœuds (sauts de ligne virtuels aux blocs). `data_collection_permissions` est déclaré `none` : si vous pointez l'extension vers un serveur distant, vos textes y sont envoyés — à déclarer avant toute publication sur addons.mozilla.org.
- **Moteur local du navigateur** : ~1,9 Mo à télécharger pour le français (≈ 330 Ko compressé) au premier usage, ~15 Mo de mémoire.
- **Licences des dictionnaires** : français MPL-2.0, anglais (SCOWL, permissive), espagnol LGPL/MPL, allemand GPL-2.0/3.0 — copiées dans `dicts/LICENSE-*.txt`. Vérifiez-les avant redistribution.
