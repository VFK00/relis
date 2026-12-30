import type { BaseLanguage, LanguageDef } from '../languages.ts';
import type { Lexicon } from '../lexicon/lexicon.ts';
import type { SpellChecker, SuggestionBudget } from '../spell/speller.ts';
import type { Sentence, Token } from '../text/tokenize.ts';
import type { CategoryId, IssueType, Level } from '../types.ts';

/** Contexte fourni à chaque règle pour UN segment (paragraphe). */
export interface RuleContext {
  /** Texte du segment ; les offsets des RuleHit sont relatifs à ce texte. */
  text: string;
  tokens: Token[];
  /** Tokens hors espaces (mots, ponctuation, nombres…) dans l'ordre. */
  significant: Token[];
  sentences: Sentence[];
  language: LanguageDef;
  base: BaseLanguage;
  level: Level;
  speller: SpellChecker | null;
  /** Lexique morphologique (français) : nature, genre, nombre, personne des mots. Absent s'il n'a pas pu être chargé. */
  lexicon: Lexicon | null;
  /** Français : correcteur anglais, pour reconnaître les mots anglais (absent s'il n'est pas chargé). */
  foreignSpeller?: SpellChecker | null;
  /** Noms propres du document (mots à majuscule vus en milieu de phrase), présents dans ce segment. */
  names?: ReadonlySet<string>;
  /** Parmi `names`, ceux vus au moins deux fois en milieu de phrase dans le document. */
  recurringNames?: ReadonlySet<string>;
  /** Le paragraphe précédent finit par « , ; : » (la phrase continue sur cette ligne). */
  continuesPreviousLine: boolean;
  /** Apostrophe la plus utilisée dans le texte (pour des suggestions cohérentes). */
  apostrophe: "'" | '’';
  /** Budget de suggestions partagé par toute la vérification (voir SuggestionBudget). */
  suggestionBudget?: SuggestionBudget;
}

export interface RuleHit {
  offset: number;
  length: number;
  message: string;
  shortMessage?: string;
  replacements: string[];
  subId?: string;
  safe?: boolean;
  /** La première suggestion est très probablement la bonne (voir Match.confident) ; `false` : demander un clic. */
  confident?: boolean;
}

export interface Rule {
  id: string;
  /** Description par langue (repli sur `en`). */
  description: Partial<Record<BaseLanguage, string>> & { en: string };
  category: CategoryId;
  issueType: IssueType;
  /** Langues concernées ; `*` pour toutes. */
  languages: readonly BaseLanguage[] | '*';
  /** Réservée au niveau « exigeant » (picky). */
  picky?: boolean;
  /** Désactivée par défaut (activable via enabledRules). */
  defaultOff?: boolean;
  check(ctx: RuleContext): RuleHit[];
}

export function describe(rule: Rule, base: BaseLanguage): string {
  return rule.description[base] ?? rule.description.en;
}

/** Message localisé avec interpolation `{x}`. */
export function t(messages: Partial<Record<BaseLanguage, string>> & { en: string }, base: BaseLanguage, vars: Record<string, string> = {}): string {
  const template = messages[base] ?? messages.en;
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

export const isWord = (token: Token | undefined): token is Token => token?.kind === 'word';
export const lower = (token: Token | undefined): string => {
  if (!token) return '';
  const text = token.text.toLowerCase();
  return text.includes('’') ? text.replaceAll('’', "'") : text;
};

/** Index (dans `significant`) des tokens appartenant à la phrase. */
export function sentenceTokens(ctx: RuleContext, sentence: Sentence): Token[] {
  return ctx.significant.filter((t) => t.start >= sentence.start && t.end <= sentence.end);
}

/** Vrai si seuls des espaces séparent a et b. */
export function adjacentWithSpace(ctx: RuleContext, a: Token, b: Token): boolean {
  if (b.start < a.end) return false;
  const between = ctx.text.slice(a.end, b.start);
  return between.length > 0 && /^[\s  ]+$/u.test(between) && !/\n/.test(between);
}

export function preserveCase(source: string, replacement: string): string {
  if (!source) return replacement;
  if (source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase()) return replacement.toUpperCase();
  const first = source.charAt(0);
  if (first !== first.toLowerCase()) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Bornes de mot Unicode pour les règles à base d'expressions régulières. */
export const WB_START = String.raw`(?<![\p{L}\p{N}\p{M}'’\-])`;
export const WB_END = String.raw`(?![\p{L}\p{N}\p{M}\-])`;
