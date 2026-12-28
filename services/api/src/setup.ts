import { Engine, MemoryCache, NoCache, OpenAICompatibleStyleAdapter, type CacheStore, type EngineLogEvent, type SlimHit } from '@relis/engine';
import { fileDictionaryProvider } from '@relis/engine/node';
import type { ApiConfig } from './config.ts';
import { WorkerPool, type Checker } from './pool.ts';
import { RedisCache } from './redis-cache.ts';
import { WordsStore } from './words-store.ts';

export type ServiceLog = (event: EngineLogEvent | { type: string; [key: string]: unknown }) => void;

export interface Services {
  /** Moteur dans ce thread (WORKERS=0) ou pool de threads. */
  engine: Checker;
  words: WordsStore;
  cacheName: string;
  close(): Promise<void>;
}

/** Moteur complet avec son cache : dans le thread principal ou dans chaque thread du pool. */
export async function createEngine(config: ApiConfig, log: ServiceLog = () => {}): Promise<{ engine: Engine; cacheName: string; close(): Promise<void> }> {
  let cache: CacheStore<SlimHit[]>;
  let close = async () => {};
  if (config.cache === 'redis' && config.redisUrl) {
    try {
      const redis = await RedisCache.connect(config.redisUrl, config.cacheTtlSeconds, (error) => log({ type: 'redis_error', error: error.message }));
      cache = redis;
      close = () => redis.close();
    } catch (error) {
      log({ type: 'redis_unavailable', error: error instanceof Error ? error.message : String(error) });
      cache = new MemoryCache<SlimHit[]>({ maxEntries: config.cacheMaxEntries, ttlMs: config.cacheTtlSeconds * 1000 });
    }
  } else if (config.cache === 'none') {
    cache = new NoCache<SlimHit[]>();
  } else {
    cache = new MemoryCache<SlimHit[]>({ maxEntries: config.cacheMaxEntries, ttlMs: config.cacheTtlSeconds * 1000 });
  }
  const engine = new Engine({
    dictionaries: fileDictionaryProvider(config.dictionaryDir ?? undefined),
    cache,
    maxTextLength: config.maxTextLength,
    styleAdapter: config.llm
      ? new OpenAICompatibleStyleAdapter({ baseUrl: config.llm.baseUrl, apiKey: config.llm.apiKey ?? undefined, model: config.llm.model, timeoutMs: config.llm.timeoutMs })
      : null,
    logger: log,
  });
  return { engine, cacheName: cache.name, close };
}

export async function createServices(config: ApiConfig, log: ServiceLog = () => {}): Promise<Services> {
  const words = new WordsStore(config.wordsFile);
  let engine: Checker;
  let cacheName: string;
  let close: () => Promise<void>;
  if (config.workers > 0) {
    // Le thread principal ne garde qu'un moteur sans dictionnaire, pour /v2/languages et /v2/rules.
    const pool = new WorkerPool(config, new Engine({ dictionaries: { load: () => Promise.reject(new Error('unused')) }, cache: null }), log);
    engine = pool;
    cacheName = config.cache === 'redis' && config.redisUrl ? 'redis' : config.cache === 'none' ? 'none' : 'memory';
    close = () => pool.close();
  } else {
    const local = await createEngine(config, log);
    engine = local.engine;
    cacheName = local.cacheName;
    close = local.close;
  }
  const closeAll = async () => {
    words.flush(); // écriture regroupée en attente : on ne perd pas les derniers mots ajoutés
    await close();
  };
  return { engine, words, cacheName, close: closeAll };
}
