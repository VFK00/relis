# Stress test « hardcore » de Relis - rapport

> **Suivi des corrections (30/11/2026)** - corrigé et couvert par des tests :
> - **B1** mot très long : plus de vérification au-delà de 45 caractères, plus de suggestions au-delà de 30, génération des variantes sans reconstruction de chaînes (10 000 lettres : > 20 s → 3 ms). Expression des e-mails bornée (« a.a.a… » ×50 000 : 12 s → 0,5 s).
> - **B2** taille de réponse : phrase recopiée bornée à 600 caractères autour de l'alerte, 2 000 alertes au plus (`incompleteResults: true`).
> - **B3** éditeur riche mis en forme : on ne remplace que les caractères qui changent ; « Tout corriger » et « Annuler » s'arrêtent net si le champ réagit autrement que prévu.
> - **B4** « Tout corriger » : seulement les alertes où le moteur est confiant (`confident`) ; élision conservée (« Bien qu'il ») ; meilleur classement (« beaucoup », « chevaux », « erreur », « parmi », « travaux » en premier).
> - Gênants corrigés : pastille « … texte trop long » au lieu de « aucune erreur » (extension) et note « Non vérifié » (éditeur) ; alertes périmées quand la page change la valeur sans événement ; dictionnaire personnel limité (10 000 utilisateurs, 5 000 mots chacun).
> - **Second passage, points restants corrigés** :
>   - G6 détection de langue : normalisation NFC, lexique de mots caractéristiques pour les textes courts ; portugais et italien reconnus comme non pris en charge (pas de correcteur étranger, `incompleteResults`).
>   - G10/M3 : trait d'union conditionnel, chasse nulle et caractère nul tolérés dans les mots ; un mot ne commence plus par un accent isolé.
>   - G9 grammaire : subjonctif (« il faut que tu fais »), « a » → « à » après participe ou infinitif, « si j'aurais », « est partit », « plus meilleur », « c'est c'est », « Their going », « She dont » ; pléonasme « monté en haut de » corrigé ; « erreures » → « erreurs ».
>   - G3 éditeur web : 100 cartes affichées (bouton « Afficher plus »), tableau de bord en rendu différé - frappe à 99 000 caractères : 220 → 36 ms par touche.
>   - G4 extension : miroir synchronisé une fois par rendu, champs hors écran ignorés, lectures avant écritures - redimensionnement avec 500 champs : 722 → 36 ms.
>   - G7 : liste triée en cache, écriture disque regroupée. G8 : `interpretAs` non textuel → 400. M1 : origine refusée → 403 sans calcul. M2 : tableaux et nombres refusés pour text/language. M4 : symboles appariés en temps linéaire (2,3 s → 0,24 s). M5 : nouvel essai du serveur espacé (30 s → 10 min). M6 : cache du moteur réduit à 1 000 segments dans le navigateur.
>   - Non traités : M7 (comportement normal de Node), M8 (pas de suggestion possible pour une répétition de style), « Je les ai vu » (accord du participe avec le COD placé avant, trop d'ambiguïtés pour une règle simple).


Date : 30/11/2026. Machine : 24 cœurs, 29 Go RAM, Node 24.22.3, Firefox 161 (Snap, sans fenêtre, profil jetable).
Aucun fichier du projet n'a été modifié. Tout est dans `stress/` : scripts, pages de test, résultats bruts (`results-*.json|txt`).
Copies figées utilisées pendant les tests (l'autre session reconstruisait `dist/`) : `stress/ext-dist` (extension, copiée à 21:47) et `stress/web-dist` (éditeur, copié à 22:00).
Instances lancées par moi puis arrêtées : API (port 18010), `vite preview` (18173, `--outDir ../../stress/web-dist`), pages de test (18080), Firefox (BiDi 18333).

Légende : **[OBSERVÉ]** = mesuré ou reproduit ; **[SUPPOSÉ]** = déduit de la lecture du code, non vérifié par une mesure.

---

## Synthèse

| # | Gravité | Problème | Composant |
|---|---|---|---|
| B1 | **bloquant** | Un seul mot long (≥ 1 000 lettres, texte CJK sans ponctuation, Zalgo…) gèle le serveur pendant des secondes, voire des heures, et fait monter la mémoire à 2 Go | moteur (correcteur orthographique) → API |
| B2 | **bloquant** | Taille de la réponse quadratique (champ `sentence` répété) : réponse de 100 Mo pour 20 000 caractères, erreur 500 au-delà | moteur / API |
| B3 | **bloquant** | contenteditable mis en forme : une correction mange l'espace suivante ; « Tout corriger » puis « Annuler » détruit le texte | extension |
| B4 | **bloquant** | « Tout corriger » applique aussi les corrections non sûres et casse le texte (`Bien queil`, `erreurs`, `beau coups`…) | extension + éditeur web |
| G1 | gênant | Au-delà de la limite, l'interface affiche « ✓ aucune erreur » / « Tout est correct » sans rien vérifier | extension (> 20 000) + éditeur (> 100 000) |
| G2 | gênant | Expression régulière quadratique dans le tokeniseur (alternative email) : 12,6 s pour `a.` × 50 000 | moteur |
| G3 | gênant | Éditeur web : environ 800 ms par touche dans un document de 100 000 caractères | éditeur web |
| G4 | gênant | Extension : saccades pendant la frappe dans un champ de 20 000 caractères ; gel de 1 s au redimensionnement avec 500 champs | extension |
| G5 | gênant | Valeur modifiée par script (sans événement `input`) : la pastille et les suggestions restent celles de l'ancien texte | extension |
| G6 | gênant | Détection de langue fausse sur les textes courts ou en NFD (français NFD → espagnol, « I am tired » → allemand) | moteur |
| G7 | gênant | `/v2/words` : mémoire sans limite, sans authentification par défaut ; coût de +70 à 85 ms par vérification pour un gros dictionnaire | API |
| G8 | gênant | `interpretAs` non-chaîne accepté → offsets faux et une alerte de longueur 0 | moteur / API |
| G9 | gênant | Classement des suggestions et faux positifs qui rendent les corrections automatiques dangereuses | moteur |
| G10 | gênant | Trait d'union conditionnel (U+00AD) et caractère nul coupent les mots (fausses fautes, correction qui casse le mot) | moteur |
| M1 à M8 | mineur | Voir la section « Mineurs » | divers |

---

## Bloquants

### B1 - Mots longs : temps quadratique et explosion mémoire dans le correcteur orthographique (déni de service sur l'API)

**[OBSERVÉ] Reproduction minimale (moteur seul)** : `check('Le ' + 'a'.repeat(10000) + ' est long.', 'fr-FR')` → plus de 20 s (le délai du test a coupé). Même chose avec `'你好世界'.repeat(12500)`, `'é'.repeat(50000)`, `"l'".repeat(50000)` et du Zalgo.

Mesures (un seul mot, `fr-FR`) :

| longueur du mot | `a…a` | lettres variées | CJK | lettres variées, catégorie TYPOS désactivée |
|---|---|---|---|---|
| 200 | 67 ms | 163 ms | 85 ms | 0,4 ms |
| 400 | 199 ms | 278 ms | 290 ms | - |
| 800 | 658 ms | 1 012 ms | 983 ms | 0,7 ms |
| 1 600 | 2 450 ms | 3 690 ms | 3 553 ms | 1,1 ms |
| 10 000 | > 20 s | > 20 s | > 20 s | - |

Ces temps sont quadratiques. Sans la catégorie TYPOS, la vérification reste instantanée : la cause est donc le correcteur orthographique.
Cas réalistes mesurés : une chaîne base64 de 30 000 caractères prend 3,0 s, une chaîne hexadécimale de 10 000 caractères 2,7 s, et `"l'".repeat(1000)+'arbre'` 5,4 s (602 Mo de tas).

**[OBSERVÉ] Effet sur l'API** (instance à moi, port 18010) :
- un mot de 1 600 lettres prend 3 885 ms, et un `GET /health` envoyé en parallèle attend 3 785 ms : toute l'API est bloquée ;
- le client abandonne après 200 ms (mot de 2 400 lettres) : `/health` met quand même 7 911 ms. L'annulation n'arrête pas le calcul, car `signal` n'est vérifié qu'entre deux paragraphes ;
- 5 mots de 1 600 lettres (8 Ko au total) prennent 14,9 s, et le processus passe de 135 Mo à **2 009 Mo** de RSS ;
- `'é'.repeat(100000)` envoyé en form-urlencoded : l'API ne répond plus au bout de plus de 2 min (`/health` expire), avec une RSS de 1,95 à 2,06 Go qui monte encore. J'ai dû tuer mon instance. Extrapolation [SUPPOSÉ] : plusieurs heures de calcul.

Attendu : un temps borné par mot, par exemple pas de suggestions au-delà d'environ 40 à 50 caractères, et une annulation effective.
Piste [SUPPOSÉ, lecture de `spell/speller.ts`] : `edits(base, alphabet)` (niveau 1) et `phoneticVariants` n'ont aucune limite de longueur. Ils produisent environ n × |alphabet| × 2 chaînes de n caractères (environ 240 Mo pour n = 1 600). La boucle de découpage des mots composés dans `isCorrect` est elle aussi en O(n²).
[SUPPOSÉ] Dans l'extension et l'éditeur, le Web Worker local serait gelé de la même façon. La page ne serait pas bloquée, mais toutes les vérifications suivantes attendraient. Ce cas n'a pas été mesuré dans Firefox.

### B2 - Réponse de taille quadratique : erreur 500 « Invalid string length »

**[OBSERVÉ] Reproduction** :
```
curl -s -o /dev/null -w '%{http_code} %{time_total}\n' -H 'content-type: application/json' \
  --data "{\"language\":\"fr\",\"text\":\"$(printf 'a %.0s' $(seq 1 50000))\"}" http://127.0.0.1:18010/v2/check
```
- Observé : HTTP **500** après 3,4 s ; journal : `RangeError: Invalid string length`.
- Moteur : 25 002 alertes (`WORD_REPEAT_RULE`, `TOO_LONG_SENTENCE`…), dont chacune recopie la phrase de 100 000 caractères dans `sentence`. Cela fait 2,5 milliards de caractères au total, et `JSON.stringify` échoue.
- Taille du JSON produit : 2 000 car. → 1,3 Mo ; 10 000 car. → 26 Mo ; 20 000 car. → **103 Mo** ; 40 000 car. → **405 Mo** (1,1 s).
- Attendu : une réponse dont la taille croît avec le texte, par exemple en tronquant `sentence` (LanguageTool tronque) ou en ne la renvoyant qu'une fois.
- Un paragraphe sans point final et plein d'erreurs (dictée, texte collé sans ponctuation) déclenche la même chose. `phrase sans ponct 100k` donne 7 408 alertes ; la taille JSON n'a pas été mesurée pour ce cas.

### B3 - Extension, contenteditable mis en forme : une correction mange l'espace, et « Annuler » détruit le texte

**[OBSERVÉ] Reproduction minimale** (Firefox 161 réel, vrais clics) : `<div contenteditable><p>Je suis <b>aller</b> a la plage.</p></div>`. On clique dans le champ, puis sur la pastille, puis sur la suggestion « allé ».
- Observé : `<p>Je suis <b>allé</b>a la plage.</p>`. L'espace après `</b>` a disparu.
- Attendu : `<b>allé</b> a la plage`.

**[OBSERVÉ] « Tout corriger » puis « Annuler »** sur `#ce-fmt` (`stress/pages/traps.html`) :
- Avant : `<p>Je suis <b>aller</b> a l'<i>ecole</i> 😀 . C'est une <a>erreure</a> !</p><p><b>Au jour</b> d'aujourd'hui , il faut que tu <u>fais</u> attention.</p><p>Malgré <span>qu'il</span> soit tard , texte <b>texte</b>.</p><ul><li>une erreure</li><li>deux  erreure</li></ul>`
- Après « Tout corriger (12) » : `Je suis <b>allé</b>a l'…`, `<a>erreurs</a>!`, `Bien que<span>il</span>`. Le texte devient `Je suis alléa l'école … erreurs! … Bien queil soit tard`.
- Après **Annuler** (texte de la page) : `Je suis allera l'éecole😀 . C'est une eerreure / AuAu jour d'aujourd'hui ,l faut que tu fais attention. / BiMalgré qu' soit tard,  ,etexte texteUnunererreureedeuxrreurs`. Les paragraphes sont fusionnés, la liste a disparu et le texte est mélangé : **perte de données**.
- En revanche, 12 × Ctrl+Z restaurent exactement le HTML d'origine. Dans un `<textarea>` ou un contenteditable sans mise en forme (`#ce-plain`), « Annuler » restaure correctement (7 cas sur 7).

### B4 - « Tout corriger » applique les corrections non sûres et casse le texte (extension et éditeur web)

Le README annonce : « **Tout corriger** (corrections sûres uniquement) ». **[OBSERVÉ]** L'extension (`fixableMatches`) et l'éditeur web appliquent la première suggestion de **toutes** les alertes. Résultats obtenus par vrais clics dans Firefox :

| Texte d'origine | Après « Tout corriger » |
|---|---|
| `Malgré qu'il soit tard, on continue de de travailler.` | `Bien queil soit tard, on continue de travailler.` |
| `Il y a beaucoups de problèmes dans ce texte texte . Au jour d'aujourd'hui , on a monté en haut de la tour.` | `Il y a beau coups de problèmes dans ce texte. Aujourd'hui, on a monté de la tour.` |
| `Les chevals sont dans le prés , ils mange.` | `Les chevala sont dans le prés, ils mange.` |
| `… c'est une erreure …` | `… c'est une erreurs …` |
| `́erreure et Zalgo e̶r̶r̶e̶u̶r̶e ici .` (langue auto) | `berreare et Salgo e̶r̶r̶e̶u̶r̶e ice.` |

- Cause de `Bien queil` [OBSERVÉ dans le moteur] : `FR_REGISTRE` couvre `"Malgré qu'"` (apostrophe comprise, offset 0, longueur 10) et propose `"Bien que"`. **Une seule application** de la première suggestion casse donc le mot, même hors « Tout corriger ».
- Éditeur web : « Tout corriger 11 » sur le même texte donne le même résultat (`Bien queil`, `erreurs`, `beau coups`, `monté de la tour`). Ctrl+Z restaure.
- Attendu : seulement les alertes `safe` (comme le dit le README), et une portée de `FR_REGISTRE` qui n'inclut pas l'élision.

---

## Gênants

### G1 - Faux « aucune erreur » au-delà des limites
**[OBSERVÉ]**
- Extension (`MAX_LENGTH = 20_000` dans `content/index.ts`) : un `<textarea>` de 100 000 caractères, un de **20 001** caractères et un contenteditable de 81 600 caractères affichent une pastille verte **« ✓ - Relis : aucune erreur »**, alors que les textes contiennent des centaines de fautes (19 900 caractères → 312 alertes).
- Éditeur web : à **100 001** caractères, 0 surlignage et le bouton affiche **« Tout est correct »**. Aucun message de limite trouvé dans la page (recherche de « limite / exceeds / too long / maximum / 413 »). À 100 000 caractères : 1 451 surlignages.
- Attendu : un état explicite du type « texte trop long, non vérifié ».

### G2 - Tokeniseur quadratique (alternative `email` de `TOKEN_RE`)
**[OBSERVÉ]** Délais mesurés avec la catégorie TYPOS active, puis confirmés avec TYPOS désactivé (le tokeniseur seul est en cause) :
`'a.'.repeat(50000)` 12,7 s ; `'a_'`, `'a+'`, `'a%'` × 50 000 : 12,6 à 12,9 s ; `'mot.'.repeat(25000)` 6,5 s ; `'x@'+'a.'×49 990` 12,5 s ; `'a.'×16 000` (TYPOS désactivé) 1,36 s.
[SUPPOSÉ] `[\p{L}\p{N}._%+\-]+@` relit toute la suite de caractères autorisés à chaque début de mot qui ne contient pas de `@`. Dans l'API, ces cas bloquent la boucle d'événements comme B1.

### G3 - Éditeur web : frappe très lente dans un gros document
**[OBSERVÉ]** (`vite preview` sur la copie figée, Firefox sans fenêtre, sans extension)
- Collage de 100 000 caractères : stable en 3,0 s (moteur local) ou 2,6 s (API), avec un gel maximal de 579 ms. C'est correct.
- **Frappe de 98 caractères au milieu de ce texte : 73 s en moteur local, soit 749 ms par touche, et 80 s en mode API, soit 816 ms par touche.** Gels jusqu'à 1,8 s ; 191 échantillons sur 199 au-dessus de 50 ms. La RSS de Firefox atteint 2,8 Go. Aucune frappe perdue (insertion exacte).
- Frappe rapide de 2 000 caractères dans un éditeur vide : correcte (gel maximal de 33 ms, texte identique).
- [SUPPOSÉ] Cause : tout le calque de surlignage (1 451 `<mark>`) et le panneau (environ 1 500 cartes) sont recalculés et redessinés à chaque touche.

### G4 - Extension : saccades
**[OBSERVÉ]**
- Frappe de 50 caractères à la fin d'un `<textarea>` de 19 900 caractères (312 alertes) : 30 échantillons sur 39 au-dessus de 50 ms (max 80 ms), soit 2,7 s pour 50 touches. [SUPPOSÉ] Chaque touche relance `rangeRects` pour toutes les alertes.
- Page à 500 `<textarea>` cliqués un par un : 500 pastilles, 880 alertes, 2 380 nœuds de calque. Le défilement reste fluide (gel max 50 ms), mais **4 redimensionnements de la fenêtre provoquent 4 gels de plus de 200 ms, jusqu'à 1 063 ms**. RSS : 1 164 → 1 446 Mo.
- Frappe très rapide (3 000 touches à 972 touches/s, 2 000 dans un `<input>`) : aucune touche perdue, gel max 21 ms, pastille juste (45 = API, 28 = API).

### G5 - Extension : changement de valeur par script pendant une vérification
**[OBSERVÉ]** On tape `Je suis aller a l'ecole. C'est une erreure.`, on attend 380 ms, puis `textarea.value = 'Bonjour à tous, ceci est un texte correct.'` (sans événement `input`, comme le fait React quand il vide un champ).
- 2,5 s plus tard, la pastille indique toujours **« 3 suggestions »** et la bulle liste « aller / ecole / erreure », absents du texte. « Tout corriger (3) » ne modifie pas le texte, ce qui est heureux.
- Une seconde affectation (`"Il faut que tu fais attention a ce que tu dis, c'est une erreure."`, 1 alerte attendue) laisse encore « 3 » au bout de 1,5 s.
- Pour un contenteditable dont on remplace `innerHTML`, l'état est correctement remis à « ✓ ».
- Attendu : détecter le changement (le `poll` toutes les 400 ms existe déjà) et revérifier.

### G6 - Détection de langue
**[OBSERVÉ]** API, `language=auto` :
- `"Les élèves ont été très sérieux."` en **NFD** → `es` (0,71). Les 5 mots sont signalés comme fautes d'espagnol (`MORFOLOGIK_RULE_ES`). En NFC → `fr-FR`. [SUPPOSÉ] Les classes `[éèê…]` de `detect.ts` ne reconnaissent que les caractères précomposés.
- `"I am tired"` → `de-DE`, et « tired » est signalé par le correcteur allemand.
- `"Bonjour"` → `en-US` par repli, et « Bonjour » est signalé (suggestion « Contour »). Même chose pour `"Hola"`, `"Danke"` et `"Estoy cansado"` → anglais.
- Portugais → `es` (0,99), avec 8 fautes ; italien → `en`, avec 5 fautes. Langues non prises en charge, mais aucun avertissement.
- Mélange : `"Hello world. Bonjour à tous…"` → fr, et « world » est signalé.
- L'extension utilise `language: 'auto'` par défaut : dans un champ court, « Tout corriger » peut donc réécrire des mots justes (voir B4, ligne Zalgo).

### G7 - `/v2/words` : mémoire sans limite et coût sur `/v2/check`
**[OBSERVÉ]** Aucune `API_KEYS` par défaut.
- 20 000 `username` de 5 000 caractères : RSS 171 → **337 Mo** en 2 s ; aucune limite de taille ni de nombre. Un `username` de 900 Ko est accepté.
- 50 000 mots pour un même utilisateur : chaque `/v2/check` avec ce `username` prend **69 à 85 ms**, contre 0 à 1 ms sans. [SUPPOSÉ] `words.list()` trie toute la liste avec `localeCompare` à chaque requête.
- Avec `WORDS_FILE`, chaque ajout réécrit tout le fichier en synchrone [SUPPOSÉ, lecture du code, non mesuré].

### G8 - Texte annoté : `interpretAs` non-chaîne accepté
**[OBSERVÉ]** `data={"annotation":[{"markup":"<br>","interpretAs":{"a":1}},{"text":"Une erreure ici."}]}` → 200.
- Alertes renvoyées : `WORD_REPEAT_RULE` 5/13 (`"ne erreure ic"`), `UPPERCASE_SENTENCE_START` 5/6, `FR_SPELLING_RULE` **offset 20, longueur 0**.
- Avec `interpretAs: 12345` → `FR_SPELLING_RULE` 13/7 sur `"re ici."`.
- Cause : `plain += interpret` ajoute « [object Object] » ou « 12345 » sans que la table d'offsets suive. Attendu : un 400, comme pour les autres entrées invalides.

### G9 - Suggestions et règles qui rendent les corrections dangereuses
**[OBSERVÉ]** (première suggestion entre crochets)
- erreure → [erreurs, erre ure, erreur]
- erreures → [**erre ures**, erreur es, erreurs]
- beaucoups → [**beau coups**, beaucoup]
- chevals → [**chevala**, chevale, chevalé]
- `FR_PLEONASME` « monté en haut **de** la tour » → « monté de la tour » (le sens change)
- Ca → Ça, mais aussi ensuite « Sa », « Qua »

Rappel faible, non détecté : « Il faut que tu fais », « a/à » (`Je suis allé a l'école`), « reporté a une date », « plus meilleurs », « Si j'aurais su », « est partit », « Je les ai vu », « c'est c'est », « Their going », « She dont » (→ « She don't »).
Idempotence : aucune boucle sur 120 textes. Le corpus converge en 3 ou 4 itérations, mais en introduisant des erreurs non signalées ensuite (`une erreurs`, `Bien quel` après `Bien queil` → `quel`).

### G10 - Trait d'union conditionnel et caractère nul
**[OBSERVÉ]**
- `"Une er­reure ici."` → deux fausses fautes, `er` et `reure`. En appliquant les premières suggestions, on obtient `"Une re­re ure ici."`.
- `"Une err\u0000eure ici."` → `err` et `eure` signalés, et la correction donne `erg\u0000Eure`.
- Le trait d'union conditionnel est fréquent dans un texte copié depuis le web.

---

## Mineurs

- **M1 CORS** [OBSERVÉ] : une pré-requête `OPTIONS` d'une origine refusée (`https://evil.example`) reçoit **404** « not found ». Un `POST` de cette origine est quand même traité (200, sans `Access-Control-Allow-Origin` : le navigateur bloque la lecture, mais le calcul a lieu). Les origines `localhost`, `127.0.0.1`, `[::1]` et `moz-extension://` sont bien autorisées ; `http://localhost.evil.com` et `moz-extension://../x` sont refusées.
- **M2 Paramètres** [OBSERVÉ] : `text: ["a","b"]` et `language: ["fr-FR"]` sont acceptés silencieusement (premier élément), et `text: 12345` est converti en chaîne. `text=a&text=b` prend le premier. Un pourcentage invalide (`%ZZ`) est accepté.
- **M3 Unicode** [OBSERVÉ] : les offsets UTF-16 sont **valides dans 100 % des cas testés** (émojis, ZWJ, drapeaux, surrogates isolés, `\r\n`, U+2028, RTL, CJK, BOM, NFD) : aucune coupure de paire, contexte cohérent. Seule exception : `"́erreure"` donne une alerte qui commence par le diacritique combinant (graphème coupé). Les lettres mathématiques (`𝐞𝐫𝐫𝐞𝐮𝐫𝐞`, `𝔘𝔫𝔢`) sont signalées sans suggestion. 50 000 caractères d'arabe en `fr-FR` produisent 14 286 alertes d'orthographe.
- **M4 Imbrications** [OBSERVÉ] : `'('×20000+'mot'+')'×20000` prend 2,3 s et `'« '×20000…` 1,9 s ; c'est presque quadratique au-delà de 10 000 (235 ms).
- **M5 Éditeur web** [OBSERVÉ] : en mode « auto », il retente régulièrement `http://localhost:8010` et produit des erreurs CORS dans la console (5 pendant le test).
- **M6 Fuite ?** [OBSERVÉ] Après 3 400 champs créés puis supprimés (textarea, input, contenteditable), le calque revient à **0 nœud** : pas de fuite DOM. La RSS totale de Firefox passe pourtant de 1 202 à 1 421 Mo. [SUPPOSÉ] Il peut s'agir du cache du moteur (5 000 entrées) ou d'un ramasse-miettes en retard ; non attribué.
- **M7 Requêtes HTTP brutes** [OBSERVÉ] : un `Content-Length` supérieur au corps fait attendre la connexion (aucune réponse en 3 s, comportement Node normal) ; chunked invalide, requête poubelle → 400 ; en-tête de 100 Ko → 431 ; GET avec 100 000 caractères dans l'URL → 431.
- **M8 Règle sans suggestion** [OBSERVÉ] : `STYLE_REPEATED_WORD` sur « aurais » (`Si j'aurais su j'aurais pas venu.`) n'a aucune suggestion.

---

## Ce qui tient bien (mesuré)

- **Limite MAX** : 100 000 caractères acceptés, 100 001 → 413 `text_too_long` (moteur et API), 1 M caractères → 413 immédiat. Les corps de 5 et 50 Mo (JSON et form-urlencoded) sont rejetés en 413 en 14 à 94 ms. Un texte français de 99 000 caractères en form-urlencoded (118 Ko) passe.
- **Performances sur du texte normal** (moteur seul) :

  | texte | temps |
  |---|---|
  | 10 000 car. | 49 ms |
  | 100 000 car. en paragraphes | 117 ms (1 531 alertes) |
  | 100 000 car. en un seul paragraphe | 158 ms |
  | 2ᵉ passage (cache) | 6 ms |
  | 1 M car. (limite relevée) | 1,15 s, 15 000 alertes |

  La RSS reste sous 280 Mo.
- **Motifs pathologiques sans problème** : 50 000 espaces, espaces insécables ou tabulations (2 à 3 ms) ; 50 000 sauts de ligne ; `!`, `.`, `"` × 50 000 ; 25 000 émojis (28 ms) ; 5 000 familles ZWJ ; 50 000 surrogates isolés ; caractères nuls ; BOM ; URL `http://a…` de 100 000 caractères (3 ms) ; nombres (4 ms).
- **API en charge** : 500, 1 000 et 2 000 requêtes simultanées toutes en 200.

  | charge | p50 | p95 | p99 |
  |---|---|---|---|
  | 2 000 requêtes | 1 202 ms | 1 669 ms | 1 740 ms |
  | 500 textes de 10 000 car. | 4,2 s | 7,6 s | 7,8 s (63 requêtes/s) |

  RSS : 192 → 391 Mo, puis stable à 399 Mo après une deuxième vague. Le serveur a survécu à tout, sauf B1, où il est resté bloqué et a dû être tué.
- **JSON malformé** → 400 ; `__proto__` → 400 (Fastify) ; JSON imbriqué sur 100 000 niveaux ou avec 60 000 clés → 200 rapide ; 100 000 paramètres de formulaire → 200 en 57 ms ; multipart → 415 ; langue inconnue → 400 avec la liste des langues ; `fr-LU` → `fr`, `FR_fr` → `fr-FR`.
- **Extension** : aucune touche perdue en frappe rapide ; collage de 19 500 caractères (via `execCommand`) stable en 1,4 s ; 10 collages consécutifs corrects ; « Annuler » restaure le texte dans les 7 `<textarea>` piégés et le contenteditable simple ; corrections justes autour des émojis, ZWJ, drapeaux et du NFD ; aucune erreur de console capturée.

---

## Non testé ou limites des mesures

- **Extension pointant vers un serveur** : non testée. L'extension a tourné sur son moteur local, car rien n'écoutait sur `localhost:8010`. Je n'ai pas modifié ses réglages.
- **B1 dans Firefox** (mot long dans l'extension ou l'éditeur) : non mesuré, l'effet sur le Web Worker est supposé.
- **Vrai presse-papiers** : impossible sans fenêtre. Le « collage massif » est simulé par `document.execCommand('insertText')`.
- **`el.focus()` exécuté depuis la page** n'active pas l'extension en Firefox sans fenêtre (0 champ sur 500). J'ai donc utilisé de vrais clics BiDi : c'est une limite de l'outillage, pas forcément un bogue.
- **Console** : `log.entryAdded` ne capte que les consoles des pages. Les erreurs de l'arrière-plan ou du worker de l'extension ne sont donc pas couvertes ; « 0 erreur » ne prouve rien pour ceux-ci.
- **Mémoire de Firefox** : RSS totale de mon instance, tous processus confondus, non attribuable à l'extension seule.
- **Non couverts** : cache Redis, mode `API_KEYS`, adaptateur LLM (service externe, interdit), popup et page d'options, `WORDS_FILE`, Chromium.
- **`vite preview`** a servi la copie figée `stress/web-dist` (`--outDir`), parce que `app/dist` était reconstruit par l'autre session pendant le test.

## Fichiers

- Moteur : `engine-worker.ts`, `engine-driver.mjs` (délai par cas, le processus est tué en cas de dépassement), `suite-size.mjs`, `suite-patho.mjs`, `suite-longword.mjs`, `suite-unicode.mjs`, `suite-fix.mjs`, `probe1-3.ts`.
- API : `api-malformed.mjs`, `api-load.mjs` (les vagues lourdes ont été retirées pour la 2ᵉ passe), `api-block.mjs`, `api-words.mjs`.
- Firefox : `ff.mjs` (pilote BiDi), `ff-helpers.js`, `make-pages.mjs` → `pages/`, `ff-stress.mjs`, `ff-500.mjs`, `ff-500b.mjs`, `web-stress.mjs`, `web-probe.mjs`.
- Relancer : API `cd services/api && PORT=18010 HOST=127.0.0.1 ../../node_modules/.bin/tsx src/server.ts`, puis `node stress/<script>`. Les suites moteur se lancent avec `node stress/suite-*.mjs`.
