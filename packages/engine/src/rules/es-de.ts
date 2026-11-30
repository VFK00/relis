import { regexRule, type RegexPattern } from './patterns.ts';
import type { Rule, RuleHit } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Espagnol : signes d'ouverture ¿ ¡                                                           */
/* ------------------------------------------------------------------------------------------ */
export const spanishInvertedMarksRule: Rule = {
  id: 'ES_SIGNOS_APERTURA',
  description: { es: 'Signos de apertura ¿ ¡', en: 'Spanish: opening question/exclamation marks', fr: 'Espagnol : signes ¿ ¡ d’ouverture' },
  category: 'PUNCTUATION',
  issueType: 'typographical',
  languages: ['es'],
  check(ctx) {
    const hits: RuleHit[] = [];
    for (const sentence of ctx.sentences) {
      const text = ctx.text.slice(sentence.start, sentence.end);
      const closing = text.trimEnd().slice(-1);
      const opening = closing === '?' ? '¿' : closing === '!' ? '¡' : null;
      if (!opening || text.includes(opening)) continue;
      const first = ctx.tokens.slice(sentence.tokenStart, sentence.tokenEnd).find((tok) => tok.kind === 'word');
      if (!first) continue;
      hits.push({
        offset: first.start,
        length: first.end - first.start,
        message: closing === '?' ? 'Falta el signo de apertura de interrogación «¿».' : 'Falta el signo de apertura de exclamación «¡».',
        shortMessage: 'Signo de apertura',
        replacements: [opening + first.text],
      });
    }
    return hits;
  },
};

const es = (subId: string, source: string, replacements: string[]): RegexPattern => ({
  subId,
  source,
  replacements,
  message: { es: 'Expresión redundante: «{m}».', en: 'Redundant phrase: “{m}”.' },
  short: { es: 'Redundancia', en: 'Redundancy' },
});

export const spanishRedundancyRule = regexRule({
  id: 'ES_REDUNDANCIA',
  description: { es: 'Redundancias (subir arriba, bajar abajo…)', en: 'Spanish: redundant phrases', fr: 'Pléonasmes (espagnol)' },
  category: 'REDUNDANCY',
  issueType: 'style',
  languages: ['es'],
  patterns: [
    es('SUBIR_ARRIBA', String.raw`(sub\p{L}*)\s+arriba`, ['$1']),
    es('BAJAR_ABAJO', String.raw`(baj\p{L}*)\s+abajo`, ['$1']),
    es('SALIR_AFUERA', String.raw`(sal\p{L}*)\s+afuera`, ['$1']),
    es('ENTRAR_DENTRO', String.raw`(entr\p{L}*)\s+(?:a\s+)?dentro`, ['$1']),
    es('VOLVER_A_REPETIR', String.raw`(vuelv\p{L}*|volv\p{L}*)\s+a\s+repetir`, ['repetir']),
    es('PREVER_ANTEMANO', String.raw`(prev\p{L}*)\s+de\s+antemano`, ['$1']),
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Allemand : redondances courantes                                                            */
/* ------------------------------------------------------------------------------------------ */
const de = (subId: string, source: string, replacements: string[]): RegexPattern => ({
  subId,
  source,
  replacements,
  message: { de: 'Redundanter Ausdruck: „{m}“.', en: 'Redundant phrase: “{m}”.' },
  short: { de: 'Redundanz', en: 'Redundancy' },
});

export const germanRedundancyRule = regexRule({
  id: 'DE_REDUNDANZ',
  description: { de: 'Redundante Ausdrücke (bereits schon, weißer Schimmel…)', en: 'German: redundant phrases', fr: 'Pléonasmes (allemand)' },
  category: 'REDUNDANCY',
  issueType: 'style',
  languages: ['de'],
  patterns: [
    de('BEREITS_SCHON', String.raw`bereits\s+schon`, ['bereits', 'schon']),
    de('WEISSER_SCHIMMEL', String.raw`weiße[rn]?\s+(Schimmel)`, ['$1']),
    de('RUNDER_KREIS', String.raw`runde[rn]?\s+(Kreis(?:es)?)`, ['$1']),
    de('NEU_RENOVIERT', String.raw`neu\s+(renoviert\p{L}*)`, ['$1']),
    de('WIEDER_ZURUECK', String.raw`(zurück\p{L}*)\s+wieder`, ['$1']),
    de('NOCHMAL_WIEDERHOLEN', String.raw`(?:nochmals?|erneut)\s+(wiederhol\p{L}*)`, ['$1']),
  ],
});

export const SPANISH_RULES: Rule[] = [spanishInvertedMarksRule, spanishRedundancyRule];
export const GERMAN_RULES: Rule[] = [germanRedundancyRule];
