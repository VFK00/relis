import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createServices } from './setup.ts';

const config = loadConfig();
const services = await createServices(config, (event) => {
  // Événements du moteur : longueurs, durées, compteurs — jamais le texte.
  if (event.type === 'check') return; // déjà couvert par le journal des requêtes
  console.warn(JSON.stringify({ level: 'warn', ...event }));
});
const app = await buildApp({ config, engine: services.engine, words: services.words, cacheName: services.cacheName });

app.addHook('onResponse', async (request, reply) => {
  if (request.url.startsWith('/v2/check')) {
    request.log.info({ path: '/v2/check', status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, 'check');
  }
});

// Préchargement des dictionnaires : la première requête n'attend pas.
for (const language of config.preloadLanguages) {
  services.engine.warmUp(language).then(
    () => app.log.info({ language }, 'dictionary ready'),
    (error: unknown) => app.log.warn({ language, error: error instanceof Error ? error.message : String(error) }, 'dictionary preload failed'),
  );
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await services.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    { cache: services.cacheName, styleAdapter: Boolean(config.llm), apiKeyRequired: config.apiKeys.length > 0 },
    `Relis API prête sur http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`,
  );
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
