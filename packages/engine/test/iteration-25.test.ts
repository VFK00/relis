/** Itération 25 : cas tirés de l'échantillon fixe du banc (bench/), reformulés. */
import { describe, expect, it } from 'vitest';
import { byRule, check, covered } from './helpers.ts';

describe('« Tout corriger » : a/à, on/ont, son/sont', () => {
  const fixes = async (text: string) => (await check(text)).filter((m) => m.confident).map((m) => covered(text, m));

  it('n’écrit pas « à » quand il manque le verbe principal', async () => {
    const text = 'Le décret du 29 octobre 2021 a fixer la liste des produits.';
    const [match] = byRule(await check(text), 'FR_HOMOPHONES');
    expect(match?.replacements[0]?.value).toBe('a fixé');
    expect(match?.confident).toBe(false);
  });

  it('ne met pas le participe après « ont » suivi d’un pronom', async () => {
    expect(await fixes('Ont y retrouve les lieux de culte.')).toEqual(['Ont']);
    const [match] = byRule(await check('Ont la loue pour vingt francs.'), 'FR_HOMOPHONES');
    expect(match?.replacements[0]?.value).toBe('On');
  });

  it('propose « sont » après un sujet pluriel, sans singulariser l’attribut', async () => {
    for (const text of ['Les représentants son élus.', 'Des marées son présentes.', 'Les gestes son vagues.']) {
      const matches = await check(text);
      expect(matches.map((m) => m.replacements[0]?.value)).toEqual(['sont']);
    }
  });
});

describe('a → à quand la proposition a déjà son verbe', () => {
  it('propose « à », à un clic', async () => {
    for (const text of ['Il vit actuellement a Seattle.', 'Né a Nancy, il est parti.', 'Par rapport a l’année passée, rien.']) {
      const [match] = byRule(await check(text), 'FR_HOMOPHONES');
      expect(match?.replacements[0]?.value).toBe('à');
      expect(match?.confident).toBe(false);
    }
  });

  it('se tait quand « a » peut être le verbe principal', async () => {
    for (const text of ['Celui qui sait a la solution.', 'Ce que tu dis a du sens.', 'Voici comment Paul a la solution.']) {
      expect(byRule(await check(text), 'FR_HOMOPHONES')).toEqual([]);
    }
  });
});

describe('et → est : attribut derrière un adverbe, sujet nom propre', () => {
  it('propose « est », à un clic', async () => {
    for (const text of [
      'Le Ministre des Comptes publics et pleinement mobilisé pour agir.',
      'La réaction des pays voisins et également préoccupante.',
      'Arendonk et une commune de Belgique.',
    ]) {
      const [match] = byRule(await check(text), 'FR_HOMOPHONES');
      expect(match?.replacements[0]?.value).toBe('est');
      expect(match?.confident).toBe(false);
    }
  });

  it('laisse les coordinations', async () => {
    for (const text of ['Un homme et une femme.', 'Paris et une belle ville.', 'La France et également la Belgique ont signé.']) {
      expect(byRule(await check(text), 'FR_HOMOPHONES')).toEqual([]);
    }
  });
});

describe('accents : adverbe entre auxiliaire et participe, formes figées', () => {
  const first = async (text: string) => (await check(text)).map((m) => m.replacements[0]?.value);

  it('propose l’accent', async () => {
    expect(await first('La-dessus, il se tait.')).toContain('Là-dessus');
    expect(await first('Me voila parti.')).toContain('voilà');
  });

  it('laisse le verbe « voiler »', async () => {
    expect(await first('Il se voila la face.')).not.toContain('voilà');
  });
});

describe('orthographe : mots courants absents du dictionnaire', () => {
  it('ne signale ni « cyber », « covid », « dvd » ni les composés en « co- »', async () => {
    const text = 'Le co-président a parlé du covid, de la cyber sécurité et du dvd.';
    expect(byRule(await check(text), 'FR_SPELLING_RULE')).toEqual([]);
  });
});
