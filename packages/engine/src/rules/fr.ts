import { STOPWORD_SETS } from '../data/stopwords.ts';
import { FRENCH_GRAMMAR_RULES } from './fr-grammar.ts';
import type { Token } from '../text/tokenize.ts';
import { sentenceInitialWords } from './spelling.ts';
import { H_ASPIRE, startsWithVowelSound } from './fr-phonetics.ts';
import { EXTRA_CONFUSIONS, FRENCH_EXTRA_RULES } from './fr-extra.ts';
import { homophoneRule } from './fr-homophones.ts';
import { frenchConfusionsRule } from './fr-confusions.ts';
import { lexicalAgreementRule } from './fr-lexical.ts';
import { analysesOf } from './morpho.ts';
import { regexRule, wordPatternRule, words, type RegexPattern, type WordPattern } from './patterns.ts';
import { adjacentWithSpace, lower, preserveCase, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

const NNBSP = ' '; // espace fine insécable (avant ; ! ?)
const NBSP = ' '; // espace insécable (avant : et dans les guillemets)

/* ------------------------------------------------------------------------------------------ */
/* Espaces insécables avant la ponctuation haute                                               */
/* ------------------------------------------------------------------------------------------ */
export const frenchWhitespaceRule: Rule = {
  id: 'FRENCH_WHITESPACE',
  description: { fr: 'Espace insécable avant « ; : ! ? » et dans les guillemets', en: 'French: non-breaking space before high punctuation' },
  category: 'TYPOGRAPHY',
  issueType: 'whitespace',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.kind !== 'punct') continue;
      const value = token.text;
      const previous = tokens[i - 1];
      const next = tokens[i + 1];
      const high = /^[;!?]+$|^(?:\?!|!\?)$/.test(value) || value === ':' || value === '»';
      if (high && previous) {
        const space = value === ':' || value === '»' ? NBSP : NNBSP;
        const label = value.charAt(0);
        // Émoticônes et adresses (« :) », « ;-) », « :D », « http: »).
        const smiley = (value === ':' || value === ';') && next && next.start === token.end && /^[)(DPpOo3\-/\\|*]/.test(next.text);
        const afterOpening = previous.kind === 'punct' && /^[(\[«"“]$/.test(previous.text);
        if (smiley || afterOpening) continue;
        if (previous.kind === 'word' || previous.kind === 'number' || previous.kind === 'emoji' || (previous.kind === 'punct' && /^[)\]»”"'’.…]$/.test(previous.text) && value !== '»')) {
          if (previous.kind === 'punct' && /^[!?;:]+$/.test(previous.text)) continue;
          const glued = value !== '»' && next?.kind === 'word' && next.start === token.end;
          hits.push({
            offset: token.start,
            length: value.length,
            message: t({ fr: 'En français, une espace insécable est nécessaire avant « {p} ».', en: 'French typography requires a non-breaking space before “{p}”.' }, ctx.base, { p: label }),
            shortMessage: t({ fr: 'Espace insécable', en: 'Non-breaking space' }, ctx.base),
            replacements: [space + value + (glued ? ' ' : '')],
            subId: 'MISSING',
            safe: true,
            // « Yahoo! News », « Go! » : nom de marque possible, un clic.
            ...(value === '!' && previous.kind === 'word' && /^\p{Lu}/u.test(previous.text) && next && next.kind !== 'newline' ? { confident: false } : {}),
          });
          continue;
        }
        if (ctx.level === 'picky' && previous.kind === 'space' && /^ +$/.test(previous.text) && tokens[i - 2] && tokens[i - 2]!.kind !== 'newline') {
          hits.push({
            offset: previous.start,
            length: previous.end - previous.start,
            message: t(
              { fr: 'Utilisez une espace insécable avant « {p} » pour éviter qu’il se retrouve seul en début de ligne.', en: 'Use a non-breaking space before “{p}”.' },
              ctx.base,
              { p: label },
            ),
            shortMessage: t({ fr: 'Espace insécable', en: 'Non-breaking space' }, ctx.base),
            replacements: [space],
            subId: 'BREAKING_SPACE',
            safe: true,
          });
        }
        continue;
      }
      if (value === '«' && next && (next.kind === 'word' || next.kind === 'number')) {
        hits.push({
          offset: token.start,
          length: 1,
          message: t({ fr: 'Une espace insécable est nécessaire après le guillemet ouvrant « « ».', en: 'A non-breaking space is required after “«”.' }, ctx.base),
          shortMessage: t({ fr: 'Espace insécable', en: 'Non-breaking space' }, ctx.base),
          replacements: [`«${NBSP}`],
          subId: 'MISSING_AFTER_QUOTE',
          safe: true,
        });
      }
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Élision (« le arbre » → « l'arbre »)                                                        */
/* ------------------------------------------------------------------------------------------ */
const ELIDABLE: Record<string, string> = {
  le: 'l',
  la: 'l',
  de: 'd',
  je: 'j',
  me: 'm',
  te: 't',
  se: 's',
  ne: 'n',
  que: 'qu',
  jusque: 'jusqu',
  lorsque: 'lorsqu',
  puisque: 'puisqu',
  quoique: 'quoiqu',
  ce: 'c',
  si: 's',
};

/** Conjonctions qui ne s'élident que devant il(s), elle(s), on, en, un(e), ainsi (« puisque après »). */
const LIMITED_ELISION = new Set(['lorsque', 'puisque', 'quoique']);
const LIMITED_ELISION_NEXT = new Set(['il', 'ils', 'elle', 'elles', 'on', 'en', 'un', 'une', 'ainsi']);
const ROMAN_ORDINAL = /^[IVXLCDM]+(?:e|er|re|ème|eme)?$/;
const QUANTITY_AFTER_UN = new Set(['à', 'ou', 'et']);

/**
 * Cas où l'élision ne s'impose pas ou ne se prononce pas : « le IIe siècle », « puisque après »,
 * « de un à trois » (mais « plus d’un million »), « que où », mot étranger (« la United States… », « de heavy metal ») ou
 * pronom suivi d'un mot qui ne peut pas être son verbe (« Take on me avec », « Dis le encore »).
 */
function elisionExpected(ctx: RuleContext, key: string, a: Token, b: Token, initial: Set<Token>): boolean {
  const next = lower(b);
  if (ROMAN_ORDINAL.test(b.text)) return false;
  // « Bite Me est », « La eBox », « de Ac. » : titre étranger, marque, abréviation.
  if (/^\p{Lu}/u.test(a.text) && !initial.has(a)) return false;
  if (/\p{Ll}\p{Lu}/u.test(b.text) || (/^\p{Lu}/u.test(b.text) && [...b.text].length <= 2)) return false;
  if (LIMITED_ELISION.has(key) && !LIMITED_ELISION_NEXT.has(next)) return false;
  if (key === 'que' && next === 'où') return false;
  // « parce que et parce qu'est-ce… », « que ou » : coordination, pas d'élision.
  if ((key === 'que' || key === 'parce que') && (next === 'et' || next === 'ou')) return false;
  if (key === 'de' && next === 'un') {
    const after = ctx.significant[ctx.significant.indexOf(b) + 1];
    if (after && (after.kind === 'number' || QUANTITY_AFTER_UN.has(lower(after)))) return false;
  }
  if (!ctx.lexicon) return true;
  // Forme à trait d'union (« est-ce », « éperonnait-elle ») : le premier élément porte l'analyse.
  let analyses = analysesOf(ctx.lexicon, b.text);
  if (analyses.length === 0 && b.text.includes('-')) analyses = analysesOf(ctx.lexicon, b.text.split('-')[0]!);
  // Mot inconnu du lexique français (« de ovocné knedliky », « de Urolak ») : mot ou nom étranger.
  if (analyses.length === 0) return false;
  // Nom commun à majuscule en milieu de phrase (« réimpressions de Album ») : titre, on ne sait pas.
  if (/^\p{Lu}/u.test(b.text) && !initial.has(b) && !analyses.some((x) => x.pos === 'proper-noun')) return false;
  if (key === 'me' || key === 'te' || key === 'se') {
    return next === 'y' || next === 'en' || analyses.some((a) => a.pos === 'verb' || a.pos === 'auxiliary');
  }
  if (key === 'le' || key === 'la') {
    return analyses.some((a) => ['noun', 'proper-noun', 'adjective', 'verb', 'auxiliary', 'numeral'].includes(a.pos));
  }
  return true;
}

export const elisionRule: Rule = {
  id: 'FRENCH_ELISION',
  description: { fr: 'Élision devant une voyelle ou un h muet', en: 'French elision before a vowel' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    const initial = sentenceInitialWords(ctx);
    for (let i = 0; i + 1 < tokens.length; i++) {
      const a = tokens[i]!;
      const b = tokens[i + 1]!;
      if (a.kind !== 'word' || b.kind !== 'word' || a.elided) continue;
      const key = lower(a);
      const elided = ELIDABLE[key];
      if (!elided || !adjacentWithSpace(ctx, a, b)) continue;
      const next = lower(b);
      if (!startsWithVowelSound(next)) continue;
      // Sigle ou lettre isolée (« le Y-1 », « de HIP 12961 ») et nom propre en H (« de Hollande »,
      // « La Haye », « de Hardy ») : h aspiré ou usage variable, on ne sait pas trancher.
      // « y » et « a » (« n'y », « m'a ») restent élidables, sauf après l'article (« le a », lettre).
      const single = [...b.text].length === 1;
      if (single && (key === 'le' || key === 'la' || !['y', 'a'].includes(b.text))) continue;
      if (!single && b.text === b.text.toUpperCase() && b.text !== b.text.toLowerCase()) continue;
      if (/^\p{Lu}/u.test(b.text) && /^h/i.test(b.text)) continue;
      if (key === 'si' && next !== 'il' && next !== 'ils') continue;
      if (key === 'ce' && !['est', 'était', 'étaient', 'eût', 'eut'].includes(next)) continue;
      if ((key === 'le' || key === 'la') && (next === 'un' || next === 'une')) continue;
      // « le ou les jurys », « la ou les pièces » : déterminants coordonnés, pas d'élision.
      if ((key === 'le' || key === 'la') && (next === 'ou' || next === 'et')) continue;
      // « la e-lettre », « le e-commerce » : lettre épelée.
      if (/^\p{L}-/u.test(b.text)) continue;
      // Mot suivant inconnu (« Je ense », faute pour « pense ») : l'élision serait fausse. La faute
      // d'orthographe est signalée ; une fois corrigée, l'élision le sera à son tour si elle s'impose.
      if (ctx.speller && !ctx.speller.isCorrect(b.text)) continue;
      // h aspiré reconnu par le lemme (« la haïssait » : haïr, « se hâler » : hâler).
      if (/^h/u.test(next) && ctx.lexicon && analysesOf(ctx.lexicon, next).some((x) => H_ASPIRE.has(x.lemma))) continue;
      if (!elisionExpected(ctx, key, a, b, initial)) continue;
      const replacement = preserveCase(a.text, elided) + ctx.apostrophe + b.text;
      hits.push({
        offset: a.start,
        length: b.end - a.start,
        message: t({ fr: '« {a} » s’élide devant une voyelle ou un h muet : écrivez « {r} ».', en: '“{a}” must be elided: “{r}”.' }, ctx.base, { a: a.text, r: replacement }),
        shortMessage: t({ fr: 'Élision', en: 'Elision' }, ctx.base),
        replacements: [replacement],
        safe: true,
      });
      i++;
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Accord en nombre déterminant pluriel + nom singulier (« les maison »)                       */
/* ------------------------------------------------------------------------------------------ */
const PLURAL_DETERMINERS = new Set([
  'les', 'des', 'ces', 'mes', 'tes', 'ses', 'nos', 'vos', 'leurs', 'aux', 'quelques', 'plusieurs', 'certains', 'certaines', 'différents', 'différentes', 'divers', 'diverses',
]);
const SUBJECTS = new Set(['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', "n'", 'me', "m'", 'te', "t'", 'se', "s'", 'qui', 'ça', 'cela', 'les']);
const NOT_NOUNS = new Set([
  'leur', 'lui', 'plus', 'moins', 'très', 'trop', 'bien', 'mal', 'tout', 'peu', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'cent', 'mille', 'autre', 'même',
  'uns', 'unes', 'non', 'sans', 'avant', 'après', 'pendant', 'dont', 'que', 'qui', 'quoi', 'prend', 'apprend', 'comprend', 'rend', 'vend', 'attend',
  'entend', 'perd', 'mord', 'fait', 'dit', 'met', 'bat', 'sait', 'connaît', 'connait', 'est', 'suis', 'était', 'sera', 'ont', 'avait', 'aura', 'veut', 'peut',
  // Participes présents (« certains ayant », « plusieurs étant »), mots invariables ou pluriels latins.
  'ayant', 'étant', 'super', 'bio', 'people', 'minima', 'maxima', 'optima', 'extrema', 'desiderata', 'errata', 'média', 'standard',
]);
/** Ordinaux coordonnés : « aux première et deuxième conférences », « les XVIe et XVIIe siècles ». */
const ORDINAL = /^(?:premier|première|second|seconde|dernier|dernière|\p{L}+ième)$/u;

function pluralCandidates(word: string): string[] {
  if (/al$/.test(word)) return [word.slice(0, -2) + 'aux', word + 's'];
  if (/ail$/.test(word)) return [word + 's', word.slice(0, -3) + 'aux'];
  if (/(?:eau|au|eu)$/.test(word)) return [word + 'x', word + 's'];
  return [word + 's'];
}

export const pluralAgreementRule: Rule = {
  id: 'ACCORD_NOMBRE',
  description: { fr: 'Accord en nombre après un déterminant pluriel', en: 'French: noun number agreement after plural determiner' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const speller = ctx.speller;
    if (!speller) return [];
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const det = tokens[i]!;
      const noun = tokens[i + 1]!;
      if (det.kind !== 'word' || noun.kind !== 'word') continue;
      const d = lower(det);
      if (!PLURAL_DETERMINERS.has(d) || !adjacentWithSpace(ctx, det, noun)) continue;
      const n = noun.text;
      if (n !== n.toLowerCase() || [...n].length < 3 || /[sxz]$/.test(n) || NOT_NOUNS.has(n) || STOPWORD_SETS.fr.has(n) || n.includes('-')) continue;
      const previous = tokens[i - 1];
      // « je les mange », « Marie les prend », « en les obligeant » : « les » pronom devant un verbe.
      // « Dans les année », « Pour les projet » : une préposition en majuscule n'est pas un sujet.
      if (d === 'les' && previous?.kind === 'word' && (SUBJECTS.has(lower(previous)) || lower(previous) === 'en' || (/^\p{Lu}/u.test(previous.text) && !analysesOf(ctx.lexicon, previous.text.toLowerCase()).some((a) => ['preposition', 'conjunction', 'adverb', 'determiner'].includes(a.pos ?? ''))))) continue;
      if (ORDINAL.test(n) && ['et', 'ou'].includes(lower(tokens[i + 2]))) continue;
      // « il ses trompé », « leurs dire » : ce n'est pas un déterminant, la règle des confusions s'en charge.
      if (d === 'ses' && previous?.kind === 'word' && ['il', 'elle', 'on', 'qui'].includes(lower(previous))) continue;
      if (d === 'leurs' && ['dire', 'devoir', 'pouvoir'].includes(n)) continue;
      // « un fait divers deviné », « des femmes si différentes pénètre » : adjectif postposé, pas déterminant.
      if (['divers', 'diverses', 'différents', 'différentes', 'certains', 'certaines', 'nombreux', 'nombreuses'].includes(d) && previous?.kind === 'word'
        && (['si', 'très', 'fort', 'bien', 'trop', 'assez', 'plus', 'moins', 'aussi'].includes(lower(previous)) || analysesOf(ctx.lexicon, previous.text).some((a) => a.pos === 'noun'))
        && !['de', 'des', 'les', 'ces', 'mes', 'ses', 'tes', 'nos', 'vos', 'leurs'].includes(lower(previous))) continue;
      // « les samedi 18 et dimanche 19 », « leurs père et mère », « plusieurs aller et retour » : usage admis.
      const following = tokens[i + 2];
      if (following?.kind === 'number' && ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].includes(n)) continue;
      if (following?.kind === 'word' && ['et', 'ou'].includes(lower(following)) && tokens[i + 3]?.kind === 'word' && !PLURAL_DETERMINERS.has(lower(tokens[i + 3])) && analysesOf(ctx.lexicon, tokens[i + 3]!.text).some((a) => (a.pos === 'noun' || a.pos === 'verb') && a.number !== 'p')) continue;
      // Forme seulement verbale (« pénètre ») : pas un nom.
      { const an = analysesOf(ctx.lexicon, n); if (an.length > 0 && !an.some((a) => a.pos === 'noun' || a.pos === 'adjective' || (a.mood === 'participle'))) continue; }
      // « divers droite », « divers gauche » : étiquette politique.
      if (d === 'divers' && ['droite', 'gauche', 'centre'].includes(n)) continue;
      // « certains ayant », « plusieurs venant », « les accompagnant » : pronom suivi d'un participe présent.
      // Pour « les », seulement si le lexique ne connaît pas ce mot comme nom (« les enfant » reste fautif).
      if (['certains', 'certaines', 'plusieurs'].includes(d) && n.endsWith('ant')) continue;
      if (d === 'les' && n.endsWith('ant')) {
        const analyses = analysesOf(ctx.lexicon, n);
        if (analyses.some((a) => a.mood === 'participle' && a.tense === 'present') && !analyses.some((a) => a.pos === 'noun')) continue;
      }
      // « les placer », « les vit », « les remettra » : « les » pronom devant un verbe que le lexique
      // connaît (hors participe passé) ; s'abstenir dès qu'une lecture verbale existe.
      // « Les aide sont plafonnées », « Les plaine s'étendent » : un verbe pluriel suit, « les » est déterminant.
      const pluralVerbNext = following?.kind === 'word' && (['sont', 'ont', 'étaient', 'avaient', 'seront', 'auront', 'doivent', 'peuvent', 'vont', 'font', "s'", 'se'].includes(lower(following)));
      if (d === 'les' && ctx.lexicon && !pluralVerbNext) {
        const analyses = analysesOf(ctx.lexicon, n);
        if (analyses.some((a) => (a.pos === 'verb' || a.pos === 'auxiliary') && !(a.mood === 'participle' && a.tense === 'past'))) continue;
      }
      // « les new Warriors » : mot accepté par l'orthographe mais inconnu du lexique, suivi d'une majuscule.
      if (ctx.lexicon && !analysesOf(ctx.lexicon, n).length && following?.kind === 'word' && /^\p{Lu}/u.test(following.text)) continue;
      // « les new Warriors » : mot étranger.
      if (ctx.foreignSpeller?.isCorrect(n) && !analysesOf(ctx.lexicon, n).length) continue;
      // « DES court de pharmacie » : sigle, pas un déterminant.
      if (det.text.length > 1 && det.text === det.text.toUpperCase()) continue;
      if (!speller.isCorrect(n)) continue;
      // Forme verbale probable (« trouve » → « trouvent ») : on s'abstient.
      if (d === 'les' && !pluralVerbNext && speller.isCorrect(n + 'nt')) continue;
      const candidates = pluralCandidates(n).filter((c) => speller.isCorrect(c));
      if (candidates.length === 0) continue;
      hits.push({
        offset: noun.start,
        length: noun.end - noun.start,
        message: t({ fr: 'Après « {d} », le nom « {n} » devrait être au pluriel.', en: 'After “{d}”, “{n}” should be plural.' }, ctx.base, { d: det.text, n }),
        shortMessage: t({ fr: 'Accord en nombre', en: 'Agreement' }, ctx.base),
        replacements: candidates,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Auxiliaire + infinitif en -er (« j'ai manger » → « j'ai mangé »)                             */
/* ------------------------------------------------------------------------------------------ */
const ETRE = new Set(
  'suis es est sommes êtes sont étais était étions étiez étaient serai seras sera serons serez seront serais serait serions seriez seraient fus fut furent soit soient sois'.split(' '),
);
const AVOIR = new Set('ai as a avons avez ont avais avait avions aviez avaient aurai auras aura aurons aurez auront aurais aurait aurions auriez auraient'.split(' '));
const ADVERBS = new Set(['pas', 'jamais', 'bien', 'déjà', 'tout', 'vraiment', 'encore', 'toujours', 'souvent', 'plus', 'trop', 'beaucoup', 'mal', 'enfin', 'aussi', 'rien', 'presque', 'peut-être']);
const ER_NON_VERBS = new Set([
  'hier', 'cher', 'fier', 'mer', 'fer', 'hiver', 'enfer', 'super', 'premier', 'dernier', 'entier', 'léger', 'amer', 'ver', 'régulier', 'particulier',
  'singulier', 'familier', 'grossier', 'altier', 'princier', 'policier', 'routier', 'financier', 'printanier', 'saisonnier', 'droitier', 'cancer',
  'laser', 'poster', 'leader', 'manager', 'reporter', 'starter', 'scooter', 'hamburger', 'sweater', 'boxer', 'cocker', 'carter', 'master', 'container',
  'dîner', 'souper', 'déjeuner', 'goûter', 'clocher', 'rocher', 'boucher', 'boulanger', 'berger', 'danger', 'verger', 'étranger', 'foyer', 'loyer',
  'métier', 'papier', 'quartier', 'chantier', 'escalier', 'sentier', 'panier', 'cahier', 'fichier', 'atelier', 'pommier', 'collier', 'tablier', 'voilier',
]);

export const auxiliaryParticipleRule: Rule = {
  id: 'FR_AUX_INFINITIF',
  description: { fr: 'Participe passé après un auxiliaire (et non infinitif)', en: 'French: past participle expected after auxiliary' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const speller = ctx.speller;
    if (!speller) return [];
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i < tokens.length; i++) {
      const aux = tokens[i]!;
      if (aux.kind !== 'word') continue;
      const a = lower(aux);
      const isEtre = ETRE.has(a);
      const isAvoir = AVOIR.has(a);
      if (!isEtre && !isAvoir) continue;
      const previous = tokens[i - 1];
      const p = lower(previous);
      // « n'a », « l'a », « lui a » : « a » est forcément le verbe avoir.
      if (a === 'a' && !['il', 'elle', 'on', 'qui', 'ça', 'cela', 'ceci', 'tout', "n'", "l'", "m'", "t'", 'lui', 'leur', 'nous', 'vous'].includes(p)) continue;
      if (a === 'as' && p !== 'tu') continue;
      if (a === 'ai' && p !== "j'" && p !== 'je') continue;
      if (a === 'est' && (p === "c'" || p === 'ce' || p === "l'" || p === 'qu\'')) continue;
      // « c'était flatter son mari que de… », « ce n'est pas payer cher » : infinitif sujet réel.
      if (isEtre && (p === "c'" || p === 'ce' || p === 'pas' || p === 'plus' || p === 'jamais')) continue;
      let j = i + 1;
      let skipped = 0;
      while (j < tokens.length && tokens[j]!.kind === 'word' && ADVERBS.has(lower(tokens[j])) && skipped < 2) {
        j++;
        skipped++;
      }
      const verb = tokens[j];
      if (!verb || verb.kind !== 'word' || verb.elided) continue;
      const prior = tokens[j - 1]!;
      if (!adjacentWithSpace(ctx, prior, verb)) continue;
      const v = verb.text;
      if (v !== v.toLowerCase() || !/er$/.test(v) || [...v].length < 4 || ER_NON_VERBS.has(v)) continue;
      const stem = v.slice(0, -2);
      const participle = stem + 'é';
      if (!speller.isCorrect(v) || !speller.isCorrect(participle)) continue;
      // « elle avait été chercher son fils » : « être » vaut « aller ».
      if (a === 'été' && AVOIR.has(p) && ['le', 'la', "l'", 'les', 'un', 'une', 'des', 'du', 'son', 'sa', 'ses', 'leur', 'leurs', 'mon', 'ma', 'mes'].includes(lower(tokens[j + 1]))) continue;
      // « était officier de police » : nom en -er.
      if (isEtre && analysesOf(ctx.lexicon, v).some((x) => x.pos === 'noun') && ['de', "d'", 'du', 'des'].includes(lower(tokens[j + 1]))) continue;
      if (/ier$/.test(v) && !speller.isCorrect(stem + 'ons')) continue;
      let replacements: string[];
      if (isAvoir) replacements = [participle];
      else if (['elle', 'elles'].includes(p)) replacements = [stem + 'ée', stem + 'ées', participle, stem + 'és'];
      else if (['ils', 'nous', 'vous', 'sommes', 'êtes', 'sont'].includes(p) || ['sommes', 'êtes', 'sont', 'étions', 'étiez', 'étaient', 'serons', 'serez', 'seront', 'furent', 'soient'].includes(a))
        replacements = [stem + 'és', stem + 'ées', participle, stem + 'ée'];
      else replacements = [participle, stem + 'ée', stem + 'és', stem + 'ées'];
      hits.push({
        offset: verb.start,
        length: verb.end - verb.start,
        message: t(
          { fr: 'Après l’auxiliaire « {aux} », on attend un participe passé (« {pp} ») et non un infinitif.', en: 'After the auxiliary “{aux}”, use a past participle (“{pp}”).' },
          ctx.base,
          { aux: aux.text, pp: replacements[0]! },
        ),
        shortMessage: t({ fr: 'Participe passé', en: 'Past participle' }, ctx.base),
        replacements,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Confusions fréquentes                                                                       */
/* ------------------------------------------------------------------------------------------ */
const PRONOUNS_AFTER = words('je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'le', 'la', 'les', "l'", 'ce', "c'", 'cette', 'un', 'une', 'mon', 'ma', 'mes');

/** Verbes qui suivent « où » dans une question (« où va », « où sont », « où est-il »…). */
const WHERE_VERBS = words(
  'va', 'vas', 'vont', 'allez', 'allons', 'allait', 'allaient', 'ira', 'iront',
  'est', 'sont', 'êtes', 'sommes', 'était', 'étaient', 'sera', 'seront',
  'habite', 'habites', 'habitez', 'habitent', 'vit', 'vis', 'vivez', 'vivent',
  'pars', 'part', 'partez', 'partent', 'mène', 'mènent', 'menez',
  'est-il', 'est-elle', 'est-on', 'sont-ils', 'sont-elles', 'es-tu', 'êtes-vous', 'sommes-nous',
  'va-t-il', 'va-t-elle', 'va-t-on', 'vas-tu', 'allez-vous', 'allons-nous', 'vont-ils', 'vont-elles',
  'habites-tu', 'habitez-vous', 'vit-il', 'vit-elle', 'vivez-vous', 'pars-tu', 'partez-vous',
  'étais-tu', 'était-il', 'était-elle', 'étiez-vous',
);

/** La phrase qui contient ce mot se termine par un point d'interrogation. */
function isQuestion(ctx: RuleContext, token: Token): boolean {
  const sentence = ctx.sentences.find((s) => token.start >= s.start && token.end <= s.end);
  if (!sentence) return false;
  return /\?[\s»"”’)]*$/u.test(ctx.text.slice(token.end, sentence.end)) || /^[\s»"”’)]*\?/u.test(ctx.text.slice(sentence.end));
}

/** Début d'un complément de préposition : déterminant, locution (« à cause », « à force »), nom propre. */
const AFTER_PREPOSITION = new Set([
  'la', 'le', 'les', "l'", 'leur', 'leurs', 'un', 'une', 'des', 'du', 'de', "d'", 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre',
  'nos', 'votre', 'vos', 'ce', 'cet', 'cette', 'ces', 'chaque', 'tout', 'toute', 'tous', 'toutes', 'certains', 'certaines', 'plusieurs', 'cause',
  'force', 'partir', 'travers', 'propos', 'peine', 'nouveau', 'moins', 'condition', 'mesure', 'savoir', 'priori', 'posteriori', 'jamais', 'présent',
  'cet', 'quel', 'quelle', 'quels', 'quelles', 'quoi', 'qui', 'moi', 'toi', 'lui', 'elle', 'eux', 'elles', 'nous', 'vous',
]);
const PREPOSITION_BEFORE = new Set(['par', 'pour', 'avec', 'sans', 'chez', 'contre', 'entre', 'vers', 'sur', 'sous', 'de', "d'", 'comme', 'que', "qu'", 'en', 'à', 'devant', 'derrière', 'après', 'avant', 'selon', 'envers', 'malgré', 'parmi']);
/**
 * « quand au bout de quelques jours la fleur fut fanée », « quand à la belle saison j'avais » : « quand »
 * conjonction, une proposition (sujet propre + verbe) suit le complément. « Quant aux salariés qui
 * exercent… », « quant aux décisions … sont prises » : groupe nominal (relative, verbe sans nouveau sujet).
 */
function clauseFollows(ctx: RuleContext, from: Token): boolean {
  const tokens = ctx.significant;
  const start = tokens.indexOf(from);
  const PREP = new Set(['de', 'du', 'des', "d'", 'à', 'au', 'aux', 'en', 'dans', 'sur', 'sous', 'par', 'pour', 'avec', 'chez', 'vers', 'entre']);
  let subjectNP = false;
  for (let k = start + 1; k < tokens.length && k <= start + 9; k++) {
    const tok = tokens[k]!;
    if (tok.kind === 'punct') return false;
    if (tok.kind !== 'word') continue;
    const w = lower(tok);
    if (['qui', 'que', "qu'", 'dont', 'où', 'lequel', 'laquelle', 'lesquels', 'lesquelles', 'auquel', 'auxquels', 'auxquelles'].includes(w)) return false;
    // « quant à elle », « quant à eux » : pronom tonique complément de « à ».
    if (k === start + 1 && ['moi', 'toi', 'lui', 'elle', 'nous', 'vous', 'eux', 'elles', 'cela', 'ça', 'ceci'].includes(w)) return false;
    if (['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles'].includes(w)) return k - start <= 5;
    if (['le', 'la', 'les', "l'", 'un', 'une', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'son', 'sa', 'ses', 'leur', 'leurs', 'notre', 'votre'].includes(w) && k > start + 2 && !PREP.has(lower(tokens[k - 1]))) {
      subjectNP = true;
      continue;
    }
    if (!subjectNP) continue;
    if (['est', 'sont', 'était', 'étaient', 'fut', 'furent', 'sera', 'seront', 'a', 'ont', 'avait', 'avaient', 'eut', 'aura'].includes(w)) return true;
    if (!ctx.lexicon) continue;
    const an = analysesOf(ctx.lexicon, tok.text);
    // Fréquence : « fut » (verbe, 8) l'emporte sur le nom rectifié « fut » ; « bout » (nom, 8) sur bouillir (5).
    const verbFreq = Math.max(-1, ...an.filter((a) => (a.pos === 'verb' || a.pos === 'auxiliary') && ['indicative', 'subjunctive', 'conditional'].includes(a.mood ?? '')).map((a) => a.frequency ?? 0));
    const otherFreq = Math.max(-1, ...an.filter((a) => ['noun', 'determiner', 'preposition', 'adjective'].includes(a.pos ?? '') && a.variant !== 'reform1990').map((a) => a.frequency ?? 0));
    if (verbFreq >= 0 && verbFreq >= otherFreq) return true;
  }
  return false;
}
const LOCUTION_AFTER_A = new Set(['cause', 'force', 'partir', 'travers', 'propos', 'peine', 'nouveau', 'moins', 'condition', 'mesure', 'savoir', 'priori', 'posteriori', 'leur']);
function prepositionComplement(ctx: RuleContext, after: Token): boolean {
  if (after.kind === 'number') return true;
  if (after.kind !== 'word') return false;
  if (AFTER_PREPOSITION.has(lower(after)) || /^\p{Lu}/u.test(after.text)) return true;
  return analysesOf(ctx.lexicon, after.text).some((a) => a.pos === 'determiner' || (a.pos === 'verb' && a.mood === 'infinitive'));
}

const CONFUSIONS: WordPattern[] = [
  {
    subId: 'A_ACCENT',
    words: [words('il', 'elle', 'on', 'qui', 'ça', 'cela'), words('à')],
    replace: [1, 1],
    replacements: ['a'],
    message: { fr: '« à » est une préposition ; ici, il faut le verbe avoir : « a ».', en: 'Use the verb “a”, not the preposition “à”.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    // « qui à leur tour », « qui à la fois », « cela à la légère », « offerts par elle à de jeunes
    // fiancés » : une préposition suivie de son complément est juste. Après « il », « elle », « on »
    // sujets, « à la » reste une faute probable (« il à la grippe »), sauf locution (« à cause »).
    when: (ctx, matched, before, after) => {
      if (before?.kind === 'word' && PREPOSITION_BEFORE.has(lower(before))) return false;
      if (after?.kind === 'word' && LOCUTION_AFTER_A.has(lower(after))) return false;
      // « laisser ça à papa » : « ça » complément d'un verbe ; « à deux reprises » : nombre.
      if (after?.kind === 'word' && ctx.lexicon && analysesOf(ctx.lexicon, after.text).some((a) => a.pos === 'numeral')) return false;
      if (['ça', 'cela'].includes(lower(matched[0])) && before?.kind === 'word' && ctx.lexicon && analysesOf(ctx.lexicon, before.text).some((a) => a.pos === 'verb')) return false;
      if (['qui', 'ça', 'cela'].includes(lower(matched[0]))) return !after || !prepositionComplement(ctx, after);
      return true;
    },
  },
  {
    subId: 'A_CAUSE',
    words: [words('a'), words('cause', 'partir', 'propos', 'travers', 'côté', 'peu'), words('de', 'du', 'des', "d'", 'près')],
    replace: [0, 0],
    replacements: ['à'],
    message: { fr: 'Dans cette locution, il faut la préposition « à ».', en: 'Use the preposition “à” here.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    // « a peu de rapports » : seulement « à peu près ».
    // « A partir de » (majuscule sans accent) : laissé à FR_HOMOPHONES/A_MAJUSCULE, en un clic.
    when: (_ctx, m, before) => m[0]!.text !== 'A' && (!before || !['il', 'elle', 'on', 'qui', 'y'].includes(lower(before))) && (lower(m[1]) !== 'peu' || lower(m[2]) === 'près'),
  },
  {
    subId: 'A_LOCUTION',
    words: [words('grâce', 'face', "jusqu'", 'quant', 'vis'), words('a')],
    replace: [1, 1],
    replacements: ['à'],
    message: { fr: 'Dans cette locution, il faut la préposition « à ».', en: 'Use the preposition “à” here.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    when: (_ctx, matched, before) => !(lower(matched[0]) === 'face' && lower(before) === 'la'),
  },
  {
    subId: 'AU_FUR_ET_A_MESURE',
    words: [words('fur'), words('et'), words('a'), words('mesure')],
    replace: [2, 2],
    replacements: ['à'],
    message: { fr: 'La locution s’écrit « au fur et à mesure ».', en: 'Write “au fur et à mesure”.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    safe: true,
  },
  {
    subId: 'SA_CA',
    // Pas « marche » : « accélérait sa marche » (le nom) est fréquent.
    words: [words('sa'), words('va', 'fait', 'suffit', 'dépend', 'commence', 'vaut', 'ira', 'irait', 'allait', 'sert', 'me', 'te', 'y', 'ne', 'veut', 'devient', 'leur', 'lui')],
    replace: [0, 0],
    replacements: ['ça'],
    message: { fr: '« sa » est un déterminant possessif ; ici, il s’agit du pronom « ça ».', en: 'Use the pronoun “ça”.' },
    short: { fr: 'Confusion sa/ça', en: 'sa/ça' },
  },
  {
    subId: 'ON_ONT',
    words: [words('ils', 'elles'), words('on')],
    replace: [1, 1],
    replacements: ['ont'],
    message: { fr: 'Après « ils » ou « elles », le verbe avoir s’écrit « ont ».', en: 'Use “ont” after “ils/elles”.' },
    short: { fr: 'Confusion on/ont', en: 'on/ont' },
    // « Derrière elles on voyait », « d'elles on n'eût » : « elles » complément, « on » sujet.
    when: (_ctx, _m, before) => !(before?.kind === 'word' && PREPOSITION_BEFORE.has(lower(before))),
  },
  {
    subId: 'QUANT_A',
    words: [words('quand'), words('à', 'au', 'aux')],
    replace: [0, 0],
    replacements: ['quant'],
    message: { fr: 'La locution s’écrit « quant à » (au sens de « en ce qui concerne »).', en: 'The phrase is “quant à”.' },
    short: { fr: 'Quant à', en: 'quant à' },
    // « quand au bout de quelques jours la fleur fut fanée » : « quand » conjonction, une proposition suit.
    when: (ctx, matched) => !clauseFollows(ctx, matched[1]!),
  },
  {
    subId: 'QUEL_QUE_SOIT',
    words: [words('quelque'), words('soit', 'soient')],
    replace: [0, 0],
    replacements: ['quel que', 'quelle que', 'quels que', 'quelles que'],
    message: { fr: 'Devant le verbe être, on écrit « quel que » en deux mots, accordé avec le sujet.', en: 'Write “quel que” in two words.' },
    short: { fr: 'Quel que soit', en: 'quel que' },
  },
  {
    subId: 'EN_TRAIN',
    words: [words('entrain'), words('de', "d'")],
    replace: [0, 0],
    replacements: ['en train'],
    message: { fr: 'La locution s’écrit « en train de » (« entrain » signifie « enthousiasme »).', en: 'Write “en train de”.' },
    short: { fr: 'En train de', en: 'en train de' },
  },
  {
    subId: 'COMME_MEME',
    words: [words('comme'), words('même')],
    replace: [0, 1],
    replacements: ['quand même'],
    message: { fr: '« Comme même » est une déformation de « quand même ».', en: 'Use “quand même”.' },
    short: { fr: 'Quand même', en: 'quand même' },
    // « et comme même chez les êtres supérieurs » : « comme, même… » existe aussi.
    confident: false,
  },
  {
    subId: 'OU_ACCENT',
    words: [words('moment', 'jour', 'instant', 'endroit', 'pays', 'cas', 'lieu', 'époque', 'année', 'temps', 'heure', 'soir', 'matin'), words('ou')],
    replace: [1, 1],
    replacements: ['où'],
    message: { fr: 'Pronom relatif de lieu ou de temps : écrivez « où » avec un accent.', en: 'Use the relative pronoun “où”.' },
    short: { fr: 'Confusion ou/où', en: 'ou/où' },
    when: (ctx, matched, _before, after) => {
      if (!(after?.kind === 'word' && PRONOUNS_AFTER.has(lower(after)))) return false;
      // « un jour ou l'autre », « le soir ou un autre jour », « une année ou un trimestre » : coordination.
      const tokens = ctx.significant;
      const k = tokens.indexOf(after);
      const next = tokens[k + 1];
      const next2 = tokens[k + 2];
      if ([next, next2].some((t) => t?.kind === 'word' && ['autre', 'autres'].includes(lower(t)))) return false;
      if (['un', 'une'].includes(lower(after)) && (!next2 || next2.kind === 'punct')) return false;
      void matched;
      return true;
    },
  },
  {
    // « Bonjour ou va le monde ? », « Ou sont mes clés ? » : dans une question, « ou » suivi d'un verbe
    // de lieu ou d'existence est l'adverbe interrogatif « où ». (« Tu viens ou tu restes ? » : pas de verbe.)
    subId: 'OU_INTERROGATIF',
    words: [words('ou'), WHERE_VERBS],
    replace: [0, 0],
    replacements: ['où'],
    message: { fr: 'Dans une question sur le lieu, « où » prend un accent (« Où va le monde ? »).', en: 'Use the interrogative “où”.' },
    short: { fr: 'Confusion ou/où', en: 'ou/où' },
    when: (ctx, matched) => isQuestion(ctx, matched[0]!),
  },
  {
    subId: 'D_OU',
    // L'élision est découpée avant les règles : « d' » + « ou ».
    words: [words("d'", "jusqu'"), words('ou')],
    replace: [1, 1],
    replacements: ['où'],
    message: { fr: 'Ici, « ou » est l’adverbe « où » : il prend un accent.', en: 'Use “où”.' },
    short: { fr: 'Confusion ou/où', en: 'ou/où' },
    safe: true,
  },
  {
    subId: 'CES_CEST',
    words: [words('ces', 'ses', "s'est"), words('un', 'une', 'pas', 'vrai', 'ça', 'moi', 'toi', 'lui', 'normal', 'possible', 'dommage', 'génial', 'parti')],
    replace: [0, 0],
    replacements: ["c'est"],
    message: { fr: 'Il s’agit probablement de « c’est » (cela est).', en: 'Probably “c’est”.' },
    short: { fr: 'Confusion ces/c’est', en: 'c’est' },
    // « On entendit ses pas », « ces pas » : le nom « pas ».
    when: (_ctx, matched) => !(lower(matched[0]) === "s'est" && lower(matched[1]) === 'parti') && !(lower(matched[1]) === 'pas' && lower(matched[0]) !== "s'est"),
  },
  {
    subId: 'PALLIER_A',
    words: [words('pallier', 'pallie', 'pallies', 'pallient', 'pallié', 'palliait', 'pallions', 'palliez'), words('à', 'au', 'aux')],
    replace: [0, 1],
    replacements: [],
    message: { fr: '« Pallier » est transitif direct : on pallie quelque chose (sans « à »).', en: '“Pallier” takes a direct object.' },
    short: { fr: 'Pallier', en: 'pallier' },
  },
  ...EXTRA_CONFUSIONS,
];

export const confusionRule: Rule = (() => {
  const base = wordPatternRule({
    id: 'FR_CONFUSION',
    description: { fr: 'Confusions fréquentes (a/à, sa/ça, on/ont…)', en: 'French: commonly confused words' },
    category: 'CONFUSED_WORDS',
    issueType: 'grammar',
    languages: ['fr'],
    patterns: CONFUSIONS,
  });
  return {
    ...base,
    check(ctx: RuleContext) {
      return base.check(ctx).map((hit) => {
        if (hit.subId === 'PALLIER_A') {
          const verb = ctx.text.slice(hit.offset, hit.offset + hit.length).split(/\s+/)[0] ?? '';
          return { ...hit, replacements: [verb] };
        }
        if (hit.subId === 'CES_CEST') {
          return { ...hit, replacements: hit.replacements.map((r) => r.replace("'", ctx.apostrophe)) };
        }
        return hit;
      });
    },
  };
})();

export const registerRule = wordPatternRule({
  id: 'FR_REGISTRE',
  description: { fr: 'Tournures familières ou critiquées', en: 'French: register' },
  category: 'STYLE',
  issueType: 'register',
  languages: ['fr'],
  patterns: [
    {
      subId: 'MALGRE_QUE',
      words: [words('malgré'), words('que', "qu'")],
      replace: [0, 1],
      replacements: ['bien que', 'quoique'],
      message: { fr: '« Malgré que » est critiqué dans la langue soignée ; préférez « bien que » ou « quoique ».', en: '“Malgré que” is informal.' },
      short: { fr: 'Registre', en: 'Register' },
    },
    {
      subId: 'AU_NIVEAU_DE',
      words: [words('au'), words('niveau'), words('de', 'du', 'des', "d'")],
      replace: [0, 2],
      replacements: ['en matière de', 'concernant', 'pour'],
      message: { fr: '« Au niveau de » au sens figuré est souvent jugé lourd ; une préposition plus précise allège la phrase.', en: 'Wordy phrase.' },
      short: { fr: 'Style', en: 'Style' },
    },
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Pléonasmes                                                                                  */
/* ------------------------------------------------------------------------------------------ */
const pleonasm = (subId: string, source: string, replacements: string[]): RegexPattern => ({
  subId,
  source,
  replacements,
  message: { fr: 'Pléonasme : « {m} » répète la même idée.', en: 'Redundant phrase: “{m}”.' },
  short: { fr: 'Pléonasme', en: 'Redundancy' },
});

const A = "['’]";

export const pleonasmRule = regexRule({
  id: 'FR_PLEONASME',
  description: { fr: 'Pléonasmes (« monter en haut », « prévoir à l’avance »…)', en: 'French: redundant phrases' },
  category: 'REDUNDANCY',
  issueType: 'style',
  languages: ['fr'],
  patterns: [
    pleonasm('MONTER_EN_HAUT', String.raw`(mont\p{L}*)\s+en\s+haut(?!\s+(?:de|du|des|d['’]))`, ['$1']),
    pleonasm('DESCENDRE_EN_BAS', String.raw`(descend\p{L}*)\s+en\s+bas(?!\s+(?:de|du|des|d['’]))`, ['$1']),
    pleonasm('SORTIR_DEHORS', String.raw`(sort(?:ir|ez|ons|ent|e|s|i|ie|is|it|ait|aient)?)\s+dehors`, ['$1']),
    pleonasm('ENTRER_DEDANS', String.raw`(entr(?:er|ez|ons|ent|e|es|é|ée|ait|aient))\s+dedans`, ['$1']),
    pleonasm('RECULER_EN_ARRIERE', String.raw`(recul\p{L}*)\s+en\s+arrière`, ['$1']),
    pleonasm('PREVOIR_AVANCE', String.raw`(prév\p{L}*)\s+(?:à\s+l${A}avance|d${A}avance|par\s+avance)`, ['$1']),
    pleonasm('ENSEMBLE', String.raw`(collabor\p{L}*|coopér\p{L}*|réun\p{L}*|rassembl\p{L}*|fusionn\p{L}*|associ\p{L}*|jumel\p{L}*)\s+ensemble`, ['$1']),
    pleonasm('ENTRAIDER', String.raw`(s${A}entraid\p{L}*)\s+mutuellement`, ['$1']),
    pleonasm('VOIRE_MEME', String.raw`voire\s+même`, ['voire', 'même']),
    pleonasm('PUIS_ENSUITE', String.raw`puis\s+ensuite`, ['puis', 'ensuite']),
    pleonasm('COMME_PAR_EXEMPLE', String.raw`comme\s+par\s+exemple`, ['comme', 'par exemple']),
    pleonasm('AU_JOUR_D_AUJOURD_HUI', String.raw`au\s+jour\s+d${A}aujourd${A}hui`, ["aujourd'hui"]),
    pleonasm('MARCHER_A_PIED', String.raw`(march(?:er|e|es|ons|ez|ent|é|ait|aient))\s+à\s+pied`, ['$1']),
    pleonasm('CAR_EN_EFFET', String.raw`car\s+en\s+effet`, ['car', 'en effet']),
    pleonasm('MAIS_CEPENDANT', String.raw`mais\s+(cependant|pourtant|néanmoins|toutefois)`, ['mais', '$1']),
    pleonasm('AJOUTER_EN_PLUS', String.raw`(ajout\p{L}*)\s+en\s+plus`, ['$1']),
    pleonasm('REPETER_DE_NOUVEAU', String.raw`(répét\p{L}*)\s+de\s+nouveau`, ['$1']),
    pleonasm('SUIVRE_DERRIERE', String.raw`(suiv\p{L}*|suit)\s+derrière`, ['$1']),
    pleonasm('PREMIERE_PRIORITE', String.raw`première\s+priorité`, ['priorité']),
    pleonasm('PETIT_NAIN', String.raw`petits?\s+(nains?)`, ['$1']),
    pleonasm('PANACEE', String.raw`(panacées?)\s+universelles?`, ['$1']),
    pleonasm('TOUS_UNANIMES', String.raw`(?:tous|toutes)\s+(unanimes)`, ['$1']),
    pleonasm('BREF_RESUME', String.raw`brefs?\s+(résumés?)`, ['$1']),
    pleonasm('HASARD_IMPREVU', String.raw`(hasards?)\s+imprévus?`, ['$1']),
    pleonasm('PREDIRE_AVENIR', String.raw`(prédi\p{L}*)\s+l${A}avenir`, ['$1']),
    pleonasm('PERSPECTIVES_AVENIR', String.raw`(perspectives?)\s+d${A}avenir`, ['$1']),
    pleonasm('ERREUR_INVOLONTAIRE', String.raw`(erreurs?)\s+involontaires?`, ['$1']),
    pleonasm('GRAND_MAXIMUM', String.raw`au\s+grand\s+maximum`, ['au maximum']),
    pleonasm('APPLAUDIR', String.raw`(applaudi\p{L}*)\s+des\s+deux\s+mains`, ['$1']),
    pleonasm('PERIODE_DE_TEMPS', String.raw`(périodes?)\s+de\s+temps`, ['$1']),
    pleonasm('REPORTER_PLUS_TARD', String.raw`(report\p{L}*)\s+à\s+plus\s+tard`, ['$1']),
    pleonasm('PUIS_APRES', String.raw`puis\s+après`, ['puis', 'après']),
    pleonasm('COMMENCER_D_ABORD', String.raw`(commenc\p{L}*)\s+d['’]abord(?=\s+par)`, ['$1']),
    pleonasm('MONOPOLE_EXCLUSIF', String.raw`(monopoles?)\s+exclusifs?`, ['$1']),
    pleonasm('TOLLE_GENERAL', String.raw`(tollés?)\s+(?:général|généraux)`, ['$1']),
    pleonasm('HEMORRAGIE_SANG', String.raw`(hémorragies?)\s+de\s+sang`, ['$1']),
    pleonasm('ABOLIR_TOTALEMENT', String.raw`(aboli\p{L}*)\s+(?:complètement|totalement|entièrement)`, ['$1']),
    pleonasm('UNIR_ENSEMBLE', String.raw`(un(?:ir|is|it|issent|issons|issez|ie|ies))\s+ensemble`, ['$1']),
    pleonasm('FAUX_PRETEXTE', String.raw`faux\s+(prétextes?)`, ['$1']),
    pleonasm('S_ESCLAFFER', String.raw`(s['’]esclaff\p{L}*)\s+de\s+rire`, ['$1']),
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Traits d'union et typographie des ordinaux / abréviations                                   */
/* ------------------------------------------------------------------------------------------ */
const hyphen = (subId: string, source: string, replacement: string): RegexPattern => ({
  subId,
  source,
  replacements: [replacement],
  message: { fr: 'Cette expression s’écrit « {r} ».'.replace('{r}', replacement), en: `Write “${replacement}”.` },
  short: { fr: 'Trait d’union', en: 'Hyphen' },
  safe: true,
});

export const hyphenationRule = regexRule({
  id: 'FR_TRAIT_UNION',
  description: { fr: 'Traits d’union (est-ce que, c’est-à-dire, là-bas…)', en: 'French: hyphenation' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: ['fr'],
  patterns: [
    hyphen('EST_CE_QUE', String.raw`est-ce-que`, 'est-ce que'),
    { ...hyphen('C_EST_A_DIRE', String.raw`c(['’])est\s+à\s+dire`, 'c$1est-à-dire'), message: { fr: 'La locution s’écrit « c’est-à-dire », avec deux traits d’union.', en: 'Write “c’est-à-dire”.' } },
    hyphen('VIS_A_VIS', String.raw`vis\s+à\s+vis`, 'vis-à-vis'),
    hyphen('LA_BAS', String.raw`là\s+bas`, 'là-bas'),
    hyphen('AU_DELA', String.raw`au\s+delà`, 'au-delà'),
    hyphen('WEEK_END', String.raw`week\s+end`, 'week-end'),
    hyphen('GRAND_MERE', String.raw`grand\s+mère`, 'grand-mère'),
    hyphen('GRAND_PERE', String.raw`grand\s+père`, 'grand-père'),
    { ...hyphen('CELUI_CI', String.raw`(celui|celle|ceux|celles)\s+(ci|là)`, '$1-$2'), message: { fr: 'Le pronom démonstratif composé prend un trait d’union.', en: 'Hyphenate.' } },
  ],
});

export const ordinalRule = regexRule({
  id: 'FR_ORDINAUX',
  description: { fr: 'Abréviation des ordinaux (1re, 2e…) et de « Monsieur » (M.)', en: 'French: ordinal abbreviations' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: ['fr'],
  patterns: [
    {
      subId: 'PREMIERE',
      source: String.raw`(1)(?:ère|ere|ière)(s?)`,
      replacements: ['$1re$2'],
      message: { fr: 'L’abréviation de « première » est « 1re ».', en: 'Use “1re”.' },
      short: { fr: 'Ordinal', en: 'Ordinal' },
      confident: false,
    },
    {
      subId: 'IEME',
      source: String.raw`(\p{N}+)(?:ème|eme|ième|me)(s?)`,
      replacements: ['$1e$2'],
      message: { fr: 'L’abréviation des ordinaux s’écrit avec un simple « e » (2e, 3e…).', en: 'Use “2e”.' },
      short: { fr: 'Ordinal', en: 'Ordinal' },
      safe: true,
    },
    {
      subId: 'MONSIEUR',
      source: String.raw`Mr\.?(?=\s+\p{Lu})`,
      replacements: ['M.'],
      message: { fr: 'En français, « Monsieur » s’abrège « M. » (« Mr » est l’abréviation anglaise).', en: 'Use “M.” in French.' },
      short: { fr: 'Abréviation', en: 'Abbreviation' },
      // « Mr Nobody », « Mr. October » : titres et surnoms anglais fréquents, un clic.
      confident: false,
      caseSensitive: true,
    },
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Jours et mois sans majuscule                                                                */
/* ------------------------------------------------------------------------------------------ */
const DAYS_MONTHS = new Set(
  'lundi mardi mercredi jeudi vendredi samedi dimanche janvier février juin juillet septembre octobre novembre décembre'.split(' '),
);

export const daysMonthsRule: Rule = {
  id: 'FR_MAJUSCULE_JOURS_MOIS',
  description: { fr: 'Jours et mois en minuscules', en: 'French: days and months are lowercase' },
  category: 'CASING',
  issueType: 'typographical',
  languages: ['fr'],
  check(ctx) {
    const initials = sentenceInitialWords(ctx);
    const hits: RuleHit[] = [];
    ctx.tokens.forEach((token: Token, i) => {
      if (token.kind !== 'word' || initials.has(token)) return;
      const value = token.text;
      if (!/^\p{Lu}\p{Ll}+$/u.test(value) || !DAYS_MONTHS.has(value.toLowerCase())) return;
      const before = ctx.tokens[i - 1];
      const beforeWord = ctx.tokens[i - 2];
      if (before?.kind === 'punct' && /[«"“]/.test(before.text)) return;
      if (beforeWord?.kind === 'punct' && /[«"“]/.test(beforeWord.text)) return;
      // Hors d'une date, la majuscule désigne souvent un nom propre ou un titre : « les massacres de
      // Septembre », « la Nuit d'Octobre », « le Vendredi saint », « le mont Février ».
      const k = ctx.significant.indexOf(token);
      const prev = ctx.significant[k - 1];
      const next = ctx.significant[k + 1];
      const isNumber = (x: Token | undefined) => Boolean(x && /^\d/u.test(x.text));
      const date = isNumber(prev) || isNumber(next);
      if (!date) {
        const p = prev?.kind === 'word' ? lower(prev) : '';
        if (!['le', 'les', 'en', 'chaque', 'ce', 'dès', 'depuis', 'jusqu', "jusqu'", 'fin', 'début', 'mi', 'ou', 'et', 'au'].includes(p)) return;
        if (next?.kind === 'word' && /^\p{Ll}/u.test(next.text) && !['de', 'à', 'au', 'et', 'ou', 'matin', 'soir', 'midi', 'après-midi', 'prochain', 'dernier'].includes(lower(next))) return;
        if (next?.kind === 'word' && /^\p{Lu}/u.test(next.text)) return;
      }
      hits.push({
        offset: token.start,
        length: token.end - token.start,
        message: t({ fr: 'En français, les noms de jours et de mois s’écrivent en minuscules.', en: 'Days and months are lowercase in French.' }, ctx.base),
        shortMessage: t({ fr: 'Minuscule', en: 'Lowercase' }, ctx.base),
        replacements: [value.toLowerCase()],
        safe: date ? true : undefined,
        confident: date ? undefined : false,
      });
    });
    return hits;
  },
};

/** Salutation en tête de phrase suivie d'un mot : « Bonjour Marie » → « Bonjour, Marie ». */
const GREETINGS = words('bonjour', 'bonsoir', 'salut', 'coucou', 'hello');
const NOT_VOCATIVE = words('à', 'a', 'au', 'aux', 'et', 'ou', 'tout', 'tous', 'toutes', 'aussi', 'encore', 'de', 'du', 'des', "d'", 'bonjour', 'bonsoir', 'salut');

export const greetingCommaRule: Rule = {
  id: 'FR_VIRGULE_SALUTATION',
  description: { fr: 'Virgule après une salutation (« Bonjour, Marie »)', en: 'French: comma after a greeting' },
  category: 'PUNCTUATION',
  issueType: 'typographical',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    for (const first of sentenceInitialWords(ctx)) {
      if (!GREETINGS.has(lower(first))) continue;
      const index = ctx.significant.indexOf(first);
      const next = ctx.significant[index + 1];
      if (!next || next.kind !== 'word' || NOT_VOCATIVE.has(lower(next)) || !adjacentWithSpace(ctx, first, next)) continue;
      hits.push({
        offset: first.start,
        length: first.end - first.start,
        message: t({ fr: 'Après une salutation, une virgule sépare la suite : « {r} … ».', en: 'Add a comma after the greeting.' }, ctx.base, { r: `${first.text},` }),
        shortMessage: t({ fr: 'Virgule', en: 'Comma' }, ctx.base),
        replacements: [`${first.text},`],
        safe: true,
      });
    }
    return hits;
  },
};

export const FRENCH_RULES: Rule[] = [
  frenchWhitespaceRule,
  elisionRule,
  pluralAgreementRule,
  auxiliaryParticipleRule,
  confusionRule,
  registerRule,
  pleonasmRule,
  hyphenationRule,
  ordinalRule,
  daysMonthsRule,
  greetingCommaRule,
  ...FRENCH_GRAMMAR_RULES,
  ...FRENCH_EXTRA_RULES,
  homophoneRule,
  lexicalAgreementRule,
  frenchConfusionsRule,
];
