import type { CacheStore, SlimHit } from '@relis/engine';

interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  on(event: 'error', listener: (error: Error) => void): unknown;
  quit(): Promise<unknown>;
}

/**
 * Cache Redis (partagé entre plusieurs instances de l'API). Clés = hash, valeurs = positions
 * et messages uniquement. Toute erreur Redis est absorbée : on se comporte comme un cache vide.
 */
export class RedisCache implements CacheStore<SlimHit[]> {
  readonly name = 'redis';
  private healthy = true;

  private constructor(
    private readonly client: RedisLike,
    private readonly ttlSeconds: number,
    private readonly onError: (error: Error) => void,
  ) {
    client.on('error', (error) => {
      this.healthy = false;
      onError(error);
    });
  }

  static async connect(url: string, ttlSeconds: number, onError: (error: Error) => void): Promise<RedisCache> {
    const module = (await import('ioredis')) as unknown as { default: new (url: string, options: Record<string, unknown>) => RedisLike };
    // commandTimeout : un Redis connecté mais bloqué ne doit pas suspendre les vérifications.
    const client = new module.default(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false, commandTimeout: 250 });
    return new RedisCache(client, ttlSeconds, onError);
  }

  async get(key: string): Promise<SlimHit[] | undefined> {
    try {
      const raw = await this.client.get(key);
      this.healthy = true;
      return raw ? (JSON.parse(raw) as SlimHit[]) : undefined;
    } catch (error) {
      if (this.healthy) this.onError(error as Error);
      this.healthy = false;
      return undefined;
    }
  }

  async set(key: string, value: SlimHit[]): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', this.ttlSeconds);
    } catch {
      this.healthy = false;
    }
  }

  async close(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }
}
