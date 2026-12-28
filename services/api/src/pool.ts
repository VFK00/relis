import { Worker } from 'node:worker_threads';
import { EngineError, hashString, type CheckOptions, type CheckResponse, type Engine, type EngineLogEvent, type LanguageInfo, type RuleDescriptor } from '@relis/engine';
import type { ApiConfig } from './config.ts';

/** Ce dont l'API a besoin : un moteur, dans ce thread ou dans un pool de threads. */
export interface Checker {
  check(options: CheckOptions): Promise<CheckResponse>;
  languages(): LanguageInfo[];
  rules(language: string): RuleDescriptor[];
  warmUp(language: string): Promise<void>;
  readonly hasStyleAdapter: boolean;
}

/** Messages échangés avec check-worker.ts. */
export type ToWorker = { type: 'check'; id: number; options: Omit<CheckOptions, 'signal'> } | { type: 'abort'; id: number } | { type: 'warmUp'; id: number; language: string };
export type FromWorker =
  | { type: 'result'; id: number; response?: CheckResponse; error?: SerializedError }
  | { type: 'log'; event: EngineLogEvent | { type: string; [key: string]: unknown } }
  | { type: 'ready' };
export interface SerializedError {
  name: string;
  message: string;
  status?: number;
  code?: string;
}

interface Pending {
  resolve(value: CheckResponse | undefined): void;
  reject(error: unknown): void;
  cleanup(): void;
}

interface Slot {
  worker: Worker;
  pending: Map<number, Pending>;
}

export class PoolBusyError extends EngineError {
  constructor() {
    super('Server busy, retry later', 503, 'busy');
  }
}

const abortError = () => new DOMException('This operation was aborted', 'AbortError');

/**
 * Pool de threads : chaque thread a son propre moteur (dictionnaires, cache). Une vérification
 * longue n'occupe qu'un thread ; les autres requêtes et /health continuent d'être servies.
 *
 * Affinité : un même document (même langue, même début de texte) va au même thread tant que
 * celui-ci n'est pas nettement plus chargé que les autres, pour profiter de son cache de
 * paragraphes (l'éditeur renvoie tout le texte à chaque modification).
 */
export class WorkerPool implements Checker {
  private readonly slots: Slot[] = [];
  private nextId = 1;
  private closed = false;
  readonly hasStyleAdapter: boolean;

  constructor(
    private readonly config: ApiConfig,
    private readonly local: Engine,
    private readonly log: (event: EngineLogEvent | { type: string; [key: string]: unknown }) => void = () => {},
    private readonly maxQueue = config.queueLimit,
  ) {
    this.hasStyleAdapter = Boolean(config.llm);
    for (let i = 0; i < config.workers; i++) this.slots.push(this.spawn());
  }

  get size(): number {
    return this.slots.length;
  }

  /** Requêtes en cours ou en attente, tous threads confondus. */
  get load(): number {
    return this.slots.reduce((sum, slot) => sum + slot.pending.size, 0);
  }

  private spawn(): Slot {
    const url = new URL('./check-worker.ts', import.meta.url);
    // Sous tsx, les options du processus suffisent ; ailleurs (vitest, node seul) il faut le chargeur.
    const hasLoader = process.execArgv.some((arg) => arg.includes('tsx'));
    const worker = new Worker(url, { workerData: this.config, execArgv: hasLoader ? process.execArgv : [...process.execArgv, '--import', 'tsx'] });
    const slot: Slot = { worker, pending: new Map() };
    worker.on('message', (message: FromWorker) => {
      if (message.type === 'log') return this.log(message.event);
      if (message.type !== 'result') return;
      const pending = slot.pending.get(message.id);
      if (!pending) return;
      slot.pending.delete(message.id);
      pending.cleanup();
      if (message.error) pending.reject(revive(message.error));
      else pending.resolve(message.response);
    });
    const fail = (reason: string) => {
      for (const pending of slot.pending.values()) {
        pending.cleanup();
        pending.reject(new EngineError('Check failed (worker stopped)', 500, 'worker_failed'));
      }
      slot.pending.clear();
      if (this.closed) return;
      this.log({ type: 'worker_restart', reason });
      const index = this.slots.indexOf(slot);
      if (index !== -1) this.slots[index] = this.spawn();
    };
    worker.on('error', (error) => fail(error instanceof Error ? error.message : String(error)));
    worker.on('exit', (code) => {
      if (this.slots.includes(slot)) fail(`exit ${code}`);
    });
    return slot;
  }

  private pick(options: CheckOptions): Slot {
    const sample = (options.language ?? '') + '|' + (options.text ?? JSON.stringify(options.data ?? '')).slice(0, 200);
    const preferred = this.slots[Number.parseInt(hashString(sample).slice(0, 8), 16) % this.slots.length]!;
    const lightest = this.slots.reduce((best, slot) => (slot.pending.size < best.pending.size ? slot : best));
    return preferred.pending.size > lightest.pending.size + 1 ? lightest : preferred;
  }

  private send<T>(slot: Slot, message: ToWorker, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = message.id;
      const onAbort = () => {
        if (!slot.pending.has(id)) return;
        slot.pending.delete(id);
        slot.worker.postMessage({ type: 'abort', id } satisfies ToWorker);
        reject(abortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      slot.pending.set(id, {
        resolve: resolve as (value: CheckResponse | undefined) => void,
        reject,
        cleanup: () => signal?.removeEventListener('abort', onAbort),
      });
      slot.worker.postMessage(message);
    });
  }

  async check(options: CheckOptions): Promise<CheckResponse> {
    if (this.closed) throw new EngineError('Server is shutting down', 503, 'closing');
    options.signal?.throwIfAborted();
    // File trop longue : on refuse tout de suite plutôt que de faire attendre tout le monde.
    if (this.load >= this.maxQueue) throw new PoolBusyError();
    const { signal, ...rest } = options;
    return this.send<CheckResponse>(this.pick(options), { type: 'check', id: this.nextId++, options: rest }, signal);
  }

  async warmUp(language: string): Promise<void> {
    await Promise.all(this.slots.map((slot) => this.send<void>(slot, { type: 'warmUp', id: this.nextId++, language })));
  }

  languages(): LanguageInfo[] {
    return this.local.languages();
  }

  rules(language: string): RuleDescriptor[] {
    return this.local.rules(language);
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
  }
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof EngineError) return { name: 'EngineError', message: error.message, status: error.status, code: error.code };
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { name: 'Error', message: String(error) };
}

function revive(error: SerializedError): Error {
  if (error.name === 'EngineError' && error.status && error.code) return new EngineError(error.message, error.status, error.code);
  if (error.name === 'AbortError') return abortError();
  // Erreur interne du moteur : message générique côté client (journalisée par sendError).
  return new Error(error.message);
}
