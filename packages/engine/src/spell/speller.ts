import type { BaseLanguage } from '../languages.ts';
import { PackedWordList } from './wordlist.ts';

/**
 * Couche orthographique « pluggable » : toute implémentation de SpellChecker peut remplacer
 * le correcteur par défaut (ex. Hunspell natif côté serveur, service distant).
 */
export interface SpellChecker {
  isCorrect(word: string): boolean;
  /** Suggestions triées de la plus probable à la moins probable. */
  suggest(word: string, max?: number): string[];
  /** Variante avec le coût d'édition estimé (plus petit = plus proche). */
  suggestDetailed?(word: string, max?: number, budget?: SuggestionBudget): ScoredSuggestion[];
}

/**
 * Budget partagé par tous les mots d'une vérification, en recherches binaires. Sous le seuil
 * `distance2Floor`, les suggestions se limitent aux fautes d'une lettre ; à 0, les mots inconnus
 * sont signalés sans suggestion. Un texte de mots inconnus (langue étrangère, charabia, code)
 * ne bloque donc plus le serveur ni le worker.
 */
export interface SuggestionBudget {
  /** Recherches restantes pour toute la vérification. À 0, plus aucune suggestion n'est calculée. */
  remaining: number;
  /** Les fautes de deux lettres (coûteuses) ne sont plus cherchées sous ce seuil. */
  distance2Floor?: number;
  /** Nombre de recherches écourtées faute de budget. */
  shortened?: number;
}

export interface ScoredSuggestion {
  value: string;
  cost: number;
}

type Casing = 'lower' | 'capitalized' | 'upper' | 'mixed';

const ALPHABETS: Record<BaseLanguage, string> = {
  fr: "abcdefghijklmnopqrstuvwxyzàâäçéèêëîïôöùûüÿœæ-'",
  en: "abcdefghijklmnopqrstuvwxyz'-",
  es: 'abcdefghijklmnopqrstuvwxyzáéíóúüñ-',
  de: 'abcdefghijklmnopqrstuvwxyzäöüß-',
};

/** Lettres les plus fréquentes : alphabet réduit pour les distances 2 (coût maîtrisé). */
const FREQUENT: Record<BaseLanguage, string> = {
  fr: 'esaitnrulodcpméèvgqfhbàê',
  en: 'etaoinshrdlcumwfgypbvk',
  es: 'eaosrnidlctumpbgvyqhfáéíóñ',
  de: 'enisratdhulcgmobwfkzpvüäö',
};

const KEYBOARDS: Record<BaseLanguage, string[]> = {
  fr: ['azertyuiop', 'qsdfghjklm', 'wxcvbn'],
  en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  es: ['qwertyuiop', 'asdfghjklñ', 'zxcvbnm'],
  de: ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnm'],
};

/**
 * Équivalences phonétiques (graphies qui se prononcent pareil) : l'erreur la plus fréquente
 * des rédacteurs francophones (« fôte » → « faute », « rouje » → « rouge »). Chaque paire est
 * appliquée dans les deux sens, une fois par position, avec un coût réduit.
 */
const PHONETIC: Record<BaseLanguage, Array<[string, string]>> = {
  fr: [
    ['o', 'au'], ['ô', 'au'], ['o', 'eau'], ['ô', 'eau'], ['au', 'eau'], ['è', 'ai'], ['ê', 'ai'], ['è', 'ei'], ['é', 'ai'], ['é', 'er'], ['é', 'ez'],
    ['an', 'en'], ['an', 'am'], ['en', 'em'], ['in', 'ain'], ['in', 'ein'], ['in', 'im'], ['f', 'ph'], ['k', 'qu'], ['c', 'qu'], ['k', 'c'],
    ['s', 'ss'], ['s', 'c'], ['s', 'ç'], ['ss', 'c'], ['ss', 'ç'], ['j', 'g'], ['g', 'gu'], ['gn', 'ni'], ['ill', 'y'], ['x', 'cs'], ['ks', 'x'],
    ['oi', 'oa'], ['ou', 'u'], ['eu', 'oeu'], ['eu', 'œu'], ['an', 'ant'], ['é', 'et'], ['t', 'th'], ['ui', 'uy'], ['ion', 'tion'], ['sion', 'tion'],
  ],
  en: [
    ['f', 'ph'], ['k', 'c'], ['k', 'ck'], ['c', 's'], ['ie', 'ei'], ['ee', 'ea'], ['oo', 'u'], ['er', 'or'], ['er', 'ar'], ['ant', 'ent'],
    ['ance', 'ence'], ['able', 'ible'], ['shun', 'tion'], ['sion', 'tion'], ['j', 'g'], ['z', 's'], ['w', 'wh'], ['r', 'wr'], ['n', 'kn'],
  ],
  es: [['b', 'v'], ['y', 'll'], ['s', 'z'], ['s', 'c'], ['c', 'z'], ['j', 'g'], ['k', 'qu'], ['k', 'c'], ['', 'h'], ['i', 'y'], ['r', 'rr']],
  de: [['f', 'v'], ['f', 'ph'], ['ei', 'ai'], ['eu', 'äu'], ['t', 'dt'], ['t', 'th'], ['k', 'ck'], ['z', 'tz'], ['s', 'ß'], ['ss', 'ß'], ['ie', 'i'], ['e', 'ä']],
};

const VOWELS = new Set([...'aeiouyàâäéèêëîïôöùûüÿáíóúœæ']);

/** Lettres à une seule lettre acceptées lors d'un découpage « motcollé » → « mot collé ». */
const ONE_LETTER_WORDS: Record<BaseLanguage, Set<string>> = {
  fr: new Set(['a', 'à', 'y']),
  en: new Set(['a', 'i']),
  es: new Set(['a', 'e', 'o', 'u', 'y']),
  de: new Set([]),
};

function fold(char: string): string {
  return char.normalize('NFD').replace(/\p{M}/gu, '');
}

/** Caractères invisibles tolérés à l'intérieur d'un mot (trait d'union conditionnel, chasse nulle, nul). */
export const INVISIBLE_IN_WORD = /[\u00AD\u200B\u200C\u200D\u2060\uFEFF\u0000]/g;

export function normalizeWord(word: string): string {
  return word.replace(INVISIBLE_IN_WORD, '').normalize('NFC').replace(/[’ʼ]/g, "'");
}

function casingOf(word: string): Casing {
  const lower = word.toLowerCase();
  if (word === lower) return 'lower';
  const upper = word.toUpperCase();
  if (word === upper) return word.length > 1 ? 'upper' : 'capitalized';
  const rest = word.slice(1);
  if (word.charAt(0) !== word.charAt(0).toLowerCase() && rest === rest.toLowerCase()) return 'capitalized';
  return 'mixed';
}

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function applyCasing(word: string, casing: Casing): string {
  if (casing === 'capitalized') return capitalize(word);
  if (casing === 'upper') return word.toUpperCase();
  return word;
}

function buildAdjacency(rows: string[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (a: string | undefined, b: string | undefined) => {
    if (!a || !b) return;
    if (!map.has(a)) map.set(a, new Set());
    map.get(a)!.add(b);
  };
  rows.forEach((row, r) => {
    [...row].forEach((char, c) => {
      add(char, row[c - 1]);
      add(char, row[c + 1]);
      for (const dr of [-1, 1]) {
        const other = rows[r + dr];
        if (!other) continue;
        add(char, other[c]);
        add(char, other[c - 1]);
        add(char, other[c + 1]);
      }
    });
  });
  return map;
}

export interface SpellerOptions {
  base: BaseLanguage;
  /** de-CH : « ss » accepté à la place de « ß ». */
  swissGerman?: boolean;
  /** Nombre maximal de recherches pour les candidats à distance 2 (défaut 20 000). */
  distance2Lookups?: number;
}

/** Budget par défaut de la distance 2, en recherches binaires (≈ 0,3 µs chacune). */
const DISTANCE2_LOOKUPS = Number(globalThis.process?.env?.RELIS_D2 ?? 20_000);

/** Au-delà, aucune suggestion n'est calculée. */
const MAX_SUGGEST_LENGTH = 30;

/**
 * Correcteur basé sur une liste de formes fléchies + suggestions par distance d'édition
 * (Damerau-Levenshtein pondérée : accents, clavier, lettres doublées, inversions).
 */
export class WordListSpeller implements SpellChecker {
  private readonly alphabet: string[];
  private readonly frequent: string[];
  private readonly adjacency: Map<string, Set<string>>;
  private readonly accentVariants: Map<string, string[]>;
  private readonly suggestionCache = new Map<string, ScoredSuggestion[]>();
  private readonly base: BaseLanguage;

  constructor(
    private readonly words: PackedWordList,
    private readonly options: SpellerOptions,
  ) {
    this.base = options.base;
    this.alphabet = [...ALPHABETS[options.base]];
    this.frequent = [...FREQUENT[options.base]];
    this.adjacency = buildAdjacency(KEYBOARDS[options.base]);
    this.accentVariants = new Map();
    for (const char of this.alphabet) {
      const key = fold(char);
      if (key.length !== 1 || !/\p{L}/u.test(key)) continue;
      if (!this.accentVariants.has(key)) this.accentVariants.set(key, []);
      this.accentVariants.get(key)!.push(char);
    }
    if (options.base === 'de') this.accentVariants.set('s', ['s', 'ß']);
    if (options.base === 'fr') this.accentVariants.set('o', [...(this.accentVariants.get('o') ?? ['o']), 'œ']);
  }

  get size(): number {
    return this.words.size;
  }

  /** Recherches binaires effectuées (mot ou préfixe) : unité du budget de la distance 2. */
  private work = 0;

  private lookup(word: string): boolean {
    this.work++;
    return this.words.has(word);
  }

  /** Mémo des préfixes vivants, propre à un calcul de suggestions (vidé à chaque appel). */
  private prefixMemo = new Map<string, boolean>();

  /** Au moins une forme (telle quelle ou capitalisée) commence par ce préfixe. */
  private alivePrefix(prefix: string): boolean {
    if (prefix.length <= 1) return true;
    // Une unité par appel, mémo ou non : le budget (donc les suggestions) ne dépend pas des mots
    // vus auparavant.
    this.work++;
    let alive = this.prefixMemo.get(prefix);
    if (alive === undefined) {
      alive = this.words.hasPrefix(prefix) || this.words.hasPrefix(capitalize(prefix));
      this.prefixMemo.set(prefix, alive);
    }
    return alive;
  }

  /**
   * Longueur du plus long préfixe de `chars` par lequel commence au moins une forme. Une modification
   * en position i garde les i premiers caractères : au-delà de ce préfixe, elle ne peut produire
   * aucun mot. Pour un mot inventé, le préfixe vivant ne dépasse guère 2 ou 3 lettres.
   */
  private aliveLength(chars: string[]): number {
    let prefix = '';
    for (let i = 0; i < chars.length; i++) {
      prefix += chars[i]!;
      if (!this.alivePrefix(prefix)) return i;
    }
    return chars.length;
  }

  /** Mot connu tel quel, ou en minuscules s'il porte une majuscule de position. */
  private knownSimple(word: string): boolean {
    if (this.lookup(word)) return true;
    const casing = casingOf(word);
    if (casing === 'lower') return false;
    const lower = word.toLowerCase();
    if (this.lookup(lower)) return true;
    if (casing === 'upper' && this.lookup(capitalize(lower))) return true;
    return false;
  }

  private knownAnyCase(word: string): boolean {
    return this.lookup(word) || this.lookup(word.toLowerCase()) || this.lookup(capitalize(word.toLowerCase()));
  }

  private germanCompound(word: string, depth = 0): boolean {
    if (word.length < 7 || depth > 1) return false;
    for (let i = 3; i <= word.length - 3; i++) {
      const left = word.slice(0, i);
      const right = word.slice(i);
      const leftOk =
        this.knownAnyCase(left) ||
        (/(?:s|n|es|en|er)$/.test(left) && this.knownAnyCase(left.replace(/(?:es|en|er|s|n)$/, '')) && left.length > 4);
      if (!leftOk) continue;
      if (this.lookup(capitalize(right)) || this.lookup(right) || this.germanCompound(capitalize(right), depth + 1)) return true;
    }
    return false;
  }

  isCorrect(raw: string): boolean {
    const word = normalizeWord(raw);
    if (!word) return true;
    if (this.knownSimple(word)) return true;
    if (word.includes('-')) {
      const parts = word.split('-');
      if (parts.every((p) => p.length > 0 && (this.knownSimple(p) || this.knownSimple(p.toLowerCase())))) return true;
    }
    if (this.options.swissGerman && word.includes('ss')) {
      let index = word.indexOf('ss');
      while (index !== -1) {
        if (this.knownSimple(word.slice(0, index) + 'ß' + word.slice(index + 2))) return true;
        index = word.indexOf('ss', index + 1);
      }
    }
    if (this.base === 'de' && this.germanCompound(word)) return true;
    return false;
  }

  suggest(raw: string, max = 5): string[] {
    return this.suggestDetailed(raw, max).map((s) => s.value);
  }

  suggestDetailed(raw: string, max = 5, budget?: SuggestionBudget): ScoredSuggestion[] {
    const word = normalizeWord(raw);
    const cacheKey = `${word}\u0000${max}`;
    const cached = this.suggestionCache.get(cacheKey);
    if (cached) return cached;
    let shortened = false;
    const workAtStart = this.work;
    if (budget && budget.remaining <= 0) {
      budget.shortened = (budget.shortened ?? 0) + 1;
      return [];
    }

    // Suggestions inutiles (et coûteuses : génération quadratique) pour un « mot » de plus de 30 lettres.
    if ([...word].length > MAX_SUGGEST_LENGTH) {
      this.suggestionCache.set(cacheKey, []);
      return [];
    }
    if (this.prefixMemo.size > 50_000) this.prefixMemo.clear();
    const casing = casingOf(word);
    const base = casing === 'mixed' ? word : word.toLowerCase();
    const candidates = new Map<string, number>();
    const consider = (candidate: string, cost: number) => {
      if (!candidate || candidate === base) return;
      let found: string | undefined;
      let finalCost = cost;
      if (this.lookup(candidate)) found = candidate;
      else if (this.lookup(capitalize(candidate))) {
        found = capitalize(candidate);
        finalCost += 0.05;
      }
      if (found === undefined) return;
      const previous = candidates.get(found);
      if (previous === undefined || finalCost < previous) candidates.set(found, finalCost);
    };

    // 0. Problème de casse uniquement (« paris » → « Paris », « haus » → « Haus »).
    // Pas pour deux lettres : la forme capitalisée est alors surtout une abréviation (« va » → « Va »).
    if (!this.lookup(base) && this.lookup(capitalize(base))) candidates.set(capitalize(base), [...base].length >= 3 ? 0.1 : 0.9);

    // 1. Accents manquants ou erronés (« ecole » → « école », « deja » → « déjà »).
    this.accentCandidates(base, consider);

    // 1 bis. Équivalences phonétiques (avec, en plus, une éventuelle correction d'accent).
    const phonetic = this.phoneticVariants(base);
    for (const variant of phonetic) {
      consider(variant, 0.4);
      this.accentCandidates(variant, (candidate, cost) => consider(candidate, 0.4 + cost));
    }
    // Deux équivalences (« filosofie » → « philosophie ») si rien de proche n'a été trouvé.
    if (Math.min(...candidates.values(), Infinity) > 0.5 && phonetic.size <= 200) {
      for (const variant of phonetic) for (const second of this.phoneticVariants(variant)) consider(second, 0.8);
    }

    // 1 ter. Fautes morphologiques fréquentes (« chevals » → « chevaux », « erreure » → « erreur »).
    for (const [candidate, cost] of this.morphology(base)) consider(candidate, cost);

    // 2. Distance d'édition 1 pondérée.
    const level1 = this.edits(base, this.alphabet);
    for (const [candidate, cost] of level1) consider(candidate, cost);

    // 3. Distance 2, seulement si rien de convaincant. Chaque variante de niveau 1 n'est modifiée
    // qu'à l'intérieur de son préfixe vivant ; le budget est compté en recherches (et non en temps)
    // pour que les suggestions soient les mêmes quelle que soit la charge de la machine.
    const best = Math.min(...candidates.values(), Infinity);
    if ((candidates.size < max || best > 0.75) && base.length >= 3 && base.length <= 14) {
      const spent = this.work - workAtStart;
      const allowed = Math.min(this.options.distance2Lookups ?? DISTANCE2_LOOKUPS, budget ? Math.max(0, budget.remaining - spent - (budget.distance2Floor ?? 0)) : Infinity);
      const stop = this.work + allowed;
      if (allowed > 0) {
        const ordered = [...level1].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        for (const [first, firstCost] of ordered) {
          for (const [candidate, cost] of this.edits(first, this.frequent)) consider(candidate, firstCost + cost + 0.1);
          if (this.work > stop) break;
        }
      }
      if (budget) {
        if (allowed < (this.options.distance2Lookups ?? DISTANCE2_LOOKUPS)) {
          budget.shortened = (budget.shortened ?? 0) + 1;
          shortened = true;
        }
      }
    }

    // 4. Mots collés (« alot » → « a lot », « jesuis » → « je suis »).
    for (let i = 1; i < base.length; i++) {
      const left = base.slice(0, i);
      const right = base.slice(i);
      if (right.length < 2) continue;
      if (left.length < 2 && !ONE_LETTER_WORDS[this.base].has(left)) continue;
      if (this.lookup(left) && this.lookup(right)) {
        // Un peu plus cher qu'une faute d'une lettre : « beaucoups » → « beaucoup » avant « beau coups ».
        const joined = `${left} ${right}`;
        if (!candidates.has(joined) || candidates.get(joined)! > 1.05) candidates.set(joined, 1.05);
      }
    }

    const firstChar = fold(base.charAt(0));
    const result = [...candidates.entries()]
      .sort((a, b) => {
        if (a[1] !== b[1]) return a[1] - b[1];
        const lenA = Math.abs(a[0].length - base.length);
        const lenB = Math.abs(b[0].length - base.length);
        if (lenA !== lenB) return lenA - lenB;
        const firstA = fold(a[0].charAt(0).toLowerCase()) === firstChar ? 0 : 1;
        const firstB = fold(b[0].charAt(0).toLowerCase()) === firstChar ? 0 : 1;
        if (firstA !== firstB) return firstA - firstB;
        return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
      })
      .slice(0, max)
      .map(([candidate, cost]) => {
        // Un nom propre trouvé tel quel garde sa casse ; sinon on reprend celle du mot saisi.
        const value =
          candidate !== candidate.toLowerCase() && casing !== 'upper' ? candidate : applyCasing(candidate, casing === 'mixed' ? 'lower' : casing);
        return { value, cost };
      })
      .filter((candidate, index, all) => candidate.value !== word && all.findIndex((c) => c.value === candidate.value) === index);

    if (budget) budget.remaining -= this.work - workAtStart;
    // Un résultat écourté par le budget n'est pas mémorisé : il sera recalculé en entier plus tard.
    if (!shortened) {
      if (this.suggestionCache.size > 2000) this.suggestionCache.clear();
      this.suggestionCache.set(cacheKey, result);
    }
    return result;
  }

  private morphology(word: string): Array<[string, number]> {
    if (this.base !== 'fr') return [];
    const result: Array<[string, number]> = [];
    // Pluriels irréguliers écrits en -s.
    for (const [from, to] of [
      ['als', 'aux'],
      ['ails', 'aux'],
      ['eaus', 'eaux'],
      ['aus', 'aux'],
      ['eus', 'eux'],
      ['ous', 'oux'],
    ] as const) {
      if (word.endsWith(from)) result.push([word.slice(0, -from.length) + to, 0.3]);
    }
    // Lettre finale en trop (« erreure », « beaucoups », « parmis ») : faute très courante.
    if (word.length > 3 && /[estx]$/.test(word)) result.push([word.slice(0, -1), 0.6]);
    // Même faute au pluriel : « erreures » → « erreurs ».
    if (word.length > 4 && /[^aeiouy]es$/.test(word)) result.push([word.slice(0, -2) + 's', 0.6]);
    return result;
  }

  private phoneticVariants(word: string): Set<string> {
    const result = new Set<string>();
    for (const [a, b] of PHONETIC[this.base]) {
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        if (!from) {
          for (let i = 0; i <= word.length; i++) result.add(word.slice(0, i) + to + word.slice(i));
          continue;
        }
        let index = word.indexOf(from);
        while (index !== -1) {
          result.add(word.slice(0, index) + to + word.slice(index + from.length));
          index = word.indexOf(from, index + 1);
        }
      }
    }
    result.delete(word);
    return result;
  }

  private accentCandidates(word: string, consider: (c: string, cost: number) => void): void {
    const chars = [...word];
    const positions: number[] = [];
    chars.forEach((char, i) => {
      if ((this.accentVariants.get(fold(char))?.length ?? 0) > 1) positions.push(i);
    });
    if (positions.length === 0 || positions.length > 12) return;
    let budget = 4000;
    const walk = (index: number, current: string[], changes: number) => {
      if (budget-- <= 0) return;
      if (index === positions.length) {
        if (changes > 0) consider(current.join(''), 0.25 * changes);
        return;
      }
      const position = positions[index]!;
      const original = chars[position]!;
      // Élagage : le préfixe jusqu'à cette lettre doit pouvoir commencer un mot.
      const head = current.slice(0, position).join('');
      if (this.alivePrefix(head + original)) walk(index + 1, current, changes);
      if (changes >= 3) return;
      for (const variant of this.accentVariants.get(fold(original)) ?? []) {
        if (variant === original) continue;
        if (!this.alivePrefix(head + variant)) continue;
        current[position] = variant;
        walk(index + 1, current, changes + 1);
        current[position] = original;
      }
    };
    walk(0, [...chars], 0);
  }

  private replaceCost(from: string, to: string): number {
    if (fold(from) === fold(to)) return 0.25;
    if (this.adjacency.get(fold(from))?.has(fold(to))) return 0.7;
    if (VOWELS.has(from) && VOWELS.has(to)) return 0.85;
    return 1;
  }

  /** Toutes les chaînes à distance 1 (suppression, inversion, substitution, insertion) avec leur coût. */
  private edits(word: string, alphabet: string[]): Map<string, number> {
    const result = new Map<string, number>();
    const put = (candidate: string, cost: number) => {
      const previous = result.get(candidate);
      if (previous === undefined || cost < previous) result.set(candidate, cost);
    };
    const chars = [...word];
    const n = chars.length;
    // Une modification en position i garde chars[0..i) : inutile d'aller au-delà du préfixe vivant.
    const limit = this.aliveLength(chars);
    // Préfixes et suffixes calculés une fois (au lieu d'un join par variante).
    const prefix: string[] = [''];
    for (let i = 0; i < n; i++) prefix.push(prefix[i]! + chars[i]!);
    const suffix: string[] = new Array<string>(n + 1).fill('');
    for (let i = n - 1; i >= 0; i--) suffix[i] = chars[i]! + suffix[i + 1]!;
    // Et chaque variante n'est construite que si ses i + 1 premiers caractères peuvent encore
    // commencer un mot (mémo partagé : quelques dizaines de préfixes distincts par mot).
    const alive = (head: string) => this.alivePrefix(head);
    for (let i = 0; i < n && i <= limit; i++) {
      const char = chars[i]!;
      const head = prefix[i]!;
      const doubled = chars[i - 1] === char || chars[i + 1] === char;
      if (i === n - 1 || alive(head + chars[i + 1]!)) put(head + suffix[i + 1]!, doubled ? 0.5 : 1);
      if (i < n - 1 && chars[i + 1] !== char && alive(head + chars[i + 1]!)) put(head + chars[i + 1]! + char + suffix[i + 2]!, 0.55);
      for (const replacement of alphabet) {
        if (replacement === char || !alive(head + replacement)) continue;
        put(head + replacement + suffix[i + 1]!, this.replaceCost(char, replacement));
      }
    }
    for (let i = 0; i <= n && i <= limit; i++) {
      const before = prefix[i]!;
      const after = suffix[i]!;
      for (const insertion of alphabet) {
        if (!alive(before + insertion)) continue;
        const doubling = chars[i - 1] === insertion || chars[i] === insertion;
        put(before + insertion + after, doubling ? 0.5 : insertion === "'" || insertion === '-' ? 0.6 : 1);
      }
    }
    return result;
  }
}

export function createSpeller(frontCoded: string, options: SpellerOptions): WordListSpeller {
  return new WordListSpeller(PackedWordList.fromFrontCoded(frontCoded), options);
}
