import { Engine } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';
const engine = new Engine({ dictionaries: fileDictionaryProvider() });
await engine.warmUp('fr-FR'); await engine.warmUp('en-US'); await engine.warmUp('de-DE'); await engine.warmUp('es');
let seed = 42; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
function word(n: number) { let s = ''; for (let i = 0; i < n; i++) s += letters[Math.floor(rnd() * letters.length)]; return s; }
const size = Number(process.argv[2] ?? 10000);
for (const [lang, wl] of [['fr-FR', 8], ['fr-FR', 14], ['fr-FR', 25], ['en-US', 14], ['de-DE', 14], ['de-DE', 40], ['es', 14]] as const) {
  let text = ''; while (text.length < size) text += word(wl) + ' ';
  text = text.slice(0, size);
  const t0 = performance.now();
  const r = await engine.check({ text, language: lang });
  console.log(lang, 'wordlen', wl, 'chars', text.length, 'ms', Math.round(performance.now() - t0), 'matches', r.matches.length, 'incomplete', r.warnings.incompleteResults);
}
