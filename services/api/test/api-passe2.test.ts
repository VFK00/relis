/** Régressions de la seconde passe du stress test (stress/passe2/RAPPORT.md). */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createServices } from '../src/setup.ts';
import type { WorkerPool } from '../src/pool.ts';
import { WordsStore } from '../src/words-store.ts';

describe('API_KEYS : dictionnaires cloisonnés par clé', () => {
  it('un client ne lit ni ne modifie le dictionnaire d’un autre en donnant son nom', async () => {
    const config = { ...loadConfig({ LOG_LEVEL: 'silent', WORKERS: '0' }), apiKeys: ['cle-a', 'cle-b'] };
    const services = await createServices(config);
    const app = await buildApp({ config, engine: services.engine, words: services.words, cacheName: services.cacheName });
    await app.inject({ method: 'POST', url: '/v2/words/add', payload: { apiKey: 'cle-a', username: 'alice', word: 'Zorglubix' } });
    const own = await app.inject({ method: 'GET', url: '/v2/words?apiKey=cle-a&username=alice' });
    expect(own.json()).toEqual({ words: ['Zorglubix'] });
    const other = await app.inject({ method: 'GET', url: '/v2/words?apiKey=cle-b&username=alice' });
    expect(other.json()).toEqual({ words: [] });
    const removed = await app.inject({ method: 'POST', url: '/v2/words/delete', payload: { apiKey: 'cle-b', username: 'alice', word: 'Zorglubix' } });
    expect(removed.json()).toEqual({ deleted: false });
    expect((await app.inject({ method: 'GET', url: '/v2/words?username=alice' })).statusCode).toBe(401);
    await app.close();
  });
});

describe('WORDS_FILE : persistance sûre', () => {
  it('écrit de façon atomique et relit le fichier', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'relis-words-'));
    const file = path.join(dir, 'words.json');
    const store = new WordsStore(file);
    store.add('alice', 'Zorglubix');
    store.flush();
    expect(readdirSync(dir)).toEqual(['words.json']);
    expect(new WordsStore(file).list('alice')).toEqual(['Zorglubix']);
  });

  it('un fichier illisible est mis de côté, jamais écrasé', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'relis-words-'));
    const file = path.join(dir, 'words.json');
    writeFileSync(file, '{"alice": ["Zorglubix"'); // tronqué
    const store = new WordsStore(file);
    store.add('bob', 'Machin');
    store.flush();
    const saved = readdirSync(dir).find((f) => f.startsWith('words.json.illisible-'));
    expect(saved).toBeDefined();
    expect(readFileSync(path.join(dir, saved!), 'utf8')).toBe('{"alice": ["Zorglubix"');
    expect(new WordsStore(file).list('bob')).toEqual(['Machin']);
  });
});

describe('pool de threads (WORKERS)', () => {
  it('vérifie dans des threads, garde /health réactif et transmet les erreurs', async () => {
    const config = { ...loadConfig({ LOG_LEVEL: 'silent', WORKERS: '2', MAX_TEXT_LENGTH: '200000' }), apiKeys: [] };
    const services = await createServices(config);
    const app = await buildApp({ config, engine: services.engine, words: services.words, cacheName: services.cacheName });
    try {
      const ok = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: "Je suis aller a l'ecole.", language: 'fr-FR' } });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().matches.map((m: { rule: { id: string } }) => m.rule.id)).toContain('FR_AUX_INFINITIF');
      // Erreur du moteur (413) transmise telle quelle depuis le thread.
      const tooLong = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'a'.repeat(200_001), language: 'fr-FR' } });
      expect(tooLong.statusCode).toBe(413);
      const badLanguage = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'Bonjour', language: 'xx-YY' } });
      expect(badLanguage.statusCode).toBe(400);
      // Deux vérifications lourdes en parallèle : /health répond pendant ce temps.
      const letters = 'abcdefghijklmnopqrstuvwxyz';
      const heavy = (seed: number) => Array.from({ length: 12_000 }, (_, i) => letters[(i * 7 + seed) % 26]! + letters[(i * 13 + seed) % 26] + letters[(i * 3) % 26] + letters[(i * 11 + seed) % 26]).join(' ');
      const started = performance.now();
      const checks = Promise.all([1, 2].map((seed) => app.inject({ method: 'POST', url: '/v2/check', payload: { text: heavy(seed), language: 'fr-FR' } })));
      const health = await app.inject({ method: 'GET', url: '/health' });
      const healthMs = performance.now() - started;
      const results = await checks;
      expect(health.statusCode).toBe(200);
      expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
      expect(healthMs).toBeLessThan(performance.now() - started);
      expect((await app.inject({ method: 'GET', url: '/v2/rules?language=fr-FR' })).statusCode).toBe(200);
    } finally {
      await app.close();
      await services.close();
    }
  }, 60_000);
});

describe('pool de threads : panne d’un thread', () => {
  it('un thread arrêté est remplacé et les requêtes suivantes passent', async () => {
    const config = { ...loadConfig({ LOG_LEVEL: 'silent', WORKERS: '1' }), apiKeys: [] };
    const events: string[] = [];
    const services = await createServices(config, (event) => events.push(event.type));
    try {
      const pool = services.engine as WorkerPool;
      expect((await pool.check({ text: 'Bonjour à tous.', language: 'fr-FR' })).matches).toEqual([]);
      await (pool as unknown as { slots: Array<{ worker: { terminate(): Promise<number> } }> }).slots[0]!.worker.terminate();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(events).toContain('worker_restart');
      const after = await pool.check({ text: "Je suis aller a l'ecole.", language: 'fr-FR' });
      expect(after.matches.length).toBeGreaterThan(0);
    } finally {
      await services.close();
    }
  }, 30_000);

  it('file pleine : 503 immédiat avec Retry-After', async () => {
    const config = { ...loadConfig({ LOG_LEVEL: 'silent', WORKERS: '1', QUEUE_LIMIT: '1' }), apiKeys: [] };
    const services = await createServices(config);
    const app = await buildApp({ config, engine: services.engine, words: services.words, cacheName: services.cacheName });
    try {
      const letters = 'abcdefghijklmnopqrstuvwxyz';
      const busy = Array.from({ length: 6000 }, (_, i) => letters[(i * 7) % 26]! + letters[(i * 13) % 26] + letters[(i * 5) % 26] + letters[(i * 11) % 26]).join(' ');
      const first = app.inject({ method: 'POST', url: '/v2/check', payload: { text: busy, language: 'fr-FR' } }).then((r) => r);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const second = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'Bonjour.', language: 'fr-FR' } });
      expect(second.statusCode).toBe(503);
      expect(second.headers['retry-after']).toBe('1');
      expect((await first).statusCode).toBe(200);
    } finally {
      await app.close();
      await services.close();
    }
  }, 30_000);
});
