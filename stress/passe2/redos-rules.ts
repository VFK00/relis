// Pour chaque mot cité dans le code des règles, un paragraphe unique de ~100 000 caractères qui le
// répète (plusieurs séparateurs). Signale les vérifications de plus de 1,5 s (temps quadratique).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { Engine, NoCache } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';

const dir = 'packages/engine/src/rules';
const vocab = new Set<string>();
for (const f of readdirSync(dir)) {
  const src = readFileSync(`${dir}/${f}`, 'utf8');
  for (const m of src.matchAll(/['"`]([^'"`\n]{1,40})['"`]/g)) for (const w of m[1]!.split(/[\s|()\\[\]?*+^$]+/)) if (/^[\p{L}'’-]{1,20}$/u.test(w)) vocab.add(w);
}
const words = [...vocab];
console.log('mots', words.length);
const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: new NoCache() });
const langs = ['fr-FR', 'en-US', 'es', 'de-DE'];
for (const l of langs) await engine.warmUp(l);
const seps = [' ', ', ', '. ', "'", '-', '  ', ' « ', ' ('];
const slow: Array<Record<string, unknown>> = [];
let worst = 0;
const t00 = performance.now();
let n = 0;
for (const w of words) {
  for (const sep of seps) {
    const unit = w + sep;
    const text = unit.repeat(Math.ceil(30000 / unit.length)).slice(0, 30000);
    for (const language of langs) {
      const t0 = performance.now();
      await engine.check({ text, language });
      const ms = performance.now() - t0;
      n++;
      worst = Math.max(worst, ms);
      if (ms > 500) { slow.push({ w, sep, language, ms: Math.round(ms) }); console.log('LENT', JSON.stringify(w), JSON.stringify(sep), language, Math.round(ms)); }
    }
  }
}
console.log('vérifications', n, 'pire', Math.round(worst), 'ms', 'durée', Math.round((performance.now() - t00) / 1000), 's');
writeFileSync('stress/passe2/results-redos.json', JSON.stringify({ n, worst, slow }, null, 1));
