import { EngineError, type CategoryId, type LanguageInfo } from './types.ts';

export type BaseLanguage = 'fr' | 'en' | 'es' | 'de';
export type DictionaryId = 'fr' | 'en-US' | 'en-GB' | 'es' | 'de';
/** Fichiers chargés par un DictionaryProvider : dictionnaires orthographiques et lexique morphologique. */
export type ResourceId = DictionaryId | 'fr-lexicon';

export interface LanguageDef {
  /** Code long renvoyé par l'API (`fr-FR`, `en-US`, `de`…). */
  longCode: string;
  base: BaseLanguage;
  name: string;
  dictionary: DictionaryId;
  /** Identifiant de la règle d'orthographe (repris des conventions LanguageTool). */
  spellingRuleId: string;
  /** Variante suisse : « ss » accepté à la place de « ß ». */
  swissGerman?: boolean;
}

export const LANGUAGES: readonly LanguageDef[] = [
  { longCode: 'fr', base: 'fr', name: 'French', dictionary: 'fr', spellingRuleId: 'FR_SPELLING_RULE' },
  { longCode: 'fr-FR', base: 'fr', name: 'French (France)', dictionary: 'fr', spellingRuleId: 'FR_SPELLING_RULE' },
  { longCode: 'fr-BE', base: 'fr', name: 'French (Belgium)', dictionary: 'fr', spellingRuleId: 'FR_SPELLING_RULE' },
  { longCode: 'fr-CH', base: 'fr', name: 'French (Switzerland)', dictionary: 'fr', spellingRuleId: 'FR_SPELLING_RULE' },
  { longCode: 'fr-CA', base: 'fr', name: 'French (Canada)', dictionary: 'fr', spellingRuleId: 'FR_SPELLING_RULE' },
  { longCode: 'en', base: 'en', name: 'English', dictionary: 'en-US', spellingRuleId: 'MORFOLOGIK_RULE_EN' },
  { longCode: 'en-US', base: 'en', name: 'English (US)', dictionary: 'en-US', spellingRuleId: 'MORFOLOGIK_RULE_EN_US' },
  { longCode: 'en-GB', base: 'en', name: 'English (GB)', dictionary: 'en-GB', spellingRuleId: 'MORFOLOGIK_RULE_EN_GB' },
  { longCode: 'en-CA', base: 'en', name: 'English (Canadian)', dictionary: 'en-US', spellingRuleId: 'MORFOLOGIK_RULE_EN_CA' },
  { longCode: 'en-AU', base: 'en', name: 'English (Australian)', dictionary: 'en-GB', spellingRuleId: 'MORFOLOGIK_RULE_EN_AU' },
  { longCode: 'es', base: 'es', name: 'Spanish', dictionary: 'es', spellingRuleId: 'MORFOLOGIK_RULE_ES' },
  { longCode: 'es-ES', base: 'es', name: 'Spanish (Spain)', dictionary: 'es', spellingRuleId: 'MORFOLOGIK_RULE_ES' },
  { longCode: 'de', base: 'de', name: 'German', dictionary: 'de', spellingRuleId: 'GERMAN_SPELLER_RULE' },
  { longCode: 'de-DE', base: 'de', name: 'German (Germany)', dictionary: 'de', spellingRuleId: 'GERMAN_SPELLER_RULE' },
  { longCode: 'de-AT', base: 'de', name: 'German (Austria)', dictionary: 'de', spellingRuleId: 'AUSTRIAN_GERMAN_SPELLER_RULE' },
  { longCode: 'de-CH', base: 'de', name: 'German (Swiss)', dictionary: 'de', spellingRuleId: 'SWISS_GERMAN_SPELLER_RULE', swissGerman: true },
];

/** Variante utilisée quand on ne connaît que la langue de base (ex. détection automatique). */
export const DEFAULT_VARIANTS: Record<BaseLanguage, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es',
  de: 'de-DE',
};

export function languageInfos(): LanguageInfo[] {
  return LANGUAGES.map((l) => ({ name: l.name, code: l.base, longCode: l.longCode }));
}

/** Normalise `fr_fr`, `FR-fr`… en `fr-FR`. */
export function normalizeCode(code: string): string {
  const parts = code.trim().replace(/_/g, '-').split('-').filter(Boolean);
  if (parts.length === 0) return '';
  const [lang, ...rest] = parts;
  return [lang!.toLowerCase(), ...rest.map((p) => (p.length === 2 ? p.toUpperCase() : p))].join('-');
}

export function isBaseLanguage(code: string): code is BaseLanguage {
  return code === 'fr' || code === 'en' || code === 'es' || code === 'de';
}

/**
 * Résout un code de langue avec repli générique :
 * code exact → langue de base (ex. `fr-LU` → `fr`) → erreur 400 comme LanguageTool.
 */
export function resolveLanguage(code: string, preferredVariants: readonly string[] = []): LanguageDef {
  const normalized = normalizeCode(code);
  const exact = LANGUAGES.find((l) => l.longCode === normalized);
  if (exact) {
    // `en` seul + variante préférée `en-GB` → en-GB (comme preferredVariants de LanguageTool)
    if (!normalized.includes('-')) {
      const preferred = preferredVariants.map(normalizeCode).find((v) => v.startsWith(`${normalized}-`));
      const variant = preferred ? LANGUAGES.find((l) => l.longCode === preferred) : undefined;
      if (variant) return variant;
    }
    return exact;
  }
  const base = normalized.split('-')[0] ?? '';
  const generic = LANGUAGES.find((l) => l.longCode === base);
  if (generic) return generic;
  throw new EngineError(`'${code}' is not a language code known to this server. Supported: ${LANGUAGES.map((l) => l.longCode).join(', ')}`, 400, 'unsupported_language');
}

export function languageForBase(base: BaseLanguage, preferredVariants: readonly string[] = []): LanguageDef {
  const preferred = preferredVariants.map(normalizeCode).find((v) => v.split('-')[0] === base);
  const code = preferred ?? DEFAULT_VARIANTS[base];
  return LANGUAGES.find((l) => l.longCode === code) ?? LANGUAGES.find((l) => l.longCode === DEFAULT_VARIANTS[base])!;
}

const CATEGORY_NAMES: Record<BaseLanguage, Record<CategoryId, string>> = {
  fr: {
    TYPOS: 'Fautes de frappe',
    GRAMMAR: 'Grammaire',
    CONFUSED_WORDS: 'Confusions de mots',
    CASING: 'Majuscules',
    PUNCTUATION: 'Ponctuation',
    TYPOGRAPHY: 'Typographie',
    STYLE: 'Style',
    REDUNDANCY: 'Pléonasmes',
    REPETITIONS_STYLE: 'Répétitions',
    MISC: 'Divers',
  },
  en: {
    TYPOS: 'Possible Typo',
    GRAMMAR: 'Grammar',
    CONFUSED_WORDS: 'Commonly Confused Words',
    CASING: 'Capitalization',
    PUNCTUATION: 'Punctuation',
    TYPOGRAPHY: 'Typography',
    STYLE: 'Style',
    REDUNDANCY: 'Redundant Phrases',
    REPETITIONS_STYLE: 'Repetitions (Style)',
    MISC: 'Miscellaneous',
  },
  es: {
    TYPOS: 'Errores ortográficos',
    GRAMMAR: 'Gramática',
    CONFUSED_WORDS: 'Palabras confusas',
    CASING: 'Mayúsculas',
    PUNCTUATION: 'Puntuación',
    TYPOGRAPHY: 'Tipografía',
    STYLE: 'Estilo',
    REDUNDANCY: 'Redundancias',
    REPETITIONS_STYLE: 'Repeticiones',
    MISC: 'Varios',
  },
  de: {
    TYPOS: 'Mögliche Tippfehler',
    GRAMMAR: 'Grammatik',
    CONFUSED_WORDS: 'Leicht zu verwechselnde Wörter',
    CASING: 'Groß-/Kleinschreibung',
    PUNCTUATION: 'Zeichensetzung',
    TYPOGRAPHY: 'Typografie',
    STYLE: 'Stil',
    REDUNDANCY: 'Redundanz',
    REPETITIONS_STYLE: 'Wiederholungen',
    MISC: 'Sonstiges',
  },
};

export function categoryName(id: CategoryId, base: BaseLanguage): string {
  return CATEGORY_NAMES[base][id];
}
