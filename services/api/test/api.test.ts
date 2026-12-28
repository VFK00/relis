import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CheckResponse } from '@relis/engine';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createServices } from '../src/setup.ts';

const logs: string[] = [];
let app: FastifyInstance;

beforeAll(async () => {
  const config = { ...loadConfig({ MAX_TEXT_LENGTH: '2000', LOG_LEVEL: 'info', WORKERS: '0' }), apiKeys: [] };
  const services = await createServices(config);
  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logs.push(String(chunk));
      cb();
    },
  });
  app = await buildApp({ config, engine: services.engine, words: services.words, cacheName: services.cacheName, logStream });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

// Marqueur sans chiffres seuls : « 4242 » pouvait apparaître par hasard dans un horodatage
// ou une durée du journal (test instable).
const SECRET_TEXT = 'Mon code secret est QZX4242W et je suis aller a la banque.';

describe('API /v2', () => {
  it('GET /v2/languages liste les langues', async () => {
    const res = await app.inject({ method: 'GET', url: '/v2/languages' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Array<{ longCode: string; code: string; name: string }>;
    expect(body.map((l) => l.longCode)).toEqual(expect.arrayContaining(['fr-FR', 'en-US', 'en-GB', 'es', 'de-DE']));
  });

  it('POST /v2/check accepte le format formulaire (clients LanguageTool)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v2/check',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ text: SECRET_TEXT, language: 'fr-FR', disabledRules: 'WHITESPACE_RULE' }).toString(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as CheckResponse;
    expect(body.language.code).toBe('fr-FR');
    const ids = body.matches.map((m) => m.rule.id);
    expect(ids).toContain('FR_AUX_INFINITIF');
    for (const m of body.matches) {
      expect(m).toHaveProperty('shortMessage');
      expect(m.rule.category).toHaveProperty('id');
      expect(SECRET_TEXT.slice(m.offset, m.offset + m.length).length).toBe(m.length);
    }
  });

  it('POST /v2/check accepte aussi du JSON et la détection automatique', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'This are a apple, isnt it?', language: 'auto' } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as CheckResponse).language.code).toBe('en-US');
  });

  it('GET /v2/check fonctionne (query string)', async () => {
    const res = await app.inject({ method: 'GET', url: `/v2/check?language=fr&text=${encodeURIComponent('Le arbre.')}` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as CheckResponse).matches[0]?.rule.id).toBe('FRENCH_ELISION');
  });

  it('accepte le paramètre data (texte annoté)', async () => {
    const data = JSON.stringify({ annotation: [{ markup: '<p>' }, { text: 'Une fôte.' }, { markup: '</p>' }] });
    const res = await app.inject({ method: 'POST', url: '/v2/check', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ data, language: 'fr-FR' }).toString() });
    const match = (res.json() as CheckResponse).matches.find((m) => m.rule.id === 'FR_SPELLING_RULE');
    expect(match?.offset).toBe(7); // « <p>Une » : offsets dans le texte d'origine, balisage compris
  });

  it('renvoie des erreurs explicites', async () => {
    expect((await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'x' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'x', language: 'xx' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'x'.repeat(2001), language: 'fr' } })).statusCode).toBe(413);
    const bad = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'x', language: 'fr', level: 'extreme' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toMatch(/^Error: /);
  });

  it('gère CORS pour l’extension Firefox et localhost, refuse les autres origines', async () => {
    const ext = await app.inject({
      method: 'OPTIONS',
      url: '/v2/check',
      headers: { origin: 'moz-extension://0d4a5c2e-1111-4222-8333-944455556666', 'access-control-request-method': 'POST' },
    });
    expect(ext.headers['access-control-allow-origin']).toBe('moz-extension://0d4a5c2e-1111-4222-8333-944455556666');
    const local = await app.inject({ method: 'GET', url: '/v2/languages', headers: { origin: 'http://localhost:5173' } });
    expect(local.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await app.inject({ method: 'GET', url: '/v2/languages', headers: { origin: 'https://evil.example' } });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('dictionnaire personnel via /v2/words', async () => {
    const user = { username: 'alice' };
    expect((await app.inject({ method: 'POST', url: '/v2/words/add', payload: { ...user, word: 'Zorglubix' } })).statusCode).toBe(200);
    const list = await app.inject({ method: 'GET', url: '/v2/words?username=alice' });
    expect(list.json()).toEqual({ words: ['Zorglubix'] });
    const res = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'Le zorglubix est là.', language: 'fr-FR', ...user } });
    expect((res.json() as CheckResponse).matches.filter((m) => m.rule.id === 'FR_SPELLING_RULE')).toHaveLength(0);
    await app.inject({ method: 'POST', url: '/v2/words/delete', payload: { ...user, word: 'Zorglubix' } });
    expect((await app.inject({ method: 'GET', url: '/v2/words?username=alice' })).json()).toEqual({ words: [] });
  });

  it('ne journalise jamais le texte analysé', async () => {
    await app.inject({ method: 'GET', url: `/v2/check?language=fr&text=${encodeURIComponent(SECRET_TEXT)}` });
    const all = logs.join('\n');
    expect(all.length).toBeGreaterThan(0);
    expect(all).not.toContain('QZX4242W');
    expect(all).not.toContain('secret');
  });
});

describe('API - entrées refusées (stress test)', () => {
  it('refuse un paramètre text en tableau ou en nombre', async () => {
    const arr = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: ['a', 'b'], language: 'fr-FR' } });
    expect(arr.statusCode).toBe(400);
    const num = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 12345, language: 'fr-FR' } });
    expect(num.statusCode).toBe(400);
    const lang = await app.inject({ method: 'POST', url: '/v2/check', payload: { text: 'Bonjour.', language: ['fr-FR'] } });
    expect(lang.statusCode).toBe(400);
  });

  it('refuse un interpretAs non textuel (positions faussées sinon)', async () => {
    const data = JSON.stringify({ annotation: [{ markup: '<br>', interpretAs: { a: 1 } }, { text: 'Une erreure ici.' }] });
    const res = await app.inject({ method: 'POST', url: '/v2/check', payload: { data, language: 'fr-FR' } });
    expect(res.statusCode).toBe(400);
  });

  it('origine refusée : 403 sans calcul, pré-requête comprise', async () => {
    const pre = await app.inject({ method: 'OPTIONS', url: '/v2/check', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(pre.statusCode).toBe(403);
    const post = await app.inject({ method: 'POST', url: '/v2/check', headers: { origin: 'https://evil.example' }, payload: { text: 'Bonjour.', language: 'fr-FR' } });
    expect(post.statusCode).toBe(403);
    const ok = await app.inject({ method: 'POST', url: '/v2/check', headers: { origin: 'http://localhost:5173' }, payload: { text: 'Bonjour.', language: 'fr-FR' } });
    expect(ok.statusCode).toBe(200);
  });

  it('dictionnaire personnel : nom d’utilisateur trop long refusé', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/words/add', payload: { username: 'u'.repeat(500), word: 'Zorglub' } });
    expect(res.statusCode).toBe(400);
  });
});
