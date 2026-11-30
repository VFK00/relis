/**
 * Régressions trouvées par le stress test (stress/RAPPORT.md) : chaque cas faisait geler le
 * moteur, gonfler la réponse ou proposer une correction qui casse le texte.
 */
import { describe, expect, it } from 'vitest';
import { applyMany } from '../src/client/index.ts';
import { byRule, check, covered } from './helpers.ts';

const timed = async (text: string) => {
  const started = performance.now();
  const matches = await check(text);
  return { matches, ms: performance.now() - started };
};

describe('temps de calcul borné', () => {
  it('un « mot » de 10 000 lettres ne gèle plus le moteur (B1)', async () => {
    expect((await timed('Le ' + 'a'.repeat(10000) + ' est long.')).ms).toBeLessThan(1000);
    expect((await timed('é'.repeat(100000))).ms).toBeLessThan(2000);
  });

  it('« a.a.a.… » ne fait plus revenir l’expression des e-mails en arrière', async () => {
    expect((await timed('a.'.repeat(50000))).ms).toBeLessThan(3000);
  });

  it('les adresses e-mail restent reconnues', async () => {
    const text = 'Écrivez à jean.dupont+test@exemple.co.uk ou à a@b.fr, merci.';
    expect(byRule(await check(text), 'FR_SPELLING_RULE')).toHaveLength(0);
  });
});

describe('taille de la réponse bornée (B2)', () => {
  it('la phrase recopiée dans chaque alerte est limitée', async () => {
    const matches = await check('le texte '.repeat(400));
    const others = matches.filter((m) => m.rule.id !== 'TOO_LONG_SENTENCE');
    expect(others.length).toBeGreaterThan(100);
    expect(Math.max(...others.map((m) => m.sentence.length))).toBeLessThanOrEqual(600);
  });

  it('au plus 2 000 alertes, résultat signalé incomplet', async () => {
    const { engine } = await import('./helpers.ts');
    const response = await engine.check({ text: 'a '.repeat(50000), language: 'fr-FR' });
    expect(response.matches.length).toBeLessThanOrEqual(2000);
    expect(response.warnings.incompleteResults).toBe(true);
  });
});

describe('corrections qui ne cassent pas le texte (B4)', () => {
  it('« Malgré qu’il » → « Bien qu’il », pas « Bien queil »', async () => {
    const text = "Malgré qu'il soit tard, je viens.";
    const m = byRule(await check(text), 'FR_REGISTRE')[0]!;
    const fixed = applyMany(text, [{ offset: m.offset, length: m.length, value: m.replacements[0]!.value }]);
    expect(fixed).toBe("Bien qu'il soit tard, je viens.");
  });

  it('« au niveau d’un » garde une élision ou une espace', async () => {
    const text = "Au niveau d'un projet, c'est clair.";
    const m = byRule(await check(text), 'FR_REGISTRE')[0]!;
    for (const r of m.replacements) {
      const fixed = applyMany(text, [{ offset: m.offset, length: m.length, value: r.value }]);
      expect(fixed).toMatch(/(d'un|\sun) projet/);
    }
  });

  it('les suggestions d’orthographe les plus probables viennent en premier', async () => {
    const text = 'Il y a beaucoups de chevals et une erreure, parmis les travails.';
    const first = Object.fromEntries((await check(text)).filter((m) => m.rule.id === 'FR_SPELLING_RULE').map((m) => [covered(text, m), m.replacements[0]?.value]));
    expect(first).toEqual({ beaucoups: 'beaucoup', chevals: 'chevaux', erreure: 'erreur', parmis: 'parmi', travails: 'travaux' });
  });
});

describe('détection de langue (G6)', () => {
  const detect = async (text: string) => {
    const { engine } = await import('./helpers.ts');
    return engine.check({ text, language: 'auto' });
  };
  it('textes courts et accents décomposés', async () => {
    expect((await detect('Les élèves ont été très sérieux.'.normalize('NFD'))).language.code).toBe('fr-FR');
    expect((await detect('I am tired')).language.code).toMatch(/^en/);
    expect((await detect('Bonjour')).language.code).toBe('fr-FR');
    expect((await detect('Hola')).language.code).toMatch(/^es/);
    expect((await detect('Danke')).language.code).toMatch(/^de/);
  });
  it('portugais et italien : pas de correcteur étranger, résultat incomplet', async () => {
    for (const text of ['Eu estou muito cansado, obrigado pela ajuda.', 'Ciao, sono molto stanco oggi, grazie.']) {
      const r = await detect(text);
      expect(r.matches.filter((m) => m.rule.category.id === 'TYPOS')).toHaveLength(0);
      expect(r.warnings.incompleteResults).toBe(true);
    }
  });
});

describe('caractères invisibles et accents isolés (G10, M3)', () => {
  it('trait d’union conditionnel et caractère nul ne coupent plus les mots', async () => {
    for (const text of ['Une er­reure ici.', 'Une err\u0000eure ici.']) {
      const spelling = byRule(await check(text), 'FR_SPELLING_RULE');
      expect(spelling).toHaveLength(1);
      expect(spelling[0]!.replacements[0]!.value).toBe('erreur');
    }
  });
  it('une alerte ne commence pas par un accent combinant isolé', async () => {
    const text = '́erreure ici.';
    const m = byRule(await check(text), 'FR_SPELLING_RULE')[0]!;
    expect(/\p{M}/u.test(text[m.offset]!)).toBe(false);
  });
});

describe('grammaire (G9)', () => {
  const first = async (text: string, lang = 'fr-FR') => (await check(text, lang)).map((m) => `${covered(text, m)}→${m.replacements[0]?.value}`);
  it('détecte les fautes courantes', async () => {
    expect(await first('Il faut que tu fais attention.')).toContain('fais→fasses');
    expect(await first("Il faut que j'ai le temps.")).toContain('ai→aie');
    expect(await first('Je suis allé a la plage.')).toContain('a→à');
    expect(await first('La réunion est reportée a une date ultérieure.')).toContain('a→à');
    expect(await first("Si j'aurais su, je serais venu.")).toContain('aurais→avais');
    expect(await first('Il est partit hier.')).toContain('partit→parti');
    expect(await first('Ce gâteau est plus meilleur.')).toContain('plus meilleur→meilleur');
    expect(await first("C'est c'est vrai.")).toContain("C'est c'est→C'est");
    expect(await first('Their going to the park.', 'en-US')).toContain("Their→They're");
    expect(await first('She dont like it.', 'en-US')).toContain("dont→doesn't");
  });
  it('sans fausse alerte sur les tournures correctes', async () => {
    for (const text of ['Il a la grippe.', 'Le marché a une particularité.', 'Le dîner a la saveur du sud.', 'Je sais bien que tu fais de ton mieux.', 'Il est construit et écrit.', 'Il est monté en haut de la tour.']) {
      const ids = (await check(text)).map((m) => m.rule.id);
      expect(ids.filter((id) => /SUBJONCTIF|A_PREPOSITION|PARTICIPE_IT|PLEONASME/.test(id)), text).toEqual([]);
    }
  });
  it('suggestions : « erreures » → « erreurs » en premier', async () => {
    expect(await first('Deux erreures ici.')).toContain('erreures→erreurs');
  });
});

describe('symboles appariés en temps linéaire (M4)', () => {
  it('20 000 parenthèses imbriquées en moins d’une seconde', async () => {
    expect((await timed('('.repeat(20000) + 'mot' + ')'.repeat(20000))).ms).toBeLessThan(1000);
  });
});
