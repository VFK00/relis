/**
 * Homophones grammaticaux tranchés par le lexique morphologique : nature, nombre et mode du mot
 * qui suit (« s'est une », « ça mère », « son classés », « on abouti », « reste a voir »…).
 *
 * Complète les motifs à listes fermées de fr.ts et fr-extra.ts (FR_CONFUSION) : ici, la décision
 * repose sur toutes les analyses possibles du mot voisin. Une seule analyse compatible avec la
 * lecture correcte suffit à se taire. Sans lexique, la règle ne signale rien.
 */
import type { Analysis } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { analysesOf } from './morpho.ts';
import { sentenceInitialWords } from './spelling.ts';
import { lower, preserveCase, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

const PRONOUN_FORMS = new Set(['lui', 'leur', 'nous', 'vous', 'elle', 'elles', 'eux', 'moi', 'toi', 'soi', 'en', 'y']);
const FINITE = new Set(['indicative', 'subjunctive', 'conditional']);
const isVerb = (a: Analysis) => a.pos === 'verb' || a.pos === 'auxiliary';
const pastParticiple = (a: Analysis) => isVerb(a) && a.mood === 'participle' && a.tense === 'past';
const presentParticiple = (a: Analysis) => isVerb(a) && a.mood === 'participle' && a.tense === 'present';
const finite3s = (a: Analysis) => isVerb(a) && FINITE.has(a.mood ?? '') && a.person === 3 && a.number === 's';
const infinitive = (a: Analysis) => isVerb(a) && a.mood === 'infinitive';
const capitalized = (token: Token) => /^\p{Lu}/u.test(token.text);

/** Après « c'est » : déterminant, adverbe de lieu, pronom tonique, conjonction… jamais un participe. */
const AFTER_C_EST = new Set([
  'un', 'une', 'des', 'la', 'les', "l'", 'du', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'notre', 'votre', 'nos', 'vos', 'cet', 'cette',
  'ces', 'là', 'ici', 'pourquoi', 'que', "qu'", 'ce', 'ça', 'cela', 'lui', 'moi', 'toi', 'eux', 'dommage', 'vrai', 'faux', 'bien', 'peut-être', 'ainsi',
]);
const TONIC = new Set(['moi', 'toi', 'lui', 'elle', 'nous', 'vous', 'eux', 'elles']);
/** Mots après lesquels « à » + participe est une construction normale (« tout à fait »). */
/** Noms des locutions « à la suite de », « à l'issue de »… */
const A_LOCUTION_NOUNS = new Set(['suite', 'issue', 'échelle', 'instar', 'exception', 'égard', 'fin', 'origine', 'lumière', 'faveur', 'veille', 'hauteur', 'entrée', 'sortie', 'disposition', 'image', 'différence', 'manière', 'façon', 'mesure', 'limite', 'périphérie', 'intérieur', 'extérieur', 'encontre']);
/** Adjectifs et participes qui régissent « à » (« attentif à », « relatif à », « liées à »). */
const A_GOVERNORS = new Set(['attentif', 'relatif', 'lier', 'joindre', 'remettre', 'maintenir', 'conforme', 'favorable', 'nécessaire', 'propre', 'supérieur', 'inférieur', 'égal', 'identique', 'comparable', 'antérieur', 'postérieur', 'consacrer', 'destiner', 'dédier', 'réserver', 'soumettre', 'applicable', 'accessible', 'adapter', 'attacher', 'associer', 'rattacher', 'limiter', 'fixer', 'prêt', 'apte', 'sensible', 'hostile', 'réticent', 'opposer', 'afférent', 'imputable', 'consécutif', 'préalable', 'nuisible', 'utile', 'indispensable', 'contraire', 'fidèle', 'étranger', 'accorder', 'allouer', 'attribuer', 'affecter', 'transmettre', 'confier', 'adresser', 'appliquer', 'proposer', 'ouvrir', 'inviter', 'contribuer', 'participer', 'répondre', 'parvenir', 'renoncer', 'procéder', 'veiller', 'tendre', 'viser', 'aboutir', 'recourir', 'remédier', 'élever', 'passer', 'mise', 'suite', 'grâce', 'face', 'quant', 'jusque', 'relative']);
const BEFORE_A_PREPOSITION = new Set(['tout', 'de', 'du', 'des', 'à', 'au', 'aux', 'par', 'pour', 'avec', 'sans', 'sur', 'sous', 'dans', 'en', 'entre', 'vers', 'chez', 'contre', 'le', 'la', 'les', 'un', 'une']);
const SUBJECT_CLITICS = new Set(['il', 'elle', 'on', 'qui', 'ça', 'cela', 'nous', 'vous', 'me', "m'", 'te', "t'", 'lui', 'leur', 'en', 'y', "l'", "n'"]);
const NEGATION_WORDS = new Set(['pas', 'plus', 'jamais', 'point', 'rien', 'guère']);
const PREPOSITIONS = new Set(['à', 'de', "d'", 'par', 'pour', 'avec', 'dans', 'sur', 'selon', 'chez', 'sans', 'vers', 'contre', 'entre', 'sous', 'malgré', 'après', 'avant', 'pendant', 'durant']);
const DETERMINERS_BEFORE_NOUN = new Set(['un', 'le', 'du', 'au', 'ce', 'cet', 'mon', 'ton', 'son', 'notre', 'votre', 'leur', 'chaque', 'quel', 'tout', 'aucun', 'le']);
/** Après « sont » : déterminants et adverbes qui ne suivent jamais le possessif « son ». */
const AFTER_SONT = new Set([
  'un', 'une', 'des', 'les', 'du', 'en', 'également', 'souvent', 'déjà', 'encore', 'désormais', 'notamment', 'actuellement', 'principalement',
  'généralement', 'parfois', 'toujours', 'pas', 'ici', 'là', 'nés', 'nées',
]);

interface Found {
  token: Token;
  /** Fin de l'alerte quand elle couvre aussi le mot suivant (deux lectures possibles). */
  end?: Token;
  replacement: string;
  /** Autres suggestions, après `replacement`. */
  more?: string[];
  subId: string;
  message: { fr: string; en: string };
  short: { fr: string; en: string };
  confident?: boolean;
}

export const homophoneRule: Rule = {
  id: 'FR_HOMOPHONES',
  description: { fr: 'Homophones grammaticaux selon le mot qui suit (c’est/s’est, ça/sa, son/sont, on/ont, a/à, et/est)', en: 'French: homophones checked with the lexicon' },
  category: 'CONFUSED_WORDS',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    if (!ctx.lexicon) return [];
    const tokens = ctx.significant;
    const initial = sentenceInitialWords(ctx);
    const word = (i: number): Token | undefined => (tokens[i]?.kind === 'word' ? tokens[i] : undefined);
    const of = (token: Token | undefined): Analysis[] => (token ? analysesOf(ctx.lexicon, token.text) : []);
    const glued = (a: Token, b: Token) => a.end === b.start || /^\s+$/u.test(ctx.text.slice(a.end, b.start));
    /** Un participe passé suit dans la même proposition (« s'est une nouvelle fois illustrée »). */
    const participleAhead = (from: number): boolean => {
      for (let j = from; j < tokens.length && j < from + 6; j++) {
        const tok = tokens[j]!;
        if (tok.kind === 'punct') return false;
        if (tok.kind === 'word' && of(tok).some(pastParticiple)) return true;
      }
      return false;
    };
    const sentenceOf = (token: Token) => ctx.sentences.find((sn) => token.start >= sn.start && token.start < sn.end);
    const sentenceEnd = (token: Token) => sentenceOf(token)?.end ?? ctx.text.length;
    /** Verbe conjugué possible, sauf juste après un déterminant (« par le code » : nom). */
    const possibleVerb = (token: Token) => {
      const index = tokens.indexOf(token);
      if (NOUN_MARKERS.has(lower(tokens[index - 1]))) return false;
      return of(token).some((a) => isVerb(a) && FINITE.has(a.mood ?? '') && a.mood !== 'imperative');
    };
    /**
     * La proposition de « et » (index i) n'a aucun verbe conjugué possible : rien avant « et » dans la
     * phrase, rien après jusqu'à la ponctuation ou une subordonnée. La phrase finit par . ? ou !
     */
    /** Proposition commençant par un sujet singulier (« La mission », « Le Gouvernement », « Il ») sans verbe avant « et ». */
    const subjectClause = (i: number): boolean => {
      const sentence = sentenceOf(tokens[i]!);
      if (!sentence) return false;
      let words = 0;
      let first: Token | undefined;
      for (let j = i - 1; j >= 0 && tokens[j]!.start >= sentence.start; j--) {
        const tok = tokens[j]!;
        // Énumérations (« une amende, une peine et… ») : la proposition doit ouvrir la phrase, sans virgule.
        if (tok.kind === 'punct') return false;
        if (tok.kind !== 'word') continue;
        if (++words > 12) return false;
        const w = lower(tok);
        if (['et', 'ou', 'qui', 'que', "qu'", 'dont', 'où', 'si', "s'", 'lorsque', 'quand', 'comme', 'mais', 'ni'].includes(w)) return false;
        if (possibleVerb(tok) && !(j === i - 1 && capitalized(tok))) return false;
        first = tok;
      }
      if (!first) return false;
      const f = lower(first);
      return ['le', 'la', "l'", 'un', 'une', 'ce', 'cet', 'cette', 'son', 'sa', 'mon', 'ma', 'notre', 'votre', 'leur', 'chaque', 'il', 'elle', 'cela', 'ceci'].includes(f);
    };
    const definiteSubject = (i: number): boolean => {
      const sentence = sentenceOf(tokens[i]!);
      if (!sentence || !/[.!]\s*$/u.test(ctx.text.slice(sentence.start, sentence.end))) return false;
      const first = tokens.find((tok) => tok.start >= sentence.start && tok.kind === 'word');
      return first !== undefined && ['le', 'la', "l'", 'ce', 'cet', 'cette', 'son', 'sa', 'notre', 'votre', 'leur', 'il', 'elle', 'cela'].includes(lower(first));
    };
    const PREDICATE_ADVERBS = new Set(['donc', 'également', 'actuellement', 'toutefois', 'particulièrement', 'désormais', 'généralement', 'encore', 'aussi', 'très', 'ainsi', 'notamment', 'déjà', 'souvent', 'toujours', 'parfois', 'dorénavant', 'maintenant', 'pleinement', 'entièrement', 'strictement', 'largement', 'progressivement', 'aujourd\'hui', 'naturellement', 'bien', 'en']);
    /** Après « et » : attribut (participe, adjectif, « en cours », « un/une + nom ») sans autre verbe dans la proposition. */
    const predicateAfterEt = (i: number): boolean => {
      let j = i + 1;
      while (word(j) && PREDICATE_ADVERBS.has(lower(word(j))) && j <= i + 3) {
        if (lower(word(j)) === 'en' && lower(word(j + 1)) === 'cours') { j += 2; return noVerbUntilBreak(j); }
        if (lower(word(j)) === 'en') return false;
        j++;
      }
      const tok = word(j);
      if (!tok) return false;
      const an = of(tok);
      const w = lower(tok);
      // « Le loup et une espèce protégée », « L'objectif et de mesurer » : seulement après un sujet défini
      // (« Un corps de qualité et une vie épanouissante » est une phrase nominale).
      if (j === i + 1 && (w === 'un' || w === 'une')) return definiteSubject(i) && of(word(j + 1)).some((a) => a.pos === 'noun') && noVerbUntilBreak(j + 2);
      if (j === i + 1 && w === 'de') return definiteSubject(i) && of(word(j + 1)).some(infinitive) && noVerbUntilBreak(j + 2);
      const attribute = an.length > 0 && an.some((a) => pastParticiple(a) || a.pos === 'adjective') && !an.some((a) => a.pos === 'noun' || presentParticiple(a) || (isVerb(a) && FINITE.has(a.mood ?? '')));
      if (!attribute) return false;
      // « Le président et ancien ministre a dit » : adjectif antéposé d'un nom coordonné.
      if (of(word(j + 1)).some((a) => a.pos === 'noun') && !of(word(j + 1)).some((a) => a.pos === 'preposition' || isVerb(a))) return false;
      return noVerbUntilBreak(j + 1);
    };
    /** « et pleinement mobilisé », « et ensuite versée » : derrière un adverbe, la lecture nominale tombe. */
    const adverbThenAttribute = (i: number): boolean => {
      const adverb = word(i + 1);
      const w = lower(adverb);
      if (!adverb || !(/ment$/u.test(w) && of(adverb).some((a) => a.pos === 'adverb') || ['également', 'ensuite', 'aussi', 'désormais', 'déjà', 'très', 'donc', 'toujours', 'encore'].includes(w))) return false;
      const an = of(word(i + 2));
      if (!an.some((a) => pastParticiple(a) || a.pos === 'adjective') || an.some((a) => a.number === 'p')) return false;
      return noVerbUntilBreak(i + 3);
    };
    /** « Arendonk et une commune de Belgique » : nom propre seul en tête, puis un groupe au singulier. */
    const properSubject = (i: number): boolean => {
      const first = word(i - 1);
      if (!first || !initial.has(first) || !capitalized(first) || of(first).some((a) => a.pos !== 'proper-noun')) return false;
      const det = lower(word(i + 1));
      const noun = of(word(i + 2));
      if (!['un', 'une'].includes(det) || !noun.some((a) => a.pos === 'noun' && a.number !== 'p')) return false;
      const sentence = sentenceOf(tokens[i]!);
      if (!sentence || !/\.\s*$/u.test(ctx.text.slice(sentence.start, sentence.end))) return false;
      return !tokens.some((tok, j) => j > i && tok.start < sentence.end && tok.kind === 'word' && possibleVerb(tok) && !of(tok).some((a) => a.pos === 'noun' || a.pos === 'adjective' || a.pos === 'preposition') && !tokens.slice(i, j).some((x) => ['qui', 'que', "qu'", 'dont', 'où'].includes(lower(x))));
    };
    const noVerbUntilBreak = (from: number): boolean => {
      for (let k = from; k < tokens.length && k < from + 12; k++) {
        const tok = tokens[k]!;
        if (tok.kind === 'punct') return true;
        if (tok.kind !== 'word') continue;
        if (['et', 'mais', 'qui', 'que', "qu'", 'dont', 'où', 'lorsque', 'si', 'car'].includes(lower(tok))) return true;
        if (possibleVerb(tok) && !of(tok).some((a) => a.pos === 'noun' || a.pos === 'preposition' || a.pos === 'adjective')) return false;
      }
      return true;
    };
    const clauseWithoutVerb = (i: number): boolean => {
      const sentence = sentenceOf(tokens[i]!);
      if (!sentence || !/[.?!…]\s*$/u.test(ctx.text.slice(sentence.start, sentence.end))) return false;
      let subject = false;
      // Toute la phrase, sans virgule ni deux-points : une phrase longue a souvent son verbe ailleurs.
      let words = 0;
      for (let j = i - 1; j >= 0 && tokens[j]!.start >= sentence.start; j--) {
        const tok = tokens[j]!;
        if (tok.kind === 'punct' && /[,;:()«»"…?!]/.test(tok.text)) return false;
        if (tok.kind !== 'word') continue;
        if (++words > 8) return false;
        if (possibleVerb(tok)) return false;
        if (/^\p{Lu}/u.test(tok.text) || of(tok).some((a) => a.pos === 'noun' || a.pos === 'pronoun')) subject = true;
      }
      if (!subject) return false;
      for (let j = i + 1; j < tokens.length && tokens[j]!.start < sentence.end; j++) {
        const tok = tokens[j]!;
        if (tok.kind === 'punct' && /[,;:()«»"]/.test(tok.text)) return false;
        if (tok.kind !== 'word') continue;
        if (CLAUSE_BREAK.has(lower(tok))) return false;
        if (++words > 16) return false;
        if (possibleVerb(tok) || of(tok).some((a) => a.mood === 'participle' && a.tense === 'present')) return false;
      }
      return true;
    };
    /**
     * « a » (index i) sans sujet possible juste avant : verbe conjugué ou participe présent sans autre
     * lecture (éventuellement suivi d'un adverbe), « comme » ou un nombre.
     */
    const governsA = (tok: Token | undefined): boolean => {
      if (!tok || capitalized(tok)) return false;
      const w = lower(tok);
      if (A_GOVERNORS.has(w)) return true;
      const an = of(tok);
      // Adjectif ou participe (pas de lecture nominale de sujet) dont le lemme régit « à ».
      return an.length > 0 && an.some((a) => A_GOVERNORS.has(a.lemma) && (a.pos === 'adjective' || (isVerb(a) && (a.mood === 'participle' || FINITE.has(a.mood ?? ''))))) && !an.some((a) => a.pos === 'noun' && !A_GOVERNORS.has(a.lemma));
    };
    const withoutSubject = (i: number): boolean => {
      let j = i - 1;
      const adverbOnly = (tok: Token | undefined) => {
        const an = of(tok);
        return an.length > 0 && an.every((a) => a.pos === 'adverb');
      };
      if (adverbOnly(word(j)) && !['y', 'en', 'ne', 'pas', 'plus', 'jamais', 'rien', 'bien', 'tout'].includes(lower(word(j)))) j--;
      const tok = tokens[j];
      if (!tok) return false;
      const t0 = lower(tok);
      if (t0 === 'comme') return true;
      if (/^\d+(?:[.,]\d+)?(?:h\d*)?$/u.test(tok.text) && j === i - 1) return true;
      if (tok.kind !== 'word' || capitalized(tok) || tok.elided) return false;
      if (SUBJECT_CLITICS.has(t0) || OBJECT_CLITICS.has(t0) || ['qui', 'que', "qu'", 'ce', 'cela', 'ça', 'tout', 'rien', 'chacun', 'personne'].includes(t0)) return false;
      const an = of(tok);
      if (!an.length) return false;
      // « les ramener a une vue » : infinitif précédé d'un mot (pas en sujet de phrase : « Voyager a du bon »).
      if (an.some((a) => isVerb(a) && a.mood === 'infinitive') && an.every((a) => isVerb(a) || a.pos === 'noun') && j > 0 && !initial.has(tok)) return true;
      if (an.every((a) => isVerb(a) && (FINITE.has(a.mood ?? '') || a.mood === 'imperative' || (a.mood === 'participle' && a.tense === 'present'))) && an.some((a) => a.mood !== 'imperative')) {
        // « Ce qu'il mange a un goût » : verbe d'une relative, « a » peut être le verbe principal.
        // « que je réponde a cela » : complétive après un verbe, « a » n'a toujours pas de sujet.
        for (let k = j - 1; k >= 0 && k >= j - 4; k--) {
          if (!['que', "qu'", 'qui', 'dont', 'où', 'lequel', 'laquelle', 'lesquels', 'lesquelles', 'auquel', 'auxquels', 'duquel'].includes(lower(tokens[k]))) continue;
          const head = tokens[k - 1];
          if (!head || head.kind !== 'word' || lower(head) === 'ce' || PREPOSITIONS.has(lower(head)) || lower(head) === 'dans' || capitalized(head) || of(head).some((a) => a.pos === 'noun' || a.pos === 'pronoun')) return false;
        }
        return true;
      }
      // Un nom pluriel juste avant ne suffit pas : « un ensemble de dispositifs a vocation ».
      return false;
    };
    /** Un verbe conjugué sans autre lecture précède-t-il « a » (index i) dans la phrase ? */
    const verbBefore = (i: number): boolean => {
      const sentence = sentenceOf(tokens[i]!);
      if (!sentence) return false;
      for (let j = i - 1; j >= 0 && tokens[j]!.start >= sentence.start; j--) {
        const an = of(word(j));
        if (an.length > 0 && an.every((a) => isVerb(a) && FINITE.has(a.mood ?? ''))) return true;
      }
      return false;
    };
    const fixedPhrase = (i: number): boolean => {
      const p = lower(word(i - 1));
      const before = lower(word(i - 2));
      return (p === 'rapport' && before === 'par') || p === 'quant' || p === "jusqu'" || (p === 'tour' && lower(word(i + 1)) === 'tour');
    };
    /**
     * Un verbe conjugué sans autre lecture précède « a » (index i) dans la même proposition, ou un
     * participe l'ouvre (« Né a Nancy ») : « a » ne peut pas être un second verbe.
     */
    const clauseHasVerb = (i: number): boolean => {
      if (!['la', "l'", 'un', 'une', 'ce', 'cette', 'quoi', 'peine', 'titre', 'ne', 'moins', 'partir', 'côté', 'travers', 'nouveau', 'cause', 'compter', 'plus', 'propos'].includes(lower(word(i + 1))) && !capitalized(tokens[i + 1] ?? tokens[i]!)) return false;
      for (let j = i - 1; j >= 0 && i - j <= 8; j--) {
        const tok = tokens[j]!;
        if (tok.kind !== 'word') return false;
        const w = lower(tok);
        if (CLAUSE_BREAK.has(w) || ['comment', 'pourquoi', 'combien', 'lequel', 'laquelle', 'quel', 'quelle', 'ce', 'et', 'ou', "qu'"].includes(w)) return false;
        const an = of(tok);
        if (!an.length) continue;
        if ((j === 0 || tokens[j - 1]!.kind === 'punct') && j === i - 1 && an.every(pastParticiple)) return true;
        // « vit » est aussi un nom rarissime : les lectures de fréquence négligeable ne comptent pas.
        const usual = an.filter((a) => (a.frequency ?? 0) >= Math.max(...an.map((x) => x.frequency ?? 0)) - 2);
        if (usual.every((a) => isVerb(a) && FINITE.has(a.mood ?? ''))) {
          if (SUBJECT_CLITICS.has(w)) return false;
          // « Celui qui sait a la solution » : verbe d'une relative, « a » peut être le verbe principal.
          return !tokens.slice(Math.max(0, j - 6), j).some((x) => x.kind === 'word' && ['qui', 'que', "qu'", 'dont', 'où'].includes(lower(x)));
        }
      }
      return false;
    };
    const finiteWithin = (from: number, span: number) => {
      for (let j = from; j < tokens.length && j < from + span; j++) {
        const tok = tokens[j]!;
        if (tok.kind === 'punct') return false;
        if (possibleVerb(tok)) return true;
      }
      return false;
    };
    const ouRelative = (i: number, cur: Token, prev: Token | undefined, next: Token): 'sure' | 'maybe' | undefined => {
      const p = lower(prev);
      const n = lower(next);
      if (p === 'mesure' && ['la', 'à'].includes(lower(word(i - 2)))) return 'sure';
      if (p === 'et' && prev && /^ $/u.test(ctx.text.slice(prev.end, cur.start))) return 'maybe';
      if (initial.has(cur) && cur.text === 'Ou') {
        const sentence = ctx.text.slice(cur.start, sentenceEnd(cur));
        // « Ou le film a-t-il été tourné ? » ; mais « Ou bien… », « Ou s'agit-il de… ? » (alternative).
        if ((NOUN_MARKERS.has(n) || capitalized(next)) && /\?\s*$/u.test(sentence) && /\p{L}-(?:t-)?(?:il|elle|on|ils|elles)\b/u.test(sentence)) return 'maybe';
        return undefined;
      }
      const subjectStart = ['il', 'elle', 'on', 'ils', 'elles', 'je', "j'", 'nous', 'vous', 'tu'].includes(n) || NOUN_MARKERS.has(n) || capitalized(next);
      if (prev && of(prev).some((a) => ['savoir', 'ignorer', 'demander', 'comprendre', 'deviner', 'chercher'].includes(a.lemma) && isVerb(a)) && subjectStart && finiteWithin(i + 2, 4)) return 'maybe';
      const commonNoun = prev !== undefined && !capitalized(prev) && of(prev).some((a) => a.pos === 'noun') && !of(prev).some((a) => isVerb(a) && FINITE.has(a.mood ?? ''));
      if (commonNoun && capitalized(next) && !initial.has(next) && finiteWithin(i + 2, 2)) return 'maybe';
      // « à Londres ou il fonde », « une seigneurie proche de Dijon ou il s'installe », « une zone ou le
      // signal est » : nom (de lieu) puis proposition à sujet pronom → relatif « où ».
      const properNoun = prev !== undefined && capitalized(prev) && !initial.has(prev) && !of(prev).some((a) => isVerb(a));
      // Pas « ou se cachaient », « ou s'ils » (verbes ou propositions coordonnés).
      const pronounSubject = ['il', 'elle', 'ils', 'elles', "l'on", 'nous', 'vous'].includes(n);
      const pureNoun = commonNoun && !of(prev).some((a) => isVerb(a) || a.pos === 'adjective');
      if ((properNoun || pureNoun) && pronounSubject && finiteWithin(i + 2, 3) && !['ne', "n'"].includes(lower(word(i + 2)))) return 'maybe';
      // « là ou la terre est riche », « n'importe ou, n'importe quand »
      if (p === 'là' && !['là', 'ici', 'ailleurs', 'là-bas', 'pas', 'non'].includes(n) && (subjectStart || ['se', "s'"].includes(n))) return 'maybe';
      // « à Lyon, ou il enseigne », « en Égypte, ou des officiers se mutinent » : lieu, virgule, proposition.
      const comma = tokens[i - 1]?.text === ',' ? word(i - 2) : undefined;
      const place = comma ?? prev;
      const placeIsProper = Boolean(place && capitalized(place) && !initial.has(place) && !of(place).some((a) => isVerb(a)));
      const locative = placeIsProper && ['à', 'au', 'aux', 'en', 'dans', 'de', 'du', "d'", 'des', 'vers', 'pour', 'chez'].some((w) => [lower(word(i - (comma ? 3 : 2))), lower(word(i - (comma ? 4 : 3)))].includes(w));
      if (comma && locative && pronounSubject && finiteWithin(i + 2, 3)) return 'maybe';
      // « … sur plusieurs étages ou se trouvent… » : verbe réfléchi sans sujet.
      if (['se', "s'"].includes(n) && (pureNoun || placeIsProper) && !comma && of(word(i + 2)).some((a) => isVerb(a) && FINITE.has(a.mood ?? '')) && !tokens.slice(Math.max(0, i - 12), i).some((x) => ['se', "s'"].includes(lower(x)))) return 'maybe';
      // « une course ou chaque équipe court » : après un verbe déjà conjugué, un groupe sujet suivi de son verbe.
      if ((pureNoun || locative) && NOUN_MARKERS.has(n) && !['des', 'du', 'au', 'aux'].includes(n)) {
        let k = i + 2;
        while (k < i + 5 && word(k) && !of(word(k)).some((a) => a.pos === 'noun')) k++;
        const verb = word(k + 1);
        const analyses = of(verb);
        const before = tokens.slice(Math.max(0, i - 25), i);
        const cut = before.map((x) => x.kind === 'punct' && /[.;:!?]/u.test(x.text)).lastIndexOf(true);
        const clause = before.slice(cut + 1);
        const surelyVerb = (list: typeof analyses): boolean => list.length > 0 && list.every((a) => isVerb(a) && FINITE.has(a.mood ?? ''));
        const certain = surelyVerb(analyses) || ['est', 'était', 'a', 'avait', 'sont', 'étaient', 'ont', 'avaient', 'fut', 'peut', 'doit'].includes(lower(verb));
        if (certain && clause.some((x) => x.kind === 'word' && (surelyVerb(of(x)) || ['est', 'a'].includes(lower(x)))) && !clause.some((x) => ['si', "s'", 'soit', 'que', "qu'", 'qui', 'quel', 'quelle', 'quels', 'quelles'].includes(lower(x)))) return 'maybe';
      }
      return undefined;
    };
    const found: Found[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const cur = word(i);
      if (!cur) continue;
      const key = lower(cur);
      const prev = word(i - 1);
      const p = lower(prev);
      // « de 9h a 11h30 », « du 3 a 5 mai » : intervalle entre deux nombres → « à ».
      if (cur.text === 'a' && /^\d/u.test(tokens[i - 1]?.text ?? '') && /^\d/u.test(tokens[i + 1]?.text ?? '') && ['de', 'du', 'entre'].some((d) => [lower(tokens[i - 2]), lower(tokens[i - 3])].includes(d))) {
        found.push({ token: cur, replacement: 'à', subId: 'A_SANS_SUJET', ...A_GRAVE_TEXT, confident: false });
        continue;
      }
      // « s'élève a 96,3 % », « fixé a 3 % » : verbe ou adjectif + « a » + nombre → « à ».
      if (cur.text === 'a' && tokens[i + 1]?.kind === 'number' && (withoutSubject(i) || governsA(word(i - 1)) || (["s'", 'se'].includes(lower(word(i - 2))) && of(word(i - 1)).some((a) => isVerb(a) && FINITE.has(a.mood ?? ''))))) {
        found.push({ token: cur, replacement: 'à', subId: 'A_SANS_SUJET', ...A_GRAVE_TEXT, confident: false });
        continue;
      }
      const next = word(i + 1);
      if (!next || !glued(cur, next)) continue;
      const n = lower(next);
      // « lui » est aussi le participe de « luire », « su » celui de « savoir » au sens rare : on
      // écarte les pronoms, qui ne sont jamais le participe cherché ici.
      const nextAnalyses = PRONOUN_FORMS.has(n) ? of(next).filter((a) => a.pos === 'pronoun') : of(next);

      // « s'est-à-dire » → « c'est-à-dire ».
      if (key === "s'" && /^est-à-dire$/u.test(n)) {
        found.push({ token: cur, replacement: preserveCase(cur.text, 'c' + cur.text.slice(1)), subId: 'C_EST', ...C_EST_TEXT, confident: true });
        continue;
      }
      // « s'est une erreur », « S'est à prendre » → « c'est ».
      if (key === "s'" && (n === 'est' || n === 'était')) {
        const after = word(i + 2);
        const a = lower(after);
        // « il s'était imbu », « À la garde ! s'était écrié mon grand-père » : réfléchi.
        if (['il', 'elle', 'on', 'qui', 'ils', 'elles', 'ne', "n'"].includes(p) || participleAhead(i + 2)) {
          continue;
        }
        if (initial.has(cur)) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'c' + cur.text.slice(1)), subId: 'C_EST', ...C_EST_TEXT, confident: true });
        } else if (after && glued(next, after)) {
          const det = AFTER_C_EST.has(a) && !(a === 'le' && ['plus', 'mieux', 'moins'].includes(lower(word(i + 3))));
          const aInf = a === 'à' && (TONIC.has(lower(word(i + 3))) || of(word(i + 3)).some(infinitive));
          const gerund = a === 'en' && of(word(i + 3)).some(presentParticiple);
          // « s'est bête », « s'est parce que », « s'est Alissa qui… » : « s'est » réfléchi est toujours
          // suivi d'un participe (« s'est levé ») ; sans participe dans les mots qui suivent → « c'est ».
          const afterAnalyses = of(after);
          const noParticiple =
            !afterAnalyses.some((x) => pastParticiple(x) || isVerb(x)) &&
            (capitalized(after) || C_EST_FOLLOWERS.has(a) || (afterAnalyses.some((x) => x.pos === 'adjective') && afterAnalyses.every((x) => ['adjective', 'adverb', 'conjunction', 'noun', 'determiner', 'pronoun'].includes(x.pos ?? ''))) ||
              (afterAnalyses.length > 0 && afterAnalyses.every((x) => x.pos === 'adverb' || x.pos === 'conjunction')));
          if ((det || aInf || gerund || noParticiple) && !participleAhead(i + 3) && !participleAhead(i + 2)) {
            found.push({ token: cur, replacement: preserveCase(cur.text, 'c' + cur.text.slice(1)), subId: 'C_EST', ...C_EST_TEXT, confident: false });
          }
        }
        continue;
      }

      // ou → où : « dans la mesure ou », « et ou son frère élevait », « Ou le film a-t-il été tourné ? »,
      // « je sais ou ils sont », « une escarpolette ou se balançait », « la maison ou Pierre vivait ».
      if (key === 'ou') {
        const ou = ouRelative(i, cur, prev, next);
        if (ou) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'où'), subId: 'OU_RELATIF', ...OU_TEXT, ...(ou === 'sure' ? {} : { confident: false }) });
          continue;
        }
      }

      // « Né a Nancy », « vit a Seattle » : devant un nom propre, seul « a » est examiné.
      if (capitalized(next) && !initial.has(next) && !(cur.text === 'a' && clauseHasVerb(i))) continue;

      // « ça mère », « ça haute sainteté » → « sa ».
      if (key === 'ça' && p !== 'comme' && nextAnalyses.length > 0) {
        // Lecture verbale rare (« valise » : valiser) : tolérée après une préposition ou un verbe
        // (« prenant ça valise », « aux pieds de ça mère »), où « ça » + verbe est impossible.
        const governed = PREPOSITIONS.has(p) || (prev !== undefined && of(prev).some((a) => isVerb(a) && (FINITE.has(a.mood ?? '') || a.mood === 'participle')) && !of(prev).some((a) => a.pos === 'noun'));
        // « Je trouve ça grotesque » : « ça » complément d'un verbe attributif, l'adjectif est attribut.
        if (of(prev).some((a) => ['trouver', 'juger', 'rendre', 'croire', 'estimer', 'considérer', 'penser', 'dire', 'appeler', 'laisser'].includes(a.lemma)) && nextAnalyses.some((a) => a.pos === 'adjective')) continue;
        const nominal = nextAnalyses.every((a) => a.pos === 'noun' || a.pos === 'adjective' || (governed && isVerb(a)));
        const feminineSingular = nextAnalyses.some((a) => (a.gender === 'f' || a.gender === 'e') && (a.number === 's' || a.number === 'i'));
        if (nominal && feminineSingular) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'sa'), subId: 'CA_SA',
            message: { fr: 'Devant un nom, il faut le déterminant possessif « sa » (« sa mère »).', en: 'Use the possessive “sa” before a noun.' },
            short: { fr: 'Confusion ça/sa', en: 'ça/sa' },
          });
        }
        continue;
      }
      // « sa remonte » → « ça ».
      if (key === 'sa' && nextAnalyses.length > 0 && nextAnalyses.every((a) => isVerb(a) && FINITE.has(a.mood ?? ''))) {
        found.push({
          token: cur, replacement: preserveCase(cur.text, 'ça'), subId: 'SA_CA',
          message: { fr: '« sa » est un déterminant possessif ; devant un verbe, il faut le pronom « ça ».', en: 'Use the pronoun “ça” before a verb.' },
          short: { fr: 'Confusion sa/ça', en: 'sa/ça' },
        });
        continue;
      }

      // « Les études son indispensables », « son classés », « son une classe » → « sont ».
      // « de son pas », « dans son coin », « une bande son » : déterminant ou nom, pas le verbe.
      if (key === 'son' && !DETERMINERS_BEFORE_NOUN.has(p) && p !== 'en' && !PREPOSITIONS.has(p) && !['dans', 'en', 'bande', 'du', 'au', 'par'].includes(p)) {
        const plural = nextAnalyses.length > 0 && nextAnalyses.every((a) => a.number === 'p');
        const participle = nextAnalyses.length > 0 && nextAnalyses.some(pastParticiple) && !nextAnalyses.some((a) => a.pos === 'noun');
        // « Ses pouvoirs son donc plus développés » : sujet pluriel juste avant, adverbe après.
        const pluralSubject = p === 'ils' || p === 'elles' || (of(prev).length > 0 && of(prev).every((a) => a.pos === 'noun' && a.number === 'p'));
        const adverb = nextAnalyses.length > 0 && nextAnalyses.every((a) => a.pos === 'adverb' || a.pos === 'conjunction');
        // « Je reconnais son pas » : déterminant + nom après un verbe.
        const afterVerb = n === 'pas' && of(prev).some((a) => isVerb(a)) && !['ils', 'elles'].includes(p);
        // « Des marées son présentes », « Les gestes son vagues » : sujet pluriel et attribut au pluriel.
        const attributes = nextAnalyses.filter((a) => a.pos === 'adjective' || a.pos === 'noun' || pastParticiple(a));
        const pluralAttribute = pluralSubject && attributes.length > 0 && attributes.every((a) => a.number === 'p') && attributes.some((a) => a.pos === 'adjective' || pastParticiple(a));
        if (!afterVerb && (plural || participle || pluralAttribute || AFTER_SONT.has(n) || (pluralSubject && adverb))) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'sont'), subId: 'SON_SONT',
            message: { fr: 'Il s’agit du verbe être au pluriel : « sont » (« ils sont partis »).', en: 'Use the verb “sont”.' },
            short: { fr: 'Confusion son/sont', en: 'son/sont' },
          });
        }
        continue;
      }
      // « siffla sont chien », « sont intention », « Sont frère » → « son » : « sont » n'est jamais suivi
      // d'un nom singulier seul (sauf « sont légion », « sont fonction de »…).
      const nounLemmas = new Set(nextAnalyses.filter((a) => a.pos === 'noun').map((a) => a.lemma));
      if (key === 'sont' && nounLemmas.size > 0 && nextAnalyses.every((a) => (a.pos === 'noun' || (a.pos === 'adjective' && nounLemmas.has(a.lemma))) && a.number === 's') && !SONT_NOUNS.has(n) && !['de', "d'", 'du', 'des', 'et', 'ou', 'à', 'chose'].includes(lower(word(i + 2)))) {
        const gender = new Set(nextAnalyses.map((a) => a.gender));
        if (!gender.has('f') || /^[aeiouyéèêâîôûœh]/iu.test(n)) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'son'), subId: 'SONT_SON',
            message: { fr: 'Devant un nom, il faut le déterminant possessif « son ».', en: 'Use the possessive “son” before a noun.' },
            short: { fr: 'Confusion son/sont', en: 'son/sont' }, confident: false,
          });
          continue;
        }
      }
      // « accrocha sont chapeau » → « son ».
      if (key === 'sont' && prev && (PREPOSITIONS.has(p) || (of(prev).some((a) => isVerb(a) && FINITE.has(a.mood ?? '')) && !of(prev).some((a) => a.pos === 'noun' || a.pos === 'pronoun')))) {
        const noun = nextAnalyses.length > 0 && nextAnalyses.every((a) => a.pos === 'noun') && nextAnalyses.some((a) => a.number === 's' && a.gender !== 'f');
        if (noun) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'son'), subId: 'SONT_SON',
            message: { fr: 'Devant un nom, il faut le déterminant possessif « son ».', en: 'Use the possessive “son” before a noun.' },
            short: { fr: 'Confusion son/sont', en: 'son/sont' },
          });
        }
        continue;
      }

      // « la collectivité peu proposer », « il ne peu être » → « peut ».
      if (key === 'peu' && prev && !PEU_BEFORE.has(p)) {
        const subject = ['il', 'elle', 'on', 'qui', 'ça', 'cela', 'ceci', 'ne', "n'", 'tout'].includes(p) || capitalized(prev) || (of(prev).some((a) => a.pos === 'noun' && a.number !== 'p') && !of(prev).some((a) => isVerb(a) && FINITE.has(a.mood ?? '')));
        let j = i + 1;
        while (j < tokens.length && j - i <= 3 && word(j) && (SKIP_BEFORE_INFINITIVE.has(lower(word(j))) || of(word(j)).every((a) => a.pos === 'adverb') && of(word(j)).length > 0)) j++;
        const target = word(j);
        const targetAnalyses = of(target);
        if (subject && target && targetAnalyses.some(infinitive) && !targetAnalyses.some((a) => isVerb(a) && FINITE.has(a.mood ?? ''))) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'peut'), subId: 'PEU_PEUT',
            message: { fr: 'Devant un infinitif, il s’agit du verbe pouvoir : « peut ».', en: 'Use the verb “peut”.' },
            short: { fr: 'Confusion peu/peut', en: 'peu/peut' }, confident: false,
          });
        }
        continue;
      }
      // « quelque peut », « des territoires peut denses » → « peu ».
      if (key === 'peut') {
        const adverbial = ['quelque', 'un', 'très', 'trop', 'si', 'assez', 'fort'].includes(p);
        const adjective =
          nextAnalyses.length > 0 &&
          nextAnalyses.every((a) => a.pos === 'adjective' || pastParticiple(a)) &&
          !of(word(i + 2)).some(infinitive) &&
          !['il', 'elle', 'on', 'qui', 'ça', 'cela', 'ne', "n'"].includes(p);
        if (adverbial || adjective) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'peu'), subId: 'PEUT_PEU',
            message: { fr: 'Devant un adjectif, il s’agit de l’adverbe « peu » (« peu dense »).', en: 'Use the adverb “peu”.' },
            short: { fr: 'Confusion peu/peut', en: 'peu/peut' }, ...(adverbial ? {} : { confident: false }),
          });
        }
        continue;
      }

      // « ces gens on commencé » → « ont ».
      if (key === 'on' && nextAnalyses.some(pastParticiple) && !nextAnalyses.some(finite3s) && p !== 'en') {
        found.push({
          token: cur, replacement: preserveCase(cur.text, 'ont'), subId: 'ON_ONT',
          message: { fr: 'Devant un participe passé, il faut l’auxiliaire avoir : « ont ».', en: 'Use the auxiliary “ont” before a past participle.' },
          short: { fr: 'Confusion on/ont', en: 'on/ont' },
        });
        continue;
      }
      // « Ont remonta en voiture » → « on ».
      // « la solidarité qu'ont entre elles les parties » : inversion du sujet après « que ».
      if (key === 'ont' && p !== 'ils' && p !== 'elles' && p !== "qu'" && p !== 'que' && nextAnalyses.length > 0 && nextAnalyses.some(finite3s) && !nextAnalyses.some((a) => pastParticiple(a) || a.pos === 'noun' || a.pos === 'adjective')) {
        found.push({
          token: cur, replacement: preserveCase(cur.text, 'on'), subId: 'ONT_ON',
          message: { fr: 'Devant un verbe conjugué, il faut le pronom « on ».', en: 'Use the pronoun “on” before a conjugated verb.' },
          short: { fr: 'Confusion on/ont', en: 'on/ont' },
        });
        continue;
      }

      // « Ont y retrouve », « Ont la loue » : un pronom complément puis un verbe conjugué → « on ».
      if (key === 'ont' && initial.has(cur) && ['y', 'le', 'la', 'les', "l'", 'ne', "n'", 'se', "s'"].includes(n)) {
        const verb = of(word(i + 2));
        if (verb.some(finite3s) && !verb.some((a) => pastParticiple(a) || a.pos === 'noun' || a.pos === 'adjective')) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'on'), subId: 'ONT_ON',
            message: { fr: 'Devant un verbe conjugué, il faut le pronom « on ».', en: 'Use the pronoun “on” before a conjugated verb.' },
            short: { fr: 'Confusion on/ont', en: 'on/ont' }, confident: false,
          });
          continue;
        }
      }

      // « reste a voir » → « à » ; « A quel moment » en tête de phrase → « À ».
      if (cur.text === 'a' || cur.text === 'A') {
        const subject = SUBJECT_CLITICS.has(p) || p === 'ce' || p === "c'" || p === 'il';
        const inf = nextAnalyses.length > 0 && nextAnalyses.every(infinitive);
        if (cur.text === 'A' && initial.has(cur) && !nextAnalyses.some(pastParticiple)) {
          // « A noter », « A quel moment » : accent sur la majuscule, recommandé mais pas toujours mis.
          found.push({ token: cur, replacement: 'À', subId: 'A_MAJUSCULE', ...A_GRAVE_TEXT, confident: false });
        } else if (inf && !subject) {
          // « L'équipe a manger » : « à manger » ou « a mangé » ? Si le mot d'avant peut être un
          // sujet, les deux lectures sont proposées et l'utilisateur choisit.
          const maybeSubject = prev !== undefined && (capitalized(prev) || of(prev).some((a) => a.pos === 'noun' || a.pos === 'proper-noun' || a.pos === 'pronoun'));
          // « Le décret du 29 octobre 2021 a fixer », « (CHMP) a estimer », « la Russie, …, a activer » :
          // le verbe principal manque encore, « a fixé » passe devant.
          const before = tokens[i - 1];
          const missingVerb = before !== undefined && /er$/u.test(next.text) && (before.kind === 'number' || /^[,)»"”]$/u.test(before.text) || (maybeSubject && !verbBefore(i)));
          if ((maybeSubject || missingVerb) && /er$/u.test(next.text)) {
            const preposition = `${preserveCase(cur.text, 'à')} ${next.text}`;
            const participle = `${cur.text} ${next.text.slice(0, -2)}é`;
            const [first, second] = missingVerb ? [participle, preposition] : [preposition, participle];
            found.push({ token: cur, end: next, replacement: first, more: [second], subId: 'A_INFINITIF', ...A_GRAVE_TEXT, confident: false });
          } else {
            found.push({ token: cur, replacement: preserveCase(cur.text, 'à'), subId: 'A_INFINITIF', ...A_GRAVE_TEXT, ...(maybeSubject ? { confident: false } : {}) });
          }
        } else if (cur.text === 'a' && !subject && ['la', "l'"].includes(n) && A_LOCUTION_NOUNS.has(lower(word(i + 2))) && ['de', 'du', 'des', "d'"].includes(lower(word(i + 3)))) {
          // « a la suite de », « a l'issue des », « a l'échelle de » : locution prépositive → « à ».
          found.push({ token: cur, replacement: 'à', subId: 'A_SANS_SUJET', ...A_GRAVE_TEXT, confident: false });
        } else if (cur.text === 'a' && prev && !subject && !nextAnalyses.some(pastParticiple) && (fixedPhrase(i) || clauseHasVerb(i))) {
          // « Il vit actuellement a Seattle », « Né a Nancy », « par rapport a » : la proposition a déjà
          // son verbe, ou la locution n'admet que « à ».
          found.push({ token: cur, replacement: 'à', subId: 'A_PROPOSITION', ...A_GRAVE_TEXT, confident: false });
        } else if (cur.text === 'a' && prev && !subject && !nextAnalyses.some(pastParticiple) && (!nextAnalyses.some((a) => a.pos === 'adverb') || nextAnalyses.some((a) => a.pos === 'determiner') || (nextAnalyses.every((a) => a.pos === 'adverb') && of(word(i + 2)).some(infinitive))) && !(nextAnalyses.length === 0 && ctx.foreignSpeller?.isCorrect(next.text)) && (withoutSubject(i) || governsA(prev))) {
          // « Je suis a cheval », « aboutissant a une », « comme a Fongueusemare », « 16,1 a Paris »,
          // « des élèves a l'allemand » : rien avant « a » ne peut être son sujet → « à ».
          found.push({ token: cur, replacement: 'à', subId: 'A_SANS_SUJET', ...A_GRAVE_TEXT, confident: false });
        }
        continue;
      }
      // « Elle nous à écrit », « elle n'en à pas » → « a ».
      if (key === 'à') {
        // « le cahier des charges à été publié » : « à été » est presque toujours « a été ».
        if (n === 'été' && (prev || /^[\d"»”)]/u.test(tokens[i - 1]?.text ?? '')) && !['de', "d'", 'du', 'printemps', 'automne', 'hiver', 'en', 'cet', "l'"].includes(p)) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'a'), subId: 'A_AVOIR', ...A_AVOIR_TEXT, confident: false });
          continue;
        }
        // « La France à enfin sécurisé », « le Gouvernement à par ailleurs étendu », « à fait développer » :
        // sujet nominal, adverbe(s), puis participe passé → « a ».
        const nominalSubject = (prev !== undefined && (capitalized(prev) || of(prev).some((a) => a.pos === 'noun')) && !BEFORE_A_PREPOSITION.has(p) && !of(prev).some((a) => isVerb(a) && FINITE.has(a.mood ?? '') && !['noun'].includes(a.pos ?? ''))) || /^\d{4}$/u.test(tokens[i - 1]?.text ?? '');
        if (nominalSubject) {
          let j = i + 1;
          const skipped: string[] = [];
          while (j < tokens.length && j <= i + 4 && word(j)) {
            const w = lower(word(j));
            const an = of(word(j));
            if (['par', 'ailleurs', "d'", 'certes', 'enfin', 'également', 'aussi', 'déjà', 'récemment', 'notamment', 'toutefois', 'cependant', 'pourtant', 'donc', 'ainsi', 'largement', 'fortement', 'publiquement', 'officiellement', 'progressivement'].includes(w) || (an.length > 0 && an.every((a) => a.pos === 'adverb') && /ment$/u.test(w))) { skipped.push(w); j++; continue; }
            break;
          }
          const target = word(j);
          const ta = of(target);
          const adverbThenParticiple = skipped.length > 0 && !(skipped.length === 1 && ['par', "d'"].includes(skipped[0]!)) && ta.some(pastParticiple) && !ta.some((a) => a.pos === 'noun' || (isVerb(a) && a.mood === 'infinitive'));
          const faitInfinitive = j === i + 1 && n === 'fait' && p !== 'tout' && of(word(i + 2)).some(infinitive);
          const participleAfterNumber = j === i + 1 && /^\d{4}$/u.test(tokens[i - 1]?.text ?? '') && nextAnalyses.some(pastParticiple) && !nextAnalyses.some((a) => a.pos === 'noun');
          if (adverbThenParticiple || faitInfinitive || participleAfterNumber) {
            found.push({ token: cur, replacement: preserveCase(cur.text, 'a'), subId: 'A_AVOIR', message: { fr: '« à » est une préposition ; ici, il faut le verbe avoir : « a ».', en: 'Use the verb “a”, not the preposition “à”.' }, short: { fr: 'Confusion a/à', en: 'a/à' }, confident: false });
            continue;
          }
        }
        // « à coté » (pour « à côté »), « à due concurrence » : préposition, la faute est ailleurs.
        if (n === 'coté' || n === 'due' || n === 'dû') continue;
        // « commence à mangé » : après un verbe, « à » introduit un infinitif mal écrit (FR_INFINITIF).
        const prevVerb = prev !== undefined && !SUBJECT_CLITICS.has(p) && of(prev).some(isVerb) && !of(prev).some((a) => a.pos === 'noun' || a.pos === 'pronoun');
        if (prevVerb) continue;
        const pp = nextAnalyses.some(pastParticiple);
        const ppOnly = pp && !nextAnalyses.some((a) => a.pos === 'noun' || a.pos === 'preposition');
        const negation = NEGATION_WORDS.has(n) && (p === "n'" || ((p === 'en' || p === 'y') && lower(word(i - 2)) === "n'"));
        const sure = (pp && SUBJECT_CLITICS.has(p)) || negation;
        if (sure || (ppOnly && prev && !BEFORE_A_PREPOSITION.has(p))) {
          const text = { message: { fr: '« à » est une préposition ; ici, il faut le verbe avoir : « a ».', en: 'Use the verb “a”, not the preposition “à”.' }, short: { fr: 'Confusion a/à', en: 'a/à' } };
          // « La statue à conservé » : « a conservé » ou « à conserver » ? Sans sujet clair, les deux.
          if (!sure && /é$/u.test(next.text)) {
            found.push({ token: cur, end: next, replacement: `${preserveCase(cur.text, 'a')} ${next.text}`, more: [`${cur.text} ${next.text.slice(0, -1)}er`], subId: 'A_AVOIR', ...text, confident: false });
          } else {
            found.push({ token: cur, replacement: preserveCase(cur.text, 'a'), subId: 'A_AVOIR', ...text, ...(sure ? {} : { confident: false }) });
          }
        }
        continue;
      }

      // « celle qui et en pension », « il et probable » → « est ».
      // « elle », « cela » peuvent être compléments (« d'elle et de sa mère ») : seulement il, on, qui.
      // « Elle et évaluée » : « elle » sujet en tête de phrase (pas « d'elle et de sa mère »).
      if (key === 'et' && (['il', 'on', 'qui'].includes(p) || (p === 'elle' && prev !== undefined && initial.has(prev))) && nextAnalyses.length > 0) {
        const before = lower(word(i - 2));
        if (['et', 'ou', 'ni', 'avec', 'pour', 'à', 'de', 'entre'].includes(before)) continue;
        const ok = n === 'en' || nextAnalyses.some((a) => pastParticiple(a) || a.pos === 'adjective' || a.pos === 'adverb' || a.pos === 'preposition' || a.pos === 'determiner');
        // « Il et le seul » : « le » déterminant, pas pronom.
        const determiner = nextAnalyses.some((a) => a.pos === 'determiner');
        // « Elle et son mari furent » : avec « elle », seul un attribut adjectif ou participe tranche.
        if (p === 'elle' && !nextAnalyses.every((a) => pastParticiple(a) || a.pos === 'adjective' || a.pos === 'adverb')) continue;
        const blocked = n !== 'en' && nextAnalyses.some((a) => (a.pos === 'pronoun' && !determiner) || a.pos === 'conjunction' || (isVerb(a) && FINITE.has(a.mood ?? '')));
        if (ok && !blocked) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'est'), subId: 'ET_EST', ...ET_EST_TEXT });
          continue;
        }
      }
      // « Quelle et la population ? », « L'accueil y et chaleureux », « Le menu du jour et à 15 € » :
      // phrase sans aucun verbe conjugué possible, « et » suivi d'un attribut → « est ».
      if (key === 'et') {
        if (['quel', 'quelle', 'quels', 'quelles'].includes(p)) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'est'), subId: 'ET_EST_PHRASE', ...ET_EST_TEXT, confident: false });
          continue;
        }
        // Attribut : adjectif ou participe passé seul (« et chaleureux », « et régi ») ; pas « et à », « et en ».
        const adjectiveLemmas = new Set(nextAnalyses.filter((a) => a.pos === 'adjective').map((a) => a.lemma));
        const attribute =
          nextAnalyses.length > 0 && nextAnalyses.every((a) => pastParticiple(a) || a.pos === 'adjective' || a.pos === 'adverb' || (a.pos === 'noun' && adjectiveLemmas.has(a.lemma)));
        const coordinated = of(prev).some((a) => a.pos === 'adjective' || pastParticiple(a) || a.pos === 'adverb');
        if (attribute && !coordinated && clauseWithoutVerb(i)) {
          found.push({ token: cur, replacement: preserveCase(cur.text, 'est'), subId: 'ET_EST_PHRASE', ...ET_EST_TEXT, confident: false });
        } else if (
          properSubject(i) ||
          (!coordinated && subjectClause(i) && (predicateAfterEt(i) || adverbThenAttribute(i))) ||
          // « des pays voisins et également préoccupante » : pluriel puis singulier, pas une coordination.
          (of(prev).length > 0 && of(prev).every((a) => a.number === 'p') && subjectClause(i) && adverbThenAttribute(i))
        ) {
          // « La mission et en cours », « Le Gouvernement et attentif à… », « Cette modalité et plébiscitée » :
          // sujet singulier en tête de proposition sans verbe, puis attribut ou participe → « est ».
          found.push({ token: cur, replacement: preserveCase(cur.text, 'est'), subId: 'ET_EST_PHRASE', ...ET_EST_TEXT, confident: false });
        }
        continue;
      }

      // « par ou passer », « d'ou vient-il », « la brochure ou il parlait » → « où ».
      if (key === 'ou') {
        const relative = (() => {
          if (p === "d'" || p === "jusqu'" || p === 'par') return true;
          let k = ['il', 'elle', 'on', 'ils', 'elles', 'je', "j'", 'nous', 'vous', 'tu'].includes(n) ? i + 2 : n === "l'" && lower(word(i + 2)) === 'on' ? i + 3 : -1;
          while (k > 0 && k < i + 6 && OBJECT_CLITICS.has(lower(word(k)))) k++;
          const subject = k > 0 ? word(k) : undefined;
          const verb = subject ?? (initial.has(cur) ? next : undefined);
          const verbAnalyses = verb ? of(verb.text.includes('-') ? { ...verb, text: verb.text.split('-')[0]! } : verb) : [];
          if (!verbAnalyses.some((a) => isVerb(a) && FINITE.has(a.mood ?? ''))) return false;
          if (initial.has(cur)) return subject === undefined && /\?\s*$/u.test(ctx.text.slice(cur.start, sentenceEnd(cur)));
          const prevAnalyses = of(prev);
          return prevAnalyses.length > 0 && prevAnalyses.some((a) => a.pos === 'noun') && !prevAnalyses.some((a) => isVerb(a) && FINITE.has(a.mood ?? ''));
        })();
        if (relative) {
          found.push({
            token: cur, replacement: preserveCase(cur.text, 'où'), subId: 'OU_RELATIF',
            message: { fr: 'Pour indiquer le lieu ou le moment (« la ville où il vit »), on écrit « où ».', en: 'Use “où” (where).' },
            short: { fr: 'Confusion ou/où', en: 'ou/où' }, confident: false,
          });
        }
        continue;
      }
    }
    return found.map(
      (f): RuleHit => ({
        offset: f.token.start,
        length: (f.end ?? f.token).end - f.token.start,
        message: t(f.message, ctx.base),
        shortMessage: t(f.short, ctx.base),
        replacements: [f.replacement, ...(f.more ?? [])].map((r) => r.replace(/'/g, ctx.apostrophe)),
        subId: f.subId,
        ...(f.confident === undefined ? {} : { confident: f.confident }),
      }),
    );
  },
};

const SKIP_BEFORE_INFINITIVE = new Set(['se', "s'", 'me', "m'", 'te', "t'", 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en', 'nous', 'vous', 'pas', 'plus', 'jamais', 'donc', 'également', 'aussi', 'toujours', 'encore', 'bien', 'outre', 'ainsi']);
const C_EST_FOLLOWERS = new Set(['parce', 'pour', 'que', "qu'", 'si', 'là', 'ici', 'ça', 'cela', 'ce', 'vrai', 'faux', 'comme', 'pourquoi', 'quand', 'lorsque', 'moi', 'toi', 'lui', 'elle', 'eux', 'nous', 'vous', 'tout', 'rien', 'peut-être', 'dommage', 'fini', 'normal', 'possible', 'impossible']);
const OU_TEXT = {
  message: { fr: 'Pour indiquer le lieu ou le moment (« la ville où il vit »), on écrit « où ».', en: 'Use “où” (where).' },
  short: { fr: 'Confusion ou/où', en: 'ou/où' },
};
const A_AVOIR_TEXT = { message: { fr: '« à » est une préposition ; ici, il faut le verbe avoir : « a ».', en: 'Use the verb “a”, not the preposition “à”.' }, short: { fr: 'Confusion a/à', en: 'a/à' } };
const SONT_NOUNS = new Set(['autre', 'inférieur', 'supérieur', 'égal', 'pareil', 'jour', 'nuit', 'légion', 'partie', 'fonction', 'cause', 'source', 'objet', 'question', 'monnaie', 'affaire', 'gage', 'signe', 'témoin', 'preuve', 'mode', 'vrai', 'faux', 'bien', 'mal']);
const PEU_BEFORE = new Set(['un', 'très', 'trop', 'si', 'assez', 'bien', 'quelque', 'fort', 'à', 'de', "d'", 'pour', 'sous', 'depuis', 'avant', 'tant', 'aussi', 'plus', 'moins', 'pas', 'or', 'mais', 'et', 'ou', 'que', "qu'", 'peu', 'si', 'encore', 'déjà', 'souvent', 'parfois', 'trop', 'combien']);
const NOUN_MARKERS = new Set(['le', 'la', 'les', "l'", 'un', 'une', 'des', 'du', 'au', 'aux', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'leur', 'leurs', 'notre', 'nos', 'votre', 'vos', 'chaque', 'quelque', 'quelques']);
const OBJECT_CLITICS = new Set(['me', "m'", 'te', "t'", 'se', "s'", 'nous', 'vous', 'lui', 'leur', 'le', 'la', 'les', "l'", 'y', 'en', 'ne', "n'"]);
const CLAUSE_BREAK = new Set(['que', "qu'", 'qui', 'dont', 'où', 'si', "s'", 'quand', 'lorsque', "lorsqu'", 'comme', 'afin', 'parce', 'puisque', "puisqu'", 'car', 'mais', 'et', 'ou']);
const ET_EST_TEXT = {
  message: { fr: 'Il s’agit du verbe être : « est » (« elle est partie »).', en: 'Use the verb “est”.' },
  short: { fr: 'Confusion et/est', en: 'et/est' },
};
const C_EST_TEXT = {
  message: { fr: 'Sans sujet ni participe passé, il s’agit de « c’est » (« c’est une erreur »).', en: 'Use “c’est” here.' },
  short: { fr: 'Confusion c’est/s’est', en: 'c’est/s’est' },
};
const A_GRAVE_TEXT = {
  message: { fr: 'Il s’agit de la préposition « à » (« commencer à croire », « à quel moment »).', en: 'Use the preposition “à”.' },
  short: { fr: 'Confusion a/à', en: 'a/à' },
};
