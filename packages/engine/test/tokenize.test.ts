import { describe, expect, it } from 'vitest';
import { splitSegments, splitSentences, tokenize } from '../src/text/tokenize.ts';

describe('tokenize', () => {
  it('produit des positions UTF-16 qui correspondent à String.prototype.slice', () => {
    const text = 'Salut 👋🏽, voici https://exemple.org/a?b=1 et jean.dupont@mail.fr ! 3,14 €';
    const tokens = tokenize(text);
    for (const token of tokens) expect(text.slice(token.start, token.end)).toBe(token.text);
    expect(tokens.map((t) => t.kind)).toContain('emoji');
    expect(tokens.find((t) => t.kind === 'url')?.text).toBe('https://exemple.org/a?b=1');
    expect(tokens.find((t) => t.kind === 'email')?.text).toBe('jean.dupont@mail.fr');
    expect(tokens.find((t) => t.kind === 'number')?.text).toBe('3,14');
  });

  it('ne coupe jamais une paire de substitution', () => {
    const text = '𝒜bc 😀😀 d';
    const tokens = tokenize(text);
    expect(tokens.map((t) => t.text).join('')).toBe(text);
    for (const token of tokens) {
      const first = token.text.charCodeAt(0);
      expect(first >= 0xdc00 && first <= 0xdfff).toBe(false);
    }
  });

  it('sépare les élisions françaises mais garde « aujourd’hui » et « quelqu’un »', () => {
    const words = tokenize("L'arbre qu’il voit aujourd'hui, quelqu'un jusqu'à", { splitFrenchElision: true })
      .filter((t) => t.kind === 'word')
      .map((t) => t.text);
    expect(words).toEqual(["L'", 'arbre', 'qu’', 'il', 'voit', "aujourd'hui", "quelqu'un", "jusqu'", 'à']);
  });

  it('garde les mots composés et les contractions anglaises entiers', () => {
    const words = tokenize("peut-être don't rock'n'roll").filter((t) => t.kind === 'word').map((t) => t.text);
    expect(words).toEqual(['peut-être', "don't", "rock'n'roll"]);
  });
});

describe('phrases et segments', () => {
  it('découpe les phrases en tenant compte des abréviations', () => {
    const text = 'M. Dupont est arrivé. Il a vu Mme Martin etc. et tout va bien ! Vraiment ? oui.';
    const tokens = tokenize(text);
    const sentences = splitSentences(tokens).map((s) => text.slice(s.start, s.end));
    expect(sentences).toEqual(['M. Dupont est arrivé.', 'Il a vu Mme Martin etc. et tout va bien !', 'Vraiment ?', 'oui.']);
  });

  it('découpe en paragraphes avec leurs offsets', () => {
    const text = 'Un.\r\nDeux.\n\nTrois.';
    const segments = splitSegments(text);
    expect(segments.map((s) => s.text)).toEqual(['Un.', 'Deux.', '', 'Trois.']);
    for (const segment of segments) expect(text.slice(segment.start, segment.start + segment.text.length)).toBe(segment.text);
  });
});
