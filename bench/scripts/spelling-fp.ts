/** Analyse des fausses alertes d'orthographe sur le texte propre (diagnostic, hors CI). */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Engine } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';

const dir = path.resolve(import.meta.dirname, '../corpus/clean');
const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: null, applyQuality: false });
const lines = readdirSync(dir).filter((f) => f.endsWith('.txt')).flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => l.trim().length >= 15));
const buckets = new Map<string, { n: number; confident: number; ex: string[] }>();
const words = new Map<string, number>();
for (let b = 0; b < lines.length; b += 100) {
  const text = lines.slice(b, b + 100).join('\n');
  for (const m of (await engine.check({ text, language: 'fr-FR' })).matches) {
    if (m.rule.category.id !== 'TYPOS') continue;
    const w = text.slice(m.offset, m.offset + m.length);
    const k = /\d/.test(w) ? 'chiffres' : /^\p{Lu}+$/u.test(w) ? 'sigle long' : /^\p{Lu}/u.test(w) ? 'majuscule' : w.includes('-') ? 'trait d’union' : 'minuscule';
    const s = buckets.get(k) ?? { n: 0, confident: 0, ex: [] };
    s.n++;
    if (m.confident) {
      s.confident++;
      if (s.ex.length < 60) s.ex.push(`${w} → ${m.replacements[0]?.value}`);
    }
    buckets.set(k, s);
    words.set(w.toLowerCase(), (words.get(w.toLowerCase()) ?? 0) + 1);
  }
}
for (const [k, s] of buckets) console.log(`${k}: ${s.n} alertes, ${s.confident} confiantes\n  ${s.ex.join(' | ')}`);
console.log('\nMots les plus signalés :', [...words].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([w, n]) => `${w}(${n})`).join(' '));
