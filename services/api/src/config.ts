import os from 'node:os';
import path from 'node:path';

export interface ApiConfig {
  host: string;
  port: number;
  /** Origines autorisées (CORS). `*` autorise tout. Par défaut : localhost + extensions. */
  corsOrigins: string[];
  maxTextLength: number;
  cache: 'memory' | 'redis' | 'none';
  redisUrl: string | null;
  cacheTtlSeconds: number;
  cacheMaxEntries: number;
  dictionaryDir: string | null;
  preloadLanguages: string[];
  /** Si non vide, chaque requête /v2/check doit fournir l'une de ces clés (`apiKey`). */
  apiKeys: string[];
  /** Persistance JSON des dictionnaires personnels (/v2/words). Désactivée par défaut. */
  wordsFile: string | null;
  llm: { baseUrl: string; apiKey: string | null; model: string; timeoutMs: number } | null;
  logLevel: string;
  /** Threads de vérification (0 : tout dans le thread principal). */
  workers: number;
  /** Requêtes en cours ou en attente au-delà desquelles /v2/check répond 503. */
  queueLimit: number;
}

const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const cache = env.CACHE === 'redis' || env.CACHE === 'none' ? env.CACHE : 'memory';
  return {
    host: env.HOST ?? '0.0.0.0',
    port: int(env.PORT, 8010),
    corsOrigins: list(env.CORS_ORIGINS),
    maxTextLength: int(env.MAX_TEXT_LENGTH, 100_000),
    cache: env.REDIS_URL && !env.CACHE ? 'redis' : cache,
    redisUrl: env.REDIS_URL ?? null,
    cacheTtlSeconds: int(env.CACHE_TTL_SECONDS, 600),
    cacheMaxEntries: int(env.CACHE_MAX_ENTRIES, 5000),
    dictionaryDir: env.DICTIONARY_DIR ? path.resolve(env.DICTIONARY_DIR) : null,
    preloadLanguages: env.PRELOAD_LANGUAGES ? list(env.PRELOAD_LANGUAGES) : ['fr-FR', 'en-US'],
    apiKeys: list(env.API_KEYS),
    wordsFile: env.WORDS_FILE ? path.resolve(env.WORDS_FILE) : null,
    llm: env.LLM_BASE_URL && env.LLM_MODEL
      ? { baseUrl: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY ?? null, model: env.LLM_MODEL, timeoutMs: int(env.LLM_TIMEOUT_MS, 8000) }
      : null,
    logLevel: env.LOG_LEVEL ?? 'info',
    workers: env.WORKERS !== undefined && /^\d+$/.test(env.WORKERS.trim()) ? Number(env.WORKERS) : defaultWorkers(),
    queueLimit: int(env.QUEUE_LIMIT, 2000),
  };
}

/** Origines toujours acceptées en l'absence de configuration explicite. */
export function isDefaultAllowedOrigin(origin: string): boolean {
  return (
    /^moz-extension:\/\/[0-9a-f-]+$/i.test(origin) ||
    /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)
  );
}

/** Un thread par cœur disponible, en en laissant un au thread principal ; quatre au plus par défaut. */
function defaultWorkers(): number {
  const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  return Math.max(1, Math.min(4, cores - 1));
}
