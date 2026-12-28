/**
 * Calibre la confiance de l'orthographe (diagnostic, hors CI) : mots signalés à tort dans le texte
 * propre (dégâts de « Tout corriger ») contre fautes de frappe synthétiques (bénéfice).
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Engine, resolveLanguage } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';
import { corruptCorpus } from '../lib/corrupt.ts';
import { diffSpan } from '../lib/measure.ts';

const dir = path.resolve(import.meta.dirname, '../corpus/clean');
const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: null, applyQuality: false });
const speller = await engine.speller(resolveLanguage('fr-FR'));
const lines = readdirSync(dir).filter((f) => f.endsWith('.txt')).flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => l.trim().length >= 15));

const strip = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function kind(from: string, to: string): string {
  if (from.toLowerCase() === to.toLowerCase()) return 'casse';
  if (strip(from) === strip(to)) return 'accents';
  if (from.replace(/[-' ’]/g, '').toLowerCase() === to.replace(/[-' ’]/g, '').toLowerCase()) return 'liaison';
  if (strip(from).replace(/oe/g, 'œ') === strip(to).replace(/oe/g, 'œ') || from.replace(/oe/g, 'œ') === to) return 'oe';
  return 'autre';
}
interface Sample { word: string; fix?: string; cost: number; margin: number; kind: string; len: number; target?: string }
const sample = (word: string, target?: string): Sample | null => {
  const d = speller.suggestDetailed!(word, 5);
  if (!d[0]) return null;
  return { word, fix: d[0].value, cost: d[0].cost, margin: (d[1]?.cost ?? 9) - d[0].cost, kind: kind(word, d[0].value), len: [...word].length, target };
};

// A : fausses alertes (texte propre), mots en minuscules seulement et mots à majuscule à part.
const damage: Sample[] = [];
for (let b = 0; b < lines.length; b += 100) {
  const text = lines.slice(b, b + 100).join('\n');
  for (const m of (await engine.check({ text, language: 'fr-FR' })).matches) {
    if (m.rule.category.id !== 'TYPOS') continue;
    const s = sample(text.slice(m.offset, m.offset + m.length));
    if (s) damage.push(s);
  }
}
// B : fautes synthétiques (frappe + accent).
const cases = corruptCorpus(lines, speller, 7, 3000).filter((c) => c.type === 'frappe' || c.type === 'accent');
const benefit: Sample[] = [];
for (const c of cases) {
  const span = diffSpan(c.wrong, c.correct);
  const m = /[\p{L}\p{M}-]+/u.exec(c.wrong.slice(Math.max(0, span.start - 30)).slice(30 - Math.min(30, span.start)));
  // Mot fautif : celui qui contient la portée.
  const words = [...c.wrong.matchAll(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu)];
  const w = words.find((x) => x.index! <= span.start && x.index! + x[0].length >= span.end);
  const t = [...c.correct.matchAll(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu)].find((x) => x.index === w?.index);
  void m;
  if (!w || !t || speller.isCorrect(w[0])) continue;
  const s = sample(w[0], t[0]);
  if (s) benefit.push(s);
}
const upper = (s: Sample) => /^\p{Lu}/u.test(s.word);
type Policy = [string, (s: Sample) => boolean];
const policies: Policy[] = [
  ['actuelle (coût ≤ 0,6, écart ≥ 0,25)', (s) => s.cost <= 0.6 && s.margin >= 0.25],
  ['accents/casse/liaison/oe seulement', (s) => s.kind !== 'autre' && s.cost <= 0.6 && s.margin >= 0.25],
  ['+ autre si coût ≤ 0,35, écart ≥ 0,5, ≥ 7 lettres', (s) => (s.kind !== 'autre' && s.cost <= 0.6 && s.margin >= 0.25) || (s.cost <= 0.35 && s.margin >= 0.5 && s.len >= 7)],
  ['+ autre si coût ≤ 0,5, écart ≥ 0,4, ≥ 6 lettres', (s) => (s.kind !== 'autre' && s.cost <= 0.6 && s.margin >= 0.25) || (s.cost <= 0.5 && s.margin >= 0.4 && s.len >= 6)],
  ['+ autre si coût ≤ 0,6, écart ≥ 0,25, ≥ 8 lettres', (s) => (s.kind !== 'autre' && s.cost <= 0.6 && s.margin >= 0.25) || (s.cost <= 0.6 && s.margin >= 0.25 && s.len >= 8)],
];
console.log(`Texte propre : ${damage.length} alertes (${damage.filter(upper).length} à majuscule). Fautes synthétiques : ${benefit.length}.`);
for (const [name, p] of policies) {
  const dl = damage.filter((s) => !upper(s) && p(s)).length;
  const du = damage.filter((s) => upper(s) && p(s)).length;
  const ok = benefit.filter((s) => p(s) && s.fix === s.target).length;
  const bad = benefit.filter((s) => p(s) && s.fix !== s.target).length;
  console.log(`${name}\n  dégâts texte propre : ${dl} minuscules + ${du} majuscules ; fautes : ${ok} bien corrigées, ${bad} mal corrigées, sur ${benefit.length}`);
}
const ex = damage.filter((s) => !upper(s) && s.kind === 'autre' && s.cost <= 0.35 && s.margin >= 0.5 && s.len >= 7).slice(0, 40);
console.log('\nDégâts restants (politique 3) :', ex.map((s) => `${s.word}→${s.fix}`).join(' | '));
const kinds = damage.filter((s) => !upper(s) && s.cost <= 0.6 && s.margin >= 0.25).reduce((m, s) => m.set(s.kind, (m.get(s.kind) ?? 0) + 1), new Map<string, number>());
console.log('Dégâts actuels par type d’édition (minuscules) :', Object.fromEntries(kinds));
const ex2 = damage.filter((s) => !upper(s) && s.kind === 'accents' && s.cost <= 0.6 && s.margin >= 0.25).slice(0, 50);
console.log('Accents (minuscules) :', ex2.map((s) => `${s.word}→${s.fix}`).join(' | '));
