# Relis sous Firefox (Gecko) — audit et checklist de validation

## 0. Tester en 2 minutes

> ⚠️ Toutes les commandes `npm` se lancent **depuis le dossier `app/`** (celui qui contient `package.json`), pas depuis le dossier parent du projet. Sinon : `npm error enoent Could not read package.json`.

**Option A — automatique (recommandée)** : Firefox s'ouvre avec l'extension déjà chargée, sur la page de test.
```bash
cd ~/Projets/"Craft Anything"/mission-tu-es-un/app   # adaptez le chemin ; les guillemets gèrent l'espace
npm install                 # une seule fois
npm run api                 # facultatif, dans un autre terminal : serveur http://localhost:8010
npm run firefox             # construit l'extension, sert la page de test, lance Firefox
```
Firefox démarre avec un profil neuf (vos données ne sont pas touchées) et recharge l'extension à chaque reconstruction. La page de test s'ouvre : elle indique en haut si Relis est actif et, pour chaque champ, **quoi faire** et **ce qui doit se passer** ; cochez « Ça marche » au fur et à mesure (le compteur en haut suit votre progression).

> **Firefox Snap (Ubuntu)** : il ne peut pas lire un profil créé dans `/tmp`, d'où l'erreur `connect ECONNREFUSED 127.0.0.1:…`. Le lanceur le détecte et place le profil temporaire dans `~/snap/firefox/common/tmp`. Diagnostic : `npm run firefox -- --verbose`. Autre version de Firefox : `npm run firefox -- --firefox=deved` (ou un chemin vers l'exécutable).

**Option C — vérification automatique (sans fenêtre)** : `npm run test:firefox` installe l'extension dans votre vrai Firefox (invisible, profil jetable), clique dans les champs de la page de test et affiche ✅/❌ pour chaque contrôle : injection ; soulignements et pastille sur textarea, input, éditeur riche, champ façon React, Shadow DOM ; correction appliquée et vue par l'application ; traits alignés sur les lignes visibles ; cadre qui défile (le trait suit et est coupé au bord) ; champ agrandi par `transform`, zoom CSS, densité de pixels 1,5 ; iframe `srcdoc` et éditeur `designMode` ; champ ajouté après chargement ; champs exclus ; fenêtre flottante pendant le défilement de la page. Le zoom navigateur (Ctrl +) lui-même n'est pas pilotable sans fenêtre : il reste à vérifier à la main. `node scripts/firefox-check.mjs --show` fait la même chose avec une fenêtre visible ; `--screens <dossier>` enregistre une capture de chaque champ.

**Éditeur et tableau de bord embarqués** : l'icône Relis → **Ouvrir l'éditeur Relis**, ou dans un champ, la pastille → **Ouvrir dans l'éditeur Relis ↗** (le texte du champ y est transmis). C'est l'éditeur web (`apps/web`), construit dans `dist/editor/` par `npm run build:extension` ; il fonctionne sans serveur avec le moteur intégré. Note de relecture, alertes par catégorie, statistiques, **Tout corriger** (annulable), thème sombre. Le linter Mozilla signale 2 avertissements `UNSAFE_VAR_ASSIGNMENT` venant du code de React (`innerHTML` interne) ; Relis n'utilise pas `dangerouslySetInnerHTML`.

**Reformuler avec Ollama** (onglet Reformuler de l'éditeur embarqué) : Ollama refuse par défaut l'origine `moz-extension://` (403). L'arrière-plan retire l'en-tête `Origin` des requêtes que **Relis** envoie vers `localhost`, `127.0.0.1` ou `[::1]` sur `/api/…` (permission `webRequestBlocking`) ; les requêtes des sites web ne sont pas touchées. Vérifié par `npm run test:firefox` avec un faux Ollama.

**Tout corriger dans les champs** : la liste de la pastille (2 alertes ou plus) propose **Tout corriger (N)** — première suggestion de chaque alerte, sans chevauchement — puis **Annuler** pendant 6 secondes (Ctrl+Z fonctionne aussi).

**Option B — manuelle, dans votre Firefox habituel** :
1. Depuis le dossier `app/` : `npm run build:extension`
2. Dans Firefox, ouvrir l'adresse `about:debugging#/runtime/this-firefox` (ou `about:debugging` → **Ce Firefox**).
3. **Charger un module complémentaire temporaire…** → choisir `apps/firefox-extension/dist/manifest.json`.
4. Cliquer l'icône Relis dans la barre d'outils (menu « pièce de puzzle » si elle n'est pas épinglée) ; si un message demande l'accès aux sites, cliquer **Autoriser l'accès**.
5. Recharger les onglets déjà ouverts, puis écrire « Je suis aller a l'ecole » dans n'importe quel champ : des soulignements et une pastille apparaissent en bas à droite du champ.
6. Page de test complète : `node scripts/firefox.mjs --page-only` (ou `python3 -m http.server 8000 --directory apps/firefox-extension/test-pages`) puis ouvrir `http://localhost:8000/champs-complexes.html`.

L'extension temporaire disparaît à la fermeture de Firefox : la recharger via `about:debugging` (bouton **Recharger** après chaque `npm run build:extension`). Pour voir ses erreurs : bouton **Examiner** de la carte Relis (console de l'arrière-plan) et console web de la page (F12) pour le script injecté.

Sans serveur lancé, l'extension utilise son moteur intégré (pastille normale, popup « Moteur intégré ») : tout fonctionne hors ligne.

## 1. Audit : divergences Chromium → Firefox et corrections apportées

| # | Sujet | Comportement sous Firefox | Correction |
|---|---|---|---|
| A1 | **CSP par défaut MV3** | Firefox ajoute `upgrade-insecure-requests` aux pages d'extension : un `fetch('http://…:8010')` depuis l'arrière-plan peut être réécrit en `https://` et échouer (bloquant pour une API HTTP non chiffrée). | `content_security_policy.extension_pages` explicite, sans `upgrade-insecure-requests`. |
| A2 | **Permissions d'hôte MV3** | `host_permissions` peuvent rester non accordées (selon la version et le mode d'installation) : le content script ne s'injecte pas. | Bouton « Autoriser l'accès » dans la popup (`permissions.request`) ; `activeTab` ajouté pour lire l'URL de l'onglet actif. |
| A3 | **Arrière-plan** | Pas de service worker MV3 : Firefox utilise une *event page* (`background.scripts`), déchargée après inactivité. | Conservé (`scripts`) ; aucun état critique en mémoire. Une event page peut créer des Web Workers → l'analyse locale tourne désormais dans `engine-worker.js`. |
| A4 | **Selection / Range** | Gecko place souvent le curseur sur un **élément** (fin de ligne, après `<br>`, bloc vide) au lieu d'un nœud texte : la bulle ne s'ouvrait pas au clic. | `caretOffset()` situe le point par `Range.comparePoint` par rapport aux nœuds texte. |
| A5 | **Shadow DOM** | `focusin` est reciblé sur l'hôte fantôme ; Chromium masque les nœuds fantômes de `window.getSelection()`, Gecko non. | `event.composedPath()[0]`, `deepActiveElement()`, `ShadowRoot.getSelection()` si disponible, observation des racines fantômes ouvertes. |
| A6 | **iframes about:blank / designMode** (TinyMCE, CKEditor 4, certains webmails) | Sans `match_about_blank`, le content script n'y est pas injecté ; en `designMode`, l'hôte éditable est `<html>`. | `match_about_blank: true` ; l'hôte est ramené à `<body>`, `<head>`/`<title>` exclus. Le domaine exclu est lu sur l'onglet (`top`), pas sur l'iframe. |
| A7 | **`execCommand` + `beforeinput`** | Gecko ≥ 87 émet `beforeinput`/`input` synchrones. Les éditeurs à modèle (Lexical — LinkedIn —, ProseMirror — Notion-like —, Slate) appliquent parfois la modification de façon asynchrone : l'ancien repli « DOM direct si le texte n'a pas encore changé » pouvait **doubler** la correction. | Si `execCommand` renvoie `true`, aucun repli. Sinon `beforeinput` synthétique annulable, puis seulement le repli DOM. |
| A8 | **Double recalage après correction** | `execCommand` déclenche `input` de façon synchrone : les alertes suivantes étaient décalées deux fois jusqu'à la vérification suivante. | `syncText()` unique, idempotent. |
| A9 | **Setter natif de `value`** (React/Vue) | Dans un content script Firefox, les objets DOM sont vus à travers les *Xray vision* : `HTMLInputElement.prototype.value.set` est bien le setter natif, la surcouche de React est contournée et `input` déclenche son `onChange`. | Conservé ; testé sur la page de test (champ « React » simulé). |
| A11 | **Événements focus et fenêtre inactive** | Gecko n'émet aucun `focus`/`focusin` quand la fenêtre n'est pas active (champ déjà sélectionné au chargement, fenêtre en arrière-plan, autofocus). Relis ne démarrait alors jamais sur le champ. | Démarrage aussi sur `pointerdown` et `input` ; marqueur `data-relis-ext` (loaded/active/disabled/error) sur `<html>` pour le diagnostic. Vérifié par `npm run test:firefox`. |
| A10 | **Composition IME** | Gecko émet `input` pendant la composition (accents morts, saisie asiatique). | Ignoré tant que `isComposing`, reprise à `compositionend`. |

## 2. Positionnement des soulignements (scroll, resize, zoom)

- **Défilement asynchrone (APZ)** : Gecko peint le défilement avant l'événement `scroll` ; un calque `position: fixed` recalculé à l'événement « flotte » d'une image. Les soulignements des champs ordinaires sont maintenant dans un calque **ancré au document** (`position: absolute`) qui suit le défilement de la page sans recalcul. Les champs dans un conteneur `fixed`/`sticky` (fenêtre de rédaction Gmail, chat) utilisent le calque fixe.
- **Lignes coupées par le bord du champ** : le trait d'un mot situé sur une ligne à moitié cachée (en bas ou en haut d'une zone de texte qui défile) n'est dessiné que si sa vraie place est visible. Avant, il était rabattu au bord et apparaissait sous le mot de la ligne voisine (ex. : sous « vérifier » dans le champ n° 1 de la page de test). Vérifié par `npm run test:firefox` (contrôle 1b).
- **Origine réelle des calques** mesurée à chaque rendu (`getBoundingClientRect` du calque) : corrige les pages dont `<html>` est transformé, décalé ou zoomé.
- **Miroir des `textarea`/`input`** : taille en pixels de mise en page (`offsetWidth`) en `border-box`, **compensation de la barre de défilement** (barres classiques de Firefox sous Linux/Windows), échelle appliquée si le champ est transformé (`transform: scale`) ou zoomé (`zoom` CSS), retour à la ligne repris du style calculé.
- **Rognage** : intersection du champ avec ses ancêtres `overflow` (conteneurs défilants) et avec sa zone de contenu (sans bordure ni barre de défilement).
- **Événements** : `scroll` (capture, tous conteneurs), `resize`, `visualViewport` (zoom tactile), changement de `devicePixelRatio` (zoom Ctrl +/−, `matchMedia('(resolution: …dppx)')`), `ResizeObserver`, et une vérification légère (400 ms) de la position du champ actif pour les déplacements sans événement (contenu inséré au-dessus, fenêtre déplacée).
- **Coût** : un seul rendu par image (`requestAnimationFrame`) et une signature de géométrie : rien n'est redessiné si rien n'a bougé dans le repère du calque.

## 3. Latence de frappe

- L'événement `input` ne fait qu'un recalage arithmétique des alertes ; le dessin est reporté à l'image suivante.
- **Anti-rebond de 350 ms** (extension et éditeur web) ; la requête en cours est annulée dès la frappe suivante.
- L'analyse ne s'exécute jamais dans la page : serveur `/v2/check` via l'arrière-plan, ou **Web Worker** dédié (repli en ligne si les Workers sont indisponibles).
- Les champs ne sont instrumentés qu'au premier focus (aucun coût sur une page de 300 champs où l'on n'écrit pas).

## 4. Checklist de test manuel dans `about:debugging`

Préparation :
1. `npm install && npm run build:extension` à la racine du projet.
2. Facultatif : `npm run api` dans un autre terminal (serveur sur `http://localhost:8010`).
3. Servir la page de test : `python3 -m http.server 8000 --directory apps/firefox-extension/test-pages` puis ouvrir `http://localhost:8000/champs-complexes.html` (ou l'ouvrir en `file://`).

Chargement :
- [ ] Firefox ≥ 140 → `about:debugging` → **Ce Firefox** → **Charger un module complémentaire temporaire…** → `apps/firefox-extension/dist/manifest.json`.
- [ ] Aucune erreur dans la carte de l'extension ; cliquer **Examiner** : la console de l'arrière-plan est vide.
- [ ] Cliquer l'icône Relis : si « Relis n'a pas encore accès aux pages web » apparaît, cliquer **Autoriser l'accès** et accepter.
- [ ] **Recharger** les onglets déjà ouverts (le content script ne s'injecte que dans les pages chargées après l'installation).

Popup et options :
- [ ] La popup affiche « Serveur connecté » (API lancée) ou « Moteur intégré » (API arrêtée).
- [ ] Options → Adresse `http://localhost:8010` → **Tester** : « Connecté : 16 langues » (vérifie l'absence de réécriture en https, point A1).
- [ ] Changer la langue dans la popup : les champs ouverts sont revérifiés.

Champs (page de test) :
- [ ] **1. Textarea** : soulignements exactement sous « aller », « fôte », « Sa va », double espace, « ! » ; faire défiler l'intérieur du champ : les traits suivent et disparaissent hors du champ ; aucun trait sous la barre de défilement.
- [ ] Pastille en bas à droite avec le nombre d'alertes ; clic → liste ; clic sur une alerte → bulle ; clic sur une suggestion → texte corrigé, **Ctrl+Z** annule.
- [ ] Clic directement sur un mot souligné (y compris en fin de ligne) → la bulle s'ouvre (point A4).
- [ ] **2. Input** : faire défiler le texte vers la droite (flèche ←/→) : le trait de la seconde « fôte » apparaît au bon endroit.
- [ ] **3. Password** : aucune pastille.
- [ ] **4. contenteditable** : traits corrects dans les paragraphes, le gras, après le `<br>` et dans la liste ; appliquer « ça va » dans le gras : une seule insertion, mise en forme conservée.
- [ ] **5. React simulé** : après correction, « État JS » affiche le texte corrigé.
- [ ] **6. Conteneur défilant** : faire défiler le cadre : les traits suivent et sont rognés au bord du cadre ; une bulle ouverte se ferme.
- [ ] **7. Transform / zoom CSS** : traits alignés sur le texte agrandi.
- [ ] **8. Shadow DOM** : le champ est détecté et corrigé.
- [ ] **9. iframes** : le textarea de l'iframe et l'éditeur `designMode` sont soulignés.
- [ ] **10. SPA** : cliquer « Ajouter un champ » : le nouveau champ (déjà actif) est vérifié sans recharger.
- [ ] **11. Opt-out** : aucun soulignement.
- [ ] **12. Fenêtre fixe** : faire défiler la page : les traits du chat restent collés à son texte.

Défilement, redimensionnement, zoom :
- [ ] Défilement rapide à la molette et au pavé tactile : les traits des champs 1, 2, 4 ne « flottent » pas.
- [ ] Redimensionner la fenêtre (le textarea change de largeur) : les traits suivent le nouveau retour à la ligne.
- [ ] **Ctrl +** / **Ctrl −** / **Ctrl 0** : traits et pastilles réalignés à chaque palier (50 % à 200 %).
- [ ] Mode Lecture et Ctrl+F n'affichent pas les éléments Relis.

Frappe et réseau :
- [ ] Taper vite dans le champ 1 : aucune saccade ; les traits se décalent pendant la frappe puis l'analyse arrive ~350 ms après l'arrêt.
- [ ] Onglet Réseau de l'arrière-plan (bouton **Examiner**) : une seule requête `/v2/check` par pause de frappe, les précédentes annulées.
- [ ] Arrêter l'API : la pastille passe brièvement en analyse puis les résultats reviennent du moteur intégré (Worker `engine-worker.js` visible dans `about:debugging`).

Sites réels (connecté avec un compte de test) :
- [ ] **Gmail** : nouveau message (fenêtre flottante puis plein écran), réponse dans un fil ; corrections appliquées, brouillon enregistré avec le texte corrigé.
- [ ] **LinkedIn** : publication et message (Lexical/Quill) : une seule insertion par correction, le bouton « Publier » reste actif.
- [ ] **Notion** : bloc de texte : la correction est conservée après rechargement de la page.
- [ ] Un forum classique (`textarea`) et un champ de recherche (`input[type=search]`, ignoré).
- [ ] Popup → désactiver « Sur ce site » : soulignements retirés immédiatement ; réactiver : ils reviennent.

## 5. Limites connues
- Google Docs (rendu canvas) et les éditeurs de code (CodeMirror, Monaco) ne sont pas pris en charge.
- Les racines Shadow DOM **fermées** sont inaccessibles par conception.
- Les iframes d'autres origines reçoivent leur propre instance du content script ; une bulle reste confinée à son iframe.
- Les sites réels (Gmail, LinkedIn, Notion) évoluent souvent : la checklist ci-dessus doit être rejouée à chaque version.
