/** Régressions de la seconde passe du stress test (stress/passe2/RAPPORT.md). */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createServices } from '../src/setup.ts';
import { WordsStore } from '../src/words-store.ts';

describe('API_KEYS : dictionnaires cloisonnés par clé', () => {
  it('un client ne lit ni ne modifie le dictionnaire d’un autre en donnant son nom', async () => {
    const config = { ...loadConfig({ LOG_LEVEL: 'silent' }), apiKeys: ['cle-a', 'cle-b'] };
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
