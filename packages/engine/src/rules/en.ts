import { sentenceInitialWords } from './spelling.ts';
import { regexRule, wordPatternRule, words, type RegexPattern } from './patterns.ts';
import { adjacentWithSpace, lower, preserveCase, type Rule, type RuleHit } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* a / an                                                                                      */
/* ------------------------------------------------------------------------------------------ */
const AN_EXCEPTIONS = /^(?:hour|honest|honou?r|heir|herb)/; // h muet → « an »
const A_EXCEPTIONS = /^(?:uni(?!nform|mport|nterest|ntell)|use|usu|uti|ura|ure|eu|ewe|one|once|ubiq|uku|ufo)/; // son « you » / « w » → « a »
const VOWEL_LETTER_SOUND = /^[aefhilmnorsx]$/i; // lettres épelées commençant par un son voyelle

function needsAn(word: string): boolean {
  const w = word.toLowerCase();
  if (word.length > 1 && word === word.toUpperCase() && /^[A-Z]/.test(word)) {
    return VOWEL_LETTER_SOUND.test(word.charAt(0)); // sigles : « an FBI agent », « a UFO »
  }
  if (AN_EXCEPTIONS.test(w)) return true;
  if (A_EXCEPTIONS.test(w)) return false;
  return /^[aeiou]/.test(w);
}

export const aVsAnRule: Rule = {
  id: 'EN_A_VS_AN',
  description: { en: 'Use of “a” vs. “an”', fr: 'Emploi de « a » / « an »' },
  category: 'MISC',
  issueType: 'grammar',
  languages: ['en'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const article = tokens[i]!;
      const next = tokens[i + 1]!;
      if (article.kind !== 'word' || next.kind !== 'word' || !adjacentWithSpace(ctx, article, next)) continue;
      const a = lower(article);
      if (a !== 'a' && a !== 'an') continue;
      if (/^[a-z]$/i.test(next.text) && a === 'a') continue; // « a b c »
      const expected = needsAn(next.text) ? 'an' : 'a';
      if (expected === a) continue;
      const replacement = preserveCase(article.text, expected);
      hits.push({
        offset: article.start,
        length: article.end - article.start,
        message: expected === 'an'
          ? 'Use “an” instead of “a” if the following word starts with a vowel sound, e.g. “an article”, “an hour”.'
          : 'Use “a” instead of “an” if the following word doesn’t start with a vowel sound, e.g. “a sentence”, “a university”.',
        shortMessage: 'Wrong article',
        replacements: [replacement],
        safe: true,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Pronom « i » en minuscule                                                                   */
/* ------------------------------------------------------------------------------------------ */
export const lowercaseIRule: Rule = {
  id: 'I_LOWERCASE',
  description: { en: 'Lowercase “i” instead of “I”', fr: '« i » minuscule au lieu de « I »' },
  category: 'CASING',
  issueType: 'typographical',
  languages: ['en'],
  check(ctx) {
    return ctx.tokens
      .filter((token) => token.kind === 'word' && /^i(?:['’](?:m|ve|ll|d))?$/.test(token.text))
      .map((token) => ({
        offset: token.start,
        length: token.end - token.start,
        message: 'The personal pronoun “I” should be uppercase.',
        shortMessage: 'Uppercase “I”',
        replacements: ['I' + token.text.slice(1)],
        safe: true,
      }));
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Jours et mois avec majuscule                                                                */
/* ------------------------------------------------------------------------------------------ */
const EN_DAYS_MONTHS = new Set('monday tuesday wednesday thursday friday saturday sunday january february april june july september october november december'.split(' '));

export const daysMonthsCapitalRule: Rule = {
  id: 'EN_DAYS_MONTHS_CAPITAL',
  description: { en: 'Days and months are capitalized', fr: 'Majuscule aux jours et mois (anglais)' },
  category: 'CASING',
  issueType: 'typographical',
  languages: ['en'],
  check(ctx) {
    return ctx.tokens
      .filter((token) => token.kind === 'word' && EN_DAYS_MONTHS.has(token.text))
      .map((token) => ({
        offset: token.start,
        length: token.end - token.start,
        message: 'Days of the week and months are capitalized in English.',
        shortMessage: 'Capitalization',
        replacements: [token.text.charAt(0).toUpperCase() + token.text.slice(1)],
        safe: true,
      }));
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Confusions courantes                                                                        */
/* ------------------------------------------------------------------------------------------ */
export const englishConfusionRule = wordPatternRule({
  id: 'EN_CONFUSION',
  description: { en: 'Commonly confused words (could of, more then, your welcome…)', fr: 'Confusions fréquentes (anglais)' },
  category: 'CONFUSED_WORDS',
  issueType: 'grammar',
  languages: ['en'],
  patterns: [
    {
      subId: 'COULD_OF',
      words: [words('could', 'would', 'should', 'must', 'might', 'may'), words('of')],
      replace: [1, 1],
      replacements: ['have'],
      message: { en: 'Did you mean “have”? “{m}” is a common misspelling of the contraction “’ve”.' },
      short: { en: 'Grammatical problem' },
      safe: true,
    },
    {
      subId: 'MORE_THEN',
      words: [words('more', 'less', 'better', 'worse', 'rather', 'other', 'bigger', 'smaller', 'faster', 'greater', 'higher', 'lower', 'larger', 'older', 'younger', 'easier', 'harder'), words('then')],
      replace: [1, 1],
      replacements: ['than'],
      message: { en: 'Did you mean “than”? Use “than” for comparisons.' },
      short: { en: 'Possible confusion' },
      safe: true,
    },
    {
      subId: 'YOUR_WELCOME',
      words: [words('your'), words('welcome')],
      replace: [0, 0],
      replacements: ["you're"],
      message: { en: 'Did you mean “you’re” (= you are)?' },
      short: { en: 'Possible confusion' },
      when: (_ctx, _m, before, after) => !after || after.kind !== 'word' || lower(before) === '',
    },
    {
      subId: 'ITS_IT_IS',
      words: [words('its'), words('a', 'an', 'the', 'not', 'been', 'going', 'very', 'so', 'just', 'really', 'too', 'only', 'always', 'never')],
      replace: [0, 0],
      replacements: ["it's"],
      message: { en: 'Did you mean “it’s” (= it is / it has)? “its” is the possessive form.' },
      short: { en: 'Possible confusion' },
    },
    {
      subId: 'THEIR_GOING',
      words: [words('their', 'there'), words('going', 'coming', 'doing', 'trying', 'not', 'right', 'here', 'leaving', 'working', 'playing', 'looking', 'waiting')],
      replace: [0, 0],
      replacements: ["they're"],
      message: { en: 'Did you mean “they’re” (= they are)?' },
      short: { en: 'Possible confusion' },
      when: (_ctx, matched) => !(lower(matched[0]) === 'there' && ['not', 'right', 'here'].includes(lower(matched[1]))),
    },
    {
      subId: 'HE_DONT',
      words: [words('he', 'she', 'it'), words('dont', "don't", 'don’t')],
      replace: [1, 1],
      replacements: ["doesn't"],
      message: { en: 'With “he”, “she” or “it”, use “doesn’t”.' },
      short: { en: 'Agreement' },
      safe: true,
    },
    {
      subId: 'I_DONT',
      words: [words('i', 'you', 'we', 'they'), words('dont')],
      replace: [1, 1],
      replacements: ["don't"],
      message: { en: '“dont” needs an apostrophe: “don’t”.' },
      short: { en: 'Spelling' },
      safe: true,
    },
    {
      subId: 'THERE_IS_PLURAL',
      words: [words('alot')],
      replace: [0, 0],
      replacements: ['a lot'],
      message: { en: '“alot” is not a word: write “a lot”.' },
      short: { en: 'Spelling' },
      safe: true,
    },
  ],
});

const redundant = (subId: string, source: string, replacements: string[]): RegexPattern => ({
  subId,
  source,
  replacements,
  message: { en: 'This phrase is redundant: “{m}”. Consider a shorter version.', fr: 'Pléonasme (anglais) : « {m} ».' },
  short: { en: 'Redundant phrase', fr: 'Pléonasme' },
});

export const englishRedundancyRule = regexRule({
  id: 'EN_REDUNDANCY',
  description: { en: 'Redundant phrases (free gift, end result…)', fr: 'Pléonasmes (anglais)' },
  category: 'REDUNDANCY',
  issueType: 'style',
  languages: ['en'],
  patterns: [
    redundant('FREE_GIFT', String.raw`free\s+(gifts?)`, ['$1']),
    redundant('PAST_HISTORY', String.raw`past\s+(history|histories)`, ['$1']),
    redundant('END_RESULT', String.raw`end\s+(results?)`, ['$1']),
    redundant('EACH_AND_EVERY', String.raw`each\s+and\s+every`, ['each', 'every']),
    redundant('ADDED_BONUS', String.raw`added\s+(bonus(?:es)?)`, ['$1']),
    redundant('CLOSE_PROXIMITY', String.raw`close\s+(proximity)`, ['$1']),
    redundant('ADVANCE_PLANNING', String.raw`advance\s+(planning)`, ['$1']),
    redundant('REVERT_BACK', String.raw`(revert(?:s|ed|ing)?)\s+back`, ['$1']),
    redundant('RETURN_BACK', String.raw`(return(?:s|ed|ing)?)\s+back`, ['$1']),
    redundant('REPEAT_AGAIN', String.raw`(repeat(?:s|ed|ing)?)\s+again`, ['$1']),
    redundant('FINAL_OUTCOME', String.raw`final\s+(outcomes?)`, ['$1']),
    redundant('UNEXPECTED_SURPRISE', String.raw`unexpected\s+(surprises?)`, ['$1']),
    redundant('TRUE_FACT', String.raw`true\s+(facts?)`, ['$1']),
    redundant('ATM_MACHINE', String.raw`(ATM)\s+machines?`, ['$1']),
    redundant('PIN_NUMBER', String.raw`(PIN)\s+numbers?`, ['$1']),
    redundant('VERY_UNIQUE', String.raw`(?:very|quite|most)\s+(unique)`, ['$1']),
  ],
});

export const ENGLISH_RULES: Rule[] = [aVsAnRule, lowercaseIRule, daysMonthsCapitalRule, englishConfusionRule, englishRedundancyRule];

export { sentenceInitialWords };
