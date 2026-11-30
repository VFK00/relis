import type { AnnotatedText } from '../types.ts';

/**
 * Utilitaires d'offsets. Le moteur travaille nativement en unités de code UTF-16 (chaînes JS).
 * Ces fonctions servent aux clients qui comptent autrement (Python compte en points de code,
 * Rust/Go en octets UTF-8) et aux tests d'alignement.
 */

/** Convertit un offset UTF-16 en offset en points de code (ex. index Python `str`). */
export function utf16ToCodePointOffset(text: string, utf16Offset: number): number {
  let codePoints = 0;
  for (let i = 0; i < utf16Offset && i < text.length; i++) {
    const code = text.charCodeAt(i);
    // On ne compte pas la seconde moitié d'une paire de substitution.
    if (code >= 0xdc00 && code <= 0xdfff && i > 0) {
      const previous = text.charCodeAt(i - 1);
      if (previous >= 0xd800 && previous <= 0xdbff) continue;
    }
    codePoints++;
  }
  return codePoints;
}

/** Convertit un offset en points de code en offset UTF-16. */
export function codePointToUtf16Offset(text: string, codePointOffset: number): number {
  let utf16 = 0;
  let count = 0;
  while (count < codePointOffset && utf16 < text.length) {
    const code = text.codePointAt(utf16)!;
    utf16 += code > 0xffff ? 2 : 1;
    count++;
  }
  return utf16;
}

/** Vrai si l'offset tombe au milieu d'une paire de substitution (offset invalide). */
export function splitsSurrogatePair(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return false;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

export interface FlattenedAnnotation {
  /** Texte analysé (balisage remplacé par `interpretAs`). */
  plain: string;
  /** Texte d'origine complet (texte + balisage), auquel se rapportent les offsets renvoyés. */
  original: string;
  /** plainToOriginal[i] = offset dans `original` du caractère `i` de `plain` (longueur plain.length + 1). */
  plainToOriginal: number[];
}

/**
 * Aplati un texte annoté (`data` de LanguageTool). Les offsets des erreurs trouvées dans le
 * texte « plain » sont ensuite reprojetés sur le texte d'origine, balisage compris.
 */
export function flattenAnnotation(data: AnnotatedText): FlattenedAnnotation {
  let plain = '';
  let original = '';
  const map: number[] = [];
  for (const part of data.annotation) {
    if ('text' in part && typeof part.text === 'string') {
      for (let i = 0; i < part.text.length; i++) map.push(original.length + i);
      plain += part.text;
      original += part.text;
    } else if ('markup' in part && typeof part.markup === 'string') {
      const interpret = part.interpretAs ?? '';
      for (let i = 0; i < interpret.length; i++) map.push(original.length);
      plain += interpret;
      original += part.markup;
    }
  }
  map.push(original.length);
  return { plain, original, plainToOriginal: map };
}

export function mapRange(flat: FlattenedAnnotation, offset: number, length: number): { offset: number; length: number } {
  const start = flat.plainToOriginal[offset] ?? flat.original.length;
  const endPlain = offset + length;
  // Fin : position juste après le dernier caractère couvert.
  const lastChar = flat.plainToOriginal[endPlain - 1];
  const end = length === 0 ? start : lastChar !== undefined ? lastChar + 1 : flat.original.length;
  return { offset: start, length: Math.max(0, end - start) };
}
