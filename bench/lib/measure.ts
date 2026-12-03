/**
 * Mesures communes : application des corrections, recouvrement d'une alerte et d'une faute,
 * clé de règle (id + sous-id).
 */
import type { Match } from '../../packages/engine/src/index.ts';

export const ruleKey = (m: Match): string => (m.rule.subId ? `${m.rule.id}/${m.rule.subId}` : m.rule.id);

/** Portée de la différence entre `wrong` et `correct`, dans `wrong`. */
export function diffSpan(wrong: string, correct: string): { start: number; end: number } {
  let p = 0;
  while (p < wrong.length && p < correct.length && wrong[p] === correct[p]) p++;
  let s = 0;
  while (s < wrong.length - p && s < correct.length - p && wrong[wrong.length - 1 - s] === correct[correct.length - 1 - s]) s++;
  return { start: p, end: wrong.length - s };
}

/** Vrai si l'alerte touche la portée (une portée vide = insertion : on accepte le contact). */
export function overlaps(m: Match, span: { start: number; end: number }): boolean {
  const a = m.offset;
  const b = m.offset + m.length;
  if (span.end === span.start) return a <= span.start && b >= span.start;
  return a < span.end && b > span.start;
}

export function applyOne(text: string, m: Match, replacement: string): string {
  return text.slice(0, m.offset) + replacement + text.slice(m.offset + m.length);
}

export interface Applied {
  text: string;
  /** Portées des remplacements dans le nouveau texte, avec la règle d'origine. */
  spans: Array<{ start: number; end: number; rule: string }>;
}

/** « Tout corriger » : applique la première suggestion des alertes confiantes, sans chevauchement. */
export function applyConfident(text: string, matches: Match[]): Applied {
  const chosen = matches
    .filter((m) => m.confident && m.replacements.length > 0)
    .sort((a, b) => a.offset - b.offset);
  let out = '';
  let cursor = 0;
  const spans: Applied['spans'] = [];
  for (const m of chosen) {
    if (m.offset < cursor) continue;
    out += text.slice(cursor, m.offset);
    const value = m.replacements[0]!.value;
    spans.push({ start: out.length, end: out.length + value.length, rule: ruleKey(m) });
    out += value;
    cursor = m.offset + m.length;
  }
  out += text.slice(cursor);
  return { text: out, spans };
}

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}
