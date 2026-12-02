import cors from '@fastify/cors';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { EngineError, type AnnotatedText, type CheckOptions, type Level } from '@relis/engine';
import { isDefaultAllowedOrigin, type ApiConfig } from './config.ts';
import type { Checker } from './pool.ts';
import type { WordsStore } from './words-store.ts';

export interface AppDependencies {
  config: ApiConfig;
  engine: Checker;
  words: WordsStore;
  /** Flux de journalisation (tests) ; sinon sortie standard. */
  logStream?: NodeJS.WritableStream;
  cacheName: string;
}

type Params = Record<string, unknown>;

/** Paramètres qui doivent être une chaîne, et une seule (pas de tableau, pas de nombre). */
const STRICT_STRINGS = new Set(['text', 'language', 'data', 'username', 'apiKey', 'word']);

function str(params: Params, key: string): string | undefined {
  const value = params[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) throw new EngineError(`Parameter '${key}' must be given only once, as a string`, 400, 'invalid_parameter');
  if (!STRICT_STRINGS.has(key) && (typeof value === 'number' || typeof value === 'boolean')) return String(value);
  throw new EngineError(`Parameter '${key}' must be a string`, 400, 'invalid_parameter');
}

/** Liste « a,b,c » (format LanguageTool) ou tableau JSON. */
function strList(params: Params, key: string): string[] | undefined {
  const value = params[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((v) => v.trim()).filter(Boolean);
  throw new EngineError(`Parameter '${key}' must be a comma-separated list`, 400, 'invalid_parameter');
}

function bool(params: Params, key: string): boolean {
  const value = params[key];
  return value === true || value === 'true' || value === '1' || value === 'yes';
}

function parseAnnotatedData(raw: unknown): AnnotatedText {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new EngineError("Parameter 'data' must be valid JSON", 400, 'invalid_data');
    }
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as AnnotatedText).annotation)) {
    throw new EngineError("Parameter 'data' must be an object with an 'annotation' array", 400, 'invalid_data');
  }
  for (const part of (data as AnnotatedText).annotation) {
    const ok = part && typeof part === 'object' && (typeof (part as { text?: unknown }).text === 'string' || typeof (part as { markup?: unknown }).markup === 'string');
    if (!ok) throw new EngineError("Each annotation entry needs a 'text' or 'markup' string", 400, 'invalid_data');
  }
  return data as AnnotatedText;
}

/** Convertit les paramètres (formulaire, JSON ou query string) en options typées du moteur. */
export function parseCheckParams(params: Params): CheckOptions & { username?: string; apiKey?: string } {
  const text = str(params, 'text');
  const dataRaw = params.data;
  if (text === undefined && (dataRaw === undefined || dataRaw === '')) throw new EngineError("Missing 'text' or 'data' parameter", 400, 'missing_text');
  const language = str(params, 'language');
  if (!language) throw new EngineError("Missing 'language' parameter (e.g. 'fr-FR' or 'auto')", 400, 'missing_language');
  const levelRaw = str(params, 'level');
  if (levelRaw && levelRaw !== 'default' && levelRaw !== 'picky') throw new EngineError("Parameter 'level' must be 'default' or 'picky'", 400, 'invalid_parameter');
  const enabledOnly = bool(params, 'enabledOnly');
  const enabledRules = strList(params, 'enabledRules');
  const enabledCategories = strList(params, 'enabledCategories');
  if (enabledOnly && !enabledRules?.length && !enabledCategories?.length) {
    throw new EngineError("'enabledOnly' requires 'enabledRules' or 'enabledCategories'", 400, 'invalid_parameter');
  }
  return {
    text: dataRaw !== undefined && dataRaw !== '' ? undefined : text,
    data: dataRaw !== undefined && dataRaw !== '' ? parseAnnotatedData(dataRaw) : undefined,
    language,
    motherTongue: str(params, 'motherTongue'),
    preferredVariants: strList(params, 'preferredVariants'),
    enabledRules,
    disabledRules: strList(params, 'disabledRules'),
    enabledCategories,
    disabledCategories: strList(params, 'disabledCategories'),
    enabledOnly,
    level: (levelRaw as Level | undefined) ?? 'default',
    useStyleAdapter: bool(params, 'useStyleAdapter') || levelRaw === 'picky',
    username: str(params, 'username'),
    apiKey: str(params, 'apiKey'),
  };
}

function sendError(reply: FastifyReply, error: unknown, request: FastifyRequest): FastifyReply {
  if (error instanceof EngineError) {
    if (error.status === 503) reply.header('Retry-After', '1');
    return reply.code(error.status).type('text/plain; charset=utf-8').send(`Error: ${error.message}`);
  }
  if (error && typeof error === 'object' && 'statusCode' in error && typeof (error as { statusCode: unknown }).statusCode === 'number') {
    const status = (error as { statusCode: number }).statusCode;
    const message = 'message' in error && typeof (error as { message: unknown }).message === 'string' ? (error as { message: string }).message : 'bad request';
    if (status >= 400 && status < 500) return reply.code(status).type('text/plain; charset=utf-8').send(`Error: ${message}`);
  }
  request.log.error({ err: error instanceof Error ? { name: error.name, message: error.message } : String(error) }, 'internal error');
  return reply.code(500).type('text/plain; charset=utf-8').send('Error: internal server error');
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config, engine, words } = deps;
  const app = Fastify({
    bodyLimit: Math.max(1_048_576, config.maxTextLength * 8),
    logger: {
      level: config.logLevel,
      ...(deps.logStream ? { stream: deps.logStream } : {}),
      // Journalisation sans contenu : chemin sans query string (le texte peut y figurer en GET).
      serializers: {
        req: (req: { method: string; url: string; headers: Record<string, unknown> }) => ({
          method: req.method,
          path: req.url.split('?')[0],
          origin: req.headers.origin,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      redact: ['req.headers.authorization', 'body', 'text'],
    },
  });

  const originAllowed = (origin: string | undefined): boolean => {
    // Requêtes sans origine (curl, extension en arrière-plan avec permissions d'hôte) : acceptées.
    if (!origin) return true;
    if (config.corsOrigins.includes('*')) return true;
    return config.corsOrigins.includes(origin) || isDefaultAllowedOrigin(origin);
  };
  // Origine refusée : 403 immédiat, pré-requête comprise. Sans cela, la pré-requête recevait un
  // 404 et la requête elle-même était quand même calculée (le navigateur bloquait seulement la lecture).
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (originAllowed(origin)) return;
    return reply.code(403).send({ error: 'Origin not allowed', code: 'origin_not_allowed' });
  });

  await app.register(formbody);
  await app.register(cors, {
    origin: (origin, callback) => callback(null, originAllowed(origin)),
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'Authorization'],
    maxAge: 600,
  });

  const authorize = (apiKey: string | undefined) => {
    if (config.apiKeys.length > 0 && (!apiKey || !config.apiKeys.includes(apiKey))) {
      throw new EngineError('Invalid or missing apiKey', 401, 'unauthorized');
    }
  };

  /**
   * Identifiant du dictionnaire personnel : username, sinon clé API. Avec API_KEYS, le nom est
   * rangé sous la clé : un client ne peut pas lire ni modifier le dictionnaire d'un autre en
   * donnant simplement son nom d'utilisateur.
   */
  const userId = (username: string | undefined, apiKey: string | undefined): string | null => {
    if (username && username.length > 200) throw new EngineError('Invalid username (max 200 characters)', 400, 'invalid_word');
    if (config.apiKeys.length > 0) return apiKey ? `key:${apiKey}${username ? `:${username}` : ''}` : null;
    return username || (apiKey ? `key:${apiKey}` : null);
  };

  const handleCheck = async (request: FastifyRequest, reply: FastifyReply, params: Params) => {
    try {
      const options = parseCheckParams(params);
      authorize(options.apiKey);
      const user = userId(options.username, options.apiKey);
      const controller = new AbortController();
      // Client parti avant la réponse (onglet fermé, requête obsolète annulée) : on arrête le calcul.
      reply.raw.once('close', () => {
        if (!reply.raw.writableEnded) controller.abort();
      });
      const response = await engine.check({
        ...options,
        personalWords: user ? words.list(user) : undefined,
        signal: controller.signal,
      });
      return reply.header('Cache-Control', 'no-store').send(response);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return reply.code(499).send();
      return sendError(reply, error, request);
    }
  };

  app.get('/health', async () => ({ status: 'ok', cache: deps.cacheName, styleAdapter: engine.hasStyleAdapter }));

  app.get('/v2/languages', async (_request, reply) => reply.header('Cache-Control', 'public, max-age=3600').send(engine.languages()));

  app.post('/v2/check', async (request, reply) => handleCheck(request, reply, (request.body ?? {}) as Params));
  app.get('/v2/check', async (request, reply) => handleCheck(request, reply, (request.query ?? {}) as Params));

  /** Extension : métadonnées des règles d'une langue (pour les écrans de réglages). */
  app.get('/v2/rules', async (request, reply) => {
    try {
      const language = str((request.query ?? {}) as Params, 'language');
      if (!language) throw new EngineError("Missing 'language' parameter", 400, 'missing_language');
      return reply.send(engine.rules(language));
    } catch (error) {
      return sendError(reply, error, request);
    }
  });

  /* Dictionnaire personnel, inspiré de /v2/words de LanguageTool (username + apiKey). */
  app.get('/v2/words', async (request, reply) => {
    try {
      const params = (request.query ?? {}) as Params;
      const apiKey = str(params, 'apiKey');
      authorize(apiKey);
      const user = userId(str(params, 'username'), apiKey);
      if (!user) throw new EngineError("Missing 'username' or 'apiKey'", 400, 'missing_user');
      return reply.send({ words: words.list(user) });
    } catch (error) {
      return sendError(reply, error, request);
    }
  });

  const wordsMutation = (action: 'add' | 'delete') => async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const params = (request.body ?? {}) as Params;
      const apiKey = str(params, 'apiKey');
      authorize(apiKey);
      const user = userId(str(params, 'username'), apiKey);
      const word = str(params, 'word');
      if (!user) throw new EngineError("Missing 'username' or 'apiKey'", 400, 'missing_user');
      if (!word) throw new EngineError("Missing 'word' parameter", 400, 'missing_word');
      if (action === 'delete') return reply.send({ deleted: words.remove(user, word) });
      const result = words.add(user, word);
      if (result === 'invalid') throw new EngineError('Invalid word or username (no spaces, word max 100 characters, username max 200)', 400, 'invalid_word');
      if (result === 'full') throw new EngineError('Personal dictionary limit reached (5000 words per user)', 429, 'dictionary_full');
      return reply.send({ added: true });
    } catch (error) {
      return sendError(reply, error, request);
    }
  };
  app.post('/v2/words/add', wordsMutation('add'));
  app.post('/v2/words/delete', wordsMutation('delete'));

  app.setErrorHandler((error, request, reply) => sendError(reply, error, request));
  app.setNotFoundHandler((_request, reply) => reply.code(404).type('text/plain; charset=utf-8').send('Error: not found'));

  return app;
}
