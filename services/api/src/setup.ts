import { Engine, MemoryCache, NoCache, OpenAICompatibleStyleAdapter, type CacheStore, type EngineLogEvent, type SlimHit } from '@relis/engine';
import { fileDictionaryProvider } from '@relis/engine/node';
import type { ApiConfig } from './config.ts';
import { RedisCache } from './redis-cache.ts';
import { WordsStore } from './words-store.ts';

export interface Services {
  engine: Engine;
  words: WordsStore;
  cacheName: string;
  close(): Promise<void>;
}

export async function createServices(config: ApiConfig, log: (event: EngineLogEvent | { type: string; [key: string]: unknown }) => void = () => {}): Promise<Services> {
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
  const words = new WordsStore(config.wordsFile);
  const closeAll = async () => {
    words.flush(); // écriture regroupée en attente : on ne perd pas les derniers mots ajoutés
    await close();
  };
  return { engine, words, cacheName: cache.name, close: closeAll };
}
