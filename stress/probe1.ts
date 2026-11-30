import { Engine } from '../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../packages/engine/src/node.ts';
const engine = new Engine({ dictionaries: fileDictionaryProvider() });
let r = await engine.check({ text: 'a '.repeat(50000), language: 'fr' });
let tot = 0; for (const m of r.matches) tot += m.sentence.length;
console.log('a a a: matches', r.matches.length, 'somme sentence', tot, 'rules', [...new Set(r.matches.map(m => m.rule.id))]);
try { JSON.stringify(r); console.log('stringify ok'); } catch (e) { console.log('stringify:', String(e)); }
for (const n of [1000, 5000, 10000, 20000]) {
  const t0 = performance.now(); r = await engine.check({ text: 'a '.repeat(n), language: 'fr' });
  const s = JSON.stringify(r).length; console.log(n * 2, 'chars ->', r.matches.length, 'matches, JSON', (s / 1e6).toFixed(1), 'Mo', Math.round(performance.now() - t0), 'ms');
}
// interpretAs non-chaîne
const data: any = { annotation: [{ markup: '<br>', interpretAs: { a: 1 } }, { text: 'Une erreure ici.' }] };
r = await engine.check({ data, language: 'fr' });
const orig = '<br>Une erreure ici.';
console.log('interpretAs objet:', r.matches.map(m => [m.rule.id, m.offset, m.length, JSON.stringify(orig.slice(m.offset, m.offset + m.length))]));
const data2: any = { annotation: [{ markup: '<br>', interpretAs: 12345 }, { text: 'Une erreure ici.' }] };
r = await engine.check({ data: data2, language: 'fr' });
console.log('interpretAs nombre:', r.matches.map(m => [m.rule.id, m.offset, m.length, JSON.stringify(orig.slice(m.offset, m.offset + m.length))]));
