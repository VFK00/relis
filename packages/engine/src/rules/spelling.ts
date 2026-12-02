import type { LanguageDef } from '../languages.ts';
import type { Token } from '../text/tokenize.ts';
import { t, type Rule, type RuleContext, type RuleHit } from './types.ts';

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

function shouldSkip(token: Token): boolean {
  if (token.elided) return true;
  const text = token.text;
  if ([...text].length < 2) return true;
  const upper = text.toUpperCase();
  // Sigles (« ONU », « NASA ») et mots à casse interne (« iPhone », « JavaScript »).
  if (text === upper && text.length <= 5) return true;
  if (text !== upper && /\p{Lu}/u.test(text.slice(1)) && !text.includes('-')) return true;
  return false;
}

const MAX_WORD_LENGTH = 45;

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
        if (speller.isCorrect(token.text)) continue;
        const curly = ctx.apostrophe === '’' || token.text.includes('’');
        const capitalizedMidSentence = !initials.has(token) && token.text.charAt(0) !== token.text.charAt(0).toLowerCase();
        const detailed = speller.suggestDetailed
          ? speller.suggestDetailed(token.text, 5, ctx.suggestionBudget)
          : speller.suggest(token.text, 5).map((value) => ({ value, cost: 1 }));
        // Nom propre inconnu en milieu de phrase : on ne signale que s'il ressemble fortement à un mot connu.
        if (capitalizedMidSentence && !(detailed[0] && detailed[0].cost <= 0.75)) continue;
        hits.push({
          offset: token.start,
          length: token.end - token.start,
          message: t(MESSAGE, ctx.base),
          shortMessage: t(SHORT, ctx.base),
          // Apostrophe du texte (« aujourdhui » → « aujourd’hui » dans un texte en apostrophes courbes).
          replacements: detailed.map((d) => (curly ? d.value.replace(/'/g, '’') : d.value)),
          // Net gagnant : première suggestion proche ET nettement devant la deuxième.
          confident: Boolean(detailed[0] && detailed[0].cost <= 0.6 && (detailed[1]?.cost ?? Infinity) - detailed[0].cost >= 0.25),
        });
      }
      return hits;
    },
  };
}
