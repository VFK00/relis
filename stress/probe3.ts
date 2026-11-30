import { Engine } from '../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../packages/engine/src/node.ts';
import { randomBytes } from 'node:crypto';
const engine = new Engine({ dictionaries: fileDictionaryProvider() });
await engine.check({ text: 'chauffe', language: 'fr' });
for (const n of [3000, 10000, 30000]) {
  const b64 = randomBytes(n * 3 / 4).toString('base64');
  const t0 = performance.now(); const r = await engine.check({ text: `Voici l'image : data:image/png;base64,${b64} fin.`, language: 'fr' });
  console.log(`base64 ${n} car. : ${Math.round(performance.now() - t0)} ms, ${r.matches.length} alertes, RSS ${Math.round(process.memoryUsage().rss / 1e6)} Mo`);
}
const hex = randomBytes(5000).toString('hex');
let t0 = performance.now(); await engine.check({ text: `Clé : ${hex}`, language: 'fr' }); console.log('hex 10000 car. :', Math.round(performance.now() - t0), 'ms');
const minified = 'function(a){return a.map(function(b){return b.toString()}).join(",")};'.repeat(400);
t0 = performance.now(); const r = await engine.check({ text: minified, language: 'fr' }); console.log('JS minifié 28k :', Math.round(performance.now() - t0), 'ms', r.matches.length, 'alertes');
