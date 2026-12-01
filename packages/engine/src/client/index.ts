/**
 * Utilitaires côté client, partagés par l'éditeur web et l'extension Firefox.
 * Aucune dépendance au DOM : uniquement des chaînes et des offsets UTF-16.
 */
import type { CategoryId, CheckResponse, IssueGroup, LanguageInfo, Match } from '../types.ts';

export type { CheckResponse, Match, IssueGroup, LanguageInfo } from '../types.ts';

const GROUP_BY_CATEGORY: Record<string, IssueGroup> = {
  TYPOS: 'spelling',
  GRAMMAR: 'grammar',
  CONFUSED_WORDS: 'grammar',
  CASING: 'grammar',
  MISC: 'grammar',
  PUNCTUATION: 'punctuation',
  TYPOGRAPHY: 'punctuation',
  STYLE: 'style',
  REDUNDANCY: 'style',
  REPETITIONS_STYLE: 'style',
};

export const GROUP_LABELS: Record<IssueGroup, string> = {
  spelling: 'Orthographe',
  grammar: 'Grammaire',
  punctuation: 'Ponctuation',
  style: 'Style',
};

/** Groupe d'affichage d'une alerte (tolère les catégories inconnues d'un serveur LanguageTool). */
export function issueGroup(match: Pick<Match, 'rule'>): IssueGroup {
  const id = match.rule.category.id;
  if (GROUP_BY_CATEGORY[id]) return GROUP_BY_CATEGORY[id]!;
  if (/TYPO|SPELL/.test(id)) return 'spelling';
  if (/PUNCT|TYPOGRAPH|WHITESPACE/.test(id)) return 'punctuation';
  if (/STYLE|REDUNDAN|REPETITION|PLAIN|COLLOQ|REGISTER/.test(id)) return 'style';
  return 'grammar';
}

const SAFE_RULES = new Set(['WHITESPACE_RULE', 'WORD_REPEAT_RULE', 'UPPERCASE_SENTENCE_START', 'COMMA_PARENTHESIS_WHITESPACE', 'DOUBLE_PUNCTUATION', 'FRENCH_WHITESPACE']);
const SAFE_CATEGORIES = new Set<CategoryId | string>(['TYPOGRAPHY', 'PUNCTUATION']);

/**
 * Correction « sûre » pour « Tout corriger » : un seul remplacement ET (drapeau `safe` du serveur,
 * ou règle/catégorie typographique connue si le serveur ne fournit pas ce drapeau).
 */
export function isSafeMatch(match: Match): boolean {
  if (match.replacements.length !== 1) return false;
  if (typeof match.safe === 'boolean') return match.safe;
  return SAFE_RULES.has(match.rule.id) || SAFE_CATEGORIES.has(match.rule.category.id);
}

/**
 * Alerte que « Tout corriger » peut appliquer sans risque (première suggestion) : drapeau
 * `confident` du moteur Relis ; à défaut (serveur LanguageTool), correction sûre ou suggestion
 * unique hors style.
 */
export function isConfidentMatch(match: Match): boolean {
  if (!match.replacements.length) return false;
  if (typeof match.confident === 'boolean') return match.confident;
  return isSafeMatch(match) || (match.replacements.length === 1 && issueGroup(match) !== 'style');
}

/** Applique un remplacement (offsets UTF-16) et renvoie le nouveau texte. */
export function applyReplacement(text: string, match: Pick<Match, 'offset' | 'length'>, value: string): string {
  return text.slice(0, match.offset) + value + text.slice(match.offset + match.length);
}

/** Applique plusieurs corrections sans chevauchement (de la fin vers le début). */
export function applyMany(text: string, edits: Array<{ offset: number; length: number; value: string }>): string {
  const sorted = [...edits].sort((a, b) => b.offset - a.offset);
  let result = text;
  let lowerBound = Infinity;
  for (const edit of sorted) {
    if (edit.offset + edit.length > lowerBound) continue; // chevauchement : ignoré
    result = result.slice(0, edit.offset) + edit.value + result.slice(edit.offset + edit.length);
    lowerBound = edit.offset;
  }
  return result;
}

/**
 * Recale les alertes restantes après une modification locale (remplacement de `removed` unités à
 * `offset` par `inserted` unités) ; les alertes chevauchant la zone modifiée sont retirées.
 */
export function shiftMatches<T extends Pick<Match, 'offset' | 'length'>>(matches: T[], offset: number, removed: number, inserted: number): T[] {
  const delta = inserted - removed;
  const end = offset + removed;
  const result: T[] = [];
  for (const m of matches) {
    if (m.offset + m.length <= offset) result.push(m);
    else if (m.offset >= end) result.push({ ...m, offset: m.offset + delta });
  }
  return result;
}

/** Calcule la plus petite modification entre deux versions d'un texte. */
export function diffRange(before: string, after: string): { offset: number; removed: number; inserted: number } {
  let start = 0;
  const min = Math.min(before.length, after.length);
  while (start < min && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore--;
    endAfter--;
  }
  return { offset: start, removed: endBefore - start, inserted: endAfter - start };
}

export function matchedText(text: string, match: Pick<Match, 'offset' | 'length'>): string {
  return text.slice(match.offset, match.offset + match.length);
}

/** Clé stable d'une alerte pour « Ignorer » (règle + passage), indépendante de la position. */
/**
 * Mot qui précède une alerte, pour situer une suggestion faite seulement de ponctuation ou
 * d'espaces : la suggestion « , » s'affiche « équestre, ». null si la suggestion contient
 * des lettres ou des chiffres, ou si elle supprime le passage.
 */
export function suggestionLead(text: string, match: Pick<Match, 'offset'>, value: string): string | null {
  if (value === '' || /[\p{L}\p{N}]/u.test(value)) return null;
  const before = text.slice(Math.max(0, match.offset - 40), match.offset);
  return /[\p{L}\p{N}'’-]+\s*$/u.exec(before)?.[0] ?? null;
}

export function ignoreKey(text: string, match: Match): string {
  return `${match.rule.id}${match.rule.subId ? `[${match.rule.subId}]` : ''}:${matchedText(text, match)}`;
}

export function isSpellingMatch(match: Match): boolean {
  return issueGroup(match) === 'spelling' || match.type?.typeName === 'UnknownWord';
}

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** Retire les fautes d'orthographe correspondant au dictionnaire personnel (insensible à la casse). */
export function filterPersonalDictionary(text: string, matches: Match[], words: Iterable<string>): Match[] {
  const set = new Set([...words].map((w) => w.normalize('NFC').toLowerCase()));
  if (set.size === 0) return matches;
  return matches.filter((m) => !isSpellingMatch(m) || !set.has(matchedText(text, m).normalize('NFC').toLowerCase()));
}

/* ------------------------------------------------------------------------------------------ */
/* Client HTTP compatible /v2/check (fonctionne aussi avec un serveur LanguageTool)            */
/* ------------------------------------------------------------------------------------------ */
export class CheckError extends Error {
  constructor(
    message: string,
    readonly kind: 'network' | 'timeout' | 'http' | 'aborted' | 'invalid',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'CheckError';
  }
}

export interface RemoteCheckParams {
  text: string;
  language: string;
  level?: 'default' | 'picky';
  disabledRules?: string[];
  enabledRules?: string[];
  disabledCategories?: string[];
  preferredVariants?: string[];
  motherTongue?: string;
  /** Identifiants d'un compte (serveurs LanguageTool Premium ou compatibles). */
  username?: string;
  apiKey?: string;
  /** Extension non standard : demande l'adaptateur de style (LLM) s'il est configuré côté serveur. */
  useStyleAdapter?: boolean;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function normalizeApiUrl(url: string): string {
  let value = url.trim().replace(/\/+$/, '');
  value = value.replace(/\/v2(?:\/check)?$/, '');
  return value;
}

async function request(url: string, init: RequestInit, options: RequestOptions): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? 10_000);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  if (options.signal?.aborted) controller.abort();
  try {
    return await (options.fetchImpl ?? fetch)(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (options.signal?.aborted) throw new CheckError('Requête annulée', 'aborted');
    if (timedOut) throw new CheckError('Le serveur ne répond pas (délai dépassé)', 'timeout');
    throw new CheckError(error instanceof Error ? error.message : 'Erreur réseau', 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/** POST /v2/check en `application/x-www-form-urlencoded`, comme les clients LanguageTool officiels. */
export async function checkRemote(apiUrl: string, params: RemoteCheckParams, options: RequestOptions = {}): Promise<CheckResponse> {
  const body = new URLSearchParams();
  body.set('text', params.text);
  body.set('language', params.language);
  if (params.level && params.level !== 'default') body.set('level', params.level);
  if (params.disabledRules?.length) body.set('disabledRules', params.disabledRules.join(','));
  if (params.enabledRules?.length) body.set('enabledRules', params.enabledRules.join(','));
  if (params.disabledCategories?.length) body.set('disabledCategories', params.disabledCategories.join(','));
  if (params.preferredVariants?.length) body.set('preferredVariants', params.preferredVariants.join(','));
  if (params.motherTongue) body.set('motherTongue', params.motherTongue);
  if (params.username) body.set('username', params.username);
  if (params.apiKey) body.set('apiKey', params.apiKey);
  if (params.useStyleAdapter) body.set('useStyleAdapter', 'true');
  const response = await request(
    `${normalizeApiUrl(apiUrl)}/v2/check`,
    { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body },
    options,
  );
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new CheckError(`Erreur ${response.status}${detail ? ` : ${detail}` : ''}`, 'http', response.status);
  }
  const json = (await response.json().catch(() => null)) as CheckResponse | null;
  if (!json || !Array.isArray(json.matches)) throw new CheckError('Réponse inattendue du serveur', 'invalid');
  return json;
}

export async function fetchLanguages(apiUrl: string, options: RequestOptions = {}): Promise<LanguageInfo[]> {
  const response = await request(`${normalizeApiUrl(apiUrl)}/v2/languages`, { method: 'GET', headers: { Accept: 'application/json' } }, { timeoutMs: 4000, ...options });
  if (!response.ok) throw new CheckError(`Erreur ${response.status}`, 'http', response.status);
  const json = (await response.json()) as LanguageInfo[];
  if (!Array.isArray(json)) throw new CheckError('Réponse inattendue du serveur', 'invalid');
  return json;
}

/** Retarde l'exécution jusqu'à ce que les appels cessent pendant `delay` ms. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, delay: number): ((...args: A) => void) & { cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = (...args: A) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      fn(...args);
    }, delay);
  };
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  return debounced;
}

/** Langues proposées dans les sélecteurs (codes courts compris par tous les serveurs compatibles). */
export const UI_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'auto', label: 'Détection automatique' },
  { code: 'fr-FR', label: 'Français (France)' },
  { code: 'fr-BE', label: 'Français (Belgique)' },
  { code: 'fr-CH', label: 'Français (Suisse)' },
  { code: 'fr-CA', label: 'Français (Canada)' },
  { code: 'en-US', label: 'Anglais (États-Unis)' },
  { code: 'en-GB', label: 'Anglais (Royaume-Uni)' },
  { code: 'es', label: 'Espagnol' },
  { code: 'de-DE', label: 'Allemand (Allemagne)' },
  { code: 'de-AT', label: 'Allemand (Autriche)' },
  { code: 'de-CH', label: 'Allemand (Suisse)' },
];

export function languageLabel(code: string): string {
  return UI_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}
