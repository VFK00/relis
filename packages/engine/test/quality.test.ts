import { describe, expect, it } from 'vitest';
import { resolveLanguage, rulesFor } from '../src/index.ts';
import { DEMOTED, NO_AUTOFIX } from '../src/rules/quality.ts';
import { engine } from './helpers.ts';

describe('qualité mesurée (rules/quality.ts)', () => {
  const ids = new Set(['fr-FR', 'en-US', 'es', 'de-DE'].flatMap((code) => rulesFor(resolveLanguage(code)).map((r) => r.id)));

  it('ne cite que des règles existantes', () => {
    for (const key of [...DEMOTED, ...NO_AUTOFIX]) expect(ids.has(key.split('/')[0]!), key).toBe(true);
  });

  it('une règle rétrogradée apparaît comme exigeante dans la liste des règles', () => {
    const descriptors = new Map(engine.rules('fr-FR').map((d) => [d.id, d]));
    for (const key of DEMOTED) {
      if (key.includes('/')) continue;
      const d = descriptors.get(key);
      if (d) expect(d.picky && !d.defaultOn, key).toBe(true);
    }
  });
});
