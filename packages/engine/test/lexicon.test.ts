import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { Lexicon, parseGrammalecteTag, type Analysis } from '../src/index.ts';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'lexicon', 'fr-lexicon.txt');
let lexicon: Lexicon;

/** Vrai si une analyse de `form` contient tous les champs de `expected`. */
function hasAnalysis(form: string, expected: Partial<Analysis>): boolean {
  return lexicon.analyses(form).some((a) => Object.entries(expected).every(([k, v]) => a[k as keyof Analysis] === v));
}

beforeAll(() => {
  const text = fs.readFileSync(file, 'utf8');
  (globalThis as { gc?: () => void }).gc?.();
  const before = process.memoryUsage();
  const started = performance.now();
  lexicon = Lexicon.fromSource(text);
  const elapsed = performance.now() - started;
  (globalThis as { gc?: () => void }).gc?.();
  const after = process.memoryUsage();
  const heap = (after.heapUsed - before.heapUsed) / 1e6;
  const buffers = (after.arrayBuffers - before.arrayBuffers) / 1e6;
  console.log(
    `[lexique] ${lexicon.size} formes, ${lexicon.entryCount} analyses brutes : chargement ${elapsed.toFixed(0)} ms, tas +${heap.toFixed(1)} Mo, tableaux typés +${buffers.toFixed(1)} Mo` +
      ((globalThis as { gc?: () => void }).gc ? '' : ' (sans --expose-gc : mesure du tas approximative)'),
  );
  // Garde-fous larges (les cibles sont < 300 ms et < 40 Mo) : la machine de CI peut être lente.
  expect(elapsed).toBeLessThan(1500);
  if ((globalThis as { gc?: () => void }).gc) expect(heap + buffers).toBeLessThan(40);
});

describe('Lexicon (Grammalecte v7.7)', () => {
  it('décode toutes les étiquettes du fichier', () => {
    expect(lexicon.size).toBeGreaterThan(450_000);
    for (const tag of lexicon.tags) {
      const { templates, unknown } = parseGrammalecteTag(tag);
      expect(unknown, tag).toEqual([]);
      expect(templates.length, tag).toBeGreaterThan(0);
    }
  });

  it('porte : nom féminin singulier et verbe porter (indicatif, subjonctif, impératif)', () => {
    expect(hasAnalysis('porte', { lemma: 'porte', pos: 'noun', gender: 'f', number: 's' })).toBe(true);
    for (const mood of ['indicative', 'subjunctive'] as const) {
      for (const person of [1, 3] as const) {
        expect(hasAnalysis('porte', { lemma: 'porter', pos: 'verb', mood, tense: 'present', person, number: 's' })).toBe(true);
      }
    }
    expect(hasAnalysis('porte', { lemma: 'porter', mood: 'imperative', person: 2, number: 's' })).toBe(true);
    expect(hasAnalysis('portes', { lemma: 'porte', pos: 'noun', gender: 'f', number: 'p' })).toBe(true);
    expect(hasAnalysis('portes', { lemma: 'porter', mood: 'indicative', person: 2, number: 's' })).toBe(true);
  });

  it('formes verbales : mangent, mangé, mangée, mangés', () => {
    expect(hasAnalysis('mangent', { lemma: 'manger', pos: 'verb', mood: 'indicative', tense: 'present', person: 3, number: 'p' })).toBe(true);
    expect(hasAnalysis('mangé', { lemma: 'manger', mood: 'participle', tense: 'past', gender: 'm', number: 's' })).toBe(true);
    expect(hasAnalysis('mangée', { lemma: 'manger', mood: 'participle', tense: 'past', gender: 'f', number: 's' })).toBe(true);
    expect(hasAnalysis('mangés', { lemma: 'manger', mood: 'participle', tense: 'past', gender: 'm', number: 'p' })).toBe(true);
    // « mangé-je » : analyse d'inversion marquée, à écarter par les règles d'accord.
    expect(lexicon.analyses('mangé').filter((a) => a.mood === 'indicative').every((a) => a.inverted)).toBe(true);
    expect(hasAnalysis('manger', { lemma: 'manger', mood: 'infinitive' })).toBe(true);
    expect(hasAnalysis('mangeant', { lemma: 'manger', mood: 'participle', tense: 'present' })).toBe(true);
  });

  it('auxiliaires : est, a, sont ; préposition à', () => {
    expect(hasAnalysis('est', { lemma: 'être', pos: 'auxiliary', mood: 'indicative', person: 3, number: 's' })).toBe(true);
    expect(hasAnalysis('est', { lemma: 'est', pos: 'noun' })).toBe(true);
    expect(hasAnalysis('a', { lemma: 'avoir', pos: 'auxiliary', mood: 'indicative', tense: 'present', person: 3 })).toBe(true);
    expect(hasAnalysis('sont', { lemma: 'être', pos: 'auxiliary', person: 3, number: 'p' })).toBe(true);
    expect(lexicon.analyses('à').map((a) => a.pos)).toEqual(['preposition']);
    expect(hasAnalysis('à', { pos: 'verb' })).toBe(false);
  });

  it('déterminants et pronoms : son, ces, ses, leur, leurs', () => {
    expect(hasAnalysis('son', { pos: 'determiner', subtype: 'possessive', number: 's' })).toBe(true);
    expect(hasAnalysis('son', { pos: 'noun', gender: 'm' })).toBe(true);
    expect(hasAnalysis('ces', { pos: 'determiner', subtype: 'demonstrative', number: 'p' })).toBe(true);
    expect(hasAnalysis('ses', { pos: 'determiner', subtype: 'possessive', number: 'p' })).toBe(true);
    expect(hasAnalysis('ses', { subtype: 'demonstrative' })).toBe(false);
    expect(hasAnalysis('leur', { pos: 'determiner', subtype: 'possessive', number: 's' })).toBe(true);
    expect(hasAnalysis('leur', { pos: 'pronoun', subtype: 'personal-object', person: 3 })).toBe(true);
    expect(hasAnalysis('leurs', { lemma: 'leur', pos: 'determiner', number: 'p' })).toBe(true);
    expect(hasAnalysis('leurs', { pos: 'pronoun' })).toBe(false);
  });

  it('adjectifs et noms : grand(e)(s), belles, chevaux, yeux', () => {
    expect(hasAnalysis('grand', { lemma: 'grand', pos: 'adjective', gender: 'm', number: 's' })).toBe(true);
    expect(hasAnalysis('grande', { lemma: 'grand', pos: 'adjective', gender: 'f', number: 's' })).toBe(true);
    expect(hasAnalysis('grands', { lemma: 'grand', pos: 'adjective', gender: 'm', number: 'p' })).toBe(true);
    expect(hasAnalysis('belles', { lemma: 'beau', pos: 'adjective', gender: 'f', number: 'p' })).toBe(true);
    expect(hasAnalysis('chevaux', { lemma: 'cheval', pos: 'noun', gender: 'm', number: 'p' })).toBe(true);
    expect(hasAnalysis('yeux', { lemma: 'œil', pos: 'noun', gender: 'm', number: 'p' })).toBe(true);
  });

  it('apostrophes, majuscules, formes absentes', () => {
    expect(lexicon.has("l'élision")).toBe(false);
    expect(lexicon.has('l’élision')).toBe(false);
    expect(lexicon.has('élision')).toBe(true);
    // Le clitique élidé seul est dans le lexique, avec les deux apostrophes.
    expect(hasAnalysis("l'", { lemma: 'le', pos: 'determiner', subtype: 'article' })).toBe(true);
    expect(lexicon.analyses('l’')).toEqual(lexicon.analyses("l'"));
    expect(hasAnalysis('Porte', { lemma: 'porter', pos: 'verb' })).toBe(true);
    expect(hasAnalysis('Paris', { lemma: 'Paris', pos: 'proper-noun' })).toBe(true);
    expect(lexicon.has('PORTE')).toBe(true);
    expect(lexicon.has('porte')).toBe(true);
    expect(lexicon.has('xqzwv')).toBe(false);
    expect(lexicon.analyses('xqzwv')).toEqual([]);
    expect(lexicon.analyses('')).toEqual([]);
    // Formes décomposées (NFD) ramenées en NFC.
    expect(lexicon.has('mangé')).toBe(true);
  });

  it('graphies rectifiées de 1990 : présentes et marquées', () => {
    for (const form of ['connaitre', 'entrainé', 'entraineur', 'couteuse', 'rafraichissement', 'préfèrera']) {
      expect(lexicon.has(form), form).toBe(true);
      expect(lexicon.isReformedSpelling(form), form).toBe(true);
      expect(lexicon.analyses(form).every((a) => a.variant === 'reform1990'), form).toBe(true);
    }
    expect(hasAnalysis('connaitre', { lemma: 'connaitre', mood: 'infinitive' })).toBe(true);
    expect(hasAnalysis('préfèrera', { lemma: 'préférer', mood: 'indicative', tense: 'future', person: 3 })).toBe(true);
    for (const form of ['connaître', 'entraîneur', 'évènement', 'événement', 'porte', 'xqzwv']) {
      expect(lexicon.isReformedSpelling(form), form).toBe(false);
    }
    expect(lexicon.analyses('connaître').some((a) => a.variant)).toBe(false);
    // Forme commune : une analyse classique (croître) et une rectifiée (croitre).
    expect(hasAnalysis('croissant', { lemma: 'croître' })).toBe(true);
    expect(hasAnalysis('croissant', { lemma: 'croitre', variant: 'reform1990' })).toBe(true);
    expect(lexicon.isReformedSpelling('croissant')).toBe(false);
  });

  it('formes fautives répertoriées et fragments de locution', () => {
    expect(hasAnalysis('qu', { pos: 'conjunction', erroneous: true })).toBe(true);
    expect(hasAnalysis('afin', { pos: 'preposition', locution: true })).toBe(true);
  });
});
