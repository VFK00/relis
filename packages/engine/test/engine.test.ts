import { describe, expect, it } from 'vitest';
import { Engine, MemoryCache, type SlimHit } from '../src/index.ts';
import { fileDictionaryProvider } from '../src/node.ts';
import { applyMany, diffRange, isSafeMatch, shiftMatches, suggestionLead } from '../src/client/index.ts';
import { check, engine } from './helpers.ts';

describe('moteur', () => {
  it('renvoie la structure de réponse compatible /v2/check', async () => {
    const response = await engine.check({ text: 'Un texte avec une fôte.', language: 'fr-FR' });
    expect(response.language.code).toBe('fr-FR');
    expect(response.software.apiVersion).toBe(1);
    const match = response.matches[0]!;
    expect(match).toMatchObject({
      offset: 18,
      length: 4,
      rule: { id: 'FR_SPELLING_RULE', category: { id: 'TYPOS' }, issueType: 'misspelling' },
      type: { typeName: 'UnknownWord' },
    });
    expect(match.replacements[0]).toEqual({ value: 'faute' });
    expect(typeof match.message).toBe('string');
    expect(match.sentence).toBe('Un texte avec une fôte.');
  });

  it('détecte automatiquement la langue', async () => {
    const fr = await engine.check({ text: 'Ceci est un petit texte écrit en français.', language: 'auto' });
    expect(fr.language.code).toBe('fr-FR');
    const en = await engine.check({ text: 'This is a short text written in English for the test.', language: 'auto', preferredVariants: ['en-GB'] });
    expect(en.language.code).toBe('en-GB');
    expect(en.language.detectedLanguage.confidence).toBeGreaterThan(0.3);
  });

  it('se replie sur la langue générique puis refuse les langues inconnues', async () => {
    const response = await engine.check({ text: 'Bonjour.', language: 'fr-LU' });
    expect(response.language.code).toBe('fr');
    await expect(engine.check({ text: 'Ciao.', language: 'it' })).rejects.toMatchObject({ status: 400 });
  });

  it('applique enabledOnly, disabledRules et disabledCategories', async () => {
    const text = 'bonjour  à tous les enfant.';
    const all = await check(text);
    expect(all.map((m) => m.rule.id)).toEqual(expect.arrayContaining(['UPPERCASE_SENTENCE_START', 'WHITESPACE_RULE', 'ACCORD_NOMBRE']));
    const only = await check(text, 'fr-FR', { enabledOnly: true, enabledRules: ['WHITESPACE_RULE'] });
    expect(only.map((m) => m.rule.id)).toEqual(['WHITESPACE_RULE']);
    const disabled = await check(text, 'fr-FR', { disabledRules: ['WHITESPACE_RULE'], disabledCategories: ['CASING'] });
    expect(disabled.map((m) => m.rule.id)).not.toContain('WHITESPACE_RULE');
    expect(disabled.map((m) => m.rule.id)).not.toContain('UPPERCASE_SENTENCE_START');
  });

  it('limite la taille du texte', async () => {
    const small = new Engine({ dictionaries: fileDictionaryProvider(), maxTextLength: 10 });
    await expect(small.check({ text: 'x'.repeat(11), language: 'fr' })).rejects.toMatchObject({ status: 413 });
  });

  it('met en cache par segment sans stocker le texte', async () => {
    const cache = new MemoryCache<SlimHit[]>();
    const cached = new Engine({ dictionaries: fileDictionaryProvider(), cache });
    const text = 'Premier paragraphe sans fôte.\nDeuxième paragraphe.';
    await cached.check({ text, language: 'fr-FR' });
    expect(cache.misses).toBe(2);
    await cached.check({ text: text + ' Ajout.', language: 'fr-FR' });
    expect(cache.hits).toBe(1); // seul le paragraphe modifié est réanalysé
    const stored = JSON.stringify([...(cache as unknown as { entries: Map<string, unknown> }).entries.entries()]);
    expect(stored).not.toContain('Premier paragraphe');
  });

  it('honore un AbortSignal', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(engine.check({ text: 'Bonjour.', language: 'fr-FR', signal: controller.signal })).rejects.toThrow();
  });
});

describe('utilitaires client', () => {
  it('applique plusieurs corrections de la fin vers le début', () => {
    const text = 'le arbre et les maison';
    expect(applyMany(text, [{ offset: 0, length: 8, value: "L'arbre" }, { offset: 16, length: 6, value: 'maisons' }])).toBe("L'arbre et les maisons");
  });

  it('recale les alertes après une modification', () => {
    const matches = [{ offset: 0, length: 2 }, { offset: 5, length: 3 }, { offset: 10, length: 2 }];
    expect(shiftMatches(matches, 5, 3, 5)).toEqual([{ offset: 0, length: 2 }, { offset: 12, length: 2 }]);
    expect(diffRange('abcdef', 'abXYef')).toEqual({ offset: 2, removed: 2, inserted: 2 });
  });

  it('identifie les corrections sûres', async () => {
    const matches = await check('bonjour  à tous les maison.');
    const safe = matches.filter(isSafeMatch).map((m) => m.rule.id);
    expect(safe).toContain('WHITESPACE_RULE');
    expect(safe).not.toContain('ACCORD_NOMBRE');
  });
});

describe('suggestionLead : situer une suggestion de ponctuation seule', () => {
  const text = 'aux chevals du centre équestre , ils sont nerveux';
  const offset = text.indexOf(' ,');
  it('donne le mot précédent pour une suggestion sans lettre', () => {
    expect(suggestionLead(text, { offset }, ',')).toBe('équestre');
    expect(suggestionLead('Bonjour:', { offset: 7 }, ' :')).toBe('Bonjour');
  });
  it('rien pour une suggestion avec des lettres, une suppression ou un début de texte', () => {
    expect(suggestionLead(text, { offset }, 'équestre,')).toBeNull();
    expect(suggestionLead(text, { offset }, '')).toBeNull();
    expect(suggestionLead(', suite', { offset: 0 }, ',')).toBeNull();
  });
});
