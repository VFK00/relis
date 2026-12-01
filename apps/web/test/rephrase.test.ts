import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_REPHRASE, pickPassage, rephrase, RephraseError, wordDiff, type RephraseSettings } from '../src/lib/rephrase.ts';
import { computeStats, fixableMatches, qualityScore } from '../src/lib/stats.ts';

const PASSAGE = 'Il faut prévoir les sorties car les horaires changent souvent.';
const VARIANTS = ['Mieux vaut prévoir les sorties, car les horaires changent souvent.', 'Les horaires changent souvent : prévoyez vos sorties.', PASSAGE, 'Mieux vaut prévoir les sorties, car les horaires changent souvent.'];

type Call = { url: string; headers: Headers; body: string };
function stubFetch(handler: (url: string) => Response | Promise<Response>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init.headers ?? request?.headers);
    const body = init.body != null ? String(init.body) : request ? await request.text() : '';
    calls.push({ url, headers, body });
    return handler(url);
  });
  return calls;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
const settings = (patch: Partial<RephraseSettings>): RephraseSettings => ({ ...DEFAULT_REPHRASE, ...patch });

afterEach(() => vi.unstubAllGlobals());

describe('reformulation - Ollama (local, par défaut)', () => {
  it('interroge /api/chat avec un schéma JSON et nettoie les variantes (doublons, copie du passage)', async () => {
    const calls = stubFetch((url) =>
      url.endsWith('/api/tags') ? json({ models: [{ name: 'qwen2.5:7b' }, { name: 'mistral:latest' }] }) : json({ message: { content: JSON.stringify({ variants: VARIANTS }) } }),
    );
    const result = await rephrase(PASSAGE, 'concis', 'fr-FR', DEFAULT_REPHRASE);
    expect(result).toEqual([VARIANTS[0], VARIANTS[1]]);
    const chat = calls.find((c) => c.url.endsWith('/api/chat'))!;
    const body = JSON.parse(chat.body);
    expect(body.model).toBe('qwen2.5:7b');
    expect(body.stream).toBe(false);
    expect(body.format.required).toEqual(['variants']);
    expect(body.messages[0].content).toMatch(/French/);
    expect(body.messages[0].content).toMatch(/shorter/);
    expect(body.messages[1].content).toContain(PASSAGE);
  });

  it('prend le premier modèle installé si celui des réglages est absent', async () => {
    const calls = stubFetch((url) => (url.endsWith('/api/tags') ? json({ models: [{ name: 'mistral:latest' }] }) : json({ message: { content: '{"variants":["Une autre version."]}' } })));
    await rephrase(PASSAGE, 'fluide', 'fr', settings({ ollamaModel: 'qwen2.5:7b' }));
    expect(JSON.parse(calls[1]!.body).model).toBe('mistral:latest');
  });

  it('explique comment installer Ollama quand il ne répond pas', async () => {
    stubFetch(() => {
      throw new TypeError('NetworkError');
    });
    const error = await rephrase(PASSAGE, 'fluide', 'fr', DEFAULT_REPHRASE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RephraseError);
    expect((error as RephraseError).message).toMatch(/Ollama ne répond pas/);
    expect((error as RephraseError).hint).toMatch(/ollama pull/);
  });

  it('origine refusée par Ollama (403) : explique OLLAMA_ORIGINS au lieu de « modèle absent »', async () => {
    for (const refuseTags of [false, true]) {
      stubFetch((url) => (url.endsWith('/api/tags') && !refuseTags ? json({ models: [{ name: 'qwen2.5:7b' }] }) : new Response(null, { status: 403 })));
      const error = await rephrase(PASSAGE, 'fluide', 'fr', DEFAULT_REPHRASE).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RephraseError);
      expect((error as RephraseError).message).toMatch(/403/);
      expect((error as RephraseError).hint).toMatch(/OLLAMA_ORIGINS/);
    }
  });
});

describe('reformulation - Claude (SDK Anthropic)', () => {
  const claude = settings({ provider: 'claude', claudeKey: 'sk-ant-test' });

  it('envoie le modèle, l’effort, la sortie structurée et le repli de sécurité', async () => {
    const calls = stubFetch(() =>
      json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: JSON.stringify({ variants: VARIANTS.slice(0, 2) }) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 20 },
      }),
    );
    const result = await rephrase(PASSAGE, 'formel', 'fr-FR', claude);
    expect(result).toEqual(VARIANTS.slice(0, 2));
    const call = calls[0]!;
    expect(call.url).toMatch(/\/v1\/messages/);
    const headers = call.headers;
    // Le SDK place la clé dans x-api-key ou dans Authorization selon sa version.
    expect(`${headers.get('x-api-key') ?? ''} ${headers.get('authorization') ?? ''}`).toContain('sk-ant-test');
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    const body = JSON.parse(call.body);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.fallbacks).toBe('default');
    expect(body.output_config.effort).toBe('low');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.system).toMatch(/formal/);
  });

  it('signale un refus sans planter', async () => {
    stubFetch(() =>
      json({ id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: 'refusal', stop_sequence: null, stop_details: { type: 'refusal', category: null, explanation: null }, usage: { input_tokens: 1, output_tokens: 0 } }),
    );
    await expect(rephrase(PASSAGE, 'fluide', 'fr', claude)).rejects.toThrow(/décliné/);
  });

  it('traduit une clé refusée en message clair', async () => {
    stubFetch(() => json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401));
    await expect(rephrase(PASSAGE, 'fluide', 'fr', claude)).rejects.toThrow(/Clé API Claude refusée/);
  });

  it('demande une clé avant tout appel', async () => {
    const calls = stubFetch(() => json({}));
    await expect(rephrase(PASSAGE, 'fluide', 'fr', settings({ provider: 'claude' }))).rejects.toThrow(/Aucune clé/);
    expect(calls).toHaveLength(0);
  });
});

describe('reformulation - API compatible OpenAI', () => {
  it('utilise /chat/completions en mode JSON', async () => {
    const calls = stubFetch(() => json({ choices: [{ message: { content: '```json\n{"variants":["Version A.","Version B."]}\n```' } }] }));
    const result = await rephrase(PASSAGE, 'simple', 'en-US', settings({ provider: 'openai', openaiUrl: 'http://localhost:1234/v1/', openaiModel: 'local-model', openaiKey: 'k' }));
    expect(result).toEqual(['Version A.', 'Version B.']);
    expect(calls[0]!.url).toBe('http://localhost:1234/v1/chat/completions');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer k');
    expect(JSON.parse(calls[0]!.body).messages[0].content).toMatch(/English/);
  });
});

describe('choix du passage et différences', () => {
  const text = 'Première phrase. Deuxième phrase, plus longue ! Troisième ?\nNouvelle ligne';
  it('prend la phrase sous le curseur', () => {
    const r = pickPassage(text, 20, 20)!;
    expect(text.slice(r.start, r.end)).toBe('Deuxième phrase, plus longue !');
    const last = pickPassage(text, text.length, text.length)!;
    expect(text.slice(last.start, last.end)).toBe('Nouvelle ligne');
  });
  it('prend la sélection, espaces retirés', () => {
    const at = text.indexOf('Deuxième');
    const r = pickPassage(text, at - 1, at + 'Deuxième phrase, plus longue !'.length + 1)!;
    expect(text.slice(r.start, r.end)).toBe('Deuxième phrase, plus longue !');
    expect(pickPassage('   ', 0, 3)).toBeNull();
  });
  it('surligne seulement les mots ajoutés', () => {
    const parts = wordDiff('les horaires changent souvent', 'les horaires varient souvent');
    expect(parts.filter((p) => p.added).map((p) => p.text)).toEqual(['varient']);
    expect(wordDiff('a b c', 'a x y c').filter((p) => p.added).map((p) => p.text)).toEqual(['x y']);
    expect(parts.map((p) => p.text).join('')).toBe('les horaires varient souvent');
  });
});

describe('statistiques du tableau de bord', () => {
  it('compte mots, phrases, paragraphes et donne une lisibilité', () => {
    const s = computeStats('Le chat dort. Le chien joue dans le jardin avec une balle rouge.\n\nIl fait beau aujourd’hui.', 'fr');
    expect(s.words).toBe(17);
    expect(s.sentences).toBe(3);
    expect(s.paragraphs).toBe(2);
    expect(s.readability).not.toBeNull();
  });
  it('note : 100 sans alerte, null sans texte', () => {
    expect(qualityScore([], 50)).toBe(100);
    expect(qualityScore([], 0)).toBeNull();
  });
  it('alertes corrigeables : avec suggestion et sans chevauchement', () => {
    const m = (offset: number, length: number, n = 1) => ({ offset, length, confident: n > 0, replacements: Array.from({ length: n }, () => ({ value: 'x' })) }) as never;
    expect(fixableMatches([m(0, 5), m(3, 4), m(10, 2, 0), m(12, 1)]).length).toBe(2);
  });
});
