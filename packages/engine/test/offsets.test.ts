import { describe, expect, it } from 'vitest';
import { codePointToUtf16Offset, flattenAnnotation, utf16ToCodePointOffset } from '../src/text/utf16.ts';
import { check, covered, engine } from './helpers.ts';

describe('alignement des offsets (unités de code UTF-16)', () => {
  it('reste aligné après des émojis et caractères hors BMP', async () => {
    const text = '😀👍🏽 𝒜 Bonjour, je mange une pomme rouje.\n🇫🇷 Il fait beau  aujourd’hui.';
    const matches = await check(text);
    const spelling = matches.find((m) => m.rule.id === 'FR_SPELLING_RULE');
    expect(spelling && covered(text, spelling)).toBe('rouje');
    expect(spelling?.replacements[0]?.value).toBe('rouge');
    const whitespace = matches.find((m) => m.rule.id === 'WHITESPACE_RULE');
    expect(whitespace && covered(text, whitespace)).toBe('  ');
    for (const m of matches) {
      // Le contexte renvoyé désigne le même passage que l'offset global.
      expect(m.context.text.slice(m.context.offset, m.context.offset + m.context.length)).toBe(covered(text, m).replace(/\n/g, ' '));
    }
  });

  it('accepte les accents décomposés (NFD) sans décaler les offsets', async () => {
    const text = 'Une école et une ecole.';
    const matches = await check(text);
    const spelling = matches.filter((m) => m.rule.id === 'FR_SPELLING_RULE');
    expect(spelling).toHaveLength(1);
    expect(covered(text, spelling[0]!)).toBe('ecole');
  });

  it('convertit entre unités UTF-16 et points de code', () => {
    const text = 'a😀b';
    expect(utf16ToCodePointOffset(text, 3)).toBe(2);
    expect(codePointToUtf16Offset(text, 2)).toBe(3);
    expect(codePointToUtf16Offset(text, utf16ToCodePointOffset(text, 4))).toBe(4);
  });

  it('reprojette les offsets d’un texte annoté (balisage compris)', async () => {
    const data = { annotation: [{ text: 'Une ' }, { markup: '<b>' }, { text: 'erreur ' }, { markup: '</b>' }, { text: 'de frappe : bonjoure.' }] };
    const flat = flattenAnnotation(data);
    const response = await engine.check({ data, language: 'fr-FR' });
    const spelling = response.matches.find((m) => m.rule.id === 'FR_SPELLING_RULE');
    expect(spelling).toBeDefined();
    expect(flat.original.slice(spelling!.offset, spelling!.offset + spelling!.length)).toBe('bonjoure');
  });
});
