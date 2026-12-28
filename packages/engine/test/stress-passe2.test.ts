/**
 * Régressions de la seconde passe du stress test (stress/passe2/RAPPORT.md).
 */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/index.ts';
import { fileDictionaryProvider } from '../src/node.ts';
import { byRule, check, covered } from './helpers.ts';

/** Mots inventés, tous différents (le cache de suggestions ne sert à rien). */
function gibberish(length: number, seed = 7): string {
  const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
  let state = seed;
  const rnd = () => ((state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let text = '';
  while (text.length < length) {
    let word = '';
    for (let i = 0; i < 8; i++) word += letters[Math.floor(rnd() * letters.length)];
    text += word + ' ';
  }
  return text.slice(0, length);
}

describe('suggestions bornées', () => {
  it('3 000 caractères de mots inventés : quelques centaines de ms (8,7 s avant)', async () => {
    const started = performance.now();
    const matches = await check(gibberish(3000));
    expect(matches.length).toBeGreaterThan(200);
    expect(performance.now() - started).toBeLessThan(4000);
  });

  it('100 000 caractères de mots inventés restent bornés (budget par vérification)', async () => {
    const started = performance.now();
    await check(gibberish(100_000, 11));
    expect(performance.now() - started).toBeLessThan(8000);
  }, 20_000);

  it('les suggestions d’un mot ne dépendent pas des mots vérifiés avant lui', async () => {
    const a = new Engine({ dictionaries: fileDictionaryProvider(), cache: null });
    const b = new Engine({ dictionaries: fileDictionaryProvider(), cache: null });
    await a.check({ text: gibberish(2000, 3), language: 'fr-FR' });
    const text = 'Ils sont partis sans direte au revoir.';
    const first = (await a.check({ text, language: 'fr-FR' })).matches.map((m) => m.replacements.map((r) => r.value));
    const second = (await b.check({ text, language: 'fr-FR' })).matches.map((m) => m.replacements.map((r) => r.value));
    expect(first).toEqual(second);
  });
});

describe('précision des corrections confiantes', () => {
  it('pas d’élision devant un mot mal orthographié (« Je ense » ↛ « J’ense »)', async () => {
    expect(byRule(await check('Je ense que oui.'), 'FRENCH_ELISION')).toHaveLength(0);
  });

  it('élision devant « un » et « une » après que, de, si…', async () => {
    const text = 'Parce que un jour, plus de un million.';
    expect(byRule(await check(text), 'FRENCH_ELISION').map((m) => m.replacements[0]?.value)).toEqual(["qu'un", "d'un"]);
    expect(byRule(await check('Le un est sorti.'), 'FRENCH_ELISION')).toHaveLength(0);
  });

  it('la suggestion reprend l’apostrophe courbe du texte', async () => {
    const matches = byRule(await check('Il fait beau aujourdhui, c’est l’été.'), 'FR_SPELLING_RULE');
    expect(matches[0]?.replacements[0]?.value).toBe('aujourd’hui');
  });

  it('espace du mauvais côté : une seule correction (« demain ;matin » → « demain; matin »)', async () => {
    const text = 'See you tomorrow ;morning.';
    const match = byRule(await check(text, 'en-US'), 'COMMA_PARENTHESIS_WHITESPACE')[0]!;
    expect(covered(text, match)).toBe(' ;');
    expect(match.replacements[0]?.value).toBe('; ');
    const dot = byRule(await check('Un fichier .txt ici.'), 'COMMA_PARENTHESIS_WHITESPACE')[0];
    expect(dot?.replacements[0]?.value).toBe('.');
    const sentence = byRule(await check('Bonjour le monde .Comment allez-vous ?'), 'COMMA_PARENTHESIS_WHITESPACE')[0];
    expect(sentence?.replacements[0]?.value).toBe('. ');
  });

  it('casse seule sur deux lettres : pas de correction confiante (« va » ↛ « Va »)', async () => {
    const va = (await check('She said ça va.', 'en-US')).find((m) => m.offset === 12);
    expect(va?.replacements[0]?.value).not.toBe('Va');
    const paris = (await check('I live in paris.', 'en-US'))[0]!;
    expect(paris.replacements[0]?.value).toBe('Paris');
    expect(paris.confident).toBe(true);
  });
});

describe('allemand : majuscule des noms', () => {
  it('« das haus », « der tisch » sont signalés (entrées réservées aux composés retirées)', async () => {
    const text = 'Ich wohne in berlin, das haus ist groß und der tisch ist alt.';
    const matches = byRule(await check(text, 'de-DE'), 'GERMAN_SPELLER_RULE');
    expect(matches.map((m) => `${covered(text, m)}→${m.replacements[0]?.value}`)).toEqual(['berlin→Berlin', 'haus→Haus', 'tisch→Tisch']);
  });

  it('les mots composés et les verbes restent acceptés', async () => {
    const text = 'Das Rathaus, die Haustür und der Autobahnausbau. Wir gehen morgen ins Kino und kaufen ein Auto.';
    expect(byRule(await check(text, 'de-DE'), 'GERMAN_SPELLER_RULE')).toHaveLength(0);
  });
});
