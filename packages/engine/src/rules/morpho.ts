/**
 * Petits prédicats sur le lexique morphologique (lexicon/lexicon.ts), partagés par les règles.
 * Toutes les fonctions acceptent un lexique absent (null) et renvoient alors « je ne sais pas »
 * sous la forme la plus prudente pour l'appelant.
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';

const usable = (a: Analysis): boolean => !a.erroneous && !a.inverted;

/** Forme connue du lexique (graphie rectifiée de 1990 comprise), hors formes fautives répertoriées. */
export function lexiconKnows(lexicon: Lexicon | null, form: string): boolean {
  return Boolean(lexicon?.analyses(form).some((a) => !a.erroneous));
}

const FINITE = new Set(['indicative', 'subjunctive', 'conditional']);

/** La forme peut être un verbe conjugué à cette personne (« convient » : convenir, 3e du singulier). */
export function verbAgrees(lexicon: Lexicon | null, form: string, person: 1 | 2 | 3, number: 's' | 'p'): boolean {
  if (!lexicon) return false;
  return lexicon
    .analyses(form)
    .some((a) => usable(a) && (a.pos === 'verb' || a.pos === 'auxiliary') && FINITE.has(a.mood ?? '') && a.person === person && a.number === number);
}

const MAX_RECENT = 4000;
const recent = new WeakMap<Lexicon, Map<string, Analysis[]>>();

export function analysesOf(lexicon: Lexicon | null, form: string): Analysis[] {
  if (!lexicon) return [];
  let known = recent.get(lexicon);
  if (!known) recent.set(lexicon, (known = new Map()));
  let found = known.get(form);
  if (!found) {
    // Plusieurs règles relisent les mêmes mots : on garde les derniers, sans laisser grossir la mémoire.
    if (known.size >= MAX_RECENT) known.clear();
    known.set(form, (found = Object.freeze(lexicon.analyses(form).filter(usable)) as Analysis[]));
  }
  return found;
}
