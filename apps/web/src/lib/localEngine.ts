import type { CheckOptions, CheckResponse } from '@relis/engine';
import type { WorkerRequest, WorkerResponse } from './engine.worker.ts';
import { IN_EXTENSION } from './extension.ts';

type Pending = { resolve: (r: CheckResponse) => void; reject: (e: Error) => void };

/** Client du Web Worker : promesses + annulation par AbortSignal. */
export class LocalEngine {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly statusListeners = new Set<(loading: string | null) => void>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'relis-engine' });
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.type === 'status') {
        for (const listener of this.statusListeners) listener(message.loading);
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.response);
      else pending.reject(Object.assign(new Error(message.message), { status: message.status }));
    });
    worker.addEventListener('error', (event) => {
      for (const [, pending] of this.pending) pending.reject(new Error(event.message || 'Moteur local indisponible'));
      this.pending.clear();
      // Worker planté (mémoire, erreur de chargement) : on le remplace à la prochaine vérification
      // au lieu de lui envoyer des requêtes qui ne recevraient jamais de réponse.
      if (this.worker === worker) {
        worker.terminate();
        this.worker = null;
      }
    });
    const init: WorkerRequest = { type: 'init', dictionaryBase: new URL(IN_EXTENSION ? '../dicts/' : 'dicts/', document.baseURI).href };
    worker.postMessage(init);
    this.worker = worker;
    return worker;
  }

  onStatus(listener: (loading: string | null) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  warmUp(language: string): void {
    if (language === 'auto') return;
    const message: WorkerRequest = { type: 'warmup', language };
    this.ensure().postMessage(message);
  }

  check(options: Omit<CheckOptions, 'signal'>, signal?: AbortSignal): Promise<CheckResponse> {
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise<CheckResponse>((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('Annulé', 'AbortError'));
      this.pending.set(id, { resolve, reject });
      signal?.addEventListener(
        'abort',
        () => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          const cancel: WorkerRequest = { type: 'cancel', id };
          worker.postMessage(cancel);
          reject(new DOMException('Annulé', 'AbortError'));
        },
        { once: true },
      );
      const message: WorkerRequest = { type: 'check', id, options };
      worker.postMessage(message);
    });
  }
}
