import { loadConfig } from '../../services/api/src/config.ts';
import { createServices } from '../../services/api/src/setup.ts';
let seed = 5;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
const gib = (n: number) => { let t = ''; while (t.length < n) { let w = ''; for (let i = 0; i < 3 + Math.floor(rnd() * 10); i++) w += letters[Math.floor(rnd() * letters.length)]; t += w + ' '; } return t.slice(0, n); };
const texts = Array.from({ length: 100 }, () => gib(5000));
for (const workers of ['0', '4']) {
  const config = loadConfig({ WORKERS: workers, LOG_LEVEL: 'silent' });
  const s = await createServices(config);
  await s.engine.warmUp('fr-FR');
  let t0 = performance.now();
  const one = await s.engine.check({ text: texts[0]!, language: 'fr-FR' });
  console.log('workers', workers, 'une requête', Math.round(performance.now() - t0), 'ms');
  t0 = performance.now();
  await Promise.all(texts.map((text) => s.engine.check({ text, language: 'fr-FR' })));
  console.log('workers', workers, '100 en parallèle', Math.round(performance.now() - t0), 'ms', one.matches.length);
  await s.close();
}
