/**
 * Web Worker du moteur intégré : l'analyse locale (chargement du dictionnaire ≈ 300 ms, règles)
 * ne bloque jamais le script d'arrière-plan, qui reste disponible pour les autres onglets.
 */
import { Engine, MemoryCache, EngineError, type CheckOptions, type DictionaryId } from '@relis/engine';

export type EngineWorkerRequest =
  | { type: 'init'; dictionaryBase: string }
  | { type: 'check'; id: number; options: Omit<CheckOptions, 'signal'> }
  | { type: 'cancel'; id: number };

export type EngineWorkerResponse =
  | { type: 'result'; id: number; response: Awaited<ReturnType<Engine['check']>> }
  | { type: 'error'; id: number; message: string; status?: number };

const scope = self as unknown as { postMessage(message: EngineWorkerResponse): void; addEventListener(type: 'message', listener: (event: MessageEvent<EngineWorkerRequest>) => void): void };
let dictionaryBase = '';
const cancelled = new Set<number>();

const engine = new Engine({
    // Cache réduit dans le navigateur (1 000 segments) : le serveur garde 5 000.
    cache: new MemoryCache({ maxEntries: 1000 }),
  dictionaries: {
    async load(id: DictionaryId) {
      const response = await fetch(new URL(`${id}.txt`, dictionaryBase).href);
      if (!response.ok) throw new Error(`Dictionnaire ${id} absent du paquet`);
      return response.text();
    },
  },
});

scope.addEventListener('message', async (event) => {
  const message = event.data;
  if (message.type === 'init') {
    dictionaryBase = message.dictionaryBase;
    return;
  }
  if (message.type === 'cancel') {
    cancelled.add(message.id);
    return;
  }
  try {
    const response = await engine.check(message.options);
    if (cancelled.delete(message.id)) return;
    scope.postMessage({ type: 'result', id: message.id, response });
  } catch (error) {
    if (cancelled.delete(message.id)) return;
    scope.postMessage({ type: 'error', id: message.id, message: error instanceof Error ? error.message : String(error), status: error instanceof EngineError ? error.status : undefined });
  }
});
