// Banc de qualité : mots du dictionnaire altérés par 1 ou 2 fautes réalistes ; on mesure
// rappel@1, rappel@5 et temps, pour la version d'origine et la version courante.
import { readFileSync } from 'node:fs';
import { PackedWordList } from '../../packages/engine/src/spell/wordlist.ts';
import { WordListSpeller as Cur } from '../../packages/engine/src/spell/speller.ts';
import { WordListSpeller as Orig } from './speller-orig.ts';
const lang = (process.argv[2] ?? 'fr') as 'fr' | 'en' | 'es' | 'de';
const file = { fr: 'fr', en: 'en-US', es: 'es', de: 'de' }[lang];
const list = PackedWordList.fromFrontCoded(readFileSync(`packages/engine/dictionaries/${file}.txt`, 'utf8'));
let seed = 1234; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T,>(a: T[] | string) => a[Math.floor(rnd() * a.length)]!;
const letters = { fr: 'abcdefghijlmnoprstuvéèàê', en: 'abcdefghiklmnoprstuwy', es: 'abcdeilmnoprstuáéó', de: 'abcdefghiklmnorstuäöü' }[lang];
function mutate(w: string, k: number) {
  let c = [...w];
  for (let e = 0; e < k; e++) {
    const i = Math.floor(rnd() * c.length); const t = rnd();
    if (t < 0.25 && c.length > 3) c.splice(i, 1);
    else if (t < 0.5) c.splice(i, 0, pick(letters));
    else if (t < 0.75) c[i] = pick(letters);
    else if (i < c.length - 1) [c[i], c[i + 1]] = [c[i + 1]!, c[i]!];
    else c[i] = c[i]!.normalize('NFD').replace(/\p{M}/gu, '');
  }
  return c.join('');
}
const cases: Array<[string, string, number]> = [];
while (cases.length < 600) {
  const w = list.wordAt(Math.floor(rnd() * list.size));
  if (w.length < 4 || w.length > 14 || /[A-Z'\-]/.test(w)) continue;
  const k = rnd() < 0.7 ? 1 : 2;
  const m = mutate(w, k);
  if (m === w || list.has(m)) continue;
  cases.push([m, w, k]);
}
const opts = { base: lang } as const;
for (const [name, sp] of [['origine', new Orig(list, opts)], ['courant', new Cur(list, opts)]] as const) {
  for (const k of [1, 2]) {
    const sub = cases.filter((c) => c[2] === k);
    let r1 = 0, r5 = 0; const t0 = performance.now();
    for (const [m, w] of sub) { const s = sp.suggest(m, 5); if (s[0] === w) r1++; if (s.includes(w)) r5++; }
    console.log(lang, name, `${k} faute(s)`, 'n', sub.length, 'rappel@1', (r1 / sub.length * 100).toFixed(1) + '%', 'rappel@5', (r5 / sub.length * 100).toFixed(1) + '%', 'ms/mot', ((performance.now() - t0) / sub.length).toFixed(2));
  }
}
