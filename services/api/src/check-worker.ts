/**
 * Thread de vérification (voir pool.ts) : un moteur complet par thread. Reçoit les requêtes du
 * thread principal, renvoie les résultats ; une annulation arrête le calcul entre deux paragraphes.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type { ApiConfig } from './config.ts';
import { serializeError, type FromWorker, type ToWorker } from './pool.ts';
import { createEngine } from './setup.ts';

const port = parentPort!;
const config = workerData as ApiConfig;
const post = (message: FromWorker) => port.postMessage(message);
const { engine } = await createEngine(config, (event) => post({ type: 'log', event }));
const controllers = new Map<number, AbortController>();

port.on('message', async (message: ToWorker) => {
  if (message.type === 'abort') {
    controllers.get(message.id)?.abort();
    return;
  }
  if (message.type === 'warmUp') {
    try {
      await engine.warmUp(message.language);
      post({ type: 'result', id: message.id });
    } catch (error) {
      post({ type: 'result', id: message.id, error: serializeError(error) });
    }
    return;
  }
  const controller = new AbortController();
  controllers.set(message.id, controller);
  try {
    const response = await engine.check({ ...message.options, signal: controller.signal });
    post({ type: 'result', id: message.id, response });
  } catch (error) {
    post({ type: 'result', id: message.id, error: serializeError(error) });
  } finally {
    controllers.delete(message.id);
  }
});
post({ type: 'ready' });
