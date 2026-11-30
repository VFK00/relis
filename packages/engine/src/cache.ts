/**
 * Cache des résultats par segment. Clé = hash de (langue, segment, version des règles, options).
 * Aucune clé ne contient le texte en clair ; les valeurs ne contiennent que des positions,
 * messages et suggestions (pas de contexte ni de phrase, recalculés à la volée).
 */
export interface CacheStore<T> {
  readonly name: string;
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
}

export interface MemoryCacheOptions {
  maxEntries?: number;
  ttlMs?: number;
}

/** LRU en mémoire (Map conserve l'ordre d'insertion) avec expiration. */
export class MemoryCache<T> implements CacheStore<T> {
  readonly name = 'memory';
  private readonly entries = new Map<string, { value: T; expires: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  hits = 0;
  misses = 0;

  constructor(options: MemoryCacheOptions = {}) {
    this.maxEntries = options.maxEntries ?? 5000;
    this.ttlMs = options.ttlMs ?? 10 * 60_000;
  }

  async get(key: string): Promise<T | undefined> {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (entry.expires < Date.now()) {
      this.entries.delete(key);
      this.misses++;
      return undefined;
    }
    // Rafraîchit la position LRU.
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits++;
    return entry.value;
  }

  async set(key: string, value: T): Promise<void> {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

/** Cache désactivé. */
export class NoCache<T> implements CacheStore<T> {
  readonly name = 'none';
  async get(): Promise<T | undefined> {
    return undefined;
  }
  async set(): Promise<void> {}
}

/** cyrb53 : hash 53 bits rapide, sans dépendance (navigateur + Node). */
function cyrb53(input: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Empreinte ~106 bits (deux cyrb53 à graines différentes), en hexadécimal. */
export function hashString(input: string): string {
  return cyrb53(input, 0x9e3779b9).toString(16).padStart(14, '0') + cyrb53(input, 0x85ebca6b).toString(16).padStart(14, '0');
}
