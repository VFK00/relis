import type { StyleAdapter } from './adapters/style.ts';
import { hashString, MemoryCache, type CacheStore } from './cache.ts';
import { detectLanguage } from './detect.ts';
import { categoryName, languageForBase, languageInfos, normalizeCode, resolveLanguage, type LanguageDef, type ResourceId } from './languages.ts';
import { Lexicon } from './lexicon/lexicon.ts';
import { ruleDescriptors, rulesFor, RULES_VERSION } from './rules/index.ts';
import { isDemoted, isNoAutofix, QUALITY_VERSION } from './rules/quality.ts';
import { describe, type Rule, type RuleContext } from './rules/types.ts';
import { createSpeller, normalizeWord, type SpellChecker, type SuggestionBudget } from './spell/speller.ts';
import { splitSegments, splitSentences, tokenize, sentenceAt } from './text/tokenize.ts';
import { flattenAnnotation, mapRange, splitsSurrogatePair, type FlattenedAnnotation } from './text/utf16.ts';
import { EngineError, type CategoryId, type CheckOptions, type CheckResponse, type DetectedLanguage, type IssueType, type LanguageInfo, type Match, type RuleDescriptor } from './types.ts';

export const ENGINE_VERSION = '1.0.0';

/** Fournit le contenu « front-codé » d'un dictionnaire (fichier, fetch, paquet d'extension…). */
export interface DictionaryProvider {
  load(id: ResourceId): Promise<string>;
}

/** Résultat mis en cache pour un segment : positions relatives, jamais de texte de contexte. */
export interface SlimHit {
  rule: string;
  subId?: string;
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  replacements: string[];
  safe?: boolean;
  confident?: boolean;
  /** Bornes de la phrase (relatives au segment). */
  sentenceStart: number;
  sentenceEnd: number;
}

export interface EngineLogEvent {
  type: 'check' | 'rule_error' | 'dictionary_error' | 'style_adapter_error';
  language?: string;
  /** Longueur du texte (jamais le texte lui-même). */
  characters?: number;
  matches?: number;
  durationMs?: number;
  cacheHits?: number;
  cacheMisses?: number;
  rule?: string;
  error?: string;
}

export interface EngineOptions {
  dictionaries: DictionaryProvider;
  cache?: CacheStore<SlimHit[]> | null;
  styleAdapter?: StyleAdapter | null;
  /** Taille maximale du texte (unités UTF-16). */
  maxTextLength?: number;
  softwareName?: string;
  logger?: (event: EngineLogEvent) => void;
  /**
   * Budget des suggestions pour une vérification, en recherches binaires (≈ 0,3 µs chacune).
   * Les deux premiers tiers peuvent servir aux fautes de deux lettres ; une fois tout dépensé, les mots
   * inconnus restants sont signalés sans suggestion. Défaut 3 000 000, environ une seconde.
   */
  suggestionBudget?: number;
  /**
   * Applique la qualité mesurée des règles (rules/quality.ts : rétrogradations, « Tout corriger »).
   * Défaut true ; le banc de fiabilité la coupe pour mesurer les règles brutes.
   */
  applyQuality?: boolean;
  /** Charge le lexique morphologique français (défaut true ; false pour mesurer les règles sans lui). */
  useLexicon?: boolean;
  /**
   * Français : charge aussi le dictionnaire anglais (≈ 15 ms, 13 Mo) pour reconnaître les mots
   * anglais d'un texte français (« heavy metal », « draft ») et ne pas les « corriger ». Défaut true.
   */
  foreignSpelling?: boolean;
  /** Spellers fournis directement (tests, implémentation alternative). */
  spellers?: Partial<Record<LanguageDef['dictionary'], SpellChecker>>;
}

const STYLE_RULE_ID = 'AI_STYLE_SUGGESTION';
const DEFAULT_SUGGESTION_BUDGET = 3_000_000;
const CONTEXT_WINDOW = 40;
const HINT_CATEGORIES = new Set<CategoryId>(['STYLE', 'REDUNDANCY', 'REPETITIONS_STYLE']);

interface RuleMeta {
  description: string;
  category: CategoryId;
  issueType: IssueType;
  picky: boolean;
}

export class Engine {
  private readonly spellers = new Map<string, Promise<SpellChecker>>();
  private lexiconPromise: Promise<Lexicon | null> | null = null;
  private readonly cache: CacheStore<SlimHit[]> | null;
  private readonly maxTextLength: number;
  private readonly buildDate = new Date().toISOString().slice(0, 16).replace('T', ' ');
  private readonly quality: boolean;

  constructor(private readonly options: EngineOptions) {
    this.cache = options.cache === undefined ? new MemoryCache<SlimHit[]>() : options.cache;
    this.maxTextLength = options.maxTextLength ?? 100_000;
    this.quality = options.applyQuality !== false;
  }

  languages(): LanguageInfo[] {
    return languageInfos();
  }

  rules(language: string): RuleDescriptor[] {
    return ruleDescriptors(resolveLanguage(language));
  }

  get hasStyleAdapter(): boolean {
    return Boolean(this.options.styleAdapter);
  }

  /** Correcteur anglais pour les mots étrangers d'un texte français ; null s'il n'a pas pu être chargé. */
  private foreignSpeller(): Promise<SpellChecker | null> {
    return this.speller(resolveLanguage('en-US')).catch((error: unknown) => {
      this.log({ type: 'dictionary_error', language: 'en-US', error: error instanceof Error ? error.message : String(error) });
      return null;
    });
  }

  /** Charge (une seule fois) le correcteur orthographique d'une langue. */
  speller(language: LanguageDef): Promise<SpellChecker> {
    const key = `${language.dictionary}${language.swissGerman ? ':ch' : ''}`;
    const provided = this.options.spellers?.[language.dictionary];
    if (provided) return Promise.resolve(provided);
    let pending = this.spellers.get(key);
    if (!pending) {
      pending = this.options.dictionaries
        .load(language.dictionary)
        .then((source) => createSpeller(source, { base: language.base, swissGerman: language.swissGerman }) as SpellChecker);
      pending.catch(() => this.spellers.delete(key));
      this.spellers.set(key, pending);
    }
    return pending;
  }

  /**
   * Lexique morphologique français, chargé une fois. Optionnel : en cas d'échec (fichier absent),
   * les règles qui s'en servent se replient sur leurs heuristiques ; on réessaiera plus tard.
   */
  lexicon(): Promise<Lexicon | null> {
    if (!this.lexiconPromise) {
      this.lexiconPromise = this.options.dictionaries
        .load('fr-lexicon')
        .then((source) => Lexicon.fromSource(source))
        .catch((error: unknown) => {
          this.log({ type: 'dictionary_error', language: 'fr-lexicon', error: error instanceof Error ? error.message : String(error) });
          this.lexiconPromise = null;
          return null;
        });
    }
    return this.lexiconPromise;
  }

  /** Précharge un dictionnaire (au démarrage du serveur ou du worker). */
  async warmUp(language: string): Promise<void> {
    const def = resolveLanguage(language);
    await Promise.all([this.speller(def), def.base === 'fr' ? this.lexicon() : null, def.base === 'fr' && this.options.foreignSpelling !== false ? this.foreignSpeller() : null]);
  }

  async check(options: CheckOptions): Promise<CheckResponse> {
    const started = Date.now();
    let flat: FlattenedAnnotation | null = null;
    let text: string;
    if (options.data) {
      if (!Array.isArray(options.data.annotation)) throw new EngineError("'data' must contain an 'annotation' array", 400, 'invalid_data');
      // Chaque élément : { text: chaîne } ou { markup: chaîne, interpretAs?: chaîne }. Un interpretAs
      // non textuel faussait la table des positions (alertes décalées, longueur 0).
      for (const part of options.data.annotation as unknown[]) {
        const p = part as Record<string, unknown> | null;
        const valid =
          p !== null &&
          typeof p === 'object' &&
          ((typeof p.text === 'string' && p.markup === undefined) || (typeof p.markup === 'string' && (p.interpretAs === undefined || typeof p.interpretAs === 'string')));
        if (!valid) throw new EngineError("Each 'annotation' item must be {text: string} or {markup: string, interpretAs?: string}", 400, 'invalid_data');
      }
      flat = flattenAnnotation(options.data);
      text = flat.plain;
    } else {
      if (typeof options.text !== 'string') throw new EngineError("Missing 'text' or 'data' parameter", 400, 'missing_text');
      text = options.text;
    }
    if (text.length > this.maxTextLength) {
      throw new EngineError(`Text exceeds the limit of ${this.maxTextLength} characters (it has ${text.length})`, 413, 'text_too_long');
    }

    const preferred = (options.preferredVariants ?? []).map(normalizeCode);
    const requested = (options.language ?? '').trim();
    if (!requested) throw new EngineError("Missing 'language' parameter", 400, 'missing_language');
    const detection = detectLanguage(text);
    let language: LanguageDef;
    let detected: DetectedLanguage;
    if (requested.toLowerCase() === 'auto') {
      const fallbackBase = (preferred[0]?.split('-')[0] as LanguageDef['base'] | undefined) ?? 'en';
      language = languageForBase(detection?.base ?? (['fr', 'en', 'es', 'de'].includes(fallbackBase) ? fallbackBase : 'en'), preferred);
      detected = {
        name: language.name,
        code: language.longCode,
        confidence: detection?.confidence ?? 0,
        source: detection ? 'detector' : 'fallback',
      };
    } else {
      language = resolveLanguage(requested, preferred);
      const guess = detection ? languageForBase(detection.base, preferred) : language;
      detected = { name: guess.name, code: guess.longCode, confidence: detection?.confidence ?? 0, source: detection ? 'detector' : 'request' };
    }

    const level = options.level === 'picky' ? 'picky' : 'default';
    // Langue reconnue mais non prise en charge (portugais, italien) : un correcteur orthographique
    // étranger signalerait chaque mot. On ne garde que les règles générales et on le signale.
    const unsupported = requested.toLowerCase() === 'auto' && Boolean(detection?.unsupported);
    const rules = this.selectRules(language, options, level).filter((r) => !unsupported || r.category !== 'TYPOS');
    const ruleMeta = new Map<string, RuleMeta>(
      rules.map((r) => [r.id, { description: describe(r, language.base), category: r.category, issueType: r.issueType, picky: Boolean(r.picky) }]),
    );
    let incomplete = unsupported;
    let speller: SpellChecker | null = null;
    if (rules.some((r) => r.category === 'TYPOS')) {
      try {
        speller = await this.speller(language);
      } catch (error) {
        incomplete = true;
        this.log({ type: 'dictionary_error', language: language.longCode, error: error instanceof Error ? error.message : String(error) });
      }
    }
    const lexicon = language.base === 'fr' && this.options.useLexicon !== false ? await this.lexicon() : null;
    const foreignSpeller = speller && language.base === 'fr' && this.options.foreignSpelling !== false ? await this.foreignSpeller() : null;
    options.signal?.throwIfAborted();
    // Noms propres du document : mots à majuscule vus en milieu de phrase (« … chez Swann »). En
    // tête de phrase, le même mot inconnu est alors un nom, pas une faute.
    const documentNames = language.base === 'fr' ? midSentenceNames(text) : new Map<string, number>();

    const apostrophe = (text.match(/’/g)?.length ?? 0) > (text.match(/'/g)?.length ?? 0) ? '’' : "'";
    // Règles explicitement activées : leurs alertes rétrogradées (rules/quality.ts) restent visibles.
    const explicit = new Set<string>([...(options.enabledRules ?? []), ...rules.filter((r) => options.enabledCategories?.includes(r.category)).map((r) => r.id)]);
    const fingerprint = hashString(
      rules.map((r) => r.id).sort().join(',') + `|${level}|${apostrophe}|${speller ? 1 : 0}|${lexicon ? 1 : 0}|${foreignSpeller ? 1 : 0}|${this.quality ? QUALITY_VERSION : 'brut'}|${[...explicit].sort().join(',')}`,
    );
    const segments = splitSegments(text);
    const total = this.options.suggestionBudget ?? DEFAULT_SUGGESTION_BUDGET;
    const budget: SuggestionBudget = { remaining: total, distance2Floor: total / 3, shortened: 0 };
    const absolute: Array<SlimHit & { segmentStart: number }> = [];
    let cacheHits = 0;
    let cacheMisses = 0;

    for (let k = 0; k < segments.length; k++) {
      const segment = segments[k]!;
      if (!segment.text.trim()) continue;
      const continues = k > 0 && /[,;:]\s*$/.test(segments[k - 1]!.text);
      const names = namesIn(segment.text, documentNames);
      const recurringNames = new Set([...names].filter((n) => (documentNames.get(n) ?? 0) >= 2));
      const key = `relis:${RULES_VERSION}:${language.longCode}:${fingerprint}:${continues ? 1 : 0}:${hashString(segment.text)}:${segment.text.length}:${names.size ? hashString([...names].map((n) => (recurringNames.has(n) ? `${n}*` : n)).sort().join(' ')) : ''}`;
      let hits = this.cache ? await this.cache.get(key) : undefined;
      if (hits) cacheHits++;
      else {
        cacheMisses++;
        const shortenedBefore = budget.shortened ?? 0;
        hits = this.analyzeSegment(segment.text, language, rules, level, { speller, lexicon, foreignSpeller, names, recurringNames }, continues, apostrophe, budget, explicit);
        // Suggestions écourtées faute de budget : pas de mise en cache, le paragraphe sera
        // réanalysé en entier lors d'une prochaine vérification (les autres, en cache, ne coûtent rien).
        if (this.cache && (budget.shortened ?? 0) === shortenedBefore) await this.cache.set(key, hits);
      }
      for (const hit of hits) absolute.push({ ...hit, segmentStart: segment.start });
      options.signal?.throwIfAborted();
    }

    // Adaptateur de style externe (optionnel, jamais bloquant).
    if (options.useStyleAdapter && this.options.styleAdapter) {
      const styleHits = await this.runStyleAdapter(segments, language, options.signal);
      for (const hit of styleHits) absolute.push(hit);
      if (styleHits.length) ruleMeta.set(STYLE_RULE_ID, { description: 'Suggestion de style (IA)', category: 'STYLE', issueType: 'style', picky: false });
    }

    // Dictionnaire personnel.
    const personal = new Set((options.personalWords ?? []).map((w) => normalizeWord(w).toLowerCase()).filter(Boolean));
    const filtered = absolute.filter((hit) => {
      if (!personal.size || ruleMeta.get(hit.rule)?.category !== 'TYPOS') return true;
      const word = text.slice(hit.segmentStart + hit.offset, hit.segmentStart + hit.offset + hit.length);
      return !personal.has(normalizeWord(word).toLowerCase());
    });

    // Au-delà de MAX_MATCHES alertes (texte de remplissage, données collées), la réponse et
    // l'affichage deviennent ingérables : on garde les premières et on signale un résultat incomplet.
    const sorted = this.dedupe(filtered).sort((a, b) => a.segmentStart + a.offset - (b.segmentStart + b.offset) || b.length - a.length);
    const truncated = sorted.length > MAX_MATCHES;
    const matches = (truncated ? sorted.slice(0, MAX_MATCHES) : sorted).map((hit) => this.toMatch(hit, text, language, ruleMeta, flat));
    // Deux corrections automatiques de règles différentes sur des mots voisins (« son unanimes » :
    // « sont » ET « unanime ») se contredisent souvent : chacune suppose l'autre mot juste. On
    // demande alors un clic pour les deux.
    let previous: Match | undefined;
    for (const m of matches) {
      if (!m.confident) continue;
      if (previous && m.offset - (previous.offset + previous.length) <= 2 && m.offset >= previous.offset + previous.length && previous.rule.id + (previous.rule.subId ?? '') !== m.rule.id + (m.rule.subId ?? '')) {
        previous.confident = false;
        m.confident = false;
      }
      previous = m;
    }

    this.log({
      type: 'check',
      language: language.longCode,
      characters: text.length,
      matches: matches.length,
      durationMs: Date.now() - started,
      cacheHits,
      cacheMisses,
    });

    return {
      software: {
        name: this.options.softwareName ?? 'Relis',
        version: ENGINE_VERSION,
        buildDate: this.buildDate,
        apiVersion: 1,
        premium: false,
        status: '',
      },
      warnings: { incompleteResults: incomplete || truncated },
      language: { name: language.name, code: language.longCode, detectedLanguage: detected },
      matches,
    };
  }

  private selectRules(language: LanguageDef, options: CheckOptions, level: 'default' | 'picky'): Rule[] {
    const enabledRules = new Set(options.enabledRules ?? []);
    const disabledRules = new Set(options.disabledRules ?? []);
    const enabledCategories = new Set(options.enabledCategories ?? []);
    const disabledCategories = new Set(options.disabledCategories ?? []);
    return rulesFor(language).filter((rule) => {
      const explicit = enabledRules.has(rule.id) || enabledCategories.has(rule.category);
      if (options.enabledOnly) return explicit;
      if (disabledRules.has(rule.id) || disabledCategories.has(rule.category)) return false;
      if (rule.picky && level !== 'picky' && !explicit) return false;
      if (rule.defaultOff && !explicit) return false;
      return true;
    });
  }

  /** Pipeline : tokenisation → phrases → règles (orthographe incluse) pour un paragraphe. */
  private analyzeSegment(
    text: string,
    language: LanguageDef,
    rules: Rule[],
    level: 'default' | 'picky',
    resources: { speller: SpellChecker | null; lexicon: Lexicon | null; foreignSpeller: SpellChecker | null; names: ReadonlySet<string>; recurringNames: ReadonlySet<string> },
    continuesPreviousLine: boolean,
    apostrophe: "'" | '’',
    suggestionBudget?: SuggestionBudget,
    explicit: ReadonlySet<string> = new Set(),
  ): SlimHit[] {
    const tokens = tokenize(text, { splitFrenchElision: language.base === 'fr' });
    const sentences = splitSentences(tokens);
    const ctx: RuleContext = {
      text,
      tokens,
      significant: tokens.filter((t) => t.kind !== 'space'),
      sentences,
      language,
      base: language.base,
      level,
      ...resources,
      continuesPreviousLine,
      apostrophe,
      suggestionBudget,
    };
    const hits: SlimHit[] = [];
    for (const rule of rules) {
      try {
        for (const hit of rule.check(ctx)) {
          if (hit.length <= 0 || hit.offset < 0 || hit.offset + hit.length > text.length) continue;
          if (splitsSurrogatePair(text, hit.offset) || splitsSurrogatePair(text, hit.offset + hit.length)) continue;
          // Fausses alertes mesurées trop fréquentes : niveau exigeant seulement.
          if (level === 'default' && this.quality && !explicit.has(rule.id) && isDemoted(rule.id, hit.subId)) continue;
          const index = sentenceAt(sentences, hit.offset);
          const sentence = sentences[index];
          hits.push({
            rule: rule.id,
            subId: hit.subId,
            offset: hit.offset,
            length: hit.length,
            message: hit.message,
            shortMessage: hit.shortMessage ?? '',
            replacements: hit.replacements.filter((r, i, all) => r !== text.slice(hit.offset, hit.offset + hit.length) && all.indexOf(r) === i).slice(0, 8),
            safe: hit.safe && hit.replacements.length === 1 ? true : undefined,
            confident: hit.confident,
            sentenceStart: sentence?.start ?? 0,
            sentenceEnd: sentence?.end ?? text.length,
          });
        }
      } catch (error) {
        this.log({ type: 'rule_error', rule: rule.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return hits;
  }

  /** Supprime les doublons exacts (même portée) en gardant la règle la plus spécifique. */
  private dedupe<T extends SlimHit & { segmentStart: number }>(hits: T[]): T[] {
    const seen = new Map<string, T>();
    for (const hit of hits) {
      const key = `${hit.segmentStart + hit.offset}:${hit.length}`;
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, hit);
        continue;
      }
      const isSpelling = (rule: string) => /SPELL|MORFOLOGIK/.test(rule);
      const sameFix = existing.replacements.join('\u0000') === hit.replacements.join('\u0000');
      if (isSpelling(existing.rule) && !isSpelling(hit.rule)) seen.set(key, hit);
      else if (!sameFix && !isSpelling(hit.rule)) seen.set(`${key}:${hit.rule}`, hit);
    }
    return [...seen.values()];
  }

  private toMatch(
    hit: SlimHit & { segmentStart: number },
    text: string,
    language: LanguageDef,
    ruleMeta: Map<string, RuleMeta>,
    flat: FlattenedAnnotation | null,
  ): Match {
    const offset = hit.segmentStart + hit.offset;
    const meta = ruleMeta.get(hit.rule) ?? { description: hit.rule, category: 'MISC' as CategoryId, issueType: 'uncategorized' as IssueType, picky: false };
    let contextStart = Math.max(0, offset - CONTEXT_WINDOW);
    let contextEnd = Math.min(text.length, offset + hit.length + CONTEXT_WINDOW);
    if (splitsSurrogatePair(text, contextStart)) contextStart--;
    if (splitsSurrogatePair(text, contextEnd)) contextEnd++;
    const prefix = contextStart > 0 ? '...' : '';
    const suffix = contextEnd < text.length ? '...' : '';
    const contextText = prefix + text.slice(contextStart, contextEnd).replace(/[\r\n\u2028\u2029]/g, ' ') + suffix;
    const position = flat ? mapRange(flat, offset, hit.length) : { offset, length: hit.length };
    const typeName = meta.category === 'TYPOS' ? 'UnknownWord' : HINT_CATEGORIES.has(meta.category) ? 'Hint' : 'Other';
    const match: Match = {
      message: hit.message,
      shortMessage: hit.shortMessage,
      offset: position.offset,
      length: position.length,
      replacements: hit.replacements.map((value) => ({ value })),
      context: { text: contextText, offset: prefix.length + (offset - contextStart), length: hit.length },
      sentence: boundedSentence(text, hit.segmentStart + hit.sentenceStart, hit.segmentStart + hit.sentenceEnd, offset, hit.length),
      type: { typeName },
      rule: {
        id: hit.rule,
        ...(hit.subId ? { subId: hit.subId } : {}),
        description: meta.description,
        issueType: meta.issueType,
        category: { id: meta.category, name: categoryName(meta.category, language.base) },
        ...(meta.picky || (this.quality && isDemoted(hit.rule, hit.subId)) ? { tags: ['picky'] } : {}),
      },
      ignoreForIncompleteSentence: meta.category !== 'TYPOS',
      contextForSureMatch: hit.safe ? 1 : 0,
    };
    const autofix = !this.quality || !isNoAutofix(hit.rule, hit.subId);
    if (hit.safe && autofix) match.safe = true;
    // Confiance : règle sûre, orthographe avec un net gagnant, ou suggestion unique hors style
    // (une suggestion de style est un avis, pas une correction) ; `confident: false` l'interdit.
    // Les règles dont la précision mesurée est insuffisante (rules/quality.ts) demandent un clic.
    const confident =
      hit.replacements.length > 0 &&
      autofix &&
      // Orthographe : seule la règle juge (une suggestion unique peut remplacer un nom propre inconnu).
      (hit.safe || hit.confident === true || (hit.confident !== false && hit.replacements.length === 1 && meta.category !== 'STYLE' && meta.category !== 'REDUNDANCY' && meta.category !== 'TYPOS'));
    match.confident = Boolean(confident);
    return match;
  }

  private async runStyleAdapter(
    segments: Array<{ start: number; text: string }>,
    language: LanguageDef,
    signal?: AbortSignal,
  ): Promise<Array<SlimHit & { segmentStart: number }>> {
    const adapter = this.options.styleAdapter!;
    const results: Array<SlimHit & { segmentStart: number }> = [];
    const candidates = segments.filter((s) => s.text.trim().length >= 25).slice(0, 12);
    await Promise.all(
      candidates.map(async (segment) => {
        const key = `relis-style:${adapter.name}:${language.longCode}:${hashString(segment.text)}`;
        let hits = this.cache ? await this.cache.get(key) : undefined;
        if (!hits) {
          try {
            const suggestions = await adapter.suggest({ text: segment.text, language, signal });
            hits = [];
            let cursor = 0;
            for (const s of suggestions) {
              let index = segment.text.indexOf(s.original, cursor);
              if (index === -1) index = segment.text.indexOf(s.original);
              if (index === -1) continue;
              cursor = index + s.original.length;
              hits.push({
                rule: STYLE_RULE_ID,
                offset: index,
                length: s.original.length,
                message: s.message || 'Reformulation suggérée.',
                shortMessage: 'Style',
                replacements: [s.replacement],
                sentenceStart: 0,
                sentenceEnd: segment.text.length,
              });
            }
            if (this.cache) await this.cache.set(key, hits);
          } catch (error) {
            this.log({ type: 'style_adapter_error', error: error instanceof Error ? error.message : String(error) });
            hits = [];
          }
        }
        for (const hit of hits) results.push({ ...hit, segmentStart: segment.start });
      }),
    );
    return results;
  }

  private log(event: EngineLogEvent): void {
    this.options.logger?.(event);
  }
}

/**
 * Phrase de l'alerte, bornée : un texte sans ponctuation forme une seule « phrase » de plusieurs
 * milliers de caractères, recopiée dans chaque alerte (réponses de centaines de Mo). Au-delà de
 * 600 caractères, on ne garde qu'une fenêtre autour du passage.
 */
const MAX_SENTENCE = 600;
/** Nombre maximal d'alertes renvoyées pour une vérification. */
export const MAX_MATCHES = 2000;
function boundedSentence(text: string, start: number, end: number, offset: number, length: number): string {
  if (end - start <= MAX_SENTENCE) return text.slice(start, end);
  let from = Math.max(start, offset - 250);
  let to = Math.min(end, offset + length + 250);
  if (splitsSurrogatePair(text, from)) from--;
  if (splitsSurrogatePair(text, to)) to++;
  return (from > start ? '…' : '') + text.slice(from, to) + (to < end ? '…' : '');
}

const MID_SENTENCE_NAME = /(?<=[\p{Ll}\p{N},;)»”]\s+)\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)*/gu;
/** Mots à majuscule précédés d'un mot en minuscules ou d'une virgule : noms propres probables. */
function midSentenceNames(text: string): Map<string, number> {
  const names = new Map<string, number>();
  for (const name of text.match(MID_SENTENCE_NAME) ?? []) names.set(name, (names.get(name) ?? 0) + 1);
  return names;
}
/** Noms du document présents dans ce segment (ils entrent dans la clé de cache). */
function namesIn(segment: string, names: ReadonlyMap<string, number>): Set<string> {
  const out = new Set<string>();
  if (!names.size) return out;
  for (const w of segment.match(/\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)*/gu) ?? []) if (names.has(w)) out.add(w);
  return out;
}
