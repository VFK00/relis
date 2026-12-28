/**
 * Alertes d'une règle sur un corpus de texte propre (revue manuelle), vues comme dans le banc :
 * lots de 100 lignes, niveau par défaut, qualité mesurée appliquée (sauf --raw).
 * Usage : tsx bench/scripts/rule-hits.ts RÈGLE[/SOUS] [max] [--confident] [--raw] [--dir bench/corpus/clean]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { Engine } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';

const args = process.argv.slice(2);
const confidentOnly = args.includes('--confident');
const dirIndex = args.indexOf('--dir');
const dir = path.resolve(dirIndex >= 0 ? args[dirIndex + 1]! : path.join(import.meta.dirname, '../corpus-ci/clean'));
const [rule = 'FRENCH_ELISION', max = '400'] = args.filter((a, i) => !a.startsWith('--') && (dirIndex < 0 || i !== dirIndex + 1));
const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: null, applyQuality: args.includes('--raw') ? false : true });
let shown = 0;
for (const f of readdirSync(dir).filter((f) => /\.txt(\.gz)?$/.test(f)).sort()) {
  const bytes = readFileSync(path.join(dir, f));
  const lines = (f.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8').split('\n').filter((l) => l.trim().length >= 15);
  for (let b = 0; b < lines.length; b += 100) {
    const text = lines.slice(b, b + 100).join('\n');
    for (const m of (await engine.check({ text, language: 'fr-FR' })).matches) {
      const key = m.rule.subId ? `${m.rule.id}/${m.rule.subId}` : m.rule.id;
      if (rule !== '*' && key !== rule && m.rule.id !== rule) continue;
      if (confidentOnly && !m.confident) continue;
      const a = Math.max(text.lastIndexOf('\n', m.offset) + 1, m.offset - 40);
      const e = text.indexOf('\n', m.offset + m.length);
      console.log(`${f.slice(0, 6)}\t${text.slice(a, m.offset)}⟦${text.slice(m.offset, m.offset + m.length)}⟧${text.slice(m.offset + m.length, Math.min(e < 0 ? text.length : e, m.offset + m.length + 30))} → ${m.replacements.slice(0, 3).map((r) => r.value).join('|')}${m.confident ? ' (TC)' : ''} [${key}]`);
      if (++shown >= Number(max)) process.exit(0);
    }
  }
}
