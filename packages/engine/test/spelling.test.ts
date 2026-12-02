import { describe, expect, it } from 'vitest';
import { resolveLanguage } from '../src/languages.ts';
import { PackedWordList } from '../src/spell/wordlist.ts';
import { byRule, check, covered, engine } from './helpers.ts';

describe('liste compacte', () => {
  it('retrouve les mots par recherche binaire', () => {
    const list = PackedWordList.fromWords(['zèbre', 'arbre', 'école', 'Paris', 'abc']);
    expect(list.size).toBe(5);
    for (const w of ['zèbre', 'arbre', 'école', 'Paris', 'abc']) expect(list.has(w)).toBe(true);
    expect(list.has('ecole')).toBe(false);
    expect(list.has('')).toBe(false);
  });
});

describe('correcteur orthographique', () => {
  it('propose les accents manquants en premier', async () => {
    const speller = await engine.speller(resolveLanguage('fr-FR'));
    expect(speller.suggest('ecole')[0]).toBe('école');
    expect(speller.suggest('tres')[0]).toBe('très');
    expect(speller.suggest('deja')[0]).toBe('déjà');
    expect(speller.suggest('Ecole')[0]).toBe('École');
    expect(speller.suggest('fôte')[0]).toBe('faute');
    expect(speller.suggest('rouje')[0]).toBe('rouge');
    expect(speller.suggest('filosofie')[0]).toBe('philosophie');
    expect(speller.suggest('aparaître')[0]).toBe('apparaître');
  });

  it('gère casse, traits d’union et noms propres', async () => {
    const speller = await engine.speller(resolveLanguage('fr-FR'));
    for (const w of ['Bonjour', 'BONJOUR', 'peut-être', 'dis-moi', 'Paris', "aujourd'hui", 'aujourd’hui']) expect(speller.isCorrect(w)).toBe(true);
    expect(speller.isCorrect('bonjoure')).toBe(false);
  });

  it('suggère des inversions et des mots collés en anglais', async () => {
    const speller = await engine.speller(resolveLanguage('en-US'));
    expect(speller.suggest('teh')[0]).toBe('the');
    expect(speller.suggest('recieve')[0]).toBe('receive');
    expect(speller.isCorrect("don't")).toBe(true);
  });

  it('distingue les variantes américaine et britannique', async () => {
    expect(byRule(await check('The colour is nice.', 'en-US'), 'MORFOLOGIK_RULE_EN_US')).toHaveLength(1);
    expect(byRule(await check('The colour is nice.', 'en-GB'), 'MORFOLOGIK_RULE_EN_GB')).toHaveLength(0);
  });

  it('accepte les mots composés allemands et « ss » en Suisse', async () => {
    expect(byRule(await check('Wir spielen Fußball im Hausgarten.', 'de-DE'), 'GERMAN_SPELLER_RULE')).toHaveLength(0);
    expect(byRule(await check('Wir spielen Fussball.', 'de-CH'), 'SWISS_GERMAN_SPELLER_RULE')).toHaveLength(0);
  });

  it('respecte le dictionnaire personnel', async () => {
    const text = 'Le projet relisator avance bien chez Zorglub.';
    const without = byRule(await check(text), 'FR_SPELLING_RULE').map((m) => covered(text, m));
    expect(without).toContain('relisator');
    const withDict = byRule(await check(text, 'fr-FR', { personalWords: ['relisator'] }), 'FR_SPELLING_RULE').map((m) => covered(text, m));
    expect(withDict).not.toContain('relisator');
  });

  it('signale deux majuscules en début de mot (Maj gardée trop longtemps)', async () => {
    const text = 'BOnjoirz ou BOnjour, je viens JUstement de voir les TVs, les IDs et mon iPhone.';
    const hits = byRule(await check(text), 'FR_SPELLING_RULE');
    expect(hits.map((m) => covered(text, m))).toEqual(['BOnjoirz', 'BOnjour', 'JUstement']);
    expect(hits[0]!.replacements.map((r) => r.value)).toContain('Bonjour');
    expect(hits[1]!.replacements.map((r) => r.value)).toEqual(['Bonjour']);
    expect(hits[2]!.replacements.map((r) => r.value)).toEqual(['Justement']);
    // Même seul et sans langue imposée (cas d'un champ de page web).
    const alone = await engine.check({ text: 'BOnjoirz ou', language: 'auto' });
    expect(alone.matches.map((m) => covered('BOnjoirz ou', m))).toEqual(['BOnjoirz']);
    // Anglais aussi.
    expect(byRule(await check('The HOuse is big.', 'en-US'), 'MORFOLOGIK_RULE_EN_US').map((m) => m.replacements[0]?.value)).toEqual(['House']);
  });

  it('ignore sigles, URL, e-mails et mots à casse interne', async () => {
    const text = 'Voir https://exmple.org ou écrire à contct@exmple.org au sujet de la NASA et de JavaScript.';
    expect(byRule(await check(text), 'FR_SPELLING_RULE')).toHaveLength(0);
  });
});
