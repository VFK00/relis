/**
 * Types publics, alignés sur le format de réponse de l'endpoint `/v2/check` de LanguageTool
 * (mêmes noms de champs) pour rester compatibles avec les clients existants.
 *
 * Tous les `offset` / `length` sont exprimés en UNITÉS DE CODE UTF-16, exactement comme
 * `String.prototype.slice` en JavaScript : `text.slice(m.offset, m.offset + m.length)`.
 */

export type CategoryId =
  | 'TYPOS'
  | 'GRAMMAR'
  | 'CONFUSED_WORDS'
  | 'CASING'
  | 'PUNCTUATION'
  | 'TYPOGRAPHY'
  | 'STYLE'
  | 'REDUNDANCY'
  | 'REPETITIONS_STYLE'
  | 'MISC';

export type IssueType =
  | 'misspelling'
  | 'grammar'
  | 'typographical'
  | 'whitespace'
  | 'duplication'
  | 'style'
  | 'register'
  | 'inconsistency'
  | 'uncategorized';

/** Regroupement utilisé par les interfaces (couleurs de surlignage). */
export type IssueGroup = 'spelling' | 'grammar' | 'punctuation' | 'style';

export type Level = 'default' | 'picky';

export interface Replacement {
  value: string;
  shortDescription?: string;
}

export interface RuleCategory {
  id: CategoryId;
  name: string;
}

export interface RuleInfo {
  id: string;
  subId?: string;
  description: string;
  issueType: IssueType;
  category: RuleCategory;
  /** Extension : `picky` pour les règles réservées au niveau exigeant. */
  tags?: string[];
}

export interface MatchContext {
  text: string;
  offset: number;
  length: number;
}

export interface Match {
  message: string;
  shortMessage: string;
  offset: number;
  length: number;
  replacements: Replacement[];
  context: MatchContext;
  sentence: string;
  type: { typeName: 'UnknownWord' | 'Hint' | 'Other' };
  rule: RuleInfo;
  ignoreForIncompleteSentence: boolean;
  contextForSureMatch: number;
  /**
   * Extension non standard (ignorée par les clients LanguageTool) : la correction est jugée
   * « sûre » (une seule suggestion, sans ambiguïté) et peut être appliquée par « Tout corriger ».
   */
  safe?: boolean;
  /**
   * Extension non standard : le moteur est confiant dans sa PREMIÈRE suggestion (règle sûre,
   * suggestion unique hors style, ou orthographe avec un net gagnant). Seules ces alertes sont
   * appliquées par « Tout corriger » ; les autres sont à vérifier une par une.
   */
  confident?: boolean;
}

export interface DetectedLanguage {
  name: string;
  code: string;
  confidence: number;
  source?: 'detector' | 'fallback' | 'request';
}

export interface CheckResponse {
  software: {
    name: string;
    version: string;
    buildDate: string;
    apiVersion: number;
    premium: boolean;
    status: string;
  };
  warnings: { incompleteResults: boolean };
  language: {
    name: string;
    code: string;
    detectedLanguage: DetectedLanguage;
  };
  matches: Match[];
}

/** Texte annoté (paramètre `data` de LanguageTool) : le balisage est ignoré mais compte dans les offsets. */
export interface AnnotatedText {
  annotation: Array<{ text: string } | { markup: string; interpretAs?: string }>;
}

export interface CheckOptions {
  text?: string;
  data?: AnnotatedText;
  /** Code de langue (`fr-FR`, `en-US`, `de`…) ou `auto`. */
  language: string;
  motherTongue?: string;
  preferredVariants?: string[];
  enabledRules?: string[];
  disabledRules?: string[];
  enabledCategories?: string[];
  disabledCategories?: string[];
  enabledOnly?: boolean;
  level?: Level;
  /** Mots du dictionnaire personnel : jamais signalés comme fautes d'orthographe. */
  personalWords?: string[];
  /** Active l'adaptateur de style externe (LLM) s'il est configuré. */
  useStyleAdapter?: boolean;
  signal?: AbortSignal;
}

export interface LanguageInfo {
  name: string;
  code: string;
  longCode: string;
}

export interface RuleDescriptor {
  id: string;
  description: string;
  category: RuleCategory;
  issueType: IssueType;
  picky: boolean;
  defaultOn: boolean;
}

export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}
