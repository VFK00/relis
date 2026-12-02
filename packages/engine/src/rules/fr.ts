import { STOPWORD_SETS } from '../data/stopwords.ts';
import { FRENCH_GRAMMAR_RULES } from './fr-grammar.ts';
import type { Token } from '../text/tokenize.ts';
import { sentenceInitialWords } from './spelling.ts';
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

/** Mots commençant par un h aspiré (pas d'élision) - formes courantes. */
const H_ASPIRE = new Set(
  (
    'hache haches hacher haché haie haies haillon haillons haine haïr hais hait haïssent hall halle halles halte haltes hamac hamacs hameau hameaux ' +
    'hamster hamsters hanche hanches handball handicap handicaps handicapé handicapée handicapés hangar hangars hanter hanté hantise harcèlement ' +
    'harceler hardi hardie hardiesse hareng harengs haricot haricots harnais harpe harpes harpon hasard hasards hâte hâter hausse hausses ' +
    'hausser haut haute hautes hauts hauteur hauteurs havre hennir hérisson hérissons hernie héron héros hêtre hêtres heurt heurter heurts ' +
    'hibou hiboux hic hiérarchie hiérarchies hippie hippies hisser hobby hobbies hocher hockey hollandais hollandaise homard homards honte ' +
    'honteux honteuse hoquet horde hors hotte houle housse houx hublot huée huer huit huitième huitièmes hurlement hurler hutte hyène'
  ).split(' '),
);
const NO_ELISION = new Set(['onze', 'onzième', 'oui', 'ouistiti', 'ouate', 'uhlan', 'ululement', 'yacht', 'yaourt', 'yoga', 'yeux']);

function startsWithVowelSound(word: string): boolean {
  const w = word.toLowerCase().replace(/’/g, "'");
  if (w === 'y') return true;
  if (NO_ELISION.has(w)) return false;
  if (/^h/.test(w)) return !H_ASPIRE.has(w);
  return /^[aeiouàâäéèêëîïôöùûüœæ]/.test(w);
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
    for (let i = 0; i + 1 < tokens.length; i++) {
      const a = tokens[i]!;
      const b = tokens[i + 1]!;
      if (a.kind !== 'word' || b.kind !== 'word' || a.elided) continue;
      const key = lower(a);
      const elided = ELIDABLE[key];
      if (!elided || !adjacentWithSpace(ctx, a, b)) continue;
      const next = lower(b);
      if (!startsWithVowelSound(next)) continue;
      if (key === 'si' && next !== 'il' && next !== 'ils') continue;
      if (key === 'ce' && !['est', 'était', 'étaient', 'eût', 'eut'].includes(next)) continue;
      if ((key === 'le' || key === 'la') && (next === 'un' || next === 'une')) continue;
      // Mot suivant inconnu (« Je ense », faute pour « pense ») : l'élision serait fausse. La faute
      // d'orthographe est signalée ; une fois corrigée, l'élision le sera à son tour si elle s'impose.
      if (ctx.speller && !ctx.speller.isCorrect(b.text)) continue;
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
]);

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
      // « je les mange », « Marie les prend » : « les » pronom devant un verbe.
      if (d === 'les' && previous?.kind === 'word' && (SUBJECTS.has(lower(previous)) || /^\p{Lu}/u.test(previous.text))) continue;
      if (!speller.isCorrect(n)) continue;
      // Forme verbale probable (« trouve » → « trouvent ») : on s'abstient.
      if (d === 'les' && speller.isCorrect(n + 'nt')) continue;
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
      if (a === 'a' && !['il', 'elle', 'on', 'qui', 'ça', 'cela', 'ceci', 'tout'].includes(p)) continue;
      if (a === 'as' && p !== 'tu') continue;
      if (a === 'ai' && p !== "j'" && p !== 'je') continue;
      if (a === 'est' && (p === "c'" || p === 'ce' || p === "l'" || p === 'qu\'')) continue;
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

const CONFUSIONS: WordPattern[] = [
  {
    subId: 'A_ACCENT',
    words: [words('il', 'elle', 'on', 'qui', 'ça', 'cela'), words('à')],
    replace: [1, 1],
    replacements: ['a'],
    message: { fr: '« à » est une préposition ; ici, il faut le verbe avoir : « a ».', en: 'Use the verb “a”, not the preposition “à”.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
  },
  {
    subId: 'A_CAUSE',
    words: [words('a'), words('cause', 'partir', 'propos', 'travers', 'côté', 'peu'), words('de', 'du', 'des', "d'", 'près')],
    replace: [0, 0],
    replacements: ['à'],
    message: { fr: 'Dans cette locution, il faut la préposition « à ».', en: 'Use the preposition “à” here.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    when: (_ctx, _m, before) => !before || !['il', 'elle', 'on', 'qui', 'y'].includes(lower(before)),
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
    words: [words('sa'), words('va', 'fait', 'marche', 'suffit', 'dépend', 'commence', 'vaut', 'ira', 'irait', 'allait', 'sert', 'me', 'te', 'y', 'ne', 'veut', 'devient', 'leur', 'lui')],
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
  },
  {
    subId: 'QUANT_A',
    words: [words('quand'), words('à', 'au', 'aux')],
    replace: [0, 0],
    replacements: ['quant'],
    message: { fr: 'La locution s’écrit « quant à » (au sens de « en ce qui concerne »).', en: 'The phrase is “quant à”.' },
    short: { fr: 'Quant à', en: 'quant à' },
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
  },
  {
    subId: 'OU_ACCENT',
    words: [words('moment', 'jour', 'instant', 'endroit', 'pays', 'cas', 'lieu', 'époque', 'année', 'temps', 'heure', 'soir', 'matin'), words('ou')],
    replace: [1, 1],
    replacements: ['où'],
    message: { fr: 'Pronom relatif de lieu ou de temps : écrivez « où » avec un accent.', en: 'Use the relative pronoun “où”.' },
    short: { fr: 'Confusion ou/où', en: 'ou/où' },
    when: (_ctx, _m, _before, after) => after?.kind === 'word' && PRONOUNS_AFTER.has(lower(after)),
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
    when: (_ctx, matched) => !(lower(matched[0]) === "s'est" && lower(matched[1]) === 'parti'),
  },
  {
    subId: 'PALLIER_A',
    words: [words('pallier', 'pallie', 'pallies', 'pallient', 'pallié', 'palliait', 'pallions', 'palliez'), words('à', 'au', 'aux')],
    replace: [0, 1],
    replacements: [],
    message: { fr: '« Pallier » est transitif direct : on pallie quelque chose (sans « à »).', en: '“Pallier” takes a direct object.' },
    short: { fr: 'Pallier', en: 'pallier' },
  },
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
      safe: true,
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
      safe: true,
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
      hits.push({
        offset: token.start,
        length: token.end - token.start,
        message: t({ fr: 'En français, les noms de jours et de mois s’écrivent en minuscules.', en: 'Days and months are lowercase in French.' }, ctx.base),
        shortMessage: t({ fr: 'Minuscule', en: 'Lowercase' }, ctx.base),
        replacements: [value.toLowerCase()],
        safe: true,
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
];
