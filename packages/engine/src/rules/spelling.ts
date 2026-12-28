import type { LanguageDef } from '../languages.ts';
import type { Token } from '../text/tokenize.ts';
import type { SpellChecker } from '../spell/speller.ts';
import { analysesOf, lexiconKnows } from './morpho.ts';
import { t, type Rule, type RuleContext, type RuleHit } from './types.ts';

const DOUBLE_CAPITAL = {
  fr: 'Deux majuscules en début de mot : faute de frappe probable.',
  en: 'Two capital letters at the start of a word: probable typo.',
  es: 'Dos mayúsculas al principio de la palabra: probable error de tecleo.',
  de: 'Zwei Großbuchstaben am Wortanfang: wahrscheinlich ein Tippfehler.',
};
const MESSAGE = {
  fr: 'Faute de frappe possible trouvée.',
  en: 'Possible spelling mistake found.',
  es: 'Se ha encontrado un posible error ortográfico.',
  de: 'Möglicher Tippfehler gefunden.',
};
const SHORT = {
  fr: 'Faute de frappe',
  en: 'Spelling mistake',
  es: 'Error ortográfico',
  de: 'Rechtschreibfehler',
};

/** Premier mot de chaque phrase (après guillemets, tirets de dialogue…). */
export function sentenceInitialWords(ctx: RuleContext): Set<Token> {
  const result = new Set<Token>();
  for (const sentence of ctx.sentences) {
    for (let i = sentence.tokenStart; i < sentence.tokenEnd; i++) {
      const token = ctx.tokens[i]!;
      if (token.kind === 'word') {
        result.add(token);
        break;
      }
      if (token.kind === 'number' || token.kind === 'url' || token.kind === 'email' || token.kind === 'mention') break;
    }
  }
  return result;
}

/**
 * Deux majuscules en tête puis au moins deux minuscules (« BOnjour », « JUstement ») : Maj gardée
 * trop longtemps. Renvoie la forme corrigée (« Bonjour »). « TVs », « IDs », « iPhone » ou
 * « JavaScript » n'ont pas cette forme.
 */
export function doubleCapitalFix(text: string): string | null {
  if (!/^\p{Lu}\p{Lu}\p{Ll}{2,}$/u.test(text)) return null;
  const [first = '', ...rest] = [...text];
  return first + rest.join('').toLowerCase();
}

function shouldSkip(token: Token): boolean {
  if (token.elided) return true;
  const text = token.text;
  if ([...text].length < 2) return true;
  const upper = text.toUpperCase();
  // Sigles (« ONU », « NASA ») et mots à casse interne (« iPhone », « JavaScript »).
  if (text === upper && text.length <= 5) return true;
  if (text !== upper && /\p{Lu}/u.test(text.slice(1)) && !text.includes('-') && !doubleCapitalFix(text)) return true;
  return false;
}

const MAX_WORD_LENGTH = 45;

/**
 * Mots-outils anglais : jamais des fautes de français (« the », « of »), et leurs voisins font partie
 * d'un passage en anglais (titres, noms d'œuvres) qu'on ne corrige pas en français.
 */
const ENGLISH_FUNCTION_WORDS = new Set([
  'the', 'of', 'and', 'to', 'with', 'my', 'your', 'you', 'is', 'are', 'at', 'for', 'from', 'by', 'this', 'that', 'it', 'be', 'not',
  'we', 'our', 'his', 'her', 'in', 'into', 'its', 'was', 'were', 'have', 'has', 'will', 'can', 'do', 'don', 'what', 'who', 'when', 'all',
]);
/** Lettres qui n'existent pas en français (« Gdańsk », « Río ») : mot étranger, pas une faute. */
const NON_FRENCH_LETTER = /[^\p{Script=Latin}\p{M}\p{Cf}\p{Cc}'’-]|[áíóúñãõåøąćęłńśźżčďěňřšťůžőűığşāēīōūơư\u1E00-\u1EFF]/iu;

const stripMarks = (w: string): string => w.normalize('NFD').replace(/\p{M}/gu, '');

/**
 * Correction mécanique, sans risque de changer de mot : ajout ou changement d'accents
 * (« éléctronique » → « électronique », « Etats » → « États ») ou « oe » → « œ ». Les autres
 * corrections (lettre manquante, inversée…) peuvent remplacer un mot rare ou étranger correct par
 * un mot courant : elles demandent un clic. Mesuré par le banc (bench/) : sur 400 000 mots de texte
 * correct, les autres corrections « sûres » en abîmaient une centaine.
 */
function mechanicalFix(word: string, fix: string): boolean {
  if (stripMarks(word) === stripMarks(fix) && word.toLowerCase() !== fix.toLowerCase()) {
    // Mot courant : tout changement d'accent. Nom (majuscule) : accents ajoutés seulement, jamais
    // retirés (« Río » → « Rio »).
    if (!/^\p{Lu}/u.test(word)) return true;
    return [...fix.normalize('NFD')].filter((c) => /\p{M}/u.test(c)).length >= [...word.normalize('NFD')].filter((c) => /\p{M}/u.test(c)).length;
  }
  return word.replace(/oe/g, 'œ').replace(/Oe/g, 'Œ').replace(/OE/g, 'Œ') === fix;
}

/** Français : mot étranger probable (lettres étrangères, mot-outil anglais ou voisin d'un tel mot). */
function foreign(ctx: RuleContext, token: Token): boolean {
  if (NON_FRENCH_LETTER.test(token.text)) return true;
  const index = ctx.significant.indexOf(token);
  const near = [ctx.significant[index - 1], token, ctx.significant[index + 1]];
  return near.some((tok) => tok?.kind === 'word' && ENGLISH_FUNCTION_WORDS.has(tok.text.toLowerCase()));
}

// Sujet clitique : verbe conjugué attendu (« il regardd » → « regarde »).
const SUBJECT_FORMS = new Set(['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles']);
const AUXILIARY_FORMS = new Set(['a', 'ai', 'as', 'avons', 'avez', 'ont', 'avait', 'avais', 'avaient', 'eu', 'été', 'est', 'sont', 'était', 'étaient', 'fut', 'fût', 'furent', 'sera', 'seront', 'aura', 'auront', 'ayant', 'étant', 'très', 'trop', 'bien', 'mal', 'si', 'assez']);
const DETERMINER_FORMS = new Set(['le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'au', 'aux', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs']);
const INFINITIVE_TRIGGERS = new Set(['de', "d'", 'à', 'pour', 'sans', 'afin', 'peut', 'peux', 'doit', 'dois', 'veut', 'veux', 'faut', 'va', 'vais', 'vont', 'pouvoir', 'devoir']);
/**
 * Reclasse les deux ou trois premières suggestions proches selon le mot d'avant : participe après un
 * auxiliaire ou « très » (« très bien decore » → « décoré »), nom après un déterminant, infinitif
 * après une préposition. Ne touche qu'aux suggestions de coût voisin (écart ≤ 0,3).
 */
const FREQ_MARGIN = 0.3;
const FREQ_GAP = 2;
/**
 * Entre suggestions de coût presque égal (« manfe » → « mande » ou « mange »), la plus courante
 * d'après l'indice de fréquence du lexique Grammalecte passe devant, si l'écart est net.
 */
function rerankByFrequency(lexicon: NonNullable<RuleContext['lexicon']>, list: Array<{ value: string; cost: number }>): Array<{ value: string; cost: number }> {
  const freq = (w: string) => Math.max(-1, ...analysesOf(lexicon, w).map((a) => a.frequency ?? -1));
  const first = list[0]!;
  const f0 = freq(first.value);
  let best = first;
  let bestF = f0;
  for (const c of list.slice(1, 4)) {
    if (c.cost - first.cost > FREQ_MARGIN) break;
    const f = freq(c.value);
    if (f > bestF) {
      best = c;
      bestF = f;
    }
  }
  if (best === first || bestF - f0 < FREQ_GAP) return list;
  return [{ ...best, cost: first.cost }, ...list.filter((c) => c !== best)];
}

function rerankByContext(ctx: RuleContext, index: number, list: Array<{ value: string; cost: number }>): Array<{ value: string; cost: number }> {
  if (ctx.base !== 'fr' || !ctx.lexicon || list.length < 2) return list;
  list = rerankByFrequency(ctx.lexicon, list);
  const prev = ctx.significant[index - 1];
  if (!prev || prev.kind !== 'word') return list;
  const p = prev.text.toLowerCase().replace(/’/g, "'");
  let wanted: ((a: { pos?: string; mood?: string; tense?: string }) => boolean) | undefined;
  if (SUBJECT_FORMS.has(p)) wanted = (a) => (a.pos === 'verb' || a.pos === 'auxiliary') && ['indicative', 'subjunctive', 'conditional'].includes(a.mood ?? '');
  else if (AUXILIARY_FORMS.has(p)) wanted = (a) => (a.pos === 'verb' || a.pos === 'auxiliary') && a.mood === 'participle' && a.tense === 'past';
  else if (DETERMINER_FORMS.has(p)) {
    // « le », « la », « les », « leur » sont aussi pronoms : « il la regarde ».
    const before = ctx.significant[index - 2];
    const b = before?.kind === 'word' ? before.text.toLowerCase().replace(/’/g, "'") : '';
    const pronoun = ['la', 'le', 'les', "l'", 'leur'].includes(p) && ['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', "n'", 'qui', 'me', 'te', 'se'].includes(b);
    wanted = pronoun
      ? (a) => (a.pos === 'verb' || a.pos === 'auxiliary') && ['indicative', 'subjunctive', 'conditional'].includes(a.mood ?? '')
      : (a) => a.pos === 'noun' || a.pos === 'adjective';
  }
  else if (INFINITIVE_TRIGGERS.has(p)) wanted = (a) => (a.pos === 'verb' || a.pos === 'auxiliary') && a.mood === 'infinitive';
  if (!wanted) return list;
  const first = list[0]!;
  if (analysesOf(ctx.lexicon, first.value).some(wanted)) return list;
  const better = list.slice(1, 3).find((c) => c.cost - first.cost <= 0.3 && analysesOf(ctx.lexicon, c.value).some(wanted));
  if (!better) return list;
  return [{ ...better, cost: first.cost }, ...list.filter((c) => c !== better)];
}

const GLUED_FUNCTION_WORDS = ['des', 'de', 'les', 'le', 'la', 'du', 'en', 'et', 'aux', 'au', 'un', 'une', 'par', 'pour', 'sur', 'dans', 'qui', 'que', 'ces', 'ses', 'mes'];
/** « desagences » → « des agences » : mot-outil collé à un mot connu d'au moins 4 lettres. */
function glueSplit(word: string, speller: SpellChecker): string | undefined {
  if (!/^\p{Ll}+$/u.test(word)) return undefined;
  const found = GLUED_FUNCTION_WORDS.filter((f) => word.startsWith(f) && word.length - f.length >= 4 && speller.isCorrect(word.slice(f.length)));
  if (found.length !== 1) return undefined;
  return `${found[0]} ${word.slice(found[0]!.length)}`;
}

function occurrences(text: string, word: string): number {
  let count = 0;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) count++;
  return count;
}

/**
 * Français : « Tout corriger » seulement pour une correction mécanique (voir mechanicalFix), et
 * jamais quand le mot d'origine peut être voulu :
 * - mot à majuscule (« Etat » : accent sur la capitale souvent omis exprès ; « Bède », « Trèves » :
 *   noms propres) ;
 * - mot anglais qui devient français une fois accentué (« heavy metal », « hotel », « opera ») ;
 * - accent changé sur la dernière lettre (« dérivé bromé » → « brome » change de mot).
 */
function frenchConfident(word: string, fix: string, foreignSpeller: SpellChecker | null | undefined): boolean {
  if (!mechanicalFix(word, fix)) return false;
  if (/^\p{Lu}/u.test(word)) return false;
  // Sans dictionaire anglais, on ne peut pas exclure « metal », « hotel » : prudence.
  if (!foreignSpeller || foreignSpeller.isCorrect(word)) return false;
  if (word.slice(-1) !== fix.slice(-1)) return false;
  return true;
}

/** « Etat » → « État » : seul l'accent de la capitale initiale manque. */
function capitalAccentOnly(word: string, fix: string): boolean {
  // Mot tout en capitales (« MEDICAMENT », « PROPRIETES ») : accents des capitales souvent omis.
  if (word.length >= 2 && word === word.toUpperCase() && word !== word.toLowerCase() && fix === fix.toUpperCase()) return word !== fix && stripMarks(word) === stripMarks(fix);
  return /^\p{Lu}/u.test(word) && word.slice(1) === fix.slice(1) && stripMarks(word[0]!) === stripMarks(fix[0]!) && word[0] !== fix[0];
}

/** « coeur », « oeuvre » : ligature écrite « oe » (claviers sans « œ »), toléré hors niveau exigeant. */
function ligatureOnly(word: string, fix: string): boolean {
  return /oe/iu.test(word) && word.replace(/oe/gu, 'œ').replace(/Oe/gu, 'Œ').replace(/OE/gu, 'Œ') === fix;
}

/**
 * Préfixes qui se soudent à un mot connu (« biométhane », « réingénierie »). Pas « co », « sur »,
 * « sous », « non » : « comandement » = co + mandement cacherait une vraie faute.
 */
const PREFIXES = [
  'anti', 'auto', 'bio', 'contre', 'cyber', 'éco', 'électro', 'extra', 'géo', 'hydro', 'hyper', 'inter', 'intra', 'macro', 'méga', 'micro',
  'mini', 'multi', 'nano', 'néo', 'photo', 'post', 'pré', 'pseudo', 'psycho', 'radio', 'ré', 'semi', 'socio', 'super', 'télé',
  'thermo', 'trans', 'ultra', 'énergo', 'cardio', 'neuro', 'agro', 'euro', 'franco', 'infra', 'supra',
];
/** Premiers éléments de composés savants, seulement devant un trait d'union (« médico-éducatif »). */
const HYPHEN_PREFIXES = new Set(['médico', 'masso', 'pluri', 'para', 'péri', 'poly', 'mono', 'bi', 'tri', 'quadri', 'sino', 'gréco', 'judéo', 'afro', 'indo', 'italo', 'hispano', 'anglo', 'germano', 'russo', 'austro', 'américano', 'socio', 'politico', 'juridico', 'technico', 'économico', 'physico', 'chimico', 'oto', 'gastro', 'broncho', 'uro', 'ortho', 'immuno', 'onco', 'pédo', 'gynéco', 'psycho', 'sexo', 'éthno', 'ethno', 'ethnico', 'judiciaro', 'médio', 'mi', 'demi', 'néo', 'proto', 'pan', 'post', 'pré', 'co', 'viti']);
/** Mots courants absents du dictionnaire (« dvd » devenait « dcd »). */
const ACCEPTED_WORDS = new Set(['cyber', 'covid', 'dvd', 'vhs']);
/** Terminaisons latines d'une épithète d'espèce (« Vespa velutina », « Lactobacillus casei »). */
// Pas de -is, -us, -a seuls : « Paris parmis » resterait muet.
const LATIN_EPITHET = /(?:ae|ii|ei|ea|ensis|ax|ix|ata|atus|atum|ana|anus|oides|ella|ica|icus|icum|alis|ina|inus|orum|arum|ium|ula|ulus)$/u;
const NAME_PARTICLES = new Set(['di', 'del', 'della', 'degli', 'dei', 'von', 'van', 'der', 'den', 'da', 'dos', 'das', 'do', 'al', 'el', 'bin', 'ibn', 'ben', 'zu', 'ten', 'ter', 'y', 'af', 'av']);

/**
 * Formes correctes absentes du dictionnaire : graphie ancienne « grand’mère », mot composé dont
 * chaque élément est connu (« éco-organismes », « intra-GHS »), préfixe soudé à un mot connu
 * (« biométhane »), particule de nom étranger (« Leonardo di Caprio », « Ludwig von Mises »).
 */
function frenchAccepted(ctx: RuleContext, token: Token, word: string, speller: SpellChecker): boolean {
  const lowerWord = word.toLowerCase();
  const known = (w: string) => w.length > 0 && (speller.isCorrect(w) || speller.isCorrect(w.toLowerCase()) || /^\p{Lu}{2,}$/u.test(w) || /^\p{N}+$/u.test(w));
  if (ACCEPTED_WORDS.has(lowerWord)) return true;
  const elided = /^grand['’](\p{L}+)$/u.exec(word);
  if (elided && known(elided[1]!)) return true;
  if (word.includes('-')) {
    const parts = word.split('-');
    if (parts.every((p, i) => known(p) || (i < parts.length - 1 && (PREFIXES.includes(p.toLowerCase()) || HYPHEN_PREFIXES.has(p.toLowerCase()))))) return true;
  }
  for (const prefix of PREFIXES) {
    const rest = lowerWord.slice(prefix.length);
    if (lowerWord.startsWith(prefix) && rest.length >= 5 && speller.isCorrect(rest)) return true;
  }
  // Nom scientifique : genre à majuscule hors du lexique, épithète latine (« Vespa velutina »).
  if (/^\p{Ll}+$/u.test(word) && LATIN_EPITHET.test(word)) {
    const index = ctx.significant.indexOf(token);
    const previous = ctx.significant[index - 1];
    const before = ctx.significant[index - 2];
    // Genre inconnu, ou genre à majuscule en milieu de phrase (« le frelon Vespa velutina »).
    if (previous?.kind === 'word' && /^\p{Lu}\p{Ll}+$/u.test(previous.text) && (!speller.isCorrect(previous.text.toLowerCase()) || (before?.kind === 'word' && /^\p{Ll}/u.test(before.text)))) return true;
  }
  if (NAME_PARTICLES.has(word)) {
    const index = ctx.significant.indexOf(token);
    const next = ctx.significant[index + 1];
    if (next?.kind === 'word' && /^\p{Lu}/u.test(next.text)) return true;
  }
  return false;
}

export function createSpellingRule(language: LanguageDef): Rule {
  return {
    id: language.spellingRuleId,
    description: { fr: 'Faute de frappe possible (orthographe)', en: 'Possible spelling mistake', es: 'Posible error ortográfico', de: 'Möglicher Rechtschreibfehler' },
    category: 'TYPOS',
    issueType: 'misspelling',
    languages: [language.base],
    check(ctx: RuleContext): RuleHit[] {
      const speller = ctx.speller;
      if (!speller) return [];
      const hits: RuleHit[] = [];
      const initials = sentenceInitialWords(ctx);
      for (const token of ctx.tokens) {
        if (token.kind !== 'word' || shouldSkip(token)) continue;
        // Au-delà de 45 caractères ce n'est pas un mot (empreinte, code, chaîne sans espaces) :
        // le vérifier coûterait cher pour rien.
        if (token.text.length > MAX_WORD_LENGTH) continue;
        const fixedCase = doubleCapitalFix(token.text);
        // « BOnjour » : seule la casse est fausse, une seule suggestion, sûre.
        if (fixedCase && speller.isCorrect(fixedCase)) {
          hits.push({
            offset: token.start,
            length: token.end - token.start,
            message: t(DOUBLE_CAPITAL, ctx.base),
            shortMessage: t(SHORT, ctx.base),
            replacements: [fixedCase],
            confident: true,
          });
          continue;
        }
        // « BOnjoirz » : on vérifie et on corrige la forme « Bonjoirz ».
        const word = fixedCase ?? token.text;
        if (speller.isCorrect(word)) continue;
        // Graphies rectifiées de 1990 (« connaitre », « entrainé ») : correctes, absentes du dictionnaire
        // « classique ». Les autres formes rares du lexique (« travails ») restent signalées : elles sont
        // plus souvent des fautes que des emplois voulus.
        if (ctx.lexicon?.isReformedSpelling(word) && lexiconKnows(ctx.lexicon, word)) continue;
        if (ctx.base === 'fr' && foreign(ctx, token)) continue;
        if (ctx.base === 'fr' && frenchAccepted(ctx, token, word, speller)) continue;
        // Nom de domaine ou de fichier (« impots.gouv.fr », « rapport.pdf ») : pas un mot.
        if (/^\.\p{L}/u.test(ctx.text.slice(token.end, token.end + 2)) || /\p{L}\.$/u.test(ctx.text.slice(Math.max(0, token.start - 2), token.start))) continue;
        const curly = ctx.apostrophe === '’' || token.text.includes('’');
        // Un mot vu ailleurs dans le document en milieu de phrase avec sa majuscule est un nom propre,
        // même en tête de phrase (« Swann sortit. … chez Swann »).
        const index = ctx.significant.indexOf(token);
        const nextTok = ctx.significant[index + 1];
        const nextWord = nextTok?.kind === 'word' ? nextTok.text : '';
        // Mot à majuscule en tête de phrase suivi d'un nom (« Traian Popovici », « Adriaan de Groot ») ou d'un
        // verbe (« Escles est une commune », « Denard intervient ») : nom propre bien plus souvent que faute.
        const initialName =
          ctx.base === 'fr' &&
          initials.has(token) &&
          /^\p{Lu}\p{Ll}/u.test(token.text) &&
          [...word].length >= 5 &&
          (/^\p{Lu}\p{Ll}/u.test(nextWord) ||
            (['de', 'van', 'von', 'da', 'del', 'di', 'du', 'et'].includes(nextWord.toLowerCase()) && ctx.significant[index + 2]?.kind === 'word' && /^\p{Lu}/u.test(ctx.significant[index + 2]!.text)) ||
            ['est', 'était', 'fut', 'a', 'avait', 'fait', 'se', "s'", 's’', 'intervient', 'devient', 'reste', 'compte'].includes(nextWord.toLowerCase()) ||
            (ctx.lexicon !== null && ctx.lexicon !== undefined && analysesOf(ctx.lexicon, nextWord).some((a) => (a.pos === 'verb' || a.pos === 'auxiliary') && a.mood === 'indicative' && a.person === 3) && !analysesOf(ctx.lexicon, nextWord).some((a) => a.pos === 'noun' || a.pos === 'adjective' || a.pos === 'determiner')));
        const capitalizedMidSentence =
          (token.text.charAt(0) !== token.text.charAt(0).toLowerCase() && (!initials.has(token) || Boolean(ctx.names?.has(token.text)))) || initialName;
        // Nom latin binominal (« Phalacrocorax carbo », « Troides helena ») : épithète après un genre inconnu.
        if (ctx.base === 'fr' && /^\p{Ll}/u.test(word)) {
          const prevTok = ctx.significant[index - 1];
          const prev2 = ctx.significant[index - 2];
          const genus = (tok: typeof prevTok) => tok?.kind === 'word' && /^\p{Lu}\p{Ll}+$/u.test(tok.text) && !speller.isCorrect(tok.text.toLowerCase()) && !speller.isCorrect(tok.text);
          if (genus(prevTok) || (prevTok?.kind === 'word' && prevTok.text === word && genus(prev2)) || (prevTok?.kind === 'word' && !speller.isCorrect(prevTok.text) && /^\p{Ll}/u.test(prevTok.text) && genus(prev2))) continue;
        }
        const inName = [ctx.significant[index - 1], ctx.significant[index + 1]].some((n) => n?.kind === 'word' && /^\p{Lu}/u.test(n.text) && !n.elided);
        const detailed = rerankByContext(
          ctx,
          ctx.significant.indexOf(token),
          speller.suggestDetailed ? speller.suggestDetailed(word, 5, ctx.suggestionBudget) : speller.suggest(word, 5).map((value) => ({ value, cost: 1 })),
        );
        // Nom propre inconnu en milieu de phrase : on ne signale que s'il ressemble fortement à un mot connu.
        // (Deux majuscules en tête restent signalées : un nom propre ne s'écrit pas ainsi.)
        // La suggestion doit elle-même être un nom propre (« Pariss » → « Paris ») : « Caf » → « Cab »,
        // « Ortiz » → « Ortie » remplaceraient un nom inconnu par un nom commun.
        // Exception : accent oublié sur une majuscule (« l'Etat » → « l'État »), correction mécanique.
        const accentOnly = ctx.base === 'fr' && Boolean(detailed[0] && mechanicalFix(word, detailed[0].value));
        // Mot long très proche d'un mot connu (« Minsitère » → « Ministère ») : faute probable, pas un nom.
        const closeLong = Boolean(detailed[0] && [...word].length >= 7 && detailed[0].cost <= 0.5);
        // Nom vu au moins deux fois en milieu de phrase dans le document (« la petite Simonet », « la
        // famille Simonet ») : nom propre voulu, même s'il ressemble à un mot connu.
        if (capitalizedMidSentence && !fixedCase && !accentOnly && ctx.recurringNames?.has(token.text)) continue;
        // Mot anglais à majuscule (« Trinity College », « Leonard Bernstein ») : nom propre étranger,
        // même si un accent le rendrait français.
        if (ctx.base === 'fr' && /^\p{Lu}\p{Ll}/u.test(word) && ctx.foreignSpeller?.isCorrect(word) && !lexiconKnows(ctx.lexicon, word)) continue;
        // Mot inconnu répété (« drinn !… drinn !… drinn ! », « technologies cyber ») : emploi voulu.
        if (!accentOnly && /^\p{Ll}/u.test(word) && [...word].length >= 4 && occurrences(ctx.text, word) >= 3) continue;
        // Mot anglais dans une expression anglaise (« heavy metal ») : même l'accent n'est pas sûr.
        if (
          ctx.base === 'fr' &&
          accentOnly &&
          ctx.foreignSpeller?.isCorrect(word) &&
          [ctx.significant[index - 1], ctx.significant[index + 1]].some((n) => n?.kind === 'word' && [...n.text].length >= 3 && ctx.foreignSpeller!.isCorrect(n.text) && !speller.isCorrect(n.text))
        )
          continue;
        if (
          capitalizedMidSentence &&
          !fixedCase &&
          !accentOnly &&
          !closeLong &&
          (inName || !(detailed[0] && detailed[0].cost <= 0.75 && !speller.isCorrect(detailed[0].value.toLowerCase())))
        )
          continue;
        // Mot anglais (« draft », « playoffs », « Navy ») : pas une faute de français, sauf accent
        // oublié (« different » → « différent »), qui reste signalé sans « Tout corriger ».
        // Le lexique français connaît la forme (« travails », pluriel rare) : faute française, pas anglais.
        if (ctx.base === 'fr' && !accentOnly && ctx.foreignSpeller?.isCorrect(word) && !lexiconKnows(ctx.lexicon, word)) continue;
        // Entre deux mots inconnus du français (« Exkursionsflora für Österreich », « Trenta poesie
        // familiari ») : passage étranger, jamais de correction automatique.
        const neighbours = [ctx.significant[index - 1], ctx.significant[index + 1]].filter((n) => n?.kind === 'word' && !n.elided && [...n.text].length >= 3);
        const foreignContext = ctx.base === 'fr' && neighbours.some((n) => !speller.isCorrect(n!.text));
        // Mot soudé à un mot-outil (« desagences » = « des agences », « deprise » = « de prise ») :
        // la coupure passe devant et rien n'est corrigé automatiquement.
        const splitFix = ctx.base === 'fr' ? glueSplit(word, speller) : undefined;
        if (splitFix && !detailed.some((d) => d.value === splitFix)) detailed.unshift({ value: splitFix, cost: detailed[0]?.cost ?? 1 });
        else if (splitFix) {
          const at = detailed.findIndex((d) => d.value === splitFix);
          detailed.unshift(...detailed.splice(at, 1));
        }
        // Dans une suite de noms propres (« Juan Jesus Posadas »), même un accent n'est pas sûr.
        hits.push({
          offset: token.start,
          length: token.end - token.start,
          message: t(MESSAGE, ctx.base),
          shortMessage: t(SHORT, ctx.base),
          // Apostrophe du texte (« aujourdhui » → « aujourd’hui » dans un texte en apostrophes courbes).
          replacements: detailed.map((d) => (curly ? d.value.replace(/'/g, '’') : d.value)),
          // Net gagnant : première suggestion proche ET nettement devant la deuxième.
          // Jamais pour un nom propre inconnu en milieu de phrase (« Elvis » → « Levis ») : un clic est demandé.
          confident: Boolean(
            !foreignContext &&
              !splitFix &&
              (!capitalizedMidSentence || (accentOnly && !inName)) &&
              detailed[0] &&
              detailed[0].cost <= 0.6 &&
              (detailed[1]?.cost ?? Infinity) - detailed[0].cost >= 0.25 &&
              (ctx.base !== 'fr' || frenchConfident(word, detailed[0].value, ctx.foreignSpeller)),
          ),
          // Sous-règles jugées à part par le banc (rules/quality.ts) : accent sur une majuscule, et mot
          // inconnu sans suggestion proche (mot rare, technique ou étranger bien plus souvent qu'une faute).
          ...(ctx.base === 'fr' && detailed[0] && capitalAccentOnly(word, detailed[0].value)
            ? { subId: 'ACCENT_MAJUSCULE' }
            : ctx.base === 'fr' && detailed[0] && ligatureOnly(word, detailed[0].value)
              ? { subId: 'LIGATURE_OE' }
              : // Mot à majuscule en milieu de phrase, inconnu : nom propre bien plus souvent que faute.
                ctx.base === 'fr' && capitalizedMidSentence && !fixedCase && !accentOnly
                ? { subId: 'NOM_PROPRE' }
            : ctx.base === 'fr' && !accentOnly && (detailed[0]?.cost ?? Infinity) > 1
              ? { subId: 'INCONNU' }
              : {}),
        });
      }
      return hits;
    },
  };
}
