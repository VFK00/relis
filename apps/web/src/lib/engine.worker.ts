/// <reference lib="webworker" />
/**
 * Moteur local : le même moteur que l'API, exécuté dans un Web Worker (mode dégradé hors
 * ligne, ou par choix). Les dictionnaires sont téléchargés à la demande depuis `dicts/`.
 */
import { Engine, MemoryCache, EngineError, type CheckOptions, type DictionaryId } from '@relis/engine';

declare const self: DedicatedWorkerGlobalScope;

export type WorkerRequest =
  | { type: 'init'; dictionaryBase: string }
  | { type: 'check'; id: number; options: Omit<CheckOptions, 'signal'> }
  | { type: 'cancel'; id: number }
  | { type: 'warmup'; language: string };

export type WorkerResponse =
  | { type: 'result'; id: number; response: Awaited<ReturnType<Engine['check']>> }
  | { type: 'error'; id: number; message: string; status?: number }
  | { type: 'status'; loading: string | null };

let dictionaryBase = './dicts/';
/** Vérifications en cours : « cancel » arrête vraiment le calcul (entre deux paragraphes). */
const running = new Map<number, AbortController>();
const loading = new Set<string>();

const post = (message: WorkerResponse) => self.postMessage(message);

const engine = new Engine({
    // Cache réduit dans le navigateur (1 000 segments) : le serveur garde 5 000.
    cache: new MemoryCache({ maxEntries: 1000 }),
  dictionaries: {
    async load(id: DictionaryId) {
      loading.add(id);
      post({ type: 'status', loading: id });
      try {
        const response = await fetch(new URL(`${id}.txt`, dictionaryBase).href);
        if (!response.ok) throw new Error(`Dictionnaire ${id} indisponible (${response.status})`);
        return await response.text();
      } finally {
        loading.delete(id);
        post({ type: 'status', loading: loading.size ? [...loading][0]! : null });
      }
    },
  },
});

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.type === 'init') {
    dictionaryBase = message.dictionaryBase;
    return;
  }
  if (message.type === 'cancel') {
    running.get(message.id)?.abort();
    return;
  }
  if (message.type === 'warmup') {
    engine.warmUp(message.language).catch(() => undefined);
    return;
  }
  const { id, options } = message;
  const controller = new AbortController();
  running.set(id, controller);
  try {
    const response = await engine.check({ ...options, signal: controller.signal });
    if (controller.signal.aborted) return;
    post({ type: 'result', id, response });
  } catch (error) {
    if (controller.signal.aborted) return;
    post({
      type: 'error',
      id,
      message: error instanceof Error ? error.message : String(error),
      status: error instanceof EngineError ? error.status : undefined,
    });
  } finally {
    running.delete(id);
  }
});
