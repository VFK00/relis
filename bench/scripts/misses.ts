/** Fautes réelles manquées, pour un type donné (diagnostic, hors CI). Usage : tsx bench/scripts/misses.ts wicopaco non_word_error 60 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Engine } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';
import { diffSpan, overlaps } from '../lib/measure.ts';

const [source = 'wicopaco', type, max = '60'] = process.argv.slice(2);
const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: null, applyQuality: false });
const lines = readFileSync(path.resolve(import.meta.dirname, `../corpus/errors/${source}.jsonl`), 'utf8').split('\n').filter(Boolean);
let n = 0;
let shown = 0;
for (const line of lines) {
  const c = JSON.parse(line) as { wrong: string; correct: string; type?: string };
  if (type && c.type !== type) continue;
  if (++n > 3000) break;
  const span = diffSpan(c.wrong, c.correct);
  const matches = (await engine.check({ text: c.wrong, language: 'fr-FR' })).matches;
  if (matches.some((m) => overlaps(m, span))) continue;
  const fixLen = c.correct.length - c.wrong.length + (span.end - span.start);
  const a = Math.max(0, span.start - 25);
  console.log(`${c.wrong.slice(a, span.start)}⟦${c.wrong.slice(span.start, span.end)} → ${c.correct.slice(span.start, span.start + fixLen)}⟧${c.wrong.slice(span.end, span.end + 25)}`);
  if (++shown >= Number(max)) break;
}
