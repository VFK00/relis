import { Engine } from '../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../packages/engine/src/node.ts';
const engine = new Engine({ dictionaries: fileDictionaryProvider() });
const t = "Les élèves ont été très sérieux pendant l'année scolaire, ils ont travaillé dur et réussi leurs examens.";
for (const [n, s] of [['NFC', t], ['NFD', t.normalize('NFD')]]) {
  const r = await engine.check({ text: s, language: 'auto' });
  console.log(n, '→', r.language.code, r.language.detectedLanguage, r.matches.map(m => [m.rule.id, s.slice(m.offset, m.offset + m.length)]));
}
for (const n of [2500, 5000, 10000, 20000]) {
  let t0 = performance.now(); await engine.check({ text: '('.repeat(n) + 'mot' + ')'.repeat(n), language: 'fr' }); const a = performance.now() - t0;
  t0 = performance.now(); await engine.check({ text: '« '.repeat(n) + 'mot' + ' »'.repeat(n), language: 'fr' }); const b = performance.now() - t0;
  t0 = performance.now(); await engine.check({ text: "l'".repeat(n / 10) + 'arbre', language: 'fr' }); const c = performance.now() - t0;
  console.log(n, 'parens', Math.round(a), 'ms ; guillemets', Math.round(b), 'ms ; l\'×' + n / 10, Math.round(c), 'ms');
}
const m = await engine.check({ text: "Malgré qu'il soit tard, on continue.", language: 'fr' });
console.log(m.matches.map(x => [x.rule.id, x.offset, x.length, JSON.stringify("Malgré qu'il soit tard, on continue.".slice(x.offset, x.offset + x.length)), x.replacements.map(r => r.value)]));
